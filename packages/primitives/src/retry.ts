import type { Backoff } from "./types.js";

const BASE_MS = 250;

/** Manifest-declared retry, honoured inside the primitive. */
export async function withRetry<T>(
  attempts: number,
  backoff: Backoff,
  fn: (attempt: number) => Promise<T>,
): Promise<T> {
  const max = Math.max(1, attempts);
  let lastErr: unknown;
  for (let attempt = 1; attempt <= max; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err;
      if (attempt === max) break;
      const delay =
        backoff === "none" ? 0 :
        backoff === "linear" ? BASE_MS * attempt :
        BASE_MS * 2 ** (attempt - 1);
      if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}
