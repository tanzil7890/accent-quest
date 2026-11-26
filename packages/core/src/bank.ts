import type {
  AnswerExercise,
  ChoiceExercise,
  DeliverExercise,
  ReframeExercise,
  Exercise,
  IntonationExercise,
  OddExercise,
  ListenExercise,
  PhraseExercise,
  StressExercise,
  TalkExercise,
  WordExercise,
} from "./types";

/*
 * Material for measuring progress, kept separate from lesson content: a check only means
 * something when the words are new, not ones the learner has drilled.
 *
 *  - passage: a short story that contains every tracked sound (read in the check-up)
 *  - probe:   minimal-pair words per area (check-up)
 *  - pulse:   fresh words and sentences per area for the end-of-lesson quick check
 *  - hear:    minimal pairs to listen to (full check-up hearing test)
 *  - weekly:  four equivalent short passages, one per week in rotation, so weekly scores
 *             compare like with like
 *  - shadow:  sentences to copy straight after the model (full check-up)
 *  - talk:    questions to answer freely (full check-up warm-up, weekly check-up)
 *  - format:  more ways to practise each area: graded tongue twisters, odd-one-out and
 *             spot-the-mistake listening (lessons and boosters only, never check-ups)
 *  - speaking: the Clear & Confident speaking check (questions, scripts, reframes)
 *  - drill:   Clear & Confident drills for the teaching methods (pause drills, slow-down
 *             scripts, reframes, short answers) — lessons and boosters only
 *
 * Ids start with "dx-" so they can never collide with lesson exercise ids.
 */

export type BankUse = "passage" | "probe" | "pulse" | "hear" | "weekly" | "shadow" | "talk" | "format" | "speaking" | "drill";

export interface BankItem {
  ex: Exercise;
  use: BankUse;
  /** The sound area this item was written for (null for the passage, which covers all). */
  target: string | null;
}

type Draft = {
  use: BankUse;
  target: string | null;
  ex:
    | Omit<WordExercise, "id">
    | Omit<PhraseExercise, "id">
    | Omit<StressExercise, "id">
    | Omit<IntonationExercise, "id">
    | Omit<ListenExercise, "id">
    | Omit<TalkExercise, "id">
    | Omit<OddExercise, "id">
    | Omit<ChoiceExercise, "id">
    | Omit<AnswerExercise, "id">
    | Omit<DeliverExercise, "id">
    | Omit<ReframeExercise, "id">;
};

const word = (w: string, contrast?: string) => ({ kind: "word", word: w, contrast }) as const;
const phrase = (text: string) => ({ kind: "phrase", text }) as const;
const stress = (w: string, syllables: string[], stressed: number) => ({ kind: "stress", word: w, syllables, stressed }) as const;
const tone = (text: string, pattern: "rise" | "fall") => ({ kind: "intonation", text, pattern }) as const;
const hear = (a: string, b: string) => ({ kind: "listen", pair: [a, b] as [string, string] }) as const;
const talk = (prompt: string) => ({ kind: "talk", prompt }) as const;
/** A tongue twister, graded 1 (easy) to 3 (hard). */
const twister = (text: string, grade: 1 | 2 | 3) =>
  ({ kind: "phrase", text, hint: ["Easy", "Medium", "Hard"][grade - 1] + " twister", tip: "Say it slowly and clearly first, then a bit faster." }) as const;
const odd = (words: string[], answer: number, explain: string) => ({ kind: "odd", words, answer, explain }) as const;
/**
 * Spot the mistake: hear `said` (one sound wrong), see the sentence that was meant, tap the
 * word that came out wrong.
 */
function spot(meant: string, said: string, options: string[], wrong: string, explain: string) {
  return {
    kind: "choice",
    question: `Someone meant to say: “${meant}” Which word came out wrong?`,
    options,
    answer: options.indexOf(wrong),
    explain,
    audioText: said,
  } as const;
}

const drafts: Draft[] = [];
const add = (use: BankUse, target: string | null, items: Draft["ex"][]) =>
  items.forEach((ex) => drafts.push({ use, target, ex }));

// Covers short/long vowels, open vowels, R, TH, word endings and V/W/B.
add("passage", null, [
  phrase("Last Thursday, Vivian walked with her brother along the river."),
  phrase("They watched big ships leave the busy port."),
  phrase("It was the best view of the summer, and we took good photos too."),
]);

add("probe", "tense-lax", [word("cheap", "chip"), word("fit", "feet"), word("foot"), word("school")]);
add("probe", "open-vowels", [word("cap", "cup"), word("fun", "fan"), word("rock", "rack"), word("pen", "pan")]);
add("probe", "american-r", [word("road", "load"), word("pray", "play"), word("work"), word("correct", "collect")]);
add("probe", "th-sounds", [word("thick", "sick"), word("those", "doze"), word("thought", "taught"), word("bath", "bat")]);
add("probe", "endings", [word("jumped", "jump"), word("called", "call"), word("books", "book"), word("friends", "friend")]);
add("probe", "v-w-b", [word("vet", "wet"), word("went", "vent"), word("verse", "worse"), word("curve", "curb")]);
add("probe", "word-stress", [
  stress("engineer", ["en", "gi", "neer"], 2),
  stress("develop", ["de", "vel", "op"], 1),
  stress("manager", ["man", "a", "ger"], 0),
]);
add("probe", "intonation", [
  tone("Have you been here before?", "rise"),
  tone("Where do you work?", "fall"),
  tone("Could you send me the file?", "rise"),
]);

add("pulse", "tense-lax", [
  word("green", "grin"),
  word("sleep", "slip"),
  phrase("This team will meet in the big room."),
  phrase("He fixed the leaking sink quickly."),
  phrase("Put the cookies in a blue box."),
  phrase("She should choose a good book soon."),
]);
add("pulse", "open-vowels", [
  word("bug", "bag"),
  word("pond"),
  phrase("My uncle has a black jacket."),
  phrase("The doctor got a lot of calls."),
  phrase("Send the plan to everyone on Monday."),
  phrase("Come back and have some lunch."),
]);
add("pulse", "american-r", [
  word("rain", "lane"),
  word("mirror"),
  phrase("We arrived early for the party."),
  phrase("Her car is parked near the store."),
  phrase("Try to remember the right number."),
  phrase("The library opens at four."),
]);
add("pulse", "th-sounds", [
  word("thumb", "sum"),
  word("weather"),
  phrase("Thanks for the birthday gift."),
  phrase("Is there anything else you need?"),
  phrase("My brother lives in the north."),
  phrase("Both of these are worth it."),
]);
add("pulse", "endings", [
  word("talked", "talk"),
  word("hands", "hand"),
  phrase("She finished her emails and logged off."),
  phrase("We stayed at two hotels last week."),
  phrase("He fixed the lights and the doors."),
  phrase("They helped us move the boxes."),
]);
add("pulse", "v-w-b", [
  word("voice"),
  word("wave"),
  phrase("Would you leave a review?"),
  phrase("I have twelve video calls."),
  phrase("We moved to a village by the river."),
  phrase("The weather was very windy."),
]);
add("pulse", "word-stress", [
  stress("successful", ["suc", "cess", "ful"], 1),
  stress("calendar", ["cal", "en", "dar"], 0),
  stress("Japanese", ["Ja", "pa", "nese"], 2),
  stress("technology", ["tech", "nol", "o", "gy"], 1),
  stress("mechanic", ["me", "chan", "ic"], 1),
  stress("Canadian", ["Ca", "na", "di", "an"], 1),
]);
add("pulse", "intonation", [
  tone("Are you free on Friday?", "rise"),
  tone("Why is the train late?", "fall"),
  tone("Did you get my message?", "rise"),
  tone("What are you working on?", "fall"),
  tone("Is the meeting still on?", "rise"),
  tone("When does the store close?", "fall"),
]);

// Hearing test: can they hear the difference? (Different words from the lessons' listening drills.)
add("hear", "tense-lax", [hear("beat", "bit"), hear("Luke", "look")]);
add("hear", "open-vowels", [hear("bat", "but"), hear("sad", "said")]);
add("hear", "american-r", [hear("red", "led"), hear("wrong", "long")]);
add("hear", "th-sounds", [hear("three", "free"), hear("tenth", "tent")]);
add("hear", "endings", [hear("helped", "help"), hear("cooks", "cook")]);
add("hear", "v-w-b", [hear("vary", "wary"), hear("vent", "bent")]);

// Weekly check-up: four passages of the same length and sound mix. Week n reads version n % 4.
add("weekly", "A", [
  phrase("On Wednesday, my brother Victor worked late at the bank."),
  phrase("Then we both took a quick walk by the river and drank warm tea with three friends."),
]);
add("weekly", "B", [
  phrase("Every Thursday, Will drives his van over the bridge to visit his mother."),
  phrase("They usually cook a big dinner, watch the news, and talk about the weather."),
]);
add("weekly", "C", [
  phrase("Last weekend, Rachel and her father went to a village near the beach."),
  phrase("They rented two bikes, rode through the woods, and stopped for hot soup at a small cafe."),
]);
add("weekly", "D", [
  phrase("This morning, Ben missed the early bus, so he walked to work in the rain."),
  phrase("His coworkers laughed when he arrived with very wet shoes and a broken umbrella."),
]);

// Repeat after me: how much better they do when copying a model.
add("shadow", null, [
  phrase("Could you send me the details by Friday afternoon?"),
  phrase("I think we should wrap this up and talk again next week."),
]);

// Free talk. The full check-up's AI interviewer may ask its own follow-ups instead.
add("talk", "full", [
  talk("Tell me a little about yourself, and why you want to sound more American."),
  talk("What does a normal day look like for you?"),
  talk("Tell me about a time English was hard for you. What happened?"),
]);
add("talk", "weekly", [
  talk("What did you do last weekend?"),
  talk("Tell me about your job or your studies."),
  talk("Describe your favorite place in your city."),
  talk("What are you planning to do next month?"),
  talk("Tell me about a movie or show you enjoyed recently."),
  talk("What does a normal weekday look like for you?"),
  talk("Describe a meal you love and how it's made."),
  talk("Tell me about a trip you'd like to take one day."),
]);

// More formats, per area (practice only).
add("format", "tense-lax", [
  twister("Green beans and big fish.", 1),
  twister("Sixteen sheep sleep on the ship.", 2),
  twister("Will these little kids eat the cheese they keep?", 3),
  odd(["seat", "sit", "feet"], 1, "“Seat” and “feet” have the long EE; “sit” has the short I."),
  odd(["pool", "fool", "pull"], 2, "“Pool” and “fool” have the long OO; “pull” has the short one."),
  spot("Did you leave the keys here?", "Did you live the keys here?", ["leave", "keys", "here"], "leave", "You heard “live”: the long EE came out short."),
  spot("The ship left at noon.", "The sheep left at noon.", ["ship", "left", "noon"], "ship", "You heard “sheep”: the short I came out long."),
]);
add("format", "open-vowels", [
  twister("A black cat sat on a hat.", 1),
  twister("Dad had a bad bag.", 2),
  twister("Dad's luck cut the lock, but not the clock.", 3),
  odd(["cat", "hat", "cut"], 2, "“Cat” and “hat” have the wide short A; “cut” has the short U."),
  odd(["hot", "cot", "hut"], 2, "“Hot” and “cot” have the open AH; “hut” has the short U."),
  spot("I need a cup of coffee.", "I need a cap of coffee.", ["need", "cup", "coffee"], "cup", "You heard “cap”: the short U came out as a wide A."),
  spot("He sat on the bed.", "He sat on the bad.", ["sat", "bed"], "bed", "You heard “bad”: the short E came out as a wide A."),
]);
add("format", "american-r", [
  twister("Red leather, yellow leather.", 1),
  twister("Three free throws for the third round.", 2),
  twister("A really rare rainbow appeared after the storm.", 3),
  odd(["right", "light", "rock"], 1, "“Right” and “rock” start with R; “light” starts with L."),
  odd(["fry", "fly", "free"], 1, "“Fry” and “free” have an R; “fly” has an L."),
  spot("The grass is wet.", "The glass is wet.", ["grass", "wet"], "grass", "You heard “glass”: the R came out as L."),
  spot("The road was long.", "The load was long.", ["road", "long"], "road", "You heard “load”: the R came out as L."),
]);
add("format", "th-sounds", [
  twister("Thank the other three.", 1),
  twister("Thirty three thirsty thinkers.", 2),
  twister("These things are worth more than those things.", 3),
  odd(["think", "thin", "sink"], 2, "“Think” and “thin” start with TH; “sink” starts with S."),
  odd(["they", "day", "then"], 1, "“They” and “then” start with the buzzing TH; “day” starts with D."),
  spot("I think this is a good idea.", "I sink this is a good idea.", ["think", "good", "idea"], "think", "You heard “sink”: the TH came out as S."),
  spot("I like the thin one.", "I like the tin one.", ["like", "thin", "one"], "thin", "You heard “tin”: the TH came out as T."),
]);
add("format", "endings", [
  twister("Cats, hats and bats.", 1),
  twister("She asked, he laughed, they jumped.", 2),
  twister("The tests, the texts and the desks.", 3),
  odd(["walked", "jumped", "played"], 2, "“Walked” and “jumped” end in a T sound; “played” ends in a D sound."),
  odd(["cats", "dogs", "hats"], 1, "“Cats” and “hats” end in an S sound; “dogs” ends in a Z sound."),
  spot("She walked to work.", "She walk to work.", ["She", "walked", "work"], "walked", "You heard “walk”: the -ED ending was dropped."),
  spot("I need two bags.", "I need two bag.", ["need", "two", "bags"], "bags", "You heard “bag”: the -S ending was dropped."),
]);
add("format", "v-w-b", [
  twister("Very wet, very warm.", 1),
  twister("Big vans and white vests.", 2),
  twister("We will visit the village very soon.", 3),
  odd(["vest", "west", "very"], 1, "“Vest” and “very” start with V; “west” starts with W."),
  odd(["berry", "bat", "vat"], 2, "“Berry” and “bat” start with B; “vat” starts with V."),
  spot("We have a very nice view.", "We have a berry nice view.", ["have", "very", "view"], "very", "You heard “berry”: the V came out as B."),
  spot("The west gate is open.", "The vest gate is open.", ["west", "gate", "open"], "west", "You heard “vest”: the W came out as V."),
]);

// Clear & Confident speaking check: questions (point first, concise, words, fillers, voice),
// short scripts (pace, endings, variety) and reframes (confident words). Never in lessons.
const ask = (prompt: string, seconds: number) => ({ kind: "answer", prompt, seconds }) as const;
const script = (text: string) => ({ kind: "deliver", text }) as const;
const strong = (weak: string, model: string) => ({ kind: "reframe", weak, model }) as const;
add("speaking", null, [
  ask("Tell me what you do and why it matters.", 40),
  ask("Your project is two weeks late. Tell your manager.", 30),
  ask("Why should someone choose your team or company?", 40),
  ask("What's one change your company should make, and why?", 40),
  ask("Describe a recent win at work.", 30),
  ask("A colleague disagrees with your plan in a meeting. Respond.", 30),
  script("We hit our goal this quarter. Sales grew twenty percent. Next, we expand to two new cities."),
  script("Thank you for your time today. I'll be brief. We need a decision on the budget by Friday."),
  script("The problem is clear. Our customers wait too long. We're going to fix that this month."),
  strong("I think maybe we could kind of try a different approach?", "Let's try a different approach."),
  strong("Sorry, I just wanted to quickly ask if the report might be ready soon?", "When will the report be ready?"),
  strong("I guess the numbers are sort of better than last month, hopefully.", "The numbers are better than last month."),
]);

// Clear & Confident drills, one set per area, used when an area stops improving and the
// teaching method changes (see CONFIDENT_METHODS). " / " marks a silent pause.
const say = (text: string, aim: string) => ({ kind: "deliver", text, aim }) as const;
const ans = (prompt: string, seconds: number, aim: string, model?: string) => ({ kind: "answer", prompt, seconds, aim, model }) as const;
const PAUSE_AIM = "Pause silently at each ⏸ — close your mouth, no “um”.";
add("drill", "cc-fillers", [
  say("Our goal is simple / grow revenue / keep our customers / and build a great team.", PAUSE_AIM),
  say("Here's what happened / we launched on Monday / sales doubled / and support kept up.", PAUSE_AIM),
  say("I have one request / please send the numbers / by Friday at noon.", PAUSE_AIM),
  say("The answer is yes / but only if / we can hire two people first.", PAUSE_AIM),
  say("Let me explain three things / the problem / the fix / and what it costs.", PAUSE_AIM),
  say("We tried three ideas / two failed / one worked / and we're doubling down on it.", PAUSE_AIM),
  say("Fillers come from rushing. So I'm going to slow down. And let the silence do the work.", "Slow down: about 140 words a minute."),
  say("When I don't know the next word, I stop. I breathe. Then I keep going.", "Slow and calm. Silence instead of “um”."),
  say("Thank you for the question. Let me think for a second. Here's my answer.", "Take the pause you announce — silently."),
]);
add("drill", "cc-pace", [
  say("Thank you for joining. Today I'll cover three things. Where we are, what's next, and what I need from you.", "Slow down: about 140 words a minute."),
  say("Our customers told us one thing. They want it faster. So this quarter, speed is our only goal.", "Slow down: about 140 words a minute."),
  say("Last month we signed four new clients. This month we want six. Here's how we get there.", "Steady pace. Pause before each number."),
  say("Before we decide, let me give you the facts. Then I'll share my recommendation.", "Slow down: about 140 words a minute."),
  say("We are not changing the plan. We are changing the order. Security comes first.", "Slow and firm. Pause between sentences."),
  say("Revenue grew / costs stayed flat / and we hired five people.", "Pause silently at each ⏸."),
  say("First / we listen to customers / then we build / then we measure.", "Pause silently at each ⏸."),
  say("This quarter / we focus on one thing / speed.", "Pause silently at each ⏸ — the last one is the longest."),
]);
add("drill", "cc-endings", [
  say("We hit our target. / We're ahead of plan. / And we're hiring.", "Land every sentence low, then pause."),
  say("The decision is made. / We start on Monday. / I'll lead it.", "Land every sentence low, then pause."),
  say("This is our best quarter. / Thank you all.", "Let both sentences fall at the end."),
  say("The price is fixed. / It includes support. / There are no extra fees.", "Land every sentence low, then pause."),
]);
add("drill", "cc-variety", [
  say("We didn't lose one client. We lost three.", "Stress “one” and “three”."),
  say("This is the most important number in the whole report.", "Lift “most important”."),
  say("I'm not asking for more time. I'm asking for more people.", "Stress “time” and “people”."),
]);
add("drill", "cc-hedges", [
  strong("I just think it might be a good idea to maybe review the budget?", "Let's review the budget this week."),
  strong("Sorry to bother you, but could you possibly look at this when you get a chance?", "Please look at this by Thursday."),
  strong("I'm not an expert, but I feel like the design is kind of confusing.", "The design is confusing. Here's where."),
  strong("We could sort of try to launch next month, hopefully.", "We'll launch next month."),
  strong("I guess I'd probably prefer the second option, if that makes sense.", "I prefer the second option."),
  strong("Maybe we should possibly think about hiring someone soon?", "We should hire someone this month."),
]);
add("drill", "cc-point", [
  ans("Should we keep the weekly team meeting?", 25, "Answer first", "Yes, but shorter. Twenty-five minutes with an agenda keeps everyone aligned without wasting the morning."),
  ans("Is the project on budget?", 20, "Answer first", "No, we're about ten percent over. Testing took longer than planned, and we'll recover most of it next month."),
  ans("Can you lead the new client account?", 20, "Answer first", "Yes. I know their industry, and I can start next week once I hand over my current project."),
  ans("What's the biggest risk this quarter?", 25, "Answer first", "Hiring. If we can't fill two engineering roles by March, the launch slips."),
]);
add("drill", "cc-concise", [
  ans("In two sentences: why should someone join your team?", 20, "Two sentences, then stop"),
  ans("What did you do yesterday at work? Fifteen seconds.", 15, "Fifteen seconds"),
  ans("Explain what your company sells to a new hire, in fifteen seconds.", 15, "Fifteen seconds"),
  ans("Give a one-sentence update on your week.", 15, "One sentence"),
]);

// Role-play turns: the line shown comes from the scenario or the AI character.
add("talk", "roleplay", Array.from({ length: 5 }, () => talk("Your turn: answer in your own words.")));
// A tutor call: each part of the conversation is saved as this item (see tutor.ts).
add("talk", "call", [talk("A live call with your tutor.")]);

const counters: Record<string, number> = {};
export const BANK: BankItem[] = drafts.map(({ use, target, ex }) => {
  const key = `${use}-${target ?? "all"}`;
  const i = (counters[key] = (counters[key] ?? -1) + 1);
  return { use, target, ex: { ...ex, id: `dx-${key}-${i}` } as Exercise };
});

export const BANK_BY_ID: Record<string, BankItem> = Object.fromEntries(BANK.map((b) => [b.ex.id, b]));

export const bankItems = (use: BankUse, target?: string | null) =>
  BANK.filter((b) => b.use === use && (target === undefined || b.target === target));

/** Which bank items measure a sound area (weekly passages and talk say nothing per area). */
export const bankTarget = (b: BankItem): string | null =>
  b.use === "weekly" || b.use === "talk" || b.use === "shadow" || b.use === "speaking" ? null : b.target;

/* ---------------- about the learner ---------------- */

const SOUTH_ASIAN = ["v-w-b", "th-sounds", "word-stress", "tense-lax"];

/**
 * Native languages with the sound areas their speakers most often find hard. This is
 * only a starting guess (it decides which areas the check-up probes harder); the
 * learner's measured scores always decide the plan.
 */
export const NATIVE_LANGUAGES: { id: string; name: string; likely: string[] }[] = [
  // Hindi/Urdu and Spanish also have language packs (packs.ts) with the same priorities.
  { id: "hi", name: "Hindi", likely: ["v-w-b", "th-sounds", "word-stress", "american-r"] },
  { id: "ur", name: "Urdu", likely: ["v-w-b", "th-sounds", "word-stress", "american-r"] },
  { id: "bn", name: "Bengali", likely: ["v-w-b", "th-sounds", "word-stress", "open-vowels"] },
  { id: "pa", name: "Punjabi", likely: SOUTH_ASIAN },
  { id: "mr", name: "Marathi", likely: SOUTH_ASIAN },
  { id: "gu", name: "Gujarati", likely: SOUTH_ASIAN },
  { id: "ta", name: "Tamil", likely: SOUTH_ASIAN },
  { id: "te", name: "Telugu", likely: SOUTH_ASIAN },
  { id: "kn", name: "Kannada", likely: SOUTH_ASIAN },
  { id: "ml", name: "Malayalam", likely: SOUTH_ASIAN },
  { id: "ne", name: "Nepali", likely: SOUTH_ASIAN },
  { id: "es", name: "Spanish", likely: ["tense-lax", "v-w-b", "open-vowels", "endings"] },
  { id: "pt", name: "Portuguese", likely: ["tense-lax", "open-vowels", "th-sounds", "endings"] },
  { id: "zh", name: "Mandarin Chinese", likely: ["endings", "american-r", "th-sounds", "tense-lax"] },
  { id: "yue", name: "Cantonese", likely: ["endings", "american-r", "th-sounds", "v-w-b"] },
  { id: "ja", name: "Japanese", likely: ["american-r", "th-sounds", "v-w-b", "tense-lax"] },
  { id: "ko", name: "Korean", likely: ["american-r", "th-sounds", "v-w-b", "tense-lax"] },
  { id: "vi", name: "Vietnamese", likely: ["endings", "th-sounds", "tense-lax", "word-stress"] },
  { id: "th", name: "Thai", likely: ["endings", "american-r", "th-sounds", "v-w-b"] },
  { id: "id", name: "Indonesian / Malay", likely: ["th-sounds", "v-w-b", "tense-lax", "endings"] },
  { id: "tl", name: "Tagalog / Filipino", likely: ["v-w-b", "th-sounds", "tense-lax", "open-vowels"] },
  { id: "ar", name: "Arabic", likely: ["tense-lax", "open-vowels", "v-w-b", "word-stress"] },
  { id: "fa", name: "Persian (Farsi)", likely: ["v-w-b", "th-sounds", "tense-lax", "open-vowels"] },
  { id: "tr", name: "Turkish", likely: ["v-w-b", "th-sounds", "tense-lax", "open-vowels"] },
  { id: "ru", name: "Russian", likely: ["tense-lax", "th-sounds", "v-w-b", "open-vowels"] },
  { id: "uk", name: "Ukrainian", likely: ["tense-lax", "th-sounds", "v-w-b", "open-vowels"] },
  { id: "pl", name: "Polish", likely: ["tense-lax", "th-sounds", "v-w-b", "open-vowels"] },
  { id: "de", name: "German", likely: ["v-w-b", "th-sounds", "endings", "open-vowels"] },
  { id: "fr", name: "French", likely: ["th-sounds", "american-r", "word-stress", "tense-lax"] },
  { id: "it", name: "Italian", likely: ["tense-lax", "th-sounds", "open-vowels", "endings"] },
  { id: "sw", name: "Swahili", likely: ["tense-lax", "american-r", "th-sounds", "open-vowels"] },
  { id: "other", name: "Another language", likely: [] },
];

export const NATIVE_LANGUAGE_BY_ID = Object.fromEntries(NATIVE_LANGUAGES.map((l) => [l.id, l]));

export const likelyTargets = (nativeLanguage: string | null | undefined): string[] =>
  (nativeLanguage && NATIVE_LANGUAGE_BY_ID[nativeLanguage]?.likely) || [];


export const ENGLISH_GOALS = [
  { id: "work", label: "Meetings & calls at work" },
  { id: "interviews", label: "Job interviews" },
  { id: "presentations", label: "Presentations & public speaking" },
  { id: "study", label: "University & studies" },
  { id: "social", label: "Everyday life & making friends" },
  { id: "travel", label: "Travel" },
] as const;

/** Goals where being easy to follow (stress and melody) matters most. */
export const SPEAKING_GOALS: ReadonlySet<string> = new Set(["work", "interviews", "presentations"]);

export const FIELDS = [
  { id: "tech", label: "Software & tech" },
  { id: "health", label: "Healthcare" },
  { id: "business", label: "Business & finance" },
  { id: "sales", label: "Sales & customer service" },
  { id: "engineering", label: "Engineering & science" },
  { id: "education", label: "Teaching & education" },
  { id: "hospitality", label: "Hospitality & retail" },
  { id: "student", label: "Student" },
  { id: "other", label: "Something else" },
] as const;
