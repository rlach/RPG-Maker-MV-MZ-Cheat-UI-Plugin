# Quick Start: continue past speaker-name warnings

Native MZ speaker coverage is calculated from active `message` and `message_portrait` cache entries. At least 33% permits continuation without a validated regex. At least 66% bypasses regex scanning, AI candidate review, and AI regex generation entirely. Both thresholds are inclusive; an empty cache does not qualify. Below 66%, pattern detection still runs for mixed speaker systems. A previously active regex is cleared when the 66% bypass applies, without deleting existing cache entries.

In the optional AI selection mode, when speaker-name detection finishes without a reliable pattern and native MZ names do not meet the threshold (or the game is MV), Quick Start displays **Continue anyway** beneath the warning. The action resumes the prepared translation phase without repeating the dry run, tag detection, pattern review, or regex generation. It does not harvest names or repair cache entries using a rejected pattern. Generated regex text remains available in Names Manager for inspection.

The continuation is rooted in shared Quick Start state, so overlay and separate-window panels observe the same action and progress. A second click cannot start another run. Changing the language pair or AI engine invalidates the prepared continuation. Runtime ownership is reacquired before resuming and released afterward; a busy runtime leaves the action available for retry. Configuration, loading, cancellation and transport errors do not gain an override.

Validation: regression tests cover MZ below 33% and the inclusive 33%/66% boundaries, MV with no validated pattern, a rejected generated regex, unchanged scan counts, double invocation, stale settings, unavailable runtime ownership, and configuration failures. No deployment or live game test was performed.

While Quick Start is active, the speaker-name sample is preceded by unique-name
counts: the selected pattern, original database actor names, and native MZ
speaker labels. Database coverage is the intersection of pattern names and
original database actor names divided by the number of unique database names;
additional pattern discoveries do not raise coverage. Unknown coverage (no
selected pattern or no database names) is shown as a dash. The sample excludes
database names before choosing its five most and five least common entries.
Counts remain visible if that exclusion leaves no sample rows. In default human selection mode, the prepared preview remains visible while awaiting a decision. Summary and sample state are cleared on completion, failure, or cancellation.
