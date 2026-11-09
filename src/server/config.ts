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
};

export interface Features {
  /** Natural OpenAI voice for model audio. Falls back to the browser's voice. */
  voice: boolean;
  /** Azure pronunciation assessment. Falls back to browser speech recognition. */
  scoring: boolean;
  /** Claude coaching notes after each session. */
  coach: boolean;
}

export function features(): Features {
  return {
    voice: !!config.openaiKey(),
    scoring: !!(config.azureKey() && config.azureRegion()),
    coach: !!config.anthropicKey(),
  };
}
