/**
 * Lining up a recognizer's word timings with the audio we actually have.
 *
 * In a live call the recognizer's word timings are right relative to each other, but its clock
 * can fall behind the audio it was sent (seen in testing: every word ~15 s early, so the cut-out
 * answer was silence). These helpers find where the words really are by sliding their pattern
 * over the audio's loudness.
 */

/** 20 ms frames. */
export const FRAME_SECONDS = 0.02;

/** Loudness (RMS) of each frame of 16-bit audio. */
export function frameEnergy(pcm: Int16Array, sampleRate: number): Float32Array {
  const size = Math.max(1, Math.round(sampleRate * FRAME_SECONDS));
  const out = new Float32Array(Math.floor(pcm.length / size));
  for (let f = 0; f < out.length; f++) {
    let sum = 0;
    for (let i = f * size; i < (f + 1) * size; i++) sum += pcm[i] * pcm[i];
    out[f] = Math.sqrt(sum / size);
  }
  return out;
}

export interface TimedWord {
  offset: number;
  duration: number;
}

/**
 * How many seconds to move the words (between `minShift` and `maxShift`) so they sit on the audio's
 * loud parts. `energy[0]` is at `energyStart` seconds. Each position is scored by the mean loudness
 * under the words minus half the mean loudness in the gaps between them, so the pattern of the
 * speech matters, not just where it's loud. When 0 is in range, the recognizer's own timing is
 * kept unless the audio there is clearly quieter than at the best fit. With no speech anywhere,
 * the move closest to 0 is returned.
 */
export function timingShift(words: TimedWord[], energy: Float32Array, energyStart: number, maxShift: number, minShift = 0): number {
  const nearestZero = Math.min(Math.max(0, minShift), maxShift);
  if (!words.length || !energy.length || maxShift < minShift) return nearestZero;
  const first = words[0].offset;
  const last = words[words.length - 1];
  const span = Math.ceil((last.offset + last.duration - first) / FRAME_SECONDS);
  if (span <= 0) return nearestZero;
  // 1 under a word, 0 in a gap, over the answer's span (relative to the first word).
  const mask = new Uint8Array(span);
  for (const w of words) {
    const a = Math.max(0, Math.floor((w.offset - first) / FRAME_SECONDS));
    const b = Math.min(span, Math.ceil((w.offset + w.duration - first) / FRAME_SECONDS));
    for (let i = a; i < b; i++) mask[i] = 1;
  }
  const inWords = mask.reduce((n, m) => n + m, 0);
  const inGaps = span - inWords;
  if (!inWords) return nearestZero;

  const base = Math.round((first - energyStart) / FRAME_SECONDS);
  const score = (shiftFrames: number): number | null => {
    const at = base + shiftFrames;
    if (at < 0 || at + span > energy.length) return null;
    let words = 0;
    let gaps = 0;
    for (let i = 0; i < span; i++) {
      if (mask[i]) words += energy[at + i];
      else gaps += energy[at + i];
    }
    return words / inWords - (inGaps ? (0.5 * gaps) / inGaps : 0);
  };

  const lo = Math.ceil(minShift / FRAME_SECONDS);
  const hi = Math.floor(maxShift / FRAME_SECONDS);
  let best: number | null = null;
  let bestScore = -Infinity;
  for (let s = lo; s <= hi; s++) {
    const v = score(s);
    if (v !== null && v > bestScore) {
      best = s;
      bestScore = v;
    }
  }
  if (best === null || bestScore <= 0) return nearestZero;
  // Trust the recognizer unless its spot is much quieter than the best fit (silence or background noise).
  if (lo <= 0 && hi >= 0) {
    const atZero = score(0);
    if (atZero !== null && atZero >= 0.35 * bestScore) return 0;
  }
  return best * FRAME_SECONDS;
}
