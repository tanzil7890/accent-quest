/*
 * Plain-language guide to the General American sounds Azure reports (its en-US IPA set).
 * Learners don't read IPA, so every sound gets a simple name, a familiar example word and
 * a concrete mouth instruction. Common mix-ups get their own targeted fix.
 */

export interface SoundInfo {
  /** Short name used in sentences: "EE", "short I", "TH". */
  name: string;
  /** A familiar word containing the sound. */
  example: string;
  /** How to make the sound. */
  how: string;
  vowel: boolean;
}

const v = (name: string, example: string, how: string): SoundInfo => ({ name, example, how, vowel: true });
const c = (name: string, example: string, how: string): SoundInfo => ({ name, example, how, vowel: false });

const R_TIP = "Say the vowel, then pull your tongue back and curl the tip up for the American R. Don't drop the R.";

export const SOUNDS: Record<string, SoundInfo> = {
  // Vowels
  i: v("long EE", "see", "Smile slightly, keep your tongue high and tight, and hold the sound a little longer."),
  ɪ: v("short I", "sit", "Relax your face and keep it short. Don't smile or stretch it."),
  eɪ: v("long A", "day", "Start at the E in “bed” and glide up toward EE: eh-ee."),
  ɛ: v("short E", "bed", "Open your mouth a little with your tongue in the middle. Short and relaxed."),
  æ: v("short A", "cat", "Drop your jaw and spread your lips, like a smile with your mouth open."),
  ɑ: v("open AH", "hot", "Drop your jaw wide, like at the doctor: “ahh”. Keep your lips relaxed, not rounded."),
  ɔ: v("AW", "law", "Open your mouth and round your lips slightly: “aw”."),
  ʊ: v("short OO", "book", "Round your lips just a little and keep it short and relaxed."),
  oʊ: v("long O", "go", "Start with round lips on “oh”, then close them a bit more as you finish: oh-oo."),
  u: v("long OO", "food", "Round your lips tightly, like blowing out a candle, and hold the sound longer."),
  ʌ: v("short U", "cup", "Relax everything and say a short “uh”. Your jaw barely moves."),
  aɪ: v("long I", "my", "Start wide open on “ah” and glide to “ee”."),
  aʊ: v("OW", "now", "Start open on “ah” and glide to “oo”, rounding your lips."),
  ɔɪ: v("OY", "boy", "Start on “aw” with round lips and glide to “ee”."),
  ju: v("YOO", "use", "Start with a Y, then a long OO: “yoo”."),
  ə: v("soft UH", "about", "A very short, relaxed “uh”. Don't stress it."),
  // R-colored vowels
  ɪɹ: v("EER", "near", R_TIP),
  ɛɹ: v("AIR", "hair", R_TIP),
  ʊɹ: v("OOR", "tour", R_TIP),
  aɪɹ: v("IRE", "fire", R_TIP),
  aʊɹ: v("OUR", "hour", R_TIP),
  ɔɹ: v("OR", "door", R_TIP),
  ɑɹ: v("AR", "car", R_TIP),
  ɝ: v("ER", "her", "Pull your tongue back, curl the tip up and round your lips a little: one long “er”."),
  ɚ: v("soft ER", "water", "A short, relaxed “er”. Keep the R: curl your tongue back."),
  // Consonants
  w: c("W", "we", "Round your lips like a kiss, then open them. Your teeth never touch your lip."),
  j: c("Y", "yes", "Raise your tongue toward the roof of your mouth, like the start of “yes”."),
  p: c("P", "pen", "Press both lips together and release them with a small puff of air."),
  b: c("B", "big", "Press your lips together and release them with your voice on."),
  t: c("T", "top", "Tap your tongue tip on the ridge behind your top teeth and release it clearly."),
  d: c("D", "dog", "Tongue tip on the ridge behind your top teeth, release with your voice on."),
  k: c("K", "key", "Raise the back of your tongue to the roof of your mouth and release with a puff of air."),
  g: c("G", "go", "Back of your tongue up against the roof of your mouth, release with your voice on."),
  m: c("M", "man", "Close your lips and hum through your nose."),
  n: c("N", "no", "Tongue tip on the ridge behind your top teeth, hum through your nose."),
  ŋ: c("NG", "sing", "Raise the back of your tongue and hum through your nose. Don't add a hard G."),
  f: c("F", "fun", "Rest your top teeth on your bottom lip and blow air."),
  v: c("V", "very", "Top teeth on your bottom lip, with your voice on. Feel the buzz on your lip."),
  θ: c("TH", "think", "Put your tongue tip lightly between your teeth and blow air. No voice."),
  ð: c("buzzing TH", "this", "Tongue tip between your teeth, then turn your voice on. Feel it buzz."),
  s: c("S", "see", "Teeth close together, tongue behind them, and hiss like a snake."),
  z: c("Z", "zoo", "Like S, but with your voice on: buzz like a bee."),
  ʃ: c("SH", "she", "Round your lips a little and push air out: “shh”."),
  ʒ: c("ZH", "measure", "Like SH, but with your voice on, as in “measure”."),
  h: c("H", "hat", "Just breathe out gently before the vowel."),
  tʃ: c("CH", "chair", "Start with a T and release it into SH: “ch”."),
  dʒ: c("J", "job", "Start with a D and release it into ZH: “j”."),
  l: c("L", "like", "Touch your tongue tip to the ridge behind your top teeth and let air flow around the sides."),
  ɹ: c("R", "red", "Pull your tongue back and curl the tip up. It shouldn't touch anything. Round your lips slightly."),
};

// Same sounds written with alternative IPA characters.
SOUNDS["ɡ"] = SOUNDS.g;
SOUNDS.r = SOUNDS.ɹ;

/** Targeted fixes for the mix-ups learners make most, keyed "expected>heard". */
const PAIR_FIX: Record<string, string> = {
  "i>ɪ": "Your EE was too short and relaxed. Smile slightly and stretch the sound longer.",
  "ɪ>i": "Your short I was too long and tense. Relax your face and keep it quick.",
  "u>ʊ": "Your OO was too short. Round your lips tightly and hold the sound longer.",
  "ʊ>u": "Your OO was too long and tight. Relax your lips and keep it short.",
  "æ>ɛ": "Open your jaw more and spread your lips for the short A in “cat”.",
  "ɛ>æ": "Don't open so wide. For the short E in “bed”, your jaw only drops a little.",
  "æ>ʌ": "Spread your lips and open your jaw more, like “cat”, not “cut”.",
  "ʌ>æ": "Relax your lips. The short U in “cup” is a lazy “uh”, not a wide “a”.",
  "ʌ>ɑ": "Don't open so wide. The short U in “cup” is short and relaxed.",
  "ɑ>ʌ": "Drop your jaw much more and hold it: “hot” has a wide-open “ahh”.",
  "ʌ>oʊ": "Don't round your lips. The short U in “cup” is a relaxed “uh”, not “oh”.",
  "ʌ>ɔ": "Don't round your lips. Keep it a short, relaxed “uh”.",
  "ɑ>oʊ": "Don't round your lips. Americans say “hot” with an open “ahh”, not “oh”.",
  "ɑ>ɔ": "Unround your lips. In American English “hot” is a wide “ahh”.",
  "oʊ>ɔ": "Finish the sound by closing your lips a bit more: “oh-oo”.",
  "oʊ>ɑ": "Round your lips. “Go” is “oh-oo”, not “ah”.",
  "eɪ>ɛ": "Glide at the end: “eh-ee”, like “late”, not “let”.",
  "θ>s": "Your TH became an S. Put your tongue between your teeth, like “think”, not “sink”.",
  "θ>t": "Your TH became a T. Don't stop the air. Tongue between your teeth and blow.",
  "θ>f": "Your TH became an F. Use your tongue, not your lip: tongue between your teeth.",
  "ð>d": "Your TH became a D. Tongue between your teeth and let it buzz, like “they”, not “day”.",
  "ð>z": "Your TH became a Z. Bring your tongue forward, between your teeth.",
  "ɹ>l": "Your R sounded like an L. Pull your tongue back so the tip touches nothing.",
  "l>ɹ": "Your L sounded like an R. Touch your tongue tip to the ridge behind your top teeth.",
  "v>w": "Your V sounded like a W. Put your top teeth on your bottom lip, like “vest”, not “west”.",
  "w>v": "Your W sounded like a V. Round your lips and keep your teeth off your lip.",
  "v>b": "Your V sounded like a B. Don't close your lips. Top teeth on your bottom lip.",
  "b>v": "Your B sounded like a V. Press both lips together, then pop them open.",
  "v>f": "Your V lost its buzz. Turn your voice on while your teeth touch your lip.",
  "z>s": "Your Z lost its buzz. Turn your voice on: “zzz” like a bee.",
  "s>ʃ": "Your S sounded like SH. Spread your lips a little and hiss.",
  "ʃ>s": "Your SH sounded like an S. Round your lips a little more: “shh”.",
  "ŋ>n": "Use the back of your tongue for NG, like “sing”, not “sin”.",
  "n>ŋ": "Use your tongue tip for N, on the ridge behind your top teeth.",
  "d>t": "Your D lost its voice. Keep your voice on as you release it.",
  "t>d": "Your T was too soft here. Release it with a small puff of air.",
  "ɝ>ʌ": "Don't drop the R. Curl your tongue back through the whole “er”.",
  "ɚ>ə": "Don't drop the R. Curl your tongue back a little at the end.",
};

export function soundInfo(ipa: string): SoundInfo | undefined {
  return SOUNDS[ipa];
}

/** "long EE" — falls back to the raw symbol for anything unexpected. */
export const soundName = (ipa: string) => SOUNDS[ipa]?.name ?? `/${ipa}/`;

/** The best single instruction for fixing `expected` when it came out as `heard`. */
export function fixFor(expected: string, heard?: string): string | undefined {
  return (heard && PAIR_FIX[`${expected}>${heard}`]) ?? SOUNDS[expected]?.how;
}
