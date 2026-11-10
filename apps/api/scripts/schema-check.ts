/*
 * Checks a value against a schema in src/generated/api-schemas.json — used by the tests to
 * prove that what the server really returns matches what the OpenAPI description promises.
 *
 * Stricter than the published schemas: here an object may not carry fields its schema
 * doesn't list, so a field missing from a type is caught (published schemas allow extra
 * fields so adding one never breaks an installed app).
 */
import Ajv2020 from "ajv/dist/2020.js";
import schemas from "../src/generated/api-schemas.json";

type Schema = Record<string, unknown>;

function strict(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strict);
  if (!node || typeof node !== "object") return node;
  const out: Schema = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === "discriminator") continue; // oneOf already tells the members apart
    out[k] = strict(v);
  }
  if (out.properties && out.additionalProperties === undefined) out.additionalProperties = false;
  return out;
}

const ID = "https://accent-quest.local/api.json";
const ajv = new Ajv2020({ strict: false, allErrors: true });
ajv.addSchema({ $id: ID, components: { schemas: strict(schemas) } });

/** Problems with `value` as a `name` (empty when it matches). */
export function schemaErrors(name: keyof typeof schemas, value: unknown): string[] {
  const validate = ajv.getSchema(`${ID}#/components/schemas/${name}`);
  if (!validate) return [`no schema ${name}`];
  if (validate(value)) return [];
  return (validate.errors ?? []).slice(0, 5).map((e) => `${e.instancePath || "/"} ${e.message}${e.params && "additionalProperty" in e.params ? `: ${e.params.additionalProperty}` : ""}`);
}
