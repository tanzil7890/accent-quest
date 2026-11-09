import confetti from "canvas-confetti";

/*
 * Confetti for wins. canvas-confetti's default instance draws in a Web Worker on an
 * offscreen canvas, which throws in some embedded browsers (and when React runs effects
 * twice in development). Drawing on the main thread is plenty for a short burst.
 */

let fire: confetti.CreateTypes | null = null;

export function celebrate(options: confetti.Options) {
  if (typeof window === "undefined") return;
  try {
    fire ??= confetti.create(undefined, { resize: true, useWorker: false });
    void fire({ disableForReducedMotion: true, ...options });
  } catch {
    // Decoration only: never let it break the page.
  }
}
