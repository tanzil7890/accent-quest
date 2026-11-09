import type { Exercise } from "./types";

/*
 * Native-language packs: what's hard about American English *for speakers of your
 * language*, explained by comparing with sounds you already know, plus drills aimed at the
 * typical mix-ups. The first packs are Hindi/Urdu and Spanish.
 *
 * Packs never change how anyone is scored. They change the explanations, add drills, and
 * give the check-up a starting guess about which areas to probe hardest.
 */

export interface LanguagePack {
  id: string;
  /** "Hindi & Urdu speakers" */
  name: string;
  /** Native-language ids this pack applies to. */
  languages: string[];
  intro: string;
  /** Areas speakers of this language most often find hard, most common first. */
  likely: string[];
  /** Per sound area: why it's hard coming from this language, and what to do. */
  notes: Record<string, string>;
  /** Extra drills per area, aimed at this language's typical mix-ups. */
  drills: Record<string, Exercise[]>;
}

type Draft = Omit<Exercise, "id">;
const word = (w: string, contrast?: string): Draft => ({ kind: "word", word: w, contrast }) as Draft;
const phrase = (text: string, hint?: string): Draft => ({ kind: "phrase", text, hint }) as Draft;
const stress = (w: string, syllables: string[], stressed: number): Draft => ({ kind: "stress", word: w, syllables, stressed }) as Draft;
const tone = (text: string, pattern: "rise" | "fall"): Draft => ({ kind: "intonation", text, pattern }) as Draft;

function withIds(pack: string, drills: Record<string, Draft[]>): Record<string, Exercise[]> {
  return Object.fromEntries(
    Object.entries(drills).map(([area, list]) => [area, list.map((d, i) => ({ ...d, id: `pk-${pack}-${area}-${i}` }) as Exercise)]),
  );
}

const HINDI: LanguagePack = {
  id: "hi",
  name: "Hindi & Urdu speakers",
  languages: ["hi", "ur"],
  intro:
    "Tuned for Hindi and Urdu speakers: explanations compare English with sounds you already use, and extra drills target the usual mix-ups — V and W, TH, word stress and the American R.",
  likely: ["v-w-b", "th-sounds", "word-stress", "american-r"],
  notes: {
    "v-w-b":
      "Hindi and Urdu use one sound (व / و) that sits between English V and W, so “vest” and “west” can sound the same. English needs two: V with your top teeth on your lower lip, W with rounded lips and no teeth at all.",
    "th-sounds":
      "Hindi T and D (त, द) are already made with the tongue on the teeth — you're close! For English TH, push the tongue tip a little further out, between the teeth, and let the air flow instead of tapping.",
    "word-stress":
      "Hindi gives syllables fairly even weight. English hits one syllable hard and squashes the rest: de-VEL-op, not DE-VE-LOP; ho-TEL, not HO-tel.",
    "american-r":
      "The Hindi R (र) is a quick tap. The American R never taps: pull your tongue back, keep the tip floating, and say the R after vowels too — car, work, her.",
    "tense-lax":
      "Use what you know: “sheep” is like a long ई, “ship” is a short, relaxed इ. Keep them apart and the meaning stays clear.",
    "open-vowels":
      "English splits the अ / आ area into three vowels: “cat” (mouth wide, a little smile), “cut” (short, relaxed) and “cot” (open, like आ).",
    endings:
      "Finish every word: “asked” ends in S-K-T. Don't add a vowel at the end (“ask-ed”) or drop the last sound.",
    reductions:
      "Hindi rhythm gives every syllable time. In English, squeeze the small words — “to”, “a”, “of” become “tuh”, “uh”, “uv” — so the important words stand out.",
    intonation:
      "Yes/no questions go up at the end (“Are you coming? ↗”). Indian English often keeps them level — let your voice clearly rise.",
  },
  drills: withIds("hi", {
    "v-w-b": [
      word("viper", "wiper"),
      phrase("Will you wear the velvet vest tonight?"),
      phrase("We value our weekly video calls."),
      phrase("The view from the window was very wide."),
    ],
    "th-sounds": [
      phrase("Thank you for thinking of three things."),
      phrase("They gathered there on Thursday."),
      phrase("This is the thing that bothers them."),
    ],
    "word-stress": [
      stress("determine", ["de", "ter", "mine"], 1),
      stress("development", ["de", "vel", "op", "ment"], 1),
      stress("committee", ["com", "mit", "tee"], 1),
      stress("percentage", ["per", "cent", "age"], 1),
    ],
    "american-r": [phrase("Turn right after the third red door."), phrase("Our first meeting is on Thursday morning.")],
    endings: [phrase("She asked about the tasks we finished."), phrase("He watched the last two matches.")],
    reductions: [phrase("I want to ask a lot of questions.", "I WAN-na ASK a LOT-uh QUES-tions")],
    intonation: [tone("Are you working from home today?", "rise")],
  }),
};

const SPANISH: LanguagePack = {
  id: "es",
  name: "Spanish speakers",
  languages: ["es"],
  intro:
    "Tuned for Spanish speakers: explanations compare English with Spanish sounds, and extra drills target the usual mix-ups — short and long vowels, B and V, word endings and the R.",
  likely: ["tense-lax", "v-w-b", "open-vowels", "endings"],
  notes: {
    "tense-lax":
      "Spanish has one “i” sound, so “ship” and “sheep” merge. Make “sheep” longer and tighter, like a Spanish “i” held a little; make “ship” short and relaxed — almost an “e”.",
    "v-w-b":
      "In Spanish, B and V are the same sound. In English they're different: B pops with both lips, V buzzes with your top teeth on your lower lip. Try “very” vs. “berry”.",
    "open-vowels":
      "The Spanish “a” sits between three English vowels: “cat” (wide, like a smile), “cut” (a short “uh”) and “cot” (open “ah”).",
    endings:
      "Spanish words rarely end in -ts, -ks or -st, so they get dropped. Hold every last sound: “cats”, “asked”, “first”.",
    "th-sounds":
      "If you speak Spanish from Spain, your “z” in “zapato” is already the TH in “think”. Elsewhere, put your tongue between your teeth instead of saying S. The TH in “this” is like the soft “d” in “nada”.",
    "american-r":
      "Don't roll or tap the R. Pull your tongue back with the tip touching nothing — and always say it, even at the end of a word: car, her, door.",
    "word-stress":
      "Many words look like Spanish but are stressed differently: AN-i-mal (not a-ni-MAL), HOS-pi-tal (not hos-pi-TAL).",
    reductions:
      "Spanish gives each syllable the same time; English doesn't. Say important words long and strong, and small words very short.",
    intonation: "Questions without a question word go up at the end in American English, just like in Spanish — so you're halfway there.",
  },
  drills: withIds("es", {
    "tense-lax": [word("leap", "lip"), word("reach", "rich"), phrase("He will eat the sweet cheese at six.")],
    "v-w-b": [phrase("We drove a very big van to the beach."), phrase("The best view is very beautiful."), phrase("Bring the van back by seven.")],
    endings: [phrase("The kids asked for more books and toys."), phrase("She walked fast past the parks.")],
    "open-vowels": [phrase("The bus was stuck at the back of the lot.")],
    "th-sounds": [phrase("They think the theater is over there."), phrase("Thirty three thousand people were there.")],
    "american-r": [phrase("Their dream car is red and very rare.")],
    "word-stress": [
      stress("animal", ["an", "i", "mal"], 0),
      stress("hospital", ["hos", "pi", "tal"], 0),
      stress("capital", ["cap", "i", "tal"], 0),
      stress("director", ["di", "rec", "tor"], 1),
    ],
    reductions: [phrase("I have to go to the store for a bottle of water.", "I HAF-tə GO tə the STORE fər a BOT-tle uv WA-ter")],
    intonation: [tone("Do you want to come with us?", "rise")],
  }),
};

export const PACKS: LanguagePack[] = [HINDI, SPANISH];

export function packFor(nativeLanguage: string | null | undefined): LanguagePack | null {
  if (!nativeLanguage) return null;
  return PACKS.find((p) => p.languages.includes(nativeLanguage)) ?? null;
}

export const PACK_DRILLS_BY_ID: Record<string, { pack: LanguagePack; area: string; ex: Exercise }> = Object.fromEntries(
  PACKS.flatMap((pack) => Object.entries(pack.drills).flatMap(([area, list]) => list.map((ex) => [ex.id, { pack, area, ex }]))),
);
