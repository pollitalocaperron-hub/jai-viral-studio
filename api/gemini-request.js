const RETRYABLE_GEMINI_STATUSES = new Set([500, 502, 503, 504]);

export function parseGeminiRetryAfter(response, message = "") {
  const headers = response?.headers;
  const parseDuration = value => {
    const match = String(value || "").trim().match(/^(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|sec(?:onds?)?|m|min(?:utes?)?|h|hours?)?$/i);
    if (!match) return null;
    const amount = Number(match[1]), unit = String(match[2] || "s").toLowerCase();
    const seconds = /^ms|millisecond/.test(unit) ? amount / 1000 : /^m|min/.test(unit) ? amount * 60 : /^h|hour/.test(unit) ? amount * 3600 : amount;
    return Number.isFinite(seconds) && seconds > 0 ? Math.max(1, Math.ceil(seconds)) : null;
  };
  const retryAfter = headers?.get("retry-after");
  if (retryAfter) {
    const seconds = parseDuration(retryAfter);
    if (seconds) return seconds;
    const dateSeconds = Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000);
    if (Number.isFinite(dateSeconds) && dateSeconds > 0) return dateSeconds;
  }
  const retryAfterMs = Number(headers?.get("retry-after-ms"));
  if (Number.isFinite(retryAfterMs) && retryAfterMs > 0) return Math.max(1, Math.ceil(retryAfterMs / 1000));
  const resets = ["x-ratelimit-reset-requests", "x-ratelimit-reset-tokens", "x-ratelimit-reset"]
    .map(name => parseDuration(headers?.get(name))).filter(Boolean);
  if (resets.length) return Math.max(...resets);
  const messageMatch = String(message).match(/(?:retry|try again|in)\s*(?:after|in)?\s*(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|sec(?:onds?)?|m|min(?:utes?)?)?/i);
  if (messageMatch) return parseDuration(messageMatch[1] + (messageMatch[2] || "s"));
  return null;
}

export async function fetchGeminiWithRetry(request, options = {}) {
  if (typeof request !== "function") throw new TypeError("Gemini request callback is required.");
  const now = options.now || (() => Date.now());
  const sleep = options.sleep || (milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)));
  const random = options.random || Math.random;
  const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 30000);
  const budgetMs = Math.max(2000, Math.min(60000, Number(options.budgetMs) || timeoutMs + 4000));
  const maxAttempts = Math.max(1, Math.min(4, Math.floor(Number(options.maxAttempts) || 3)));
  const minimumHeadroomMs = Math.max(500, Number(options.minimumHeadroomMs) || 1500);
  const deadline = now() + budgetMs;
  let response = null;
  let lastError = null;
  let deferredRetryAfterSeconds = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const remainingMs = deadline - now();
    if (remainingMs < 2000) break;
    response = null;
    try {
      response = await request(Math.max(1000, Math.min(timeoutMs, remainingMs - 1000)));
      lastError = null;
    } catch (error) {
      lastError = error;
      const retryableNetworkError = error?.name === "AbortError" || error?.name === "TimeoutError" ||
        (error instanceof TypeError && /fetch|network|connection/i.test(String(error.message || "")));
      if (!retryableNetworkError || attempt === maxAttempts - 1) throw error;
      const backoffMs = Math.min(6000, 750 * (2 ** attempt));
      const delayMs = Math.ceil(backoffMs * (0.8 + random() * 0.4));
      if (delayMs + minimumHeadroomMs >= deadline - now()) throw error;
      await sleep(delayMs);
      continue;
    }

    if (response.ok || response.status === 429 || !RETRYABLE_GEMINI_STATUSES.has(response.status) || attempt === maxAttempts - 1) break;
    const retryAfterSeconds = parseGeminiRetryAfter(response);
    const backoffMs = Math.min(6000, 750 * (2 ** attempt));
    const delayMs = retryAfterSeconds ? retryAfterSeconds * 1000 : Math.ceil(backoffMs * (0.8 + random() * 0.4));
    if (delayMs + minimumHeadroomMs >= deadline - now()) {
      deferredRetryAfterSeconds = retryAfterSeconds || Math.max(1, Math.ceil(delayMs / 1000));
      break;
    }
    await sleep(delayMs);
  }

  if (response) return { response, deferredRetryAfterSeconds };
  if (lastError) throw lastError;
  throw new Error("Se agotó el presupuesto de ejecución antes de completar la solicitud a Gemini.");
}
