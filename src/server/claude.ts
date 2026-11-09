import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { config } from "./config";

/*
 * Structured Claude calls for writing practice material and interview questions, and for
 * labelling the structure of Clear & Confident answers. Claude never picks a score: it
 * writes, or returns labels that fixed rules turn into numbers (lib/speaking.ts).
 * Everything it writes for practice is checked against the pronunciation dictionary
 * before a learner sees it.
 */

export const CONTENT_MODEL = "claude-opus-5-5";

export class ClaudeUnavailable extends Error {}

export async function structured<T>(
  schema: z.ZodType<T>,
  opts: { system: string; user: string; maxTokens?: number; effort?: "low" | "medium" | "high" },
): Promise<T> {
  const apiKey = config.anthropicKey();
  if (!apiKey) throw new ClaudeUnavailable("ANTHROPIC_API_KEY is not set");
  const client = new Anthropic({ apiKey });
  const response = await client.beta.messages.parse({
    model: CONTENT_MODEL,
    max_tokens: opts.maxTokens ?? 4000,
    // If a request is declined by a safety classifier, retry it on a fallback model.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: opts.effort ?? "low", format: betaZodOutputFormat(schema) },
    system: opts.system,
    messages: [{ role: "user", content: opts.user }],
  });
  if (response.stop_reason === "refusal" || !response.parsed_output) throw new ClaudeUnavailable("No usable answer");
  return response.parsed_output as T;
}
