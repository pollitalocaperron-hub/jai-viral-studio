# Real audiovisual production pipeline

## Production stages

The browser orchestrator now treats the vector director output as a design/preview artifact, not as finished visual media. During the visual stage it must:

1. Complete the topic-specific plan and its research/fact audit.
2. Direct the shot sequence and preserve scene/character continuity metadata.
3. Search Openverse/Wikimedia Commons for openly licensed, subject-matched assets for every directed shot.
4. Import each selected original through CORS, MIME, size and decode checks; store its bytes and SHA-256 in IndexedDB.
5. Inspect the imported image for semantic relevance rather than inspecting the vector preview.
6. Render the selected real image into the timeline with motion, transitions, subtitles, creator/license attribution, narration, a locally synthesized ambient music bed and procedural sound cues.

A vector-only storyboard can no longer satisfy final-render readiness. Missing, mismatched, undecodable or untraceable assets block the visual stage and export. Open-license BY, CC0 and public-domain assets are accepted by the current automatic search path; other licenses are not automatically selected.

## Audio and timing

- Narration is produced by Gemini 2.5 Flash TTS when the configured free quota is available. If unavailable, the automated run stops; it does not synthesize fake speech or silently switch providers.
- Subtitle cue timing is currently estimated from the script and actual narration duration. It is not word-level forced alignment and must be reviewed where exact timing matters.
- Music is an original, low-level ambient pad synthesized locally with Web Audio. It requires no external music file, paid provider or music license.
- Shot sound cues are synthesized locally and mixed with narration and the music bed in the exported stream.
- Narration remains the primary mix element; the music bed is intentionally quiet.

## What this does and does not claim

The free automatic asset path currently produces a sourced still-image montage with controlled camera drift, transitions and editorial overlays. It does **not** generate new cinematic video footage, character animation, or a continuous physical action from each prompt. Those capabilities require a permitted free media-generation provider or user-supplied footage; no paid generation service is called.

A successful export still requires a non-simulated semantic inspection, a valid narration track, timeline validation, full MP4 decode and final visual/audio QC. FFprobe stream metadata alone is not evidence that the story, voice intelligibility or scene relevance is good. The existing local-only inspection fallback remains non-approving.

## Verification

Browser integration tests use deterministic fixture image bytes and mocked provider responses to validate wiring, persistence, gating and failure behaviour. They do not certify the artistic quality of a real production. A real-topic acceptance run must use actual Openverse/Commons assets and available free provider quotas, then inspect the rendered MP4 and its audio before claiming success.
