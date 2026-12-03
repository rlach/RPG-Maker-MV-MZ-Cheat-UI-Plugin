# Quick Start: human speaker-name pattern selection

Human confirmation is the default. AI always reviews candidates and, when needed, generates and validates a regex before the chooser opens. Settings → Quick Start → **Trust AI, bro** skips human confirmation and accepts the AI result automatically. The preference defaults to false, is persisted,
and participates in shared runtime/UI synchronization.

The existing inclusive MZ thresholds remain: 66% native-speaker coverage skips
regex detection entirely; 33% permits continuing without a regex. Otherwise,
Quick Start scans and ranks the same candidates previously offered to the LLM,
then asks AI for its recommendation and pauses for a human decision, even when only one candidate exists. The chooser starts on the AI-selected candidate or on My own with its generated proposal; an invalid generated proposal remains editable.

Previous/next arrows cycle through those candidates and **My own**. Each
candidate shows its actual regex, unique-name counts, database coverage, and
most/least common sample excluding original database actor names. Manual
previews show all actual regex matches rather than hiding names rejected by
the automatic candidate heuristic. These previews never save settings or
harvest actor-name cache entries.

On My own, the user can edit a regex, select a starting regex through the same
pattern/example dialog as Names Manager, and press **Test**. Editing invalidates
the previous test. Syntax errors and missing group-1 matches disable selection.
**Ask AI for a suggestion** uses the bounded speaker-oriented generation request and automatically previews the returned proposal. An invalid proposal
stays editable; failures are shown locally and can be retried. AI recommendation requests run in both modes. Only the opt-in Trust AI mode saves or accepts a recommendation without human approval.

**Select this pattern** validates the current context, reacquires the translation
job, recomputes names from the current source-language cache, saves the regex,
harvests the names, and resumes the prepared translation. The initial dry run
and tag scan are not repeated. Explicit continuation without a regex clears
the active regex and harvests no regex names. Cancel preserves settings/cache.

The pending controller, summary, and samples live in root-window Quick Start
state. Both overlay and separate-window panels see the same page, edits, test
results, and busy state. Waiting releases translation ownership. A busy runtime
leaves the selection available for retry; repeated clicks cannot run two jobs.
Stale language/engine settings prevent committing. Canceling an AI request's
pending review makes its eventual response inert.

Tests cover navigation with zero/one candidates, previews and database exclusion,
editing/test requirements, AI suggestions and malformed/error responses, late
responses, commit recomputation, settings persistence, shared-window operation,
runtime ownership, cancellation, native-MZ bypass, the preserved opt-in AI
workflow, and compilation with the project's bundled Vue compiler. No deployment
or live-game UI validation was performed.

## Speaker-oriented message examples

A reservoir sample limits analysis to at most 1000 active-language message and
message_portrait entries. Duplicate sampled messages are collapsed. Five-character
fragments are counted once per message, using the first/last nonempty lines only
(and at most 256 characters at each edge to bound pathological long lines).
The ten most frequent repeated fragments nominate one distinct random message
each; unused random messages fill missing hint slots. Message bodies are never
analysed for fragment popularity, and original messages/tags remain intact.

The ten hint messages are placed first in the request, followed by additional
whole messages from the bounded random pool until the configured character or
batch-item limit is reached. There is no fixed ten-message API limit. Oversized
messages are skipped rather than cut. This is a heuristic for more representative
examples, not a guarantee that every example contains a speaker name.

My own includes **Show message examples**, **Randomize examples**, and
**Copy to clipboard**. The modal scrolls only its content; its title and action
bar remain visible. Clipboard copying exports the currently displayed examples.
Both clipboard exports and regex-generation requests use a JSON object mapping
`m0`, `m1`, etc. to complete original message strings. The AI prompt identifies
keys as metadata and explains JSON escaping; regexes operate separately on the
decoded values. The character budget includes JSON keys, escaping and separators.

Rerandomization changes the shared pool/hints for subsequent AI requests without
changing the regex, settings, or cache. The displayed ten hints are the initial
priority examples, not necessarily every message that fits the request budget.

A read-only local probe using RJ01386646's 24,336 dialogue cache entries sampled
1000 entries and built ten hints in 41 ms on 2026-11-30. With a 30-item / 10,000-
character request budget it included 30 whole messages (826 characters). This
was one sampler timing, not an LLM quality comparison or a live-game UI test.
