import { AIError } from "./provider";

export const RETRYABLE_STATUS = new Set([408, 409, 429, 500, 502, 503, 504, 529]);
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * POSTs JSON with a timeout and bounded retries (exponential backoff) on transient failures.
 * Error messages never include the response body, which can echo request content.
 */
export async function postJSON(
  url: string,
  init: { headers: Record<string, string>; body: unknown; timeoutMs?: number; providerLabel: string },
  maxAttempts = 3,
): Promise<unknown> {
  const body = JSON.stringify(init.body);
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 30_000);
    try {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...init.headers }, body, signal: controller.signal });
      if (res.ok) return await res.json();
      if (RETRYABLE_STATUS.has(res.status) && attempt < maxAttempts) {
        await sleep(400 * 2 ** (attempt - 1));
        continue;
      }
      const hint =
        res.status === 429 ? " (rate limit reached — free tiers are limited)"
        : res.status === 404 ? " (model not found — check the model name in your environment variables)"
        : res.status === 401 || res.status === 403 ? " (API key rejected)"
        : "";
      throw new AIError(`${init.providerLabel} returned HTTP ${res.status}${hint}.`, "provider");
    } catch (e) {
      if (e instanceof AIError) throw e;
      if (e instanceof Error && e.name === "AbortError") {
        if (attempt < maxAttempts) continue;
        throw new AIError(`${init.providerLabel} timed out.`, "timeout");
      }
      if (attempt < maxAttempts) {
        await sleep(400 * 2 ** (attempt - 1));
        continue;
      }
      throw new AIError(`Could not reach ${init.providerLabel}.`, "provider");
    } finally {
      clearTimeout(timer);
    }
  }
  throw new AIError(`${init.providerLabel} failed.`, "provider");
}
