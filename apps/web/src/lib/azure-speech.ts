"use client";

import { mergeAssessments, parseAzureResult, type Assessment } from "@accent-quest/core/assessment";
import { createPcm16Resampler } from "@accent-quest/core/resample";
import { apiFetch } from "./api";

/*
 * Azure pronunciation assessment in the browser.
 *
 * The browser gets a short-lived token from the API (/v1/speech/token) (the key stays on the
 * server), then streams the learner's mic audio to Azure through a push stream that we
 * feed from the same audio tap used for pitch tracking. Closing the push stream is how the
 * Stop button ends an utterance; otherwise Azure ends it when the learner stops talking.
 */

type SpeechSDK = typeof import("microsoft-cognitiveservices-speech-sdk");

export interface AzureOutcome {
  assessment: Assessment | null;
  text: string;
  error?: "no-speech" | "network" | "aborted" | "other";
}

export interface AzureSession {
  /** Feed raw mic frames at the AudioContext's sample rate. */
  push(frame: Float32Array): void;
  /** End of speech: finish recognition and score what was said. */
  stop(): void;
  /** Discard (e.g. the component unmounted). */
  abort(): void;
  result: Promise<AzureOutcome>;
}

let sdkPromise: Promise<SpeechSDK> | null = null;
const loadSdk = () => (sdkPromise ??= import("microsoft-cognitiveservices-speech-sdk"));

let token: { token: string; region: string; expiresAt: number } | null = null;

async function getToken(): Promise<{ token: string; region: string }> {
  if (token && token.expiresAt - Date.now() > 60_000) return token;
  const res = await apiFetch("/speech/token", { method: "POST" });
  if (!res.ok) throw new Error(`token ${res.status}`);
  const t = (await res.json()) as { token: string; region: string; expiresAt: number };
  // Trust our own clock rather than the server's for expiry.
  token = { token: t.token, region: t.region, expiresAt: Date.now() + 8 * 60_000 };
  return token;
}

/** Load the SDK and a token ahead of the first recording so it starts instantly. */
export function prewarmAzure() {
  void loadSdk().catch(() => {});
  void getToken().catch(() => {});
}

/**
 * Scripted (referenceText) or free speech (freeSpeech: no script, keeps listening across
 * pauses until stopped, and returns every segment merged into one assessment).
 */
export async function startAzureAssessment(opts: {
  referenceText: string;
  sampleRate: number;
  onInterim: (text: string) => void;
  freeSpeech?: boolean;
}): Promise<AzureSession> {
  const [sdk, auth] = await Promise.all([loadSdk(), getToken()]);

  const push = sdk.AudioInputStream.createPushStream(sdk.AudioStreamFormat.getWaveFormatPCM(16000, 16, 1));
  const speechConfig = sdk.SpeechConfig.fromAuthorizationToken(auth.token, auth.region);
  speechConfig.speechRecognitionLanguage = "en-US";
  speechConfig.setProperty(sdk.PropertyId.SpeechServiceConnection_InitialSilenceTimeoutMs, "6000");
  // Tolerate a short pause at a comma without ending the utterance early.
  speechConfig.setProperty(sdk.PropertyId.Speech_SegmentationSilenceTimeoutMs, "1100");

  const recognizer = new sdk.SpeechRecognizer(speechConfig, sdk.AudioConfig.fromStreamInput(push));
  const pa = new sdk.PronunciationAssessmentConfig(
    opts.freeSpeech ? "" : opts.referenceText, // empty = unscripted assessment
    sdk.PronunciationAssessmentGradingSystem.HundredMark,
    sdk.PronunciationAssessmentGranularity.Phoneme,
    !opts.freeSpeech, // miscue: detect skipped and extra words (scripted only)
  );
  pa.phonemeAlphabet = "IPA";
  pa.nbestPhonemeCount = 5; // what was actually said, not just a score
  pa.enableProsodyAssessment = true; // stress, intonation, rhythm (en-US)
  pa.applyTo(recognizer);

  const done: string[] = [];
  recognizer.recognizing = (_s, e) => opts.onInterim([...done, e.result.text].join(" "));

  const resample = createPcm16Resampler(opts.sampleRate);
  let open = true;
  const closePush = () => {
    if (!open) return;
    open = false;
    push.close();
  };

  const result = opts.freeSpeech ? continuous() : once();

  function once() {
    return new Promise<AzureOutcome>((resolve) => {
      const finish = (o: AzureOutcome) => {
        closePush();
        recognizer.close();
        resolve(o);
      };
      recognizer.recognizeOnceAsync(
        (r) => {
          if (r.reason === sdk.ResultReason.RecognizedSpeech) {
            const json = r.properties.getProperty(sdk.PropertyId.SpeechServiceResponse_JsonResult);
            const assessment = parseAzureResult(json);
            return finish({ assessment, text: r.text, error: assessment ? undefined : "other" });
          }
          if (r.reason === sdk.ResultReason.NoMatch) return finish({ assessment: null, text: "", error: "no-speech" });
          const c = sdk.CancellationDetails.fromResult(r);
          if (c.reason === sdk.CancellationReason.Error) {
            console.warn("[azure] canceled:", c.errorDetails);
            token = null; // force a fresh token next time (it may have expired)
            return finish({ assessment: null, text: "", error: "network" });
          }
          finish({ assessment: null, text: "", error: "no-speech" });
        },
        (err) => {
          console.warn("[azure] error:", err);
          finish({ assessment: null, text: "", error: "network" });
        },
      );
    });
  }

  /** Free speech: collect every recognised segment until the stream is closed. */
  function continuous() {
    return new Promise<AzureOutcome>((resolve) => {
      const parts: Assessment[] = [];
      let failed = false;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        recognizer.stopContinuousRecognitionAsync(
          () => recognizer.close(),
          () => recognizer.close(),
        );
        const assessment = mergeAssessments(parts);
        resolve(
          assessment
            ? { assessment, text: done.join(" ") }
            : { assessment: null, text: "", error: failed ? "network" : "no-speech" },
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
          token = null;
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
    push(frame) {
      if (!open) return;
      const pcm = resample(frame);
      if (pcm.length) push.write(pcm.slice().buffer);
    },
    stop: closePush,
    abort() {
      closePush();
      try {
        recognizer.close();
      } catch {
        // already closed
      }
    },
    result,
  };
}
