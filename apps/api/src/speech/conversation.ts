import * as sdk from "microsoft-cognitiveservices-speech-sdk";
import { parseAzureResult, type Assessment } from "@accent-quest/core/assessment";
import { SPEECH_SAMPLE_RATE } from "@accent-quest/core/contract";
import { config } from "../server/config";
import "./azure"; // sets the SDK's Node WebSocket switch (see azure.ts)

/*
 * Listening for a whole tutor call: Azure recognises continuously and scores pronunciation
 * without a script. Each time the learner pauses, it reports what they said in that stretch
 * with its pronunciation assessment (word timings are seconds from the start of this
 * listener's audio). Live partial text arrives in between, for captions and to notice the
 * learner talking over the tutor.
 */

export interface Segment {
  text: string;
  assessment: Assessment | null;
  /** When it was reported, in seconds of the call's audio (set by the call). */
  heardAt?: number;
}

export interface ConversationHandlers {
  onPartial: (text: string) => void;
  onSegment: (segment: Segment) => void;
  /** Azure stopped (error or service end). The call can start a new listener. */
  onStopped: (error: boolean) => void;
}

export interface Conversation {
  write(pcm: ArrayBuffer): void;
  close(): void;
}

export type Converse = (handlers: ConversationHandlers) => Conversation;

/**
 * A pause this long (ms) ends a stretch of speech. Short, so the tutor replies quickly; a longer
 * pause mid-thought is fine: if the learner goes on before the reply is heard, the reply is
 * dropped and their answer continues.
 */
export const SEGMENT_SILENCE_MS = 550;

export const startAzureConversation: Converse = ({ onPartial, onSegment, onStopped }) => {
  const push = sdk.AudioInputStream.createPushStream(sdk.AudioStreamFormat.getWaveFormatPCM(SPEECH_SAMPLE_RATE, 16, 1));
  const speechConfig = sdk.SpeechConfig.fromSubscription(config.azureKey()!, config.azureRegion()!);
  speechConfig.speechRecognitionLanguage = "en-US";
  speechConfig.setProperty(sdk.PropertyId.Speech_SegmentationSilenceTimeoutMs, String(SEGMENT_SILENCE_MS));
  const recognizer = new sdk.SpeechRecognizer(speechConfig, sdk.AudioConfig.fromStreamInput(push));
  const pa = new sdk.PronunciationAssessmentConfig("", sdk.PronunciationAssessmentGradingSystem.HundredMark, sdk.PronunciationAssessmentGranularity.Phoneme, false);
  pa.phonemeAlphabet = "IPA";
  pa.nbestPhonemeCount = 5;
  pa.enableProsodyAssessment = true;
  pa.applyTo(recognizer);

  let open = true;
  let stopped = false;
  const stop = (error: boolean) => {
    if (stopped) return;
    stopped = true;
    if (open) {
      open = false;
      push.close();
    }
    recognizer.stopContinuousRecognitionAsync(
      () => recognizer.close(),
      () => recognizer.close(),
    );
    onStopped(error);
  };

  recognizer.recognizing = (_s, e) => {
    if (e.result.text) onPartial(e.result.text);
  };
  recognizer.recognized = (_s, e) => {
    if (e.result.reason !== sdk.ResultReason.RecognizedSpeech || !e.result.text.trim()) return;
    const assessment = parseAzureResult(e.result.properties.getProperty(sdk.PropertyId.SpeechServiceResponse_JsonResult));
    onSegment({ text: e.result.text, assessment });
  };
  recognizer.canceled = (_s, e) => {
    if (e.reason === sdk.CancellationReason.Error) console.warn("[tutor:azure] canceled:", e.errorDetails);
    stop(e.reason === sdk.CancellationReason.Error);
  };
  recognizer.sessionStopped = () => stop(false);
  recognizer.startContinuousRecognitionAsync(undefined, (err) => {
    console.warn("[tutor:azure] error:", err);
    stop(true);
  });

  return {
    write(pcm) {
      if (open) push.write(pcm);
    },
    close() {
      if (stopped) return;
      stopped = true;
      if (open) {
        open = false;
        push.close();
      }
      recognizer.stopContinuousRecognitionAsync(
        () => recognizer.close(),
        () => recognizer.close(),
      );
    },
  };
};
