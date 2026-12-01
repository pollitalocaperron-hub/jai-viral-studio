# J.A.I. — Agent operating instructions

## Mission
Build J.A.I. Viral Studio: a user enters a topic, presses **Create video**, and the product automatically plans, directs, creates 2D visuals, animates scenes, produces narration/audio, edits, performs quality checks, and exports a downloadable vertical MP4. The user should not have to manually choose characters, images, voices, shots, or edit a timeline.

## Work sequence — seven gated blocks
Work strictly in this order. Do not start the next block until the current block has implementation evidence and passing tests.

1. **Automatic production orchestrator** — one-click workflow, durable checkpoints, resume/retry, safe concurrency, clear progress and recovery.
2. **2D visual director and generator** — coherent visual direction, repeatable characters/style, scene assets.
3. **Real scene animation** — actual motion and scene continuity, not just static image slides.
4. **Narration, music and effects** — reliable voice/audio pipeline and synchronization.
5. **Automatic editing and export** — complete vertical video assembly and MP4 delivery.
6. **Quality control and recovery** — inspect outputs, detect failures, recover safely, report limitations honestly.
7. **End-to-end validation** — test the complete user journey from topic entry to downloaded video.

## Non-negotiable operating rules
- Work on the existing isolated development branch and its draft PR unless explicitly instructed otherwise. Never commit to `main`.
- Never merge, publish, deploy, alter production, change production secrets, or close the draft PR without explicit user approval.
- Never call paid AI providers, consume provider credits, or trigger paid generations without explicit user approval. Prefer deterministic fixtures/mocks for automated CI.
- Clearly distinguish mocked/simulated tests from real provider runs and real artistic quality. Never claim that simulated inspection is real QA or that a synthetic CI MP4 proves production-grade AI video quality.
- Do not claim a task or block is complete because code compiles. Require relevant unit, integration, browser/E2E, and artifact validation.
- Preserve existing user data and backward compatibility. Avoid destructive migrations and unsafe automatic retries.
- Do not bypass failing tests, weaken assertions, delete tests, or relabel failures as success to get a green CI.
- Diagnose the earliest reproducible root cause before layering on more fixes. Avoid repeated speculative changes.
- Keep changes small, reviewable, and documented. Add regression tests for every bug fix.
- After each change, run the narrowest relevant tests, then the full available validation suite. Inspect CI results for the exact commit SHA.
- If a test cannot be run in the available environment, say so explicitly and explain what remains unverified.
- Do not fabricate progress percentages, completion dates, test output, screenshots, or runtime evidence.
- Report blockers and required human approvals immediately; do not silently skip them.

## Current priority
The orchestrator's recovery/checkpoint end-to-end test has been failing: after plan, director, and visuals complete, the test observes an empty completed-stage checkpoint instead of [`plan`, `director`, `visuals`]. Reproduce and diagnose this failure first. Inspect both the durable `latest-production-run` record and autosave snapshot, browser console, IndexedDB transaction ordering, and the actual stage return values. Fix the root cause and retain the assertion that narration must not begin before visual approval. Do not move to Block 2 until Block 1's complete acceptance suite passes.

## Required evidence for a block
For each block, record:
- implemented user-visible behavior;
- files and commit SHA changed;
- exact commands/workflows run;
- pass/fail result and links or logs for CI;
- known limitations, especially mocked versus real services;
- acceptance criteria still outstanding.

## Definition of done for J.A.I.
A user can enter a topic and produce a coherent, genuinely animated 2D vertical video with synchronized narration/audio, pass meaningful quality checks, recover from supported failures, and download a valid MP4. A synthetic fixture run is useful engineering evidence but is not sufficient proof of this product-level definition of done.
