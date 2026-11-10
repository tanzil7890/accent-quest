/**
 * Streaming downsampler: browser mic audio (44.1/48/96 kHz float) → 16 kHz 16-bit PCM,
 * the format Azure Speech expects. Box-averaging each output window doubles as a simple
 * low-pass filter, which is plenty for speech. Keeps its fractional position across calls
 * so consecutive frames join seamlessly.
 */
export function createPcm16Resampler(inputRate: number, outputRate = 16_000) {
  const ratio = inputRate / outputRate;
  let offset = 0;
  return (input: Float32Array): Int16Array => {
    const out = new Int16Array(Math.ceil((input.length - offset) / ratio) + 1);
    let n = 0;
    while (offset + ratio <= input.length) {
      const start = Math.max(0, Math.floor(offset));
      const end = Math.max(start + 1, Math.floor(offset + ratio));
      let sum = 0;
      for (let k = start; k < end; k++) sum += input[k];
      const v = Math.max(-1, Math.min(1, sum / (end - start)));
      out[n++] = v < 0 ? v * 0x8000 : v * 0x7fff;
      offset += ratio;
    }
    offset -= input.length;
    return out.subarray(0, n);
  };
}

/** 16-bit PCM samples → floats in [-1, 1) (what the pitch tracker reads). */
export function pcm16ToFloat32(pcm: Int16Array): Float32Array {
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] / 0x8000;
  return out;
}
