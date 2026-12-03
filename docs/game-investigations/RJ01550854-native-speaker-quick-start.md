# Quick Start and native MZ speaker names (2.2.21)

Quick Start always tries the configured and predefined name patterns first. A reliable match retains the existing name extraction, persisted pattern and post-translation pattern repair, including in games that also use native MZ speaker fields.

When no reliable pattern matches, MZ may proceed if at least 33% of the active language pair's `message` and `message_portrait` cache entries correspond to original Show Text blocks with nonempty native speaker fields. Original maps, common events and troops establish native-name provenance, but do not supply the denominator. Other cache types and language pairs are excluded. Exactly 33% qualifies; zero entries do not. At 66% or higher, pattern scanning, AI pattern review, and AI regex generation are skipped and an active saved regex is cleared. Below 66%, speaker-pattern scanning and its evidence are unchanged. MV retains its previous behavior.

The native-name fallback neither invents nor persists a regex pattern and does not run regex-based cache-name repair with a missing pattern. Native speaker names remain handled by the standard event-command translation pipeline. Source-read errors, aborts and changed translation settings still stop the run and release the existing Quick Start session normally.

## Implementation and verification

- NativeSpeakerEvidence.js counts and loads the original evidence and applies the threshold.
- QuickTranslation.js retains pattern detection, adds the native MZ fallback, and skips pattern repair only when no pattern was selected.
- tests/native-speaker-evidence.test.js verifies block/line counting, empty text, the threshold, engine gating and map/common-event/troop aggregation.
- tests/quick-native-speakers.test.js verifies complete Quick Start continuation/stop behavior, cleanup, missing-pattern repair avoidance, and mixed native/regex names.

No game files or user caches were modified, and no deployment was performed. Live Quick Start in the target game remains unverified; the source measurement above was performed separately from the unit tests.
