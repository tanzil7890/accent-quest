/*
 * A sample tutor history for tests and the iPhone app's fixtures: two finished calls with
 * per-answer feedback, memory notes, a goal and saved phrases. Built with the same rules
 * the server uses (skill scores, plan), with fixed dates.
 */
import type { TurnFeedback, TutorServerMessage } from "@accent-quest/core/contract";
import { markTranscript } from "@accent-quest/core/speaking";
import { callAreas, overallScore, skillScores, type TurnMeasure } from "@accent-quest/core/tutor";
import {
  callListItem,
  callReport,
  callsSummary,
  emptyMemory,
  memoryView,
  nextPlan,
  phraseView,
  tutorHome,
  type CallStory,
  type StoredCall,
  type StoredMemory,
  type StoredPhrase,
  type StoredTurn,
} from "@accent-quest/core/tutor-views";
import type { AppState } from "@accent-quest/core/types";
import { at, day } from "./sample-learner";

function answer(turn: number, said: string, opts: Partial<TurnFeedback> & { accuracy: number; grammar?: number }): StoredTurn {
  const feedback: TurnFeedback = {
    turn,
    said,
    verbatim: true,
    marks: markTranscript(said).map((m) => ({ text: m.text, tag: m.tag ?? null })),
    better: opts.better ?? null,
    fixes: opts.fixes ?? [],
    good: opts.good ?? null,
    pronunciation: opts.accuracy,
    weak: opts.weak ?? [],
    wpm: opts.wpm ?? 128,
    fillers: opts.fillers ?? [],
    hedges: opts.hedges ?? [],
    areas: opts.areas ?? {},
    tip: opts.tip ?? null,
    clear: true,
  };
  const words = said.split(/\s+/).length;
  const measure: TurnMeasure = {
    words,
    seconds: Math.round((words / (feedback.wpm ?? 128)) * 60),
    wpm: feedback.wpm,
    pausesPerMin: 9,
    accuracy: opts.accuracy,
    fluency: 82,
    prosody: 78,
    fillers: feedback.fillers,
    hedges: feedback.hedges,
    areas: feedback.areas,
    grammar: opts.grammar ?? feedback.fixes.filter((f) => f.kind === "grammar").length,
    weak: feedback.weak,
  };
  return { who: "you", text: said, feedback, measure };
}

const STORY: CallStory = {
  summary: "A relaxed, friendly call. You explained your product clearly and kept going even when you searched for words. The main thing to work on is past tense when you tell what happened.",
  wins: ["You led with the answer: “We help small clinics book patients online.”", "You kept talking for over a minute without stopping."],
  focus: { title: "Past tense in stories", why: "You said “yesterday I go” and “last week we launch”.", how: "When you start with a time word like “yesterday”, slow down for the verb right after it." },
  mistakes: [
    {
      pattern: "Past tense after a time word",
      rule: "After “yesterday” or “last week”, use the past form.",
      examples: [
        { wrong: "yesterday I go", right: "yesterday I went" },
        { wrong: "last week we launch", right: "last week we launched" },
      ],
    },
  ],
  phrases: [
    { text: "Long story short, we launched on time.", note: "To jump to the point of a story." },
    { text: "The short answer is yes.", note: "To lead with your answer." },
  ],
  vocabulary: { label: "good", upgrades: [{ word: "very good", better: ["excellent", "impressive"] }] },
  notes: ["Founder of a clinic booking startup.", "Pitching to investors on Friday."],
  next: "Rehearse the investor pitch.",
};

function call(id: string, n: number, turns: StoredTurn[], story: CallStory | null, state: AppState, memory: StoredMemory): StoredCall {
  const ms = turns.filter((t) => t.measure).map((t) => t.measure!);
  const skills = skillScores(ms, story?.vocabulary.label ?? null, turns.filter((t) => t.who === "you").map((t) => t.text).join(" "));
  return {
    id,
    topic: "daily",
    details: null,
    courseId: null,
    courseStep: null,
    status: "ready",
    localDay: day(n),
    seconds: 312,
    plan: nextPlan(state, { calls: [], memory, duePhrases: [], today: day(n) }),
    turns,
    skills,
    overall: overallScore(skills),
    areas: callAreas(ms),
    report: story,
    startedAt: `${day(n)}T10:00:00.000Z`,
  };
}

const LONG =
  "So, um, yesterday I go to meet a new clinic in my city and we talk about how they book patients today. They still use paper and phone calls, and it takes very much time for the front desk, so I think our product can really help them a lot.";

export function sampleTutor(state: AppState) {
  const memory: StoredMemory = {
    ...emptyMemory(),
    notes: [{ id: "n1", text: "Founder of a clinic booking startup.", at: `${day(8)}T10:00:00.000Z` }],
    goal: "Investor pitch",
    goalDate: day(19),
    courseId: "present",
    courses: { present: 1 },
  };
  const turns1: StoredTurn[] = [
    { who: "tutor", text: "Hi Sam! Great to talk again. What did you work on this week?" },
    answer(0, LONG, {
      accuracy: 76,
      better: "Yesterday I met a new clinic in my city. They still book patients on paper and by phone, which takes up a lot of the front desk's time — our product can really help.",
      fixes: [
        { wrong: "yesterday I go", right: "yesterday I went", why: "Past event: use the past form.", kind: "grammar" },
        { wrong: "it takes very much time", right: "it takes a lot of time", why: "We say “a lot of time”, not “very much time”.", kind: "word" },
      ],
      good: "Clear example of the problem you solve.",
      weak: [{ word: "three", score: 41, sound: "θ", heard: "t", target: "th-sounds" }],
      fillers: ["um"],
      hedges: ["I think"],
      areas: { "cc-fillers": 85, "cc-hedges": 82, "cc-pace": 90, "cc-point": 65, "cc-concise": 70 },
      tip: "Say “yesterday I went”, not “yesterday I go”.",
    }),
    { who: "tutor", text: "That sounds like a big win for them. How did the clinic react?", interrupted: true },
    answer(1, "They loved it. Last week we launch a pilot with them and the first results are very good, the no-shows went down by twenty percent.", {
      accuracy: 84,
      better: "They loved it. Last week we launched a pilot with them, and the first results are excellent: no-shows are down twenty percent.",
      fixes: [{ wrong: "we launch", right: "we launched", why: "Past event: use the past form.", kind: "grammar" }],
      good: "You led with the answer.",
      areas: { "cc-fillers": 100, "cc-hedges": 100, "cc-pace": 92, "cc-point": 100, "cc-concise": 88 },
      tip: "Clear, confident and to the point.",
    }),
  ];
  const turns0: StoredTurn[] = [
    { who: "tutor", text: "Hi Sam, I'm Pip! Tell me a little about yourself." },
    answer(0, LONG, { accuracy: 72, fixes: [{ wrong: "yesterday I go", right: "yesterday I went", why: "Past event: use the past form.", kind: "grammar" }] }),
    answer(1, "I am working on a startup for clinics and I like it very much because I can help people.", { accuracy: 78 }),
  ];
  const earlier = call("6f9619ff-8b86-d011-b42d-00c04fc964f0", 6, turns0, { ...STORY, vocabulary: { label: "everyday", upgrades: [] } }, state, emptyMemory());
  const latest = call("6f9619ff-8b86-d011-b42d-00c04fc964ff", 8, turns1, STORY, state, memory);
  const processing: StoredCall = { ...latest, id: "6f9619ff-8b86-d011-b42d-00c04fc96400", status: "processing", report: null, skills: null, overall: null, areas: null, localDay: day(9), startedAt: `${day(9)}T09:00:00.000Z` };
  const phrases: StoredPhrase[] = [
    { id: "7f9619ff-8b86-d011-b42d-00c04fc964f1", callId: latest.id, text: "Long story short, we launched on time.", said: null, note: "To jump to the point of a story.", box: 0, dueDay: day(9), lastScore: null },
    { id: "7f9619ff-8b86-d011-b42d-00c04fc964f2", callId: latest.id, text: "yesterday I went", said: "yesterday I go", note: "After “yesterday”, use the past form.", box: 2, dueDay: day(14), lastScore: 88 },
  ];
  const now = at(9);
  const calls = [processing, latest, earlier];
  const home = tutorHome(state, { today: now.today }, {
    calls,
    memory,
    duePhrases: phrases.filter((p) => p.dueDay <= now.today).map((p) => p.text),
    totalPhrases: phrases.length,
    usedSeconds: 312,
    limitMinutes: 20,
    available: true,
  });
  const messages: TutorServerMessage[] = [
    { type: "ready", callId: latest.id, maxSeconds: 900, tutor: "Pip", topic: "daily", focus: "Grammar", tip: "Watch the mistakes from last time." },
    { type: "tutor", id: 1, text: "Hi Sam! What did you work on this week?", done: true },
    { type: "you", turn: 0, text: "Yesterday I go to", done: false },
    { type: "thinking" },
    { type: "feedback", feedback: turns1[1].feedback! },
    { type: "hints", id: 1, hints: ["This week I mostly worked on…", "The biggest thing was…"] },
    { type: "spoken", id: 1 },
    { type: "stop-audio", id: 2 },
    { type: "ended", callId: latest.id, reason: "you", report: true },
    { type: "error", error: "limit", message: "You've used today's call time." },
  ];
  // What these calls add to Learn, Practice, Progress and the weekly report.
  const summary = callsSummary(
    { calls, duePhrases: phrases.filter((p) => p.dueDay <= now.today).length, totalPhrases: phrases.length, available: true },
    { today: now.today, now: now.now },
  );
  return {
    memory,
    calls,
    phrases,
    summary,
    home,
    homeNew: tutorHome(state, { today: now.today }, { calls: [], memory: emptyMemory(), duePhrases: [], totalPhrases: 0, usedSeconds: 0, limitMinutes: 20, available: false }),
    report: callReport(latest, earlier),
    reportProcessing: callReport(processing, latest),
    list: { calls: calls.map(callListItem) },
    phraseList: { due: phrases.map((p) => phraseView(p, now.today)).filter((p) => p.due), all: phrases.map((p) => phraseView(p, now.today)) },
    memoryView: memoryView(memory),
    messages,
  };
}
