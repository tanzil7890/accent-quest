import type { Track } from "./types";

/*
 * Live role-play: a short spoken conversation with an AI character in a situation from
 * the learner's real life (a client call, a job interview, a hotel check-in). Turn by
 * turn: the character speaks, the learner answers out loud, and the answer is scored as
 * free speech. The character never comments on pronunciation — that's what the scores
 * are for.
 */

export interface Scenario {
  id: string;
  title: string;
  /** Who the AI plays, and the situation (for the AI). */
  character: string;
  setting: string;
  /** English goals it fits (ENGLISH_GOALS ids). */
  goals: string[];
  /** The first line, so the conversation starts instantly. */
  opener: string;
  /** Used if the AI is unavailable. */
  fallbacks: string[];
  /** Clear & Confident scenarios are scored for clarity and confidence, not pronunciation. */
  track?: Track;
  /** Clear & Confident: roles (ROLES ids) it fits best. */
  roles?: string[];
}

export const ROLEPLAY_TURNS = 5;

export const SCENARIOS: Scenario[] = [
  {
    id: "client-call",
    title: "Client call",
    character: "a friendly but busy client",
    setting: "a video call about a project update",
    goals: ["work"],
    opener: "Hi! Thanks for joining. Can you give me a quick update on where the project stands?",
    fallbacks: [
      "That's helpful. What's the biggest risk you see right now?",
      "Okay. When do you think we'll have the next version?",
      "Is there anything you need from our side?",
      "Great. Could you send me a short summary after this call?",
    ],
  },
  {
    id: "team-meeting",
    title: "Team meeting",
    character: "a team lead running the weekly meeting",
    setting: "a weekly team meeting",
    goals: ["work"],
    opener: "Morning, everyone. Let's start with you — what did you work on this week?",
    fallbacks: [
      "Nice. Did anything slow you down?",
      "How can the rest of the team help with that?",
      "What's your plan for next week?",
      "Anything else you'd like to raise before we move on?",
    ],
  },
  {
    id: "job-interview",
    title: "Job interview",
    character: "a hiring manager",
    setting: "a job interview",
    goals: ["interviews", "work"],
    opener: "Thanks for coming in today. To start, could you tell me a little about yourself?",
    fallbacks: [
      "Why are you interested in this role?",
      "Tell me about a problem you solved at work. What did you do?",
      "How do you handle disagreements with a colleague?",
      "Do you have any questions for me?",
    ],
  },
  {
    id: "presentation-qa",
    title: "Questions after a talk",
    character: "an audience member with a curious question",
    setting: "the question time after the learner gave a short presentation",
    goals: ["presentations", "work"],
    opener: "Great talk, thank you. What's the biggest challenge you see with your idea?",
    fallbacks: [
      "How would you measure whether it's working?",
      "What would you do differently if you started again?",
      "Who do you think would benefit most from this?",
      "What's the next step?",
    ],
  },
  {
    id: "office-hours",
    title: "Professor's office hours",
    character: "a helpful university professor",
    setting: "office hours at a university",
    goals: ["study"],
    opener: "Come on in! What would you like to talk about today?",
    fallbacks: [
      "Which part of the course feels hardest so far?",
      "How have you been preparing for the exam?",
      "What topic are you thinking about for your project?",
      "Is there anything else I can help with?",
    ],
  },
  {
    id: "coffee-chat",
    title: "Coffee with a neighbor",
    character: "a chatty new neighbor",
    setting: "a casual chat at a coffee shop",
    goals: ["social"],
    opener: "Hey, I don't think we've met — are you new around here?",
    fallbacks: [
      "What do you like to do on weekends?",
      "Have you found any good places to eat nearby?",
      "What made you move here?",
      "We should do this again sometime. What works for you?",
    ],
  },
  {
    id: "hotel-checkin",
    title: "Hotel check-in",
    character: "a hotel receptionist",
    setting: "checking in at a hotel",
    goals: ["travel"],
    opener: "Good evening, welcome! Do you have a reservation with us?",
    fallbacks: [
      "How many nights will you be staying?",
      "Would you like a room with a view of the city?",
      "Is there anything we can help you plan while you're here?",
      "Breakfast is from seven to ten. Any other questions?",
    ],
  },
  {
    id: "doctor-visit",
    title: "Doctor's visit",
    character: "a calm, kind family doctor",
    setting: "a routine doctor's appointment",
    goals: ["social", "travel", "study"],
    opener: "Hi there, what brings you in today?",
    fallbacks: [
      "How long have you been feeling this way?",
      "Have you tried anything that helps?",
      "Are you taking any medicine at the moment?",
      "Let's try this for a week. Does that sound okay?",
    ],
  },
];

/** Clear & Confident: leadership moments, scored for point-first, concise, confident speaking. */
const CONFIDENT_SCENARIOS: Scenario[] = [
  {
    id: "investor-pitch",
    title: "Investor pitch",
    character: "a sharp but fair early-stage investor who asks direct questions",
    setting: "a first pitch meeting with a founder",
    goals: ["work", "presentations"],
    roles: ["founder"],
    track: "confident",
    opener: "Thanks for coming in. So — what are you building, and why now?",
    fallbacks: [
      "Who's your customer, exactly?",
      "How do you make money?",
      "What's the one number that shows this is working?",
      "What would you do with the money you're raising?",
    ],
  },
  {
    id: "investor-tough",
    title: "The investor's tough question",
    character: "a skeptical investor who has seen many similar companies",
    setting: "the question time at the end of a pitch",
    goals: ["work", "presentations"],
    roles: ["founder"],
    track: "confident",
    opener: "I'll be honest: I've seen ten companies like yours this month. Why are you different?",
    fallbacks: [
      "What happens if a big company builds the same thing?",
      "Your growth looks slow. Why should I believe it speeds up?",
      "What's the biggest risk to this business?",
      "Why are you the right person to build this?",
    ],
  },
  {
    id: "board-update",
    title: "Board update",
    character: "the chair of the company's board, friendly but focused on results",
    setting: "a quarterly board meeting",
    goals: ["work", "presentations"],
    roles: ["founder", "manager"],
    track: "confident",
    opener: "Let's start with the headline. How was the quarter?",
    fallbacks: [
      "What didn't go to plan?",
      "What are you doing about it?",
      "What do you need from the board?",
      "What should we expect next quarter?",
    ],
  },
  {
    id: "say-no-client",
    title: "Saying no to a client",
    character: "an important client who is pushing for a big favor",
    setting: "a client call where the client wants an extra feature for free by next week",
    goals: ["work"],
    roles: ["founder", "client", "manager"],
    track: "confident",
    opener: "We really need this extra report by next Friday, and we'd expect it at no extra cost. Can you make that happen?",
    fallbacks: [
      "Come on — we're one of your biggest customers. Can't you make an exception?",
      "What can you do for us, then?",
      "And if we went to another company instead?",
      "Okay. When could we realistically have it?",
    ],
  },
  {
    id: "bad-news-team",
    title: "Bad news to your team",
    character: "a worried member of the learner's team",
    setting: "a team meeting right after the learner announced that a big project is delayed",
    goals: ["work"],
    roles: ["manager", "founder"],
    track: "confident",
    opener: "Wait — so the launch is delayed? What happened, and what does this mean for us?",
    fallbacks: [
      "Is this going to happen again?",
      "Does this affect our jobs?",
      "What do you need from us now?",
      "When will we know the new date for sure?",
    ],
  },
  {
    id: "price-negotiation",
    title: "Defending your price",
    character: "a buyer negotiating hard on price",
    setting: "a negotiation call about the learner's proposal",
    goals: ["work"],
    roles: ["founder", "client"],
    track: "confident",
    opener: "Your proposal looks good, but your price is thirty percent higher than the other offer. Why should we pay more?",
    fallbacks: [
      "Could you do it for ten percent less?",
      "What if we signed for two years instead of one?",
      "What exactly do we get that the cheaper option doesn't give us?",
      "I need to take this to my boss. What should I tell her?",
    ],
  },
  {
    id: "all-hands",
    title: "Company all-hands",
    character: "an employee asking honest questions at a company all-hands meeting",
    setting: "the open question time at a company all-hands",
    goals: ["work", "presentations"],
    roles: ["founder", "manager"],
    track: "confident",
    opener: "Thanks for the update. A lot of us are wondering — where do you see the company a year from now?",
    fallbacks: [
      "What's the biggest challenge we're facing right now?",
      "How will we decide what to stop doing?",
      "What can each of us do to help?",
      "Is there anything you're worried about?",
    ],
  },
  {
    id: "ask-for-raise",
    title: "Asking for a raise",
    character: "the learner's manager, fair but careful with budget",
    setting: "a one-to-one meeting the learner asked for",
    goals: ["work", "interviews"],
    roles: ["professional", "client", "jobseeker", "manager"],
    track: "confident",
    opener: "You asked for this meeting — what did you want to talk about?",
    fallbacks: [
      "What makes you feel you're ready for that?",
      "The budget is tight this year. What would you suggest?",
      "What would you take on in the next six months?",
      "Let me think about it. Is there anything else I should know?",
    ],
  },
];

SCENARIOS.push(...CONFIDENT_SCENARIOS);

export const SCENARIO_BY_ID: Record<string, Scenario> = Object.fromEntries(SCENARIOS.map((s) => [s.id, s]));

/** One course's scenarios, best fit first: by role (Clear & Confident) or English goal (accent). */
export function scenariosFor(goal: string | null | undefined, track: Track = "accent", role?: string | null): Scenario[] {
  const fits = (s: Scenario) =>
    track === "confident" ? Number(!!role && !!s.roles?.includes(role)) : Number(!!goal && s.goals.includes(goal));
  return SCENARIOS.filter((s) => (s.track ?? "accent") === track).sort((a, b) => fits(b) - fits(a));
}
