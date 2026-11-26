/*
 * Generates the JSON Schemas in the OpenAPI description (GET /v1/openapi.json) into
 * src/generated/api-schemas.json:
 *  - every response, from the TypeScript types the server uses (packages/core/src/api-types.ts),
 *  - every request body, from the zod schemas the server validates with (core/contract.ts).
 * So the iPhone app's generated Swift models match what the server really sends and accepts.
 *
 *   npm run schemas            (from the repo root, after changing a response type)
 *
 * `npm test` fails if the file is out of date; `npm run smoke` checks real responses
 * against it.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createGenerator } from "ts-json-schema-generator";
import { z } from "zod";
import { API_TYPES } from "@accent-quest/core/api-types";
import { CoachRequestSchema } from "@accent-quest/core/coach-types";
import {
  InterviewRequestSchema,
  LessonAdaptSchema,
  LessonRequestSchema,
  OnboardingSchema,
  ProfilePatchSchema,
  RecordSessionSchema,
  RoleplayRequestSchema,
  SpeechClientMessageSchema,
  SpeechStartSchema,
  PhraseReviewSchema,
  TutorClientMessageSchema,
  TutorCourseSchema,
  TutorGoalSchema,
  TutorSettingsSchema,
  TutorStartSchema,
} from "@accent-quest/core/contract";

type Schema = Record<string, unknown>;

const here = path.dirname(fileURLToPath(import.meta.url));
const CORE = path.join(here, "..", "..", "..", "packages", "core");
export const SCHEMAS_FILE = path.join(here, "..", "src", "generated", "api-schemas.json");

export function buildSchemas(): Record<string, Schema> {
  const generator = createGenerator({
    path: path.join(CORE, "src", "api-types.ts"),
    tsconfig: path.join(CORE, "tsconfig.json"),
    skipTypeCheck: true,
    expose: "export",
    topRef: true,
    jsDoc: "extended",
    // Published schemas allow extra fields, so adding one never breaks an installed app.
    additionalProperties: true,
  });
  const defs: Record<string, Schema> = {};
  for (const type of API_TYPES) Object.assign(defs, generator.createSchema(type).definitions as Record<string, Schema>);
  for (const [name, schema] of Object.entries(REQUESTS)) {
    const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Schema;
    delete json.$schema;
    defs[name] = json;
  }
  for (const [name, schema] of Object.entries(defs)) addDiscriminator(defs, name, schema);
  const sorted = Object.fromEntries(Object.entries(defs).sort(([a], [b]) => a.localeCompare(b)));
  return JSON.parse(JSON.stringify(sorted).replaceAll("#/definitions/", "#/components/schemas/")) as Record<string, Schema>;
}

/** Request bodies (and speech-stream messages the client sends), by name. */
const REQUESTS: Record<string, z.ZodType> = {
  OnboardingRequest: OnboardingSchema,
  ProfilePatch: ProfilePatchSchema,
  RecordSession: RecordSessionSchema,
  CoachRequest: CoachRequestSchema,
  InterviewRequest: InterviewRequestSchema,
  RoleplayRequest: RoleplayRequestSchema,
  LessonRequest: LessonRequestSchema,
  LessonAdapt: LessonAdaptSchema,
  SpeechStart: SpeechStartSchema,
  SpeechClientMessage: SpeechClientMessageSchema,
  TutorStart: TutorStartSchema,
  TutorClientMessage: TutorClientMessageSchema,
  TutorGoal: TutorGoalSchema,
  TutorCourse: TutorCourseSchema,
  PhraseReview: PhraseReviewSchema,
  TutorSettingsUpdate: TutorSettingsSchema,
};

const pascal = (s: string) => s.replace(/(^|[-_ ])(\w)/g, (_, __, c: string) => c.toUpperCase());

/**
 * A union of objects told apart by one field (`kind`, `type`…) becomes `oneOf` with a
 * `discriminator`, which Swift turns into an enum. Inline members get their own names
 * (SpeechServerMessage + "ready" → SpeechServerMessageReady).
 */
function addDiscriminator(defs: Record<string, Schema>, name: string, schema: Schema) {
  const members = (schema.anyOf ?? schema.oneOf) as Schema[] | undefined;
  if (!members || members.length < 2) return;
  const resolve = (m: Schema): Schema | null => {
    if (typeof m.$ref === "string") return defs[m.$ref.replace("#/definitions/", "")] ?? null;
    return m.type === "object" ? m : null;
  };
  const objects = members.map(resolve);
  if (objects.some((o) => !o || o.type !== "object")) return;
  const constOf = (o: Schema, key: string) => {
    const p = (o.properties as Record<string, Schema> | undefined)?.[key];
    const required = (o.required as string[] | undefined) ?? [];
    return p && typeof p.const === "string" && required.includes(key) ? p.const : null;
  };
  const key = Object.keys((objects[0]!.properties as Record<string, Schema>) ?? {}).find((k) =>
    objects.every((o) => constOf(o!, k) !== null),
  );
  if (!key) return;
  const values = objects.map((o) => constOf(o!, key)!);
  if (new Set(values).size !== values.length) return; // not a clean tag (e.g. two "result" shapes)
  const mapping: Record<string, string> = {};
  const oneOf = members.map((m, i) => {
    let ref = m.$ref as string | undefined;
    if (!ref) {
      const hoisted = `${name}${pascal(values[i])}`;
      defs[hoisted] = m;
      ref = `#/definitions/${hoisted}`;
    }
    mapping[values[i]] = ref;
    return { $ref: ref };
  });
  delete schema.anyOf;
  delete schema.oneOf;
  schema.oneOf = oneOf;
  schema.discriminator = { propertyName: key, mapping };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const schemas = buildSchemas();
  writeFileSync(SCHEMAS_FILE, JSON.stringify(schemas, null, 2) + "\n");
  console.log(`${Object.keys(schemas).length} schemas → ${path.relative(process.cwd(), SCHEMAS_FILE)}`);
}
