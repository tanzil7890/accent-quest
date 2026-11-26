import * as sdk from "microsoft-cognitiveservices-speech-sdk";
// Internal, but the version is pinned exactly in package.json (see below for why it's needed).
import { WebsocketMessageAdapter } from "microsoft-cognitiveservices-speech-sdk/distrib/lib/src/common.browser/WebsocketMessageAdapter.js";
import { mergeAssessments, parseAzureResult, type Assessment } from "@accent-quest/core/assessment";
import { SPEECH_SAMPLE_RATE } from "@accent-quest/core/contract";
import { config } from "../server/config";

/*
 * Azure pronunciation assessment, run on the server. Audio arrives from the learner's device
 * while they speak and is written straight into Azure's push stream, so recognition keeps
 * pace with the speech and the result is ready moments after they finish.
 *
 * Scripted items (a word or a sentence) are scored against the text and end by themselves
 * when the learner stops talking. Free speech has no script, keeps listening across pauses
 * until end() is called, and returns every segment merged into one assessment.
 */

export interface RecognitionOutcome {
  assessment: Assessment | null;
  /** What the recogniser heard. */
  text: string;
  error?: "no-speech" | "unavailable";
}

export interface Recognition {
  /** 16 kHz, 16-bit, mono PCM. */
  write(pcm: ArrayBuffer): void;
  /** No more audio: finish and score what was said. */
  end(): void;
  /** Discard (the learner left). */
  abort(): void;
  result: Promise<RecognitionOutcome>;
}

export interface RecognizeOptions {
  /** The text to score against; empty for free speech. */
  referenceText: string;
  /** Free speech: keep listening across pauses until end(). */
  continuous: boolean;
  onInterim: (text: string) => void;
}

export type Recognize = (opts: RecognizeOptions) => Recognition;

// Node 22+ has a browser-style global WebSocket. The SDK prefers it when present, but it
// can't send the subscription key header, so Azure drops the connection (code 1006).
// This makes the SDK use its Node client (the `ws` package), as it does on older Node.
WebsocketMessageAdapter.forceNpmWebSocket = true;

export const startAzureRecognition: Recognize = ({ referenceText, continuous, onInterim }) => {
  const push = sdk.AudioInputStream.createPushStream(sdk.AudioStreamFormat.getWaveFormatPCM(SPEECH_SAMPLE_RATE, 16, 1));
  const speechConfig = sdk.SpeechConfig.fromSubscription(config.azureKey()!, config.azureRegion()!);
  speechConfig.speechRecognitionLanguage = "en-US";
  speechConfig.setProperty(sdk.PropertyId.SpeechServiceConnection_InitialSilenceTimeoutMs, "6000");
  // Tolerate a short pause at a comma without ending the utterance early.
  speechConfig.setProperty(sdk.PropertyId.Speech_SegmentationSilenceTimeoutMs, "1100");

  const recognizer = new sdk.SpeechRecognizer(speechConfig, sdk.AudioConfig.fromStreamInput(push));
  const pa = new sdk.PronunciationAssessmentConfig(
    continuous ? "" : referenceText, // empty = unscripted assessment
    sdk.PronunciationAssessmentGradingSystem.HundredMark,
    sdk.PronunciationAssessmentGranularity.Phoneme,
    !continuous, // miscue: detect skipped and extra words (scripted only)
  );
  pa.phonemeAlphabet = "IPA";
  pa.nbestPhonemeCount = 5; // what was actually said, not just a score
  pa.enableProsodyAssessment = true; // stress, intonation, rhythm (en-US)
  pa.applyTo(recognizer);

  const done: string[] = [];
  recognizer.recognizing = (_s, e) => onInterim([...done, e.result.text].join(" "));

  let open = true;
  const closePush = () => {
    if (!open) return;
    open = false;
    push.close();
  };
  let closed = false;
  const closeRecognizer = () => {
    if (closed) return;
    closed = true;
    try {
      recognizer.close();
    } catch {
      // already closed
    }
  };

  const result = continuous ? listenContinuously() : listenOnce();

  function listenOnce() {
    return new Promise<RecognitionOutcome>((resolve) => {
      const finish = (o: RecognitionOutcome) => {
        closePush();
        closeRecognizer();
        resolve(o);
      };
      recognizer.recognizeOnceAsync(
        (r) => {
          if (r.reason === sdk.ResultReason.RecognizedSpeech) {
            const assessment = parseAzureResult(r.properties.getProperty(sdk.PropertyId.SpeechServiceResponse_JsonResult));
            return finish({ assessment, text: r.text, error: assessment ? undefined : "unavailable" });
          }
          if (r.reason === sdk.ResultReason.NoMatch) return finish({ assessment: null, text: "", error: "no-speech" });
          const c = sdk.CancellationDetails.fromResult(r);
          if (c.reason === sdk.CancellationReason.Error) {
            console.warn("[azure] canceled:", c.errorDetails);
            return finish({ assessment: null, text: "", error: "unavailable" });
          }
          finish({ assessment: null, text: "", error: "no-speech" });
        },
        (err) => {
          console.warn("[azure] error:", err);
          finish({ assessment: null, text: "", error: "unavailable" });
        },
      );
    });
  }

  function listenContinuously() {
    return new Promise<RecognitionOutcome>((resolve) => {
      const parts: Assessment[] = [];
      let failed = false;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        closePush();
        recognizer.stopContinuousRecognitionAsync(closeRecognizer, closeRecognizer);
        const assessment = mergeAssessments(parts);
        resolve(
          assessment
            ? { assessment, text: done.join(" ") }
            : { assessment: null, text: "", error: failed ? "unavailable" : "no-speech" },
        );
      };
      recognizer.recognized = (_s, e) => {
        if (e.result.reason !== sdk.ResultReason.RecognizedSpeech) return;
        const a = parseAzureResult(e.result.properties.getProperty(sdk.PropertyId.SpeechServiceResponse_JsonResult));
        if (a) {
          parts.push(a);
          done.push(e.result.text);
        }
      };
      recognizer.canceled = (_s, e) => {
        if (e.reason === sdk.CancellationReason.Error) {
          console.warn("[azure] canceled:", e.errorDetails);
          failed = true;
        }
        finish();
      };
      recognizer.sessionStopped = () => finish();
      recognizer.startContinuousRecognitionAsync(undefined, (err) => {
        console.warn("[azure] error:", err);
        failed = true;
        finish();
      });
    });
  }

  return {
    write(pcm) {
      if (open) push.write(pcm);
    },
    end: closePush,
    abort() {
      closePush();
      closeRecognizer();
    },
    result,
  };
};

/**
 * Score a short recording (a WAV from `wavFile`) against known words, sound by sound: the sound
 * drills in tutor calls. Scored against the words, "tree" for "three" shows as a missed TH.
 */
export async function scoreAgainst(wav: Blob, reference: string): Promise<Assessment | null> {
  const pcm = new Uint8Array(await wav.arrayBuffer()).subarray(44);
  const recognition = startAzureRecognition({ referenceText: reference, continuous: false, onInterim: () => {} });
  for (let i = 0; i < pcm.length; i += 3200) recognition.write(pcm.slice(i, Math.min(pcm.length, i + 3200)).buffer);
  recognition.end();
  const outcome = await recognition.result;
  return outcome.assessment;
}
