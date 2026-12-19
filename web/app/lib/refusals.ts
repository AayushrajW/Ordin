/**
 * Why the API refused what was typed (a 422), as one of this app's own codes.
 *
 * Only the error's `type` is read, never its message or any value: the API does not echo
 * what was typed, and nothing from a response body reaches a screen (invariant 12).
 */
export const FULL_AADHAAR =
  "That text holds a full Aadhaar number. Write only its last four digits. Nothing was saved.";

export async function typedRefusal(response: Response, otherwise: string): Promise<string> {
  const body = (await response.json().catch(() => null)) as { detail?: unknown } | null;
  const errors = Array.isArray(body?.detail) ? (body.detail as { type?: unknown }[]) : [];
  return errors.some((e) => e?.type === "full_aadhaar") ? "fullaadhaar" : otherwise;
}
