export interface PitchPoint {
  /** ms since recording started */
  t: number;
  /** Hz */
  f: number;
}

export interface ContourAnalysis {
  pattern: "rise" | "fall" | "flat" | "unknown";
  /** End-of-utterance pitch change in semitones (positive = rising). */
  delta: number;
  /** Smoothed contour in semitones relative to the speaker's median, for drawing. */
  contour: { t: number; st: number }[];
}

const MIN_HZ = 70;
const MAX_HZ = 420;

/**
 * Normalised autocorrelation pitch detector. Returns null for silence or
 * unvoiced frames. Picks the first strong peak to avoid octave-down errors.
 */
export function detectPitch(buf: Float32Array, sampleRate: number): number | null {
  const size = buf.length;
  let rms = 0;
  for (let i = 0; i < size; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / size);
  if (rms < 0.012) return null;

  const minLag = Math.floor(sampleRate / MAX_HZ);
  const maxLag = Math.min(Math.floor(sampleRate / MIN_HZ), size - 1);
  const window = size - maxLag;
  const corr = new Float32Array(maxLag + 1);
  let best = 0;

  let e0 = 0;
  for (let i = 0; i < window; i++) e0 += buf[i] * buf[i];

  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    let e1 = 0;
    for (let i = 0; i < window; i++) {
      const b = buf[i + lag];
      sum += buf[i] * b;
      e1 += b * b;
    }
    const c = sum / Math.sqrt(e0 * e1 || 1);
    corr[lag] = c;
    if (c > best) best = c;
  }
  if (best < 0.75) return null;

  for (let lag = minLag + 1; lag < maxLag; lag++) {
    const c = corr[lag];
    if (c >= best * 0.92 && c >= corr[lag - 1] && c >= corr[lag + 1]) {
      // Parabolic interpolation for sub-sample precision.
      const a = corr[lag - 1];
      const b = corr[lag + 1];
      const shift = (a - b) / (2 * (a - 2 * c + b) || 1);
      return sampleRate / (lag + (Number.isFinite(shift) ? shift : 0));
    }
  }
  return null;
}

/** Pitch frame length in seconds (2048 samples at 48 kHz, the length the website has always used). */
export const PITCH_FRAME_SECONDS = 2048 / 48_000;

/**
 * Pitch track of a live stream. Feed audio in chunks of any size: it is cut into fixed
 * frames, so each point's time follows the audio clock (ms since the first sample) and
 * lines up with the speech scorer's word timings for the same audio.
 */
export function createPitchTracker(sampleRate: number) {
  const size = Math.round(sampleRate * PITCH_FRAME_SECONDS);
  const frame = new Float32Array(size);
  const points: PitchPoint[] = [];
  let fill = 0;
  let frames = 0;
  return {
    points,
    push(samples: Float32Array) {
      for (let i = 0; i < samples.length; i++) {
        frame[fill++] = samples[i];
        if (fill < size) continue;
        const t = (frames++ * size * 1000) / sampleRate;
        const f = detectPitch(frame, sampleRate);
        if (f) points.push({ t, f });
        fill = 0;
      }
    },
  };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);

/**
 * Classify the end of an utterance as rising or falling by comparing the final
 * stretch of voiced pitch with the body of the sentence (in semitones, so it
 * works the same for low and high voices).
 */
export function analyzeContour(points: PitchPoint[]): ContourAnalysis {
  if (points.length < 8) return { pattern: "unknown", delta: 0, contour: [] };

  const med = median(points.map((p) => p.f));
  // Semitones relative to the median; drop octave jumps and other outliers.
  const st = points
    .map((p) => ({ t: p.t, st: 12 * Math.log2(p.f / med) }))
    .filter((p) => Math.abs(p.st) < 9);
  if (st.length < 8) return { pattern: "unknown", delta: 0, contour: [] };

  // 5-point median smoothing.
  const smooth = st.map((p, i) => ({
    t: p.t,
    st: median(st.slice(Math.max(0, i - 2), i + 3).map((q) => q.st)),
  }));

  const n = smooth.length;
  const body = smooth.slice(Math.floor(n * 0.2), Math.floor(n * 0.65)).map((p) => p.st);
  const tail = smooth.slice(Math.floor(n * 0.78)).map((p) => p.st);
  const tailPeak = tail.length ? Math.max(...tail) : 0;
  const tailLow = tail.length ? Math.min(...tail) : 0;
  const bodyMean = mean(body);
  const tailMean = mean(tail);

  // Use the more extreme of the tail's mean and its endpoint so short final glides count.
  const rise = Math.max(tailMean, (tailMean + tailPeak) / 2) - bodyMean;
  const fall = Math.min(tailMean, (tailMean + tailLow) / 2) - bodyMean;
  const delta = Math.abs(rise) > Math.abs(fall) ? rise : fall;

  const pattern = delta >= 1.5 ? "rise" : delta <= -1.2 ? "fall" : "flat";
  return { pattern, delta: Math.round(delta * 10) / 10, contour: smooth };
}
