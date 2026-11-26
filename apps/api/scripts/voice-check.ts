/*
 * Tutor voice checks (run by logic-check.ts): the ElevenLabs request, PCM forwarding and the
 * OpenAI backup, with a fake fetch (no network, no cost).
 */
import { ELEVENLABS_SLOW_SPEED, forwardPcm, speakElevenLabs, withBackup, type Speak } from "../src/server/tutor-voice";

type Ok = (cond: boolean, msg: string, extra?: unknown) => void;

const stream = (chunks: number[][]): AsyncIterable<Uint8Array> => ({
  async *[Symbol.asyncIterator]() {
    for (const c of chunks) yield Uint8Array.from(c);
  },
});

const join = (parts: Uint8Array[]) => parts.flatMap((p) => [...p]);

export async function voiceChecks(ok: Ok) {
  // PCM: chunks that split a 16-bit sample are re-joined, in order.
  {
    const out: Uint8Array[] = [];
    await forwardPcm(stream([[1, 2, 3], [4, 5, 6, 7, 8], [9, 10]]), (p) => out.push(p), new AbortController().signal);
    ok(out.every((p) => p.length % 2 === 0) && join(out).join() === "1,2,3,4,5,6,7,8,9,10", "tutor voice: odd-sized chunks are forwarded as whole 16-bit samples", out);
  }

  // ElevenLabs: one streamed request per sentence, raw PCM at the call's sample rate.
  const saved = { fetch: globalThis.fetch, key: process.env.ELEVENLABS_API_KEY, voice: process.env.ELEVENLABS_TUTOR_VOICE_ID, model: process.env.ELEVENLABS_TUTOR_MODEL };
  try {
    process.env.ELEVENLABS_API_KEY = "test-key";
    process.env.ELEVENLABS_TUTOR_VOICE_ID = "voice123";
    delete process.env.ELEVENLABS_TUTOR_MODEL;
    const calls: { url: string; init: RequestInit }[] = [];
    let reply = () => new Response(new Blob([Uint8Array.from([1, 2, 3, 4, 5])]).stream(), { status: 200 });
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => (calls.push({ url: String(url), init: init ?? {} }), reply())) as typeof fetch;

    const out: Uint8Array[] = [];
    await speakElevenLabs("Nice, tell me more.", (p) => out.push(p), new AbortController().signal, "normal", "Oh, a new app!");
    const { url, init } = calls[0];
    const body = JSON.parse(String(init.body));
    const headers = new Headers(init.headers);
    ok(
      url === "https://api.elevenlabs.io/v1/text-to-speech/voice123/stream?output_format=pcm_24000" && init.method === "POST" && headers.get("xi-api-key") === "test-key",
      "tutor voice: ElevenLabs streams the chosen voice as 24 kHz PCM, key in the header",
      { url, headers: [...headers.keys()] },
    );
    ok(
      body.text === "Nice, tell me more." && body.model_id === "eleven_flash_v2_5" && body.language_code === "en" && body.voice_settings.speed === 1 && body.previous_text === "Oh, a new app!",
      "tutor voice: Flash v2.5 by default, English, normal speed, carrying on from the sentence before",
      body,
    );
    ok(out.every((p) => p.length % 2 === 0) && join(out).join() === "1,2,3,4", "tutor voice: an odd trailing byte is never sent", out);

    process.env.ELEVENLABS_TUTOR_MODEL = "eleven_v4_turbo";
    await speakElevenLabs("Take your time.", () => {}, new AbortController().signal, "slow");
    const slow = JSON.parse(String(calls[1].init.body));
    ok(
      slow.voice_settings.speed === ELEVENLABS_SLOW_SPEED && slow.model_id === "eleven_v4_turbo" && !("language_code" in slow) && !("previous_text" in slow),
      "tutor voice: slow pace slows the voice; the model can be changed; a line's first sentence has no context",
      slow,
    );

    reply = () => new Response(JSON.stringify({ detail: { status: "invalid_api_key" } }), { status: 401 });
    const failed = await speakElevenLabs("Hi!", () => {}, new AbortController().signal).then(
      () => "",
      (e: Error) => e.message,
    );
    ok(failed.startsWith("ElevenLabs 401") && !failed.includes("test-key"), "tutor voice: an ElevenLabs error is reported with its status, never the key", failed);
  } finally {
    globalThis.fetch = saved.fetch;
    for (const [name, value] of [
      ["ELEVENLABS_API_KEY", saved.key],
      ["ELEVENLABS_TUTOR_VOICE_ID", saved.voice],
      ["ELEVENLABS_TUTOR_MODEL", saved.model],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }

  // Backup: OpenAI reads a sentence ElevenLabs couldn't, then for a minute.
  {
    let t = 0;
    const used: string[] = [];
    let mode: "fail" | "fail-midway" | "work" = "fail";
    const primary: Speak = async (text, onAudio) => {
      used.push(`primary:${text}`);
      if (mode === "fail-midway") onAudio(new Uint8Array(2));
      if (mode !== "work") throw new Error("quota");
      onAudio(new Uint8Array(4));
    };
    const backup: Speak = async (text, onAudio) => {
      used.push(`backup:${text}`);
      onAudio(new Uint8Array(6));
    };
    const warn = console.warn;
    console.warn = () => {};
    try {
      const speak = withBackup(primary, backup, "Test", 60_000, () => t);
      const sizes: number[] = [];
      const say = (text: string, signal = new AbortController().signal) => speak(text, (p) => sizes.push(p.length), signal);

      await say("a");
      ok(used.join() === "primary:a,backup:a" && sizes.join() === "6", "tutor voice: a sentence the main voice fails on is read by the backup", used);

      t = 30_000;
      mode = "work";
      await say("b");
      ok(used.at(-1) === "backup:b" && used.length === 3, "tutor voice: after a failure the backup is used for a minute (no failed request per sentence)", used);

      t = 61_000;
      await say("c");
      ok(used.at(-1) === "primary:c", "tutor voice: after the minute, the main voice is tried again", used);

      t = 200_000;
      mode = "fail-midway";
      const midway = await say("d").then(() => "", (e: Error) => e.message);
      ok(midway === "quota" && !used.includes("backup:d"), "tutor voice: a failure after audio was sent isn't read twice", used);

      t = 400_000;
      mode = "fail";
      const stop = new AbortController();
      stop.abort();
      await say("e", stop.signal);
      ok(!used.includes("backup:e"), "tutor voice: a stopped sentence isn't handed to the backup", used);
    } finally {
      console.warn = warn;
    }
  }
}
