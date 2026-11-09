import type {
  ChoiceExercise,
  Exercise,
  IntonationExercise,
  Level,
  ListenExercise,
  Phase,
  PhraseExercise,
  StressExercise,
  Track,
  WordExercise,
} from "./types";
import { CONFIDENT_LEVELS, CONFIDENT_PHASES } from "./confident";

/*
 * American English (General American) curriculum.
 * Four phases, twelve levels. Each practice session samples from a level's pool,
 * so learners see the same sounds in a fresh mix every day.
 */

type NoId<T> = T extends unknown ? Omit<T, "id"> : never;

const listen = (
  a: string,
  b: string,
  ipa?: [string, string],
): NoId<ListenExercise> => ({ kind: "listen", pair: [a, b], ipa });

const word = (
  w: string,
  contrast?: string,
  ipa?: string,
  hint?: string,
): NoId<WordExercise> => ({ kind: "word", word: w, contrast, ipa, hint });

const phrase = (
  text: string,
  hint?: string,
  tip?: string,
): NoId<PhraseExercise> => ({ kind: "phrase", text, hint, tip });

const stress = (
  w: string,
  syllables: string[],
  stressed: number,
  opts: { label?: string; audioText?: string } = {},
): NoId<StressExercise> => ({ kind: "stress", word: w, syllables, stressed, ...opts });

const tone = (
  text: string,
  pattern: "rise" | "fall",
  tip?: string,
): NoId<IntonationExercise> => ({ kind: "intonation", text, pattern, tip });

const choice = (
  question: string,
  options: string[],
  answer: number,
  explain: string,
  audioText?: string,
): NoId<ChoiceExercise> => ({ kind: "choice", question, options, answer, explain, audioText });

function defineLevel(
  level: Omit<Level, "pool"> & { pool: NoId<Exercise>[] },
): Level {
  return {
    ...level,
    pool: level.pool.map((ex, i) => ({ ...ex, id: `${level.id}-${i}` }) as Exercise),
  };
}

export const PHASES: Phase[] = [
  {
    id: "sounds",
    number: 1,
    title: "Core Sounds",
    description: "Train your ear and mouth on the vowels and consonants that matter most.",
    color: "sky",
  },
  {
    id: "signature",
    number: 2,
    title: "American Signature",
    description: "The features that make you sound unmistakably American.",
    color: "violet",
  },
  {
    id: "rhythm",
    number: 3,
    title: "Rhythm & Melody",
    description: "Stress, beat and pitch — how Americans make sentences flow.",
    color: "amber",
  },
  {
    id: "conversation",
    number: 4,
    title: "Real Conversation",
    description: "Put everything together in everyday American speech.",
    color: "emerald",
  },
];

export const LEVELS: Level[] = [
  defineLevel({
    id: "tense-lax",
    number: 1,
    phaseId: "sounds",
    title: "Ship or Sheep?",
    subtitle: "Long vs. short vowels",
    skill: "Tense & lax vowels",
    intro:
      "American English contrasts tense vowels (sheep /i/, pool /u/) with short, relaxed ones (ship /ɪ/, pull /ʊ/). Mixing them up changes the word — it's the #1 thing that makes speech hard to understand.",
    tips: [
      "/i/ as in sheep: smile slightly, keep your tongue high and tight, and hold it a little longer.",
      "/ɪ/ as in ship: relax your face, let your jaw drop a tiny bit, keep it short.",
      "/u/ as in pool: round your lips tightly, like blowing out a candle.",
      "/ʊ/ as in pull: lips only slightly rounded — relaxed and short.",
    ],
    passScore: 70,
    pool: [
      listen("ship", "sheep", ["/ʃɪp/", "/ʃip/"]),
      listen("live", "leave", ["/lɪv/", "/liv/"]),
      listen("sit", "seat", ["/sɪt/", "/sit/"]),
      listen("fill", "feel", ["/fɪl/", "/fil/"]),
      listen("full", "fool", ["/fʊl/", "/ful/"]),
      listen("pull", "pool", ["/pʊl/", "/pul/"]),
      word("sheep", "ship", "/ʃip/", "long, smiling EE"),
      word("ship", "sheep", "/ʃɪp/", "short, relaxed i"),
      word("leave", "live", "/liv/", "long EE"),
      word("live", "leave", "/lɪv/", "short i"),
      word("seat", "sit", "/sit/", "long EE"),
      word("feel", "fill", "/fil/", "long EE"),
      word("pool", "pull", "/pul/", "tight, round OO"),
      word("full", "fool", "/fʊl/", "short, relaxed oo"),
      phrase("Please sit in this seat.", "sit /ɪ/ · seat /i/"),
      phrase("We live here, but we leave tomorrow.", "live /ɪ/ · leave /i/"),
      phrase("Look at the full moon over the pool.", "look, full /ʊ/ · moon, pool /u/"),
      phrase("Did he eat the fish?", "did, fish /ɪ/ · he, eat /i/"),
      phrase("I need a little more time.", "need /i/ · little /ɪ/"),
      phrase("Could you put the food in the cooler?", "could, put /ʊ/ · food, cooler /u/"),
    ],
  }),
  defineLevel({
    id: "open-vowels",
    number: 2,
    phaseId: "sounds",
    title: "Cat, Cut, Cot",
    subtitle: "The vowels of American English",
    skill: "Open vowels /æ/ /ʌ/ /ɑ/",
    intro:
      "Three vowels that make English sound American: the bright /æ/ in cat, the relaxed /ʌ/ in cut, and the wide-open /ɑ/ in hot. Americans say 'hot' with an open 'ah' — not a rounded 'o'.",
    tips: [
      "/æ/ as in cat: open your mouth and spread your lips — almost a smile. Tongue low and forward.",
      "/ʌ/ as in cut: a short, lazy 'uh'. Your jaw barely moves.",
      "/ɑ/ as in hot: drop your jaw like at the doctor — 'ahh'. Keep your lips unrounded.",
      "bed /ɛ/ vs. bad /æ/: for 'bad', open your jaw further.",
    ],
    passScore: 72,
    pool: [
      listen("cat", "cut", ["/kæt/", "/kʌt/"]),
      listen("hat", "hot", ["/hæt/", "/hɑt/"]),
      listen("cap", "cop", ["/kæp/", "/kɑp/"]),
      listen("bag", "bug", ["/bæɡ/", "/bʌɡ/"]),
      listen("bed", "bad", ["/bɛd/", "/bæd/"]),
      listen("luck", "lock", ["/lʌk/", "/lɑk/"]),
      word("cat", "cut", "/kæt/", "bright, wide æ"),
      word("cut", "cat", "/kʌt/", "short, relaxed uh"),
      word("hot", "hat", "/hɑt/", "open 'ah'"),
      word("hat", "hot", "/hæt/", "bright, wide æ"),
      word("bad", "bed", "/bæd/", "jaw open wide"),
      word("bed", "bad", "/bɛd/", "jaw half open"),
      word("lock", "luck", "/lɑk/", "open 'ah'"),
      word("luck", "lock", "/lʌk/", "short 'uh'"),
      phrase("My dad has a black cat.", "dad, has, black, cat — all /æ/"),
      phrase("I got a hot cup of coffee.", "got, hot /ɑ/ · cup /ʌ/"),
      phrase("Bob's got a lot of jobs.", "every stressed vowel is an open 'ah' /ɑ/"),
      phrase("The bus was stuck in traffic.", "bus, stuck /ʌ/ · traffic /æ/"),
      phrase("My mother loves the color blue.", "mother, loves, color — all /ʌ/"),
      phrase("Stop the clock at ten.", "stop, clock /ɑ/ · ten /ɛ/"),
      choice(
        "In American English, 'hot' uses which vowel?",
        ["An open 'ah', like in 'father'", "A rounded 'o', like British 'hot'", "A short 'uh', like in 'cup'"],
        0,
        "Americans unround this vowel: hot = /hɑt/, with the same 'ah' as father.",
        "hot",
      ),
      choice(
        "Which word rhymes with 'father' in American English?",
        ["bother", "mother", "feather"],
        0,
        "'father' /ˈfɑðɚ/ and 'bother' /ˈbɑðɚ/ rhyme in American English.",
      ),
    ],
  }),
  defineLevel({
    id: "american-r",
    number: 3,
    phaseId: "sounds",
    title: "The American R",
    subtitle: "Say every R",
    skill: "Rhotic R",
    intro:
      "American English is rhotic: every written R is pronounced — in car, park, water and her. A strong, clear R is the single most recognizable feature of an American accent.",
    tips: [
      "Pull your tongue back and curl the tip up slightly — it shouldn't touch the roof of your mouth.",
      "Round your lips a little at the start of words like 'right' and 'red'.",
      "Never drop the R after a vowel: car = /kɑr/, not 'cah'.",
      "For L, the tongue tip touches the ridge behind your top teeth. For R, it touches nothing.",
    ],
    passScore: 74,
    pool: [
      listen("right", "light", ["/raɪt/", "/laɪt/"]),
      listen("road", "load", ["/roʊd/", "/loʊd/"]),
      listen("rock", "lock", ["/rɑk/", "/lɑk/"]),
      listen("grass", "glass", ["/ɡræs/", "/ɡlæs/"]),
      listen("fry", "fly", ["/fraɪ/", "/flaɪ/"]),
      listen("crowd", "cloud", ["/kraʊd/", "/klaʊd/"]),
      word("right", "light", "/raɪt/", "lips round, tongue pulled back"),
      word("light", "right", "/laɪt/", "tongue tip up on the ridge"),
      word("grass", "glass", "/ɡræs/"),
      word("glass", "grass", "/ɡlæs/"),
      word("fry", "fly", "/fraɪ/"),
      word("crowd", "cloud", "/kraʊd/"),
      word("arrive", "alive", "/əˈraɪv/"),
      word("bird", undefined, "/bɝd/", "one long, strong 'er'"),
      phrase("Park the car in the yard.", "paRk · caR · yaRd — say every R"),
      phrase("Her first word was bird.", "her, first, word, bird — all share /ɝ/"),
      phrase("Turn right at the third corner.", "tuRn · Right · thiRd · coRneR"),
      phrase("I heard the weather report this morning.", "heaRd · weatheR · RepoRt · moRning"),
      phrase("The early bird gets the worm.", "eaRly · biRd · woRm — strong /ɝ/"),
      phrase("My brother works for a car rental company.", "brotheR · woRks · foR · caR · Rental"),
      choice(
        "Is the R in 'car' pronounced in American English?",
        ["Yes — always pronounce R after a vowel", "No — it's silent, like 'cah'"],
        0,
        "American English is rhotic. 'car' is /kɑr/ with a clear R at the end.",
        "car",
      ),
    ],
  }),
  defineLevel({
    id: "th-sounds",
    number: 4,
    phaseId: "sounds",
    title: "TH Sounds",
    subtitle: "think · this · three",
    skill: "TH /θ/ & /ð/",
    intro:
      "English has two TH sounds: voiceless /θ/ (think, three) — just air — and voiced /ð/ (this, mother) — the same position with your voice buzzing. Replacing them with S, T, D or Z changes the word.",
    tips: [
      "Put the tip of your tongue lightly between your teeth and blow air out.",
      "/θ/ think: no voice, just air. Touch your throat — it shouldn't vibrate.",
      "/ð/ this: same tongue position, but turn your voice on. You'll feel a buzz.",
      "think ≠ sink, three ≠ tree, they ≠ day — keep the tongue out.",
    ],
    passScore: 75,
    pool: [
      listen("think", "sink", ["/θɪŋk/", "/sɪŋk/"]),
      listen("three", "tree", ["/θri/", "/tri/"]),
      listen("thank", "tank", ["/θæŋk/", "/tæŋk/"]),
      listen("they", "day", ["/ðeɪ/", "/deɪ/"]),
      listen("then", "den", ["/ðɛn/", "/dɛn/"]),
      listen("mouth", "mouse", ["/maʊθ/", "/maʊs/"]),
      word("think", "sink", "/θɪŋk/", "tongue out, just air"),
      word("three", "tree", "/θri/", "tongue out, then R"),
      word("thank", "tank", "/θæŋk/"),
      word("thin", "tin", "/θɪn/"),
      word("they", "day", "/ðeɪ/", "tongue out, voice on"),
      word("then", "den", "/ðɛn/", "tongue out, voice on"),
      word("mouth", "mouse", "/maʊθ/", "end with tongue out"),
      word("path", "pass", "/pæθ/", "end with tongue out"),
      phrase("I think this is the third Thursday.", "θ: think, third, Thursday · ð: this, the"),
      phrase("Thank you, that was so thoughtful.", "θ: thank, thoughtful · ð: that"),
      phrase("My mother and father are together.", "ð in mother, father, together"),
      phrase("Breathe in through your mouth.", "ð: breathe · θ: through, mouth"),
      phrase("Both of them are over there.", "θ: both · ð: them, there"),
      phrase("They thought about it the whole month.", "ð: they, the · θ: thought, month"),
      choice(
        "'this' starts with which TH?",
        ["Voiced /ð/ — your throat buzzes", "Voiceless /θ/ — just air"],
        0,
        "Little grammar words (this, that, the, they, there) all use the voiced /ð/.",
        "this",
      ),
      choice(
        "'think' starts with which TH?",
        ["Voiced /ð/ — your throat buzzes", "Voiceless /θ/ — just air"],
        1,
        "'think', 'three', 'thank', 'thought' all use the voiceless /θ/ — only air.",
        "think",
      ),
    ],
  }),
  defineLevel({
    id: "flap-t",
    number: 5,
    phaseId: "signature",
    title: "The Flap T",
    subtitle: "water → WAH-der",
    skill: "Flap T /ɾ/",
    intro:
      "When a T sits between two vowel sounds, Americans turn it into a quick tap that sounds like a soft D: water → 'WAH-der', better → 'BEH-der'. It happens across words too: 'get it' → 'geh-dit'.",
    tips: [
      "Tap the tip of your tongue once, very quickly, on the ridge behind your top teeth.",
      "It happens between vowels (or after R) when the next syllable is unstressed: water, city, party.",
      "It does NOT happen at the start of a stressed syllable: 'attack' and 'return' keep a real T.",
      "Across words: 'a lot of' → 'a lodda', 'what is it' → 'wuh-di-zit'.",
    ],
    passScore: 75,
    pool: [
      word("water", undefined, "/ˈwɑɾɚ/", "WAH-der"),
      word("better", undefined, "/ˈbɛɾɚ/", "BEH-der"),
      word("city", undefined, "/ˈsɪɾi/", "SIH-dee"),
      word("butter", undefined, "/ˈbʌɾɚ/", "BUH-der"),
      word("party", undefined, "/ˈpɑrɾi/", "PAR-dee"),
      word("pretty", undefined, "/ˈprɪɾi/", "PRIH-dee"),
      word("computer", undefined, "/kəmˈpjuɾɚ/", "cum-PYOO-der"),
      phrase("Can I get a bottle of water?", "can I GEH-da BAH-dl of WAH-der?"),
      phrase("It's a little bit better.", "it's a LIH-dl bit BEH-der"),
      phrase("What a beautiful city!", "wuh-da BYOO-dih-ful SIH-dee"),
      phrase("I ate a lot of potatoes.", "I AY-da LAH-da puh-TAY-doze"),
      phrase("Put it on the computer.", "PUH-dit on the cum-PYOO-der"),
      phrase("Let it go.", "LEH-dit go"),
      phrase("My sister bought it on Saturday.", "BAH-dit on SAD-er-day"),
      phrase("The meeting starts at eight thirty.", "the MEE-ding starts at eight THIR-dee"),
      choice(
        "In 'water', the T sounds like…",
        ["A quick, light D", "A strong T with a puff of air", "It's silent"],
        0,
        "Between vowels, American T becomes a flap: WAH-der.",
        "water",
      ),
      choice(
        "Which word has a flap T?",
        ["city", "stop", "attack"],
        0,
        "In 'city' the T is between vowels and the next syllable is unstressed. In 'attack' the T starts a stressed syllable, so it stays a real T.",
      ),
      choice(
        "Which phrase has a flap T?",
        ["get it", "get some", "get back"],
        0,
        "'get it' → 'geh-dit': the T is followed by a vowel, so it flaps.",
      ),
    ],
  }),
  defineLevel({
    id: "endings",
    number: 6,
    phaseId: "signature",
    title: "Endings Matter",
    subtitle: "-ED and -S",
    skill: "-ED & -S endings",
    intro:
      "Dropping final sounds is one of the biggest clarity killers. Past-tense -ED has three sounds: /t/ (walked), /d/ (played), /ɪd/ (wanted). Plural -S has three too: /s/ (cats), /z/ (dogs), /ɪz/ (watches).",
    tips: [
      "-ED = /t/ after voiceless sounds (p, k, f, s, sh, ch): walked, stopped, laughed, watched.",
      "-ED = /d/ after voiced sounds: played, called, cleaned, loved.",
      "-ED = /ɪd/ only after T or D: wanted, needed, decided. It adds a syllable.",
      "Hold the final consonant — don't let it disappear. 'asked' = ask-t.",
    ],
    passScore: 76,
    pool: [
      choice("How does 'walked' end?", ["/t/ — walk-t", "/d/ — walk-d", "/ɪd/ — walk-id"], 0, "K is voiceless, so -ED = /t/: walkt.", "walked"),
      choice("How does 'played' end?", ["/t/", "/d/", "/ɪd/"], 1, "'play' ends in a voiced vowel, so -ED = /d/: playd.", "played"),
      choice("How does 'wanted' end?", ["/t/", "/d/", "/ɪd/"], 2, "After T or D, -ED adds a syllable: WAN-tid.", "wanted"),
      choice("How does 'watches' end?", ["/s/", "/z/", "/ɪz/"], 2, "After ch, sh, s, z, -ES adds a syllable: WATCH-iz.", "watches"),
      choice("How does 'dogs' end?", ["/s/", "/z/", "/ɪz/"], 1, "G is voiced, so -S = /z/: dogz.", "dogs"),
      word("walked", "walk", "/wɔkt/", "hold the final T"),
      word("played", "play", "/pleɪd/", "finish with a soft D"),
      word("asked", "ask", "/æskt/", "ask-t"),
      word("worked", "work", "/wɝkt/", "work-t"),
      word("cleaned", "clean", "/klind/", "clean-d"),
      word("wanted", "want", "/ˈwɑntɪd/", "WAN-tid"),
      word("cats", "cat", "/kæts/", "end with a hiss"),
      word("dogs", "dog", "/dɔɡz/", "end with a buzz"),
      phrase("I walked to the park yesterday.", "walk-t"),
      phrase("She played and laughed all night.", "play-d · laugh-t"),
      phrase("We needed more time.", "NEED-id"),
      phrase("He watched two movies last night.", "watch-t · movie-z"),
      phrase("My friend asked a good question.", "ask-t a good question"),
      phrase("The kids washed the dishes.", "kid-z · wash-t · DISH-iz"),
    ],
  }),
  defineLevel({
    id: "v-w-b",
    number: 7,
    phaseId: "signature",
    title: "V, W & B",
    subtitle: "very · west · berry",
    skill: "V / W / B",
    intro:
      "Many learners blend V, W and B. In American English they are three very different sounds: V uses your teeth on your lip, W uses rounded lips with no teeth, and B is a pop with both lips.",
    tips: [
      "V (very): top teeth gently touch your bottom lip, and your voice buzzes.",
      "W (west): round your lips like a kiss, then open — teeth never touch your lip.",
      "B (berry): press both lips together and pop them open.",
      "Slow it down at first: 'v-v-very well' — feel the buzz on your lip.",
    ],
    passScore: 76,
    pool: [
      listen("vest", "west"),
      listen("vine", "wine"),
      listen("berry", "very"),
      listen("boat", "vote"),
      listen("van", "ban"),
      listen("vet", "wet"),
      word("vest", "west", "/vɛst/", "teeth on lip"),
      word("west", "vest", "/wɛst/", "round lips, no teeth"),
      word("vine", "wine", "/vaɪn/", "teeth on lip"),
      word("wine", "vine", "/waɪn/", "round lips"),
      word("very", "berry", "/ˈvɛri/", "teeth on lip, buzz"),
      word("berry", "very", "/ˈbɛri/", "lips pop"),
      word("vote", "boat", "/voʊt/", "teeth on lip"),
      word("van", "ban", "/væn/", "teeth on lip"),
      phrase("We have a very good view.", "W: we · V: very, view"),
      phrase("Victor's wife wore a white vest.", "V: Victor, vest · W: wife, wore, white"),
      phrase("I will visit the village in November.", "V: visit, village, November · W: will"),
      phrase("Why would you wait?", "all W — round lips"),
      phrase("Seven violins played very well.", "V: seven, violins, very · W: well"),
      phrase("We went west in a van.", "W: we, went, west · V: van"),
    ],
  }),
  defineLevel({
    id: "word-stress",
    number: 8,
    phaseId: "rhythm",
    title: "Word Stress",
    subtitle: "PHO-to-graph · pho-TOG-ra-phy",
    skill: "Word stress",
    intro:
      "In English, one syllable in every word is louder, longer and higher. Put the stress in the wrong place and even perfect sounds can be misunderstood: PHO-to-graph, pho-TOG-ra-phy, pho-to-GRAPH-ic.",
    tips: [
      "Stressed syllables are longer, louder and higher in pitch.",
      "Unstressed vowels shrink to a soft 'uh' /ə/: ba-NA-na sounds like buh-NA-nuh.",
      "Many noun/verb pairs shift stress: a REC-ord (noun) · to re-CORD (verb).",
      "American stress can differ from British: ga-RAGE, ad-ver-TISE-ment.",
    ],
    passScore: 76,
    maxNonSpeaking: 4,
    pool: [
      stress("photograph", ["pho", "to", "graph"], 0),
      stress("photography", ["pho", "tog", "ra", "phy"], 1),
      stress("photographic", ["pho", "to", "graph", "ic"], 2),
      stress("banana", ["ba", "na", "na"], 1),
      stress("computer", ["com", "pu", "ter"], 1),
      stress("important", ["im", "por", "tant"], 1),
      stress("hotel", ["ho", "tel"], 1),
      stress("garage", ["ga", "rage"], 1, { label: "American stress" }),
      stress("economy", ["e", "con", "o", "my"], 1),
      stress("economic", ["e", "co", "nom", "ic"], 2),
      stress("record", ["rec", "ord"], 0, { label: "noun — a record", audioText: "She broke the record." }),
      stress("record", ["re", "cord"], 1, { label: "verb — to record", audioText: "Please record it." }),
      word("photography", undefined, "/fəˈtɑɡrəfi/", "fuh-TAH-gruh-fee"),
      word("comfortable", undefined, "/ˈkʌmftɚbəl/", "KUMF-ter-bul — 3 syllables"),
      word("vegetable", undefined, "/ˈvɛdʒtəbəl/", "VEJ-tuh-bul"),
      phrase("I took a photograph of the hotel.", "PHO-to-graph · ho-TEL"),
      phrase("She studies photography at the university.", "pho-TOG-ra-phy · u-ni-VER-si-ty"),
      phrase("Can you record this for me?", "re-CORD (verb)"),
      phrase("It's an important economic decision.", "im-POR-tant · e-co-NOM-ic · de-CI-sion"),
      phrase("This chair is really comfortable.", "KUMF-ter-bul"),
    ],
  }),
  defineLevel({
    id: "reductions",
    number: 9,
    phaseId: "rhythm",
    title: "Rhythm & Reductions",
    subtitle: "gonna · wanna · gotta",
    skill: "Rhythm & reductions",
    intro:
      "American English has a beat. Important words (nouns, verbs, adjectives) are strong; small words (to, and, for, can, of) get squished. That's where 'gonna', 'wanna' and 'gotta' come from.",
    tips: [
      "Stress content words and glide over the rest: I WANT to BUY a CAR.",
      "going to → gonna · want to → wanna · got to → gotta.",
      "and → 'n · to → tə · for → fər · of → ə: rock 'n' roll, a cup ə coffee.",
      "'can' is weak (kən) and 'can't' is strong (kænt) — that's how Americans tell them apart.",
    ],
    passScore: 77,
    pool: [
      choice(
        "How do Americans usually say 'going to' in casual speech?",
        ["gonna", "go-ing too", "goin-tah"],
        0,
        "'I'm going to call you' → 'I'm gonna call you.' It's normal, even in professional speech.",
      ),
      choice(
        "In 'I can go', the word 'can' sounds like…",
        ["kən — short and weak", "kæn — strong and clear"],
        0,
        "Positive 'can' is reduced. 'Can't' keeps a full, stressed vowel: I CAN'T go.",
        "I can go.",
      ),
      choice(
        "Which words are stressed in 'I want to buy a car'?",
        ["WANT, BUY, CAR", "I, TO, A", "Every word equally"],
        0,
        "Content words (verbs, nouns) carry the beat; function words shrink.",
        "I want to buy a car.",
      ),
      choice(
        "'a cup of coffee' usually sounds like…",
        ["a CUP-uh COF-fee", "a CUP OFF COF-fee"],
        0,
        "'of' reduces to a tiny 'uh' between consonants.",
        "a cup of coffee",
      ),
      phrase("I'm gonna grab some coffee.", "I'm GONna GRAB some COFfee"),
      phrase("Do you wanna come with us?", "d'ya WANna COME with us?"),
      phrase("I've gotta go now.", "I've GOTta GO NOW"),
      phrase("It's kinda cold outside.", "it's KINda COLD outSIDE"),
      phrase("Salt and pepper, please.", "SALT 'n' PEPper, PLEASE"),
      phrase("I can do it, but I can't do it today.", "I kən DO it, but I CAN'T do it toDAY"),
      phrase("What do you want to do?", "WHAD-da-ya WAN-na DO?"),
      phrase("Let's have a cup of coffee.", "let's HAVE a CUP-uh COFfee"),
      phrase("I'm going to the store for some bread.", "I'm GOing tə the STORE fər some BREAD"),
      phrase("She's looking for her keys.", "she's LOOKing fər her KEYS"),
    ],
  }),
  defineLevel({
    id: "intonation",
    number: 10,
    phaseId: "rhythm",
    title: "Melody",
    subtitle: "Rising ↗ and falling ↘",
    skill: "Intonation",
    intro:
      "Your voice's melody carries meaning. Statements and WH-questions (what, where, how) fall at the end ↘. Yes/no questions rise ↗. A flat melody can sound bored or rude — even with perfect sounds.",
    tips: [
      "Statements fall at the end: I'm coming. ↘",
      "Yes/no questions rise at the end: Are you coming? ↗",
      "WH-questions usually fall: Where are you from? ↘",
      "Exaggerate at first — the pitch graph shows exactly what your voice did.",
    ],
    passScore: 72,
    pool: [
      tone("Are you coming?", "rise"),
      tone("I'm coming.", "fall"),
      tone("Do you like coffee?", "rise"),
      tone("I really like coffee.", "fall"),
      tone("Where are you from?", "fall", "WH-questions fall, even though they're questions."),
      tone("Is this your bag?", "rise"),
      tone("What time is it?", "fall", "WH-questions fall."),
      tone("Can you help me?", "rise"),
      tone("That's amazing.", "fall"),
      tone("Did you finish the report?", "rise"),
      tone("I'll see you tomorrow.", "fall"),
      tone("How was your weekend?", "fall", "WH-questions fall."),
      tone("Is it ready?", "rise"),
      choice(
        "'Where are you from?' usually ends…",
        ["Falling ↘", "Rising ↗"],
        0,
        "WH-questions (who, what, where, when, why, how) normally fall at the end.",
        "Where are you from?",
      ),
      choice(
        "'Are you hungry?' usually ends…",
        ["Falling ↘", "Rising ↗"],
        1,
        "Yes/no questions rise at the end.",
        "Are you hungry?",
      ),
    ],
  }),
  defineLevel({
    id: "linking",
    number: 11,
    phaseId: "conversation",
    title: "Linking & Flow",
    subtitle: "pick it up → pi-ki-tup",
    skill: "Connected speech",
    intro:
      "Native speakers don't pause between words — they link them. A final consonant jumps onto the next vowel ('pick it up' → 'pi-ki-tup'), and some words blend: 'did you' → 'didja', 'don't know' → 'dunno'.",
    tips: [
      "Consonant + vowel: link them. 'turn it off' → 'tur-ni-toff'.",
      "D + Y → J: 'did you' → 'didja', 'would you' → 'wouldja'.",
      "T + Y → CH: 'don't you' → 'don-chu', 'what's your' → 'wha-chur'.",
      "Think of each phrase as one long word.",
    ],
    passScore: 78,
    pool: [
      phrase("Pick it up.", "pi-ki-tup"),
      phrase("Turn it off.", "tur-ni-toff"),
      phrase("Did you eat yet?", "DID-ja EAT yet?"),
      phrase("Would you like some?", "WOOD-ja LIKE some?"),
      phrase("I don't know.", "I dunno"),
      phrase("Let me check.", "LEM-me CHECK"),
      phrase("Give me a minute.", "GIM-me a MIN-it"),
      phrase("What are you up to?", "wuh-der-ya UP-tə?"),
      phrase("Come on in.", "kuh-mah-NIN"),
      phrase("Check it out.", "che-ki-DOUT"),
      phrase("Hold on a second.", "hol-da-na SEC-und"),
      phrase("Don't you like it?", "DON-chu LI-kit?"),
      choice(
        "'Did you' in fast American speech often sounds like…",
        ["didja", "did-yoo", "dee-you"],
        0,
        "D + Y blends into a J sound: 'Didja see that?'",
        "Did you see that?",
      ),
      choice(
        "'Check it out' sounds most like…",
        ["che-ki-DOUT", "check… it… out"],
        0,
        "Linking plus a flap T: the K jumps to 'it', and the T between vowels flaps.",
        "Check it out.",
      ),
    ],
  }),
  defineLevel({
    id: "conversation",
    number: 12,
    phaseId: "conversation",
    title: "Real Conversations",
    subtitle: "Coffee shop, work, small talk",
    skill: "Everyday conversation",
    intro:
      "Time to put it all together. These are sentences Americans say every day — at a coffee shop, at work, and with friends. Focus on flow, rhythm and melody, not just individual sounds.",
    tips: [
      "Read the whole sentence first, then say it in one smooth breath.",
      "Use everything: flap T, strong R, reductions, linking, and the right melody.",
      "Listen at normal speed, then try to match the model's rhythm.",
      "Compare your recording with the model — the gap is your next improvement.",
    ],
    passScore: 80,
    pool: [
      phrase("Hi, I'd like a medium latte with oat milk, please."),
      phrase("Nice to meet you. I'm from out of town.", "NICE tə MEET-cha · ow-də TOWN"),
      phrase("Could we push the meeting to Thursday afternoon?", "COOD-we · MEE-ding · af-ter-NOON"),
      phrase("What have you been up to lately?", "WHAD-av-ya been UP-tə LATE-ly?"),
      phrase("I'm gonna head out. Talk to you later!", "LAY-der"),
      phrase("Sorry, could you say that one more time?"),
      phrase("It was a pretty long day at work.", "PRIH-dee LONG DAY at WORK"),
      phrase("Let's get started with the first item on the agenda.", "GEH-started"),
      phrase("Can I get the check, please?", "kən-I GET the CHECK"),
      phrase("Traffic was terrible this morning."),
      phrase("I'll text you when I get there."),
      tone("Do you want to grab lunch later?", "rise"),
      tone("What do you do for work?", "fall", "WH-question — fall at the end."),
      tone("I'm really glad you could make it.", "fall"),
    ],
  }),
];

/** Both courses: accent (LEVELS) and Clear & Confident. */
export const ALL_LEVELS: Level[] = [...LEVELS, ...CONFIDENT_LEVELS];

export const LEVEL_BY_ID: Record<string, Level> = Object.fromEntries(
  ALL_LEVELS.map((l) => [l.id, l]),
);

export const trackOf = (level: Level): Track => level.track ?? "accent";

/** One course's levels and phases, in course order. */
export const levelsOf = (track: Track): Level[] => (track === "confident" ? CONFIDENT_LEVELS : LEVELS);
export const phasesOf = (track: Track): Phase[] => (track === "confident" ? CONFIDENT_PHASES : PHASES);

export function levelForExerciseId(exerciseId: string): Level | undefined {
  const levelId = exerciseId.slice(0, exerciseId.lastIndexOf("-"));
  return LEVEL_BY_ID[levelId];
}

export function phaseOf(level: Level): Phase {
  return phasesOf(trackOf(level)).find((p) => p.id === level.phaseId)!;
}

export const LANGUAGES = [
  { id: "en", name: "English", native: "English", code: "EN", available: true },
  { id: "es", name: "Spanish", native: "Español", code: "ES", available: false },
  { id: "fr", name: "French", native: "Français", code: "FR", available: false },
  { id: "de", name: "German", native: "Deutsch", code: "DE", available: false },
] as const;

export const ACCENTS = [
  {
    id: "en-US",
    name: "American",
    region: "General American",
    flag: "🇺🇸",
    description: "The neutral accent of US film, TV and business.",
    available: true,
  },
  {
    id: "en-GB",
    name: "British",
    region: "Received Pronunciation",
    flag: "🇬🇧",
    description: "Classic Southern British English.",
    available: false,
  },
  {
    id: "en-AU",
    name: "Australian",
    region: "General Australian",
    flag: "🇦🇺",
    description: "Everyday Australian English.",
    available: false,
  },
] as const;

export const DAILY_GOALS = [
  { xp: 50, label: "Casual", detail: "1 lesson a day · ~5 min" },
  { xp: 100, label: "Regular", detail: "2 lessons a day · ~10 min" },
  { xp: 150, label: "Serious", detail: "3 lessons a day · ~15 min" },
  { xp: 250, label: "Intense", detail: "4+ lessons a day · ~20 min" },
] as const;
