import assert from "node:assert/strict";
import { fetchGeminiWithRetry, parseGeminiRetryAfter } from "../api/gemini-request.js";
import { shouldPreferGroqGeometryRepair } from "../api/direct-scenes.js";


// A syntactically valid Gemini repair that still fails strict geometry validation
// must switch to the free alternate provider instead of spending another Gemini call.
assert.equal(shouldPreferGroqGeometryRepair("Gemini 3.5 Flash-Lite", "configured-groq-key"), true);
assert.equal(shouldPreferGroqGeometryRepair("Groq GPT-OSS 120B", "configured-groq-key"), false);
assert.equal(shouldPreferGroqGeometryRepair("Gemini 3.5 Flash-Lite", ""), false);

const response = (status, headers = {}) => new Response(JSON.stringify({ ok: status < 400 }), {
  status, headers: { "content-type": "application/json", ...headers }
});

// 503 -> 503 -> 200 honors Retry-After and then applies exponential backoff.
{
  let clock = 1000, calls = 0;
  const delays = [];
  const result = await fetchGeminiWithRetry(async () => {
    calls++;
    if (calls === 1) return response(503, { "Retry-After": "2" });
    if (calls === 2) return response(503);
    return response(200);
  }, {
    timeoutMs: 10000, budgetMs: 30000, maxAttempts: 4, random: () => 0.5,
    now: () => clock, sleep: async ms => { delays.push(ms); clock += ms; }
  });
  assert.equal(calls, 3);
  assert.deepEqual(delays, [2000, 1500]);
  assert.equal(result.response.status, 200);
}

// Persistent 503 stops at the configured attempt cap.
{
  let calls = 0, clock = 0;
  const result = await fetchGeminiWithRetry(async () => { calls++; return response(503); }, {
    timeoutMs: 10000, budgetMs: 30000, maxAttempts: 4, random: () => 0.5,
    now: () => clock, sleep: async ms => { clock += ms; }
  });
  assert.equal(calls, 4);
  assert.equal(result.response.status, 503);
}

// Every supported transient 5xx class retries once and can recover.
{
  for (const status of [500, 502, 504]) {
    let calls = 0, clock = 0;
    const result = await fetchGeminiWithRetry(async () => {
      calls++;
      return calls === 1 ? response(status) : response(200);
    }, {
      timeoutMs: 10000, budgetMs: 20000, maxAttempts: 3, random: () => 0.5,
      now: () => clock, sleep: async ms => { clock += ms; }
    });
    assert.equal(calls, 2, "HTTP " + status + " must be retried");
    assert.equal(result.response.status, 200);
  }
}

// 429 is never retried, even when Retry-After is present.
{
  let calls = 0;
  const result = await fetchGeminiWithRetry(async () => { calls++; return response(429, { "Retry-After": "10" }); }, {
    timeoutMs: 10000, budgetMs: 30000, maxAttempts: 4
  });
  assert.equal(calls, 1);
  assert.equal(result.response.status, 429);
}

// Network timeout/fetch errors retry only within the same budget.
{
  let calls = 0, clock = 0;
  const result = await fetchGeminiWithRetry(async () => {
    calls++;
    if (calls === 1) throw new TypeError("Failed to fetch");
    return response(200);
  }, {
    timeoutMs: 10000, budgetMs: 30000, maxAttempts: 3, random: () => 0.5,
    now: () => clock, sleep: async ms => { clock += ms; }
  });
  assert.equal(calls, 2);
  assert.equal(result.response.status, 200);
}

// HTTP-date Retry-After values are interpreted as a bounded wait.
{
  const retryDate = new Date(Date.now() + 5000).toUTCString();
  const parsed = parseGeminiRetryAfter(response(503, { "Retry-After": retryDate }));
  assert.ok(parsed >= 4 && parsed <= 5, "HTTP-date Retry-After should be parsed to seconds");
}

// A Retry-After beyond the remaining request budget is returned, never slept through.
{
  let calls = 0, clock = 0;
  const result = await fetchGeminiWithRetry(async () => { calls++; return response(503, { "Retry-After": "90" }); }, {
    timeoutMs: 4000, budgetMs: 5000, maxAttempts: 4, now: () => clock,
    sleep: async ms => { clock += ms; }
  });
  assert.equal(calls, 1);
  assert.equal(result.deferredRetryAfterSeconds, 90);
  assert.equal(parseGeminiRetryAfter(response(503, { "Retry-After": "3" })), 3);
}

console.log("Gemini retry policy: 7 scenarios passed.");
