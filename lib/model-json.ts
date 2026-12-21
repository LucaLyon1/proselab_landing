/**
 * Parse a JSON object out of a model response.
 *
 * Models sometimes wrap JSON in markdown code fences, or add a short preamble
 * or trailing remark, even when asked for raw JSON. Try the raw text first,
 * then the text with fences stripped, then the outermost {...} span.
 */
export function parseModelJson<T = unknown>(rawText: string): T {
  const trimmed = rawText.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  const candidates = [trimmed, unfenced];

  const firstBrace = unfenced.indexOf("{");
  const lastBrace = unfenced.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(unfenced.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === "object") {
        return parsed as T;
      }
    } catch {
      // Try the next candidate.
    }
  }

  throw new Error(
    `Model response was not valid JSON: ${rawText.slice(0, 120)}`,
  );
}

/** Coerce a traits value (array or comma-separated string) into a string array. */
export function toTraitList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof value === "string") {
    return value
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
  }
  return [];
}

/** Basic email sanity check before calling Loops. */
export function isValidEmail(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) &&
    value.trim().length <= 254
  );
}
