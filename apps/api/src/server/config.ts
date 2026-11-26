/*
 * Server-only configuration. API keys are read here and never sent to the browser;
 * the client only learns which features are switched on.
 */

// Tolerate a trailing "# comment" left on the same line as the value in .env.local.
const read = (name: string) => process.env[name]?.split(/\s+#/)[0].trim() || undefined;

export const config = {
  openaiKey: () => read("OPENAI_API_KEY"),
  openaiVoice: () => read("OPENAI_TTS_VOICE") ?? "marin",
  azureKey: () => read("AZURE_SPEECH_KEY"),
  azureRegion: () => read("AZURE_SPEECH_REGION"),
  anthropicKey: () => read("ANTHROPIC_API_KEY"),
  /** ElevenLabs: the tutor's voice on calls (OpenAI reads it without this key, and as backup). */
  elevenlabsKey: () => read("ELEVENLABS_API_KEY"),
  /** A voice ID from ElevenLabs' Voice Library or Voice Design. Default: Sarah, a stock American voice. */
  elevenlabsVoice: () => read("ELEVENLABS_TUTOR_VOICE_ID") ?? "EXAVITQu4vr4xnSDxMaL",
  /** Flash v2.5: ~100 ms to start, half the credits. eleven_v4_turbo is as fast and more expressive. */
  elevenlabsModel: () => read("ELEVENLABS_TUTOR_MODEL") ?? "eleven_flash_v2_5",
};

export type { Features } from "@accent-quest/core/contract";
import type { Features } from "@accent-quest/core/contract";

export function features(): Features {
  return {
    voice: !!config.openaiKey(),
    scoring: !!(config.azureKey() && config.azureRegion()),
    coach: !!config.anthropicKey(),
  };
}
