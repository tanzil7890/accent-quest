import type {
  AnswerExercise,
  ChoiceExercise,
  DeliverExercise,
  IntonationExercise,
  Level,
  Phase,
  ReframeExercise,
  TeachingMethod,
  Track,
} from "./types";
import type { Target } from "./targets";
import { AREA } from "./speaking";

/*
 * The Clear & Confident track: speaking clearly, concisely and with authority — like a
 * founder pitching investors or a manager running a meeting. Separate from the accent
 * course, with its own levels and progress. Ten levels in three phases; the first seven
 * each teach one measured area, the last three put everything together in real situations.
 */

export const TRACKS: { id: Track; name: string; tagline: string; emoji: string }[] = [
  { id: "accent", name: "Accent", tagline: "Sound natural in American English", emoji: "🇺🇸" },
  { id: "confident", name: "Clear & Confident", tagline: "Speak clearly, concisely and with authority", emoji: "🎯" },
];

export const TRACK_NAME: Record<Track, string> = { accent: "Accent", confident: "Clear & Confident" };

/** Which situations come first in role-play and examples. */
export const ROLES = [
  { id: "founder", label: "Founder or business owner" },
  { id: "manager", label: "Manager or team lead" },
  { id: "client", label: "Sales or client-facing" },
  { id: "professional", label: "Professional on a team" },
  { id: "jobseeker", label: "Looking for a job" },
  { id: "student", label: "Student" },
  { id: "other", label: "Something else" },
] as const;

/* ---------------- measured areas ---------------- */

export const CONFIDENT_AREAS: Target[] = [
  {
    id: AREA.point,
    name: "Point first",
    example: "“We should launch in March. Here's why…”",
    tip: "Make your first sentence the answer, decision or ask. Reasons come after.",
    weight: 1,
    measure: { speaking: true },
  },
  {
    id: AREA.concise,
    name: "Concise",
    example: "One point, one reason, one example",
    tip: "Say it once, then stop. Silence after a clear answer is strong.",
    weight: 0.9,
    measure: { speaking: true },
  },
  {
    id: AREA.hedges,
    name: "Confident words",
    example: "“I think maybe we could…” → “We should…”",
    tip: "Drop “I think”, “maybe”, “just” and “sorry”. Say what you know as a fact.",
    weight: 1,
    measure: { speaking: true },
  },
  {
    id: AREA.fillers,
    name: "Filler words",
    example: "um · uh · like · you know",
    tip: "When an “um” is coming, close your mouth and pause. Silence sounds thoughtful.",
    weight: 0.9,
    measure: { speaking: true },
  },
  {
    id: AREA.pace,
    name: "Pace & pauses",
    example: "130–165 words a minute",
    tip: "Slow down a little and pause after every important point.",
    weight: 0.8,
    measure: { speaking: true },
  },
  {
    id: AREA.endings,
    name: "Strong endings",
    example: "“We hit our target. ↘”",
    tip: "Let your voice go down at the end of statements. A rise sounds like asking permission.",
    weight: 0.85,
    measure: { speaking: true },
  },
  {
    id: AREA.variety,
    name: "Vocal variety",
    example: "“Not ten percent — FORTY.”",
    tip: "Lift the one word that matters most in each sentence; keep the rest calm.",
    weight: 0.7,
    measure: { speaking: true },
  },
];

export const CONFIDENT_AREA_IDS: ReadonlySet<string> = new Set(CONFIDENT_AREAS.map((a) => a.id));

/* ---------------- teaching methods ---------------- */

/**
 * The order we try methods in when an area stops improving (the first is where everyone
 * starts). Each is built for speaking, not sounds:
 *   template       a frame on screen — "Answer → Reason → Example" — until it's automatic
 *   short-form     the same questions with a 15-second limit
 *   pause-drill    scripts marked with / : pause silently at each mark instead of "um"
 *   slow-down      scripts read at about 140 words a minute
 *   copy-model     hear a strong version first, then say it the same way
 *   reframe-drill  quick weak-to-strong sentence drills
 *   new-angle      a fresh explanation, written for this learner
 */
export const CONFIDENT_METHODS: Record<string, TeachingMethod[]> = {
  [AREA.point]: ["standard", "template", "short-form", "new-angle"],
  [AREA.concise]: ["standard", "short-form", "template", "new-angle"],
  [AREA.hedges]: ["standard", "reframe-drill", "copy-model", "new-angle"],
  [AREA.fillers]: ["standard", "pause-drill", "slow-down", "new-angle"],
  [AREA.pace]: ["standard", "slow-down", "pause-drill", "new-angle"],
  [AREA.endings]: ["standard", "copy-model", "pause-drill", "new-angle"],
  [AREA.variety]: ["standard", "copy-model", "new-angle"],
};

/** Answer templates shown on screen with the "template" method. */
export const FRAMES: Record<string, string[]> = {
  [AREA.point]: ["Answer", "Reason", "Example"],
  [AREA.concise]: ["One point", "One reason", "Stop"],
};

/** Time limit for the "short-form" method. */
export const SHORT_FORM_SECONDS = 15;

/** A second and third way to explain each area (the "new-angle" method's starting tips). */
export const CONFIDENT_ALT_TIPS: Record<string, string[]> = {
  [AREA.point]: [
    "Before you speak, finish this sentence in your head: “My answer is…”. Then say exactly that first.",
    "Imagine they'll stop listening after your first sentence. What must they hear? Say that.",
  ],
  [AREA.concise]: [
    "Count your sentences on your fingers. Three fingers, then stop — even if there's silence.",
    "Say it, then cut it in half out loud. The shorter version is almost always the stronger one.",
  ],
  [AREA.hedges]: [
    "Listen for the first word of each sentence. If it's “I think”, “maybe” or “just”, start again without it.",
    "Pretend you're stating a fact you've checked twice. Facts don't need “probably”.",
  ],
  [AREA.fillers]: [
    "Press your lips together when you feel an “um” coming. You can't say it with your mouth closed.",
    "Put a full stop where the “um” wants to go. End the sentence, breathe, start the next one.",
  ],
  [AREA.pace]: [
    "Breathe in at every full stop. You can't rush when you breathe between sentences.",
    "Speak as if to a room of 50 people at the back of a hall: slower, with space between ideas.",
  ],
  [AREA.endings]: [
    "Point your finger down on the last word of every statement. Your voice follows your hand.",
    "Say the last word slightly lower and slightly longer — like closing a door gently.",
  ],
  [AREA.variety]: [
    "Underline one word per sentence before you speak, then make only that word higher and longer.",
    "Tell it like good news to a friend first, then keep half of that energy.",
  ],
};

/** A script as it's spoken: pause marks become natural breaks. */
export const spokenText = (text: string) => text.replace(/([.!?,;:])?\s+\/\s+/g, (_, p?: string) => (p ? `${p} ` : ", "));

/* ---------------- course ---------------- */

export const CONFIDENT_PHASES: Phase[] = [
  {
    id: "cc-clarity",
    track: "confident",
    number: 1,
    title: "Say it clearly",
    description: "Lead with the point, cut the clutter, drop the softeners and the ums.",
    color: "sky",
  },
  {
    id: "cc-voice",
    track: "confident",
    number: 2,
    title: "Sound like you mean it",
    description: "Steady pace, strong endings and a voice people want to follow.",
    color: "violet",
  },
  {
    id: "cc-moments",
    track: "confident",
    number: 3,
    title: "Leadership moments",
    description: "Pitches, tough questions, updates and hard news.",
    color: "amber",
  },
];

type NoId<T> = T extends unknown ? Omit<T, "id"> : never;

const answer = (prompt: string, seconds: number, aim?: string, model?: string): NoId<AnswerExercise> => ({
  kind: "answer",
  prompt,
  seconds,
  aim,
  model,
});
const deliver = (text: string, aim?: string): NoId<DeliverExercise> => ({ kind: "deliver", text, aim });
const reframe = (weak: string, model: string): NoId<ReframeExercise> => ({ kind: "reframe", weak, model });
const tone = (text: string, pattern: "rise" | "fall", tip?: string): NoId<IntonationExercise> => ({ kind: "intonation", text, pattern, tip });
const choice = (question: string, options: string[], answer: number, explain: string): NoId<ChoiceExercise> => ({
  kind: "choice",
  question,
  options,
  answer,
  explain,
});

function defineLevel(def: Omit<Level, "pool" | "track"> & { pool: NoId<Level["pool"][number]>[] }): Level {
  return {
    ...def,
    track: "confident",
    maxNonSpeaking: def.maxNonSpeaking ?? 2,
    pool: def.pool.map((ex, i) => ({ ...ex, id: `${def.id}-${i}` }) as Level["pool"][number]),
  };
}

export const CONFIDENT_LEVELS: Level[] = [
  defineLevel({
    id: AREA.point,
    number: 1,
    phaseId: "cc-clarity",
    title: "Point First",
    subtitle: "Bottom line up front",
    skill: "Leading with the answer",
    intro:
      "Busy people decide in the first ten seconds whether to keep listening. Say your answer, decision or ask first — then the reasons. “We should launch in March, for two reasons…” beats a long build-up.",
    tips: [
      "Start with the answer: “Yes.” “No.” “We should…” “The short answer is…”",
      "Then give one to three reasons — not the whole story.",
      "If they want more detail, they'll ask.",
      "End by repeating the point in a few words.",
    ],
    passScore: 72,
    pool: [
      answer(
        "What does your team or company do?",
        30,
        "Bottom line first",
        "We help small clinics fill empty appointments. Clinics that use us see twenty percent more patients every week.",
      ),
      answer(
        "Should we hire one more person this quarter? Give your recommendation.",
        30,
        "Recommendation first",
        "Yes, we should hire one engineer now. We're turning away work, and the hire pays for itself in three months.",
      ),
      answer(
        "How did last week go?",
        30,
        "Headline first",
        "Last week went well: we shipped the new dashboard on time. One risk is open — the data import is slow, and we're fixing it this week.",
      ),
      answer(
        "Why is the report late?",
        30,
        "Answer first, no long excuse",
        "The report will be ready tomorrow at noon. I underestimated the data cleanup, and I've asked for help so it won't slip again.",
      ),
      answer("What's the one thing you need from me?", 20, "The ask first", "I need your approval on the budget by Friday. Without it, we can't book the venue."),
      answer("Option A or option B — which do you prefer?", 25, "Choice first", "Option B. It costs a little more, but it's faster and easier to support."),
      choice(
        "Your manager asks, “Are we ready to launch?” Which answer leads with the point?",
        [
          "Well, we've been testing a lot, and there were some issues last week, but mostly it's going okay…",
          "Not yet. We need one more week to fix two bugs, and then we're ready.",
        ],
        1,
        "The second answer gives the bottom line in the first two words, then the reason.",
      ),
      choice(
        "Which opening is strongest for a status update?",
        ["So, a few things happened this week…", "Quick headline: we're on track for the March launch.", "I wanted to give you some background first…"],
        1,
        "Start with the headline. Background comes after, if at all.",
      ),
      reframe("I know this is a long story, but in the end I think we should probably say no.", "We should say no. Here's why."),
      reframe("There's a lot of background here, but I guess the main thing is we might need more budget.", "We need more budget. Here's why."),
      tone("We should launch in March.", "fall", "A decision: let it fall at the end."),
    ],
  }),
  defineLevel({
    id: AREA.concise,
    number: 2,
    phaseId: "cc-clarity",
    title: "Cut the Clutter",
    subtitle: "Say it once, then stop",
    skill: "Being concise",
    intro:
      "Long answers sound unsure; short ones sound like you know your stuff. Aim for one point, one reason, one example — then stop talking. Silence after a clear answer is powerful.",
    tips: [
      "One point, one reason, one example.",
      "Don't repeat yourself to fill the silence.",
      "Cut warm-ups like “So, basically, what I wanted to say is…”",
      "When you've made your point, stop and let them respond.",
    ],
    passScore: 72,
    pool: [
      answer(
        "Describe your job in 15 seconds.",
        15,
        "Fifteen seconds, two sentences",
        "I lead a team of five engineers building our payments app. My job is to ship fast without breaking anything.",
      ),
      answer(
        "What's the biggest problem your team faces right now? Under 30 seconds.",
        30,
        "One problem, one reason",
        "Our biggest problem is slow hiring. It takes us three months to fill a role, so the team is stretched and projects slip.",
      ),
      answer(
        "Why should we choose your idea? You have 20 seconds.",
        20,
        "One strong reason",
        "Because it saves every customer an hour a week, and we can build it in a month with the team we have.",
      ),
      answer(
        "Summarize your last project in three sentences.",
        30,
        "Exactly three sentences",
        "We rebuilt the checkout page. It took six weeks with three people. Sales from mobile went up fifteen percent.",
      ),
      answer(
        "What would you change about how your team runs meetings? 20 seconds.",
        20,
        "One change, one reason",
        "I'd cut every meeting to twenty-five minutes with a written agenda. We'd decide faster and get our afternoons back.",
      ),
      choice(
        "Which version says the same thing more concisely?",
        ["At this point in time, we are currently in the process of reviewing the proposal.", "We're reviewing the proposal now."],
        1,
        "Same meaning, a third of the words. Short sentences sound sure.",
      ),
      choice(
        "You've made your point clearly. What should you do next?",
        ["Explain it again in different words", "Stop and let them respond", "Add a few more details, just in case"],
        1,
        "Stopping shows confidence. Repeating yourself sounds like you're not sure they understood.",
      ),
      reframe("Basically what I'm trying to say is that the new process is, in my opinion, kind of slower than the old one.", "The new process is slower than the old one."),
      reframe("I just wanted to quickly reach out and see if you might have some time to maybe meet this week.", "Can we meet this week? I need thirty minutes."),
      deliver(
        "We missed the target by five percent. The cause was late hiring. We've fixed it, and next month we'll be back on track.",
        "Three short sentences. Stop after each one.",
      ),
    ],
  }),
  defineLevel({
    id: AREA.hedges,
    number: 3,
    phaseId: "cc-clarity",
    title: "Confident Words",
    subtitle: "Drop the softeners",
    skill: "Confident wording",
    intro:
      "Words like “I think”, “maybe”, “just”, “kind of” and “sorry” turn a strong idea into a guess. When you're sure, say it as a fact. When you're not, say exactly what you don't know — that sounds confident too.",
    tips: [
      "Swap “I think we should” for “We should”.",
      "Drop “just”: “I just wanted to ask” → “I'd like to ask”.",
      "Don't apologize for speaking: skip “Sorry, quick question”.",
      "Unsure? Be precise: “I don't know yet. I'll know by Friday.”",
    ],
    passScore: 72,
    pool: [
      reframe("I think maybe we should probably try the new design?", "We should try the new design."),
      reframe("Sorry, I just had a quick question, if that's okay?", "I have a question."),
      reframe("I kind of feel like the price is a little bit too high.", "The price is too high."),
      reframe("I'm not an expert, but I guess the data sort of shows growth.", "The data shows growth."),
      reframe("Hopefully we can maybe finish by Friday. I'll try.", "We'll finish by Friday."),
      reframe("I was wondering if you could possibly review my proposal?", "Please review my proposal by Thursday."),
      answer(
        "Make a recommendation to your team about something you believe in. No softeners.",
        30,
        "No “I think”, “maybe” or “just”",
        "We should move our weekly meeting to Monday morning. Everyone is fresh, and we plan the week together.",
      ),
      answer(
        "Tell a client their request will take two extra weeks.",
        25,
        "Say it as a fact",
        "This will take two extra weeks. The new feature touches billing, and we won't rush that. You'll have it by the twentieth.",
      ),
      choice(
        "Which sentence sounds most confident?",
        ["I think this could maybe work.", "This will work, and here's why.", "I'm not sure, but it might be okay."],
        1,
        "No softeners, plus a reason. That's what conviction sounds like.",
      ),
      choice(
        "You don't know the answer yet. What sounds most confident?",
        ["Sorry, I really have no idea.", "I don't know yet. I'll find out and tell you by Friday.", "Maybe, I guess, probably not?"],
        1,
        "Being precise about what you don't know — and when you will — sounds confident too.",
      ),
    ],
  }),
  defineLevel({
    id: AREA.fillers,
    number: 4,
    phaseId: "cc-clarity",
    title: "Lose the Ums",
    subtitle: "Pause instead of filling",
    skill: "Fewer filler words",
    intro:
      "“Um”, “uh”, “like” and “you know” fill silence while your brain catches up. Listeners hear them as nerves. The fix isn't talking faster — it's getting comfortable with a short, silent pause.",
    tips: [
      "When you feel an “um” coming, close your mouth and pause.",
      "A one-second pause sounds thoughtful, not lost.",
      "Slow down a little: fillers come from rushing.",
      "Know your first sentence before you start speaking.",
    ],
    passScore: 72,
    pool: [
      answer("Describe your morning routine, with no “um” or “uh”. Pause silently instead.", 30, "Silent pauses only"),
      answer("Explain how to make your favorite meal.", 30, "Pause instead of “um”"),
      answer("What's a decision you made recently, and why?", 30, "Pause instead of “um”"),
      answer("Tell me about a tool or app you use every day.", 25, "Silent pauses only"),
      answer("What would you do with an extra hour every day?", 25, "Pause instead of “um”"),
      deliver("Our goal this year is simple. Grow revenue. Keep our customers. And build a team we're proud of.", "Pause at each full stop. No fillers."),
      deliver("Here's the plan. First, we test with ten customers. Then we fix what breaks. Then we launch.", "A silent pause after each step."),
      choice(
        "You lose your train of thought mid-sentence. What's the strongest move?",
        ["Say “um” until it comes back", "Pause silently, then continue", "Apologize and start over"],
        1,
        "A silent pause is invisible to listeners. “Um” and apologies are not.",
      ),
      choice(
        "In which sentence is “like” a filler?",
        ["It was, like, really fast.", "I like this plan."],
        0,
        "In the first one, “like” adds nothing — it's filling a gap.",
      ),
    ],
  }),
  defineLevel({
    id: AREA.pace,
    number: 5,
    phaseId: "cc-voice",
    title: "Pace & Pause",
    subtitle: "Slow is confident",
    skill: "Pace and pauses",
    intro:
      "Nervous speakers rush. Confident speakers take their time: about 130 to 165 words a minute, with a short pause between ideas. Pauses give your listener time to think — and make you sound in control.",
    tips: [
      "Aim for 130 to 165 words a minute.",
      "Pause after each important point.",
      "Pause just before a key number.",
      "Breathe at full stops, not in the middle of a phrase.",
    ],
    passScore: 72,
    pool: [
      deliver("Last year, we had three customers. Today, we have three hundred. Next year, we'll have three thousand.", "Pause before each number."),
      deliver("Thank you all for coming. I'll keep this short. We hit our goal, and I want to tell you how.", "Steady pace. Pause at every full stop."),
      deliver("The problem is simple. Clinics lose money on empty appointments. We fill those appointments.", "Slow down on the last sentence."),
      deliver("We tested two options. The first was cheaper. The second was faster. We chose speed.", "Pause before “We chose speed.”"),
      answer("Introduce yourself as if you're opening an important meeting.", 25, "Calm pace, pauses between ideas"),
      answer("Explain one number that matters in your work, and why.", 30, "Pause before the number"),
      tone("Today, I want to talk about one thing.", "fall"),
      choice(
        "What does a well-placed pause tell your listener?",
        ["That you forgot what to say", "That what you just said matters", "That you're nervous"],
        1,
        "A pause after a key point gives it weight — and gives them time to take it in.",
      ),
      choice(
        "About how fast should you speak when presenting?",
        ["90 to 110 words a minute", "130 to 165 words a minute", "190 to 220 words a minute"],
        1,
        "Fast enough to keep energy, slow enough to follow. Under pressure, most people drift above 180.",
      ),
    ],
  }),
  defineLevel({
    id: AREA.endings,
    number: 6,
    phaseId: "cc-voice",
    title: "Strong Endings",
    subtitle: "Let statements fall ↘",
    skill: "Strong endings",
    intro:
      "When your voice goes up at the end of a statement, it sounds like a question — as if you're asking permission. Statements, decisions and numbers should end with your voice going down. That small fall is what makes you sound certain.",
    tips: [
      "Statements and decisions end low ↘.",
      "Save the rise ↗ for real yes/no questions.",
      "Finish the sentence fully — don't trail off.",
      "Land on the last word, then pause.",
    ],
    passScore: 72,
    pool: [
      tone("We're launching next month.", "fall"),
      tone("The answer is no.", "fall"),
      tone("Our revenue grew forty percent.", "fall"),
      tone("I recommend the second option.", "fall"),
      tone("This is our top priority.", "fall"),
      tone("We need a decision by Friday.", "fall"),
      tone("Can you send it today?", "rise", "A real yes/no question: this one goes up."),
      deliver("I lead the product team. Today, I'll show you what we built, and what comes next.", "Every sentence ends going down."),
      deliver("We've made our decision. We're moving to the new system in June. Training starts next week.", "Land each sentence low."),
      reframe("So we're going to launch in March?", "We're launching in March."),
      choice(
        "Your voice goes up at the end of “We hit our target.” How does it sound?",
        ["Certain", "Unsure, like a question", "Excited and confident"],
        1,
        "A rise asks for approval. Let it fall and it becomes a fact.",
      ),
    ],
  }),
  defineLevel({
    id: AREA.variety,
    number: 7,
    phaseId: "cc-voice",
    title: "Vocal Variety",
    subtitle: "Stress the word that matters",
    skill: "Vocal variety",
    intro:
      "A flat voice makes even exciting news sound dull. Pick the one word in each sentence that matters most and make it a little higher, longer and louder. The rest can stay calm.",
    tips: [
      "One key word per sentence: lift it.",
      "Numbers and contrasts deserve stress: “not ten — FORTY”.",
      "Lower and slower for serious points.",
      "Smile on good news — people can hear it.",
    ],
    passScore: 72,
    pool: [
      deliver("We didn't grow ten percent. We grew forty percent.", "Stress “ten” and “forty”."),
      deliver("This isn't a small change. It's a completely new way of working.", "Stress “small” and “new”."),
      deliver("I have good news and bad news. The good news is, we won the client.", "Make “good” and “won” stand out."),
      deliver("Every single customer told us the same thing. They want it faster.", "Stress “every” and “faster”."),
      answer("Tell me about something you're genuinely excited about at work.", 30, "Let the excitement show"),
      answer("Share one surprising fact about your industry.", 25, "Lift the surprising word"),
      choice(
        "In “We need this by FRIDAY, not Monday,” why stress “Friday”?",
        ["It's the first day mentioned", "It's the contrast that matters", "Days of the week are always stressed"],
        1,
        "Stress goes on new or contrasting information — what you want them to remember.",
      ),
      choice(
        "What makes a voice sound monotone?",
        ["Pausing between ideas", "Keeping every word at the same pitch", "Speaking at 150 words a minute"],
        1,
        "Same pitch on every word. Lifting one key word per sentence fixes most of it.",
      ),
    ],
  }),
  defineLevel({
    id: "cc-pitch",
    number: 8,
    phaseId: "cc-moments",
    title: "Pitch It",
    subtitle: "30 seconds to make them care",
    skill: "Short pitches",
    intro:
      "Investors, a new client, your CEO in the elevator — you often get thirty seconds. A strong pitch has three parts: the problem, your solution, and proof. Say it calmly, point first.",
    tips: [
      "Problem → solution → proof.",
      "Use one number people will remember.",
      "End with a clear ask.",
      "Practice until it fits in thirty seconds without rushing.",
    ],
    passScore: 72,
    pool: [
      answer(
        "Pitch your company, product or team in 30 seconds.",
        30,
        "Problem, solution, proof",
        "Small clinics lose a fifth of their income to empty appointments. We fill those slots automatically. Forty clinics use us today, and none have left. We're raising to reach four hundred.",
      ),
      answer(
        "You meet your CEO in the elevator. Pitch an idea you have.",
        30,
        "Point first, one clear ask",
        "We should offer a yearly plan. Customers keep asking for it, and it would bring cash in up front. Can I have two weeks to test it with ten customers?",
      ),
      answer(
        "Pitch yourself for a job you'd love.",
        30,
        "Who you are, what you've done, what you want",
        "I'm a product manager who ships. In two years I launched four features that doubled weekly users. I want to do that for a company that helps people stay healthy.",
      ),
      answer("Convince a customer to try your product free for one month.", 25, "Their problem first, then the offer"),
      answer("Pitch a new way of working that would save your team time.", 30, "Problem, solution, proof"),
      deliver(
        "Small clinics lose a fifth of their income to empty appointments. We fill those slots automatically. Forty clinics use us today, and none have left.",
        "Problem, solution, proof — pause between them.",
      ),
      choice(
        "Which order makes the strongest short pitch?",
        ["Proof, history, solution", "Problem, solution, proof", "Team, history, problem"],
        1,
        "Make them feel the problem, show the fix, then prove it works.",
      ),
    ],
  }),
  defineLevel({
    id: "cc-tough",
    number: 9,
    phaseId: "cc-moments",
    title: "Tough Questions",
    subtitle: "Stay calm, answer first",
    skill: "Hard questions",
    intro:
      "Hard questions test how you think under pressure. Don't defend or ramble: acknowledge briefly, answer directly, then bridge back to your point. If you don't know, say so — and say when you will.",
    tips: [
      "Pause before answering. It looks calm, not slow.",
      "Answer the question they asked, in your first sentence.",
      "Acknowledge, answer, bridge: “Fair question. Yes, costs rose. Here's why it was worth it.”",
      "Don't know? “I don't have that number. I'll send it by Friday.”",
    ],
    passScore: 72,
    pool: [
      answer(
        "An investor asks: “Why won't a big company just copy you?”",
        40,
        "Calm, direct, point first",
        "They could try, but they'd be two years behind. We own the relationships with four hundred clinics, and our data gets better with every booking. Big companies build for big hospitals, not small clinics.",
      ),
      answer(
        "Your boss asks: “Why did this project fail?”",
        40,
        "Own it, then the fix",
        "We failed because I set the scope too wide. We tried to build three things at once. Next time I'll ship one thing first, and I've already changed the plan for the next project.",
      ),
      answer(
        "A client says: “Your price is too high.” Respond.",
        30,
        "Hold your position",
        "I understand. Our price is higher because we save you ten hours a week. If that's not worth it to you, we're not the right fit — but most clients find it pays for itself in a month.",
      ),
      answer("“What's your biggest weakness?”", 40, "Honest, specific, what you're doing about it"),
      answer(
        "A team member asks: “Are there going to be layoffs?” You don't know yet.",
        30,
        "Honest about what you don't know",
        "I don't know yet, and I won't guess. Leadership decides next week. I'll tell you as soon as I know — before you hear it anywhere else.",
      ),
      answer("“Why should we trust your numbers?”", 30, "Answer first, then the evidence"),
      choice(
        "A board member asks a question you can't answer. What's the strongest reply?",
        ["Guess a number so you don't look unprepared", "I don't have that number with me. I'll send it to you by Friday.", "Sorry, sorry, I should know this…"],
        1,
        "Precise and calm. Guessing is risky; apologizing twice sounds rattled.",
      ),
      reframe("That's a really good question. I'm not sure, but I think maybe costs went up a bit?", "Costs rose eight percent. Here's why."),
    ],
  }),
  defineLevel({
    id: "cc-lead",
    number: 10,
    phaseId: "cc-moments",
    title: "Lead the Room",
    subtitle: "Updates, decisions, hard news",
    skill: "Leading conversations",
    intro:
      "Leading means giving updates people can act on, making decisions out loud, and delivering bad news without hiding it. Be clear, be brief, and end with what happens next.",
    tips: [
      "Updates: headline, details, next step.",
      "Decisions: what you decided, why, and what changes.",
      "Bad news: say it in the first sentence, then the plan.",
      "Always end with the next step and who owns it.",
    ],
    passScore: 72,
    pool: [
      answer(
        "Give your team a 30-second update on a project.",
        30,
        "Headline, details, next step",
        "Headline: we're on track for launch on the fifteenth. Testing is done, and two small bugs are left. Priya fixes them by Thursday, and we do a final check on Friday.",
      ),
      answer(
        "Tell your team about a decision you made that some people won't like.",
        40,
        "Decision, reason, what changes",
        "We're stopping work on the mobile app for this quarter. Our customers use the web version ninety percent of the time, so that's where our effort goes. The mobile team joins the web team on Monday.",
      ),
      answer(
        "Deliver bad news: your biggest client just left.",
        40,
        "Bad news first, then the plan",
        "We lost our biggest client today. They chose a cheaper option. That's twenty percent of our revenue, and here's the plan: we pause hiring, and we focus sales on the six clients most like them.",
      ),
      answer("Say no to a request from another team.", 25, "A clear no, a reason, an alternative"),
      answer("Open a meeting: say why everyone is here and what you'll decide.", 25, "Purpose and decision in the first sentence"),
      answer("Thank your team for a hard month. Make it specific.", 30, "Specific, sincere, short"),
      deliver(
        "Here's where we are. We're two weeks behind. The cause is testing. The plan is to add two people, and we'll be back on track by May.",
        "Headline, cause, plan — calm and steady.",
      ),
      choice(
        "What should every update end with?",
        ["A long list of risks", "The next step and who owns it", "An apology"],
        1,
        "People should leave knowing exactly what happens next.",
      ),
    ],
  }),
];
