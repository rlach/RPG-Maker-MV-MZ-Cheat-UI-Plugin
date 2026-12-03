# HZ dialogue, speaker images and Quick Start name detection

## Dialogue source identity

HZ uses ordinary Show Text commands (101 followed by 401 lines). Map002, event 1, page 0 contains the reported Kashina dialogue. Its authored text was collected by MT and already exists in the standard message cache. The enabled `fontsize` plugin prepends `\FS[48]` to each `Game_Message.add` line, changing the text observed at runtime. The existing SetMessageFontSize translator recognized only its original filename, not this renamed equivalent.

The translator now recognizes enabled `fontsize` as an alias. Runtime-only injected line prefixes are removed when resolving canonical source keys; authored font commands remain part of collection keys. The display path restores the injected font size without mutating cached translations or adding a second copy to legacy formatted translations. Disabled plugins do not activate the translator. There are no additional text sources inside this plugin to collect.

No cache migration is performed. Existing original-key MT translations can now be found directly. Historical formatted keys remain untouched.

### Font geometry follow-up (2.2.30)

The plugin now registers a text-layout provider for messages and portrait messages. It obtains the literal injected size from the loaded Game_Message.add function without executing it, and prefers the actual leading FS command when a live message is available. The provider replaces the base font size and uses the existing native glyph-measurement and font-resize callbacks. Help/menu fonts and manual width overrides remain unchanged. Capacity is measured, not hardcoded to the reported 47 characters.

The reported cache value `After hearing my brother's explanation, I observe the two of them again.` contains 72 characters. A displayed base capacity of 64 is a hard limit. The wrapping calculation previously allowed narrow glyphs to pack beyond this limit. Text units now have a minimum advance equal to a digit-zero advance at the applicable font size; wider glyphs still respect their physical width. Explicit size controls use the native font steps. Plain 72-character dialogue must therefore be wrapped before caching when the limit is 64.

Wrapping remains exclusively in translation postprocessing, before results are stored in cache, for message, message_portrait and description types. Display copies the cached line structure without rewrapping it. The proposed display-time wrapping was withdrawn; existing cache entries are neither reflowed nor migrated automatically. Regenerating/reboxing an existing over-limit translation is required to update its stored line breaks.

## Speaker strip is an image

The name field in this event is `\MP[ruikou]`. NRP_MessagePicture uses its `ResistId` to select `Picture: Sys/nw_ruikou`; the control tag is an identifier, not a character name to translate. Read-only decoding of the image confirmed that both spellings of the name in the screenshot are baked into:

`G:\!NEWORDER\GAMES\RJ01536469\マンチニールHz  (v1.0.1)\HZ\img\pictures\Sys\nw_ruikou.png_`

There is no corresponding text value containing that strip's name in this plugin mapping. Standard actor database names remain covered by the existing actor-name phase. Translating the strip requires image replacement; no overlays, OCR extraction or image modifications were added.

Other configured name-strip images in the same directory are `nw_wako.png_`, `nw_goutoku.png_`, `nw_genzaburou.png_`, `nw_kirei.png_`, `nw_himesayuri.png_`, `nw_muraji.png_`, `nw_yatsuko.png_`, `nw_himiko.png_`, `nw_kisaku.png_`, `nw_kaneki.png_`, `nw_shin.png_`, `nw_unknown.png_`, and the `02` variants of wako, goutoku, ruikou, genzaburou, kirei, himesayuri, muraji, yatsuko and himiko. These paths come from the enabled NRP_MessagePicture configuration; only the reported ruikou strip was visually verified.

## False name-pattern selection

The broad predefined first-line pattern accepts text preceding a newline without requiring explicit name delimiters. Existing sentence heuristics miss short Japanese phrases. Its ranking used coverage to break ties even when the recurrence score was zero, allowing a large set of unique first lines to win. The historical 1,300-entry name cache has already been deleted by the user, so its exact contents cannot be reconstructed from the current cache.

Quick Start now refuses the broad fallback when none of its plausible matches recur. Eligible regex candidates are ranked and sent to the selected model for semantic review, with every distinct extracted name per pattern, sorted by descending occurrence count. The review payload contains only opaque pattern IDs mapped to arrays of names; regexes and numeric occurrence/recurrence statistics are not sent. The model can select one candidate or reject all. Only a valid accepted candidate is harvested into actor_name or used for name repair. Invalid or interrupted review responses stop Quick Start. If an explicitly reviewed saved pattern is rejected, it is disabled rather than left active for later translation.

Native MZ speaker fallback still uses its existing 50% message/portrait threshold and never asks the model whether those native names are names. Pattern scanning is retained for mixed systems; when Quick Start actually chooses a regex pattern, that pattern requires review.

### Generated-regex fallback (2.2.32)

If no reviewed regex is usable and native MZ speaker fallback does not apply, Quick Start asks the selected model to propose a JavaScript regex. The prompt includes the built-in patterns as failed convention examples and requires speaker names in capture group 1, or a null regex when the sample has no speaker labels.

The sample contains only unique original messages from the active message/message_portrait language pair. Whole messages are randomly selected within charLimit and batchItemsLimit; numbering and separators count against the character budget. Oversized messages are skipped rather than truncated, preserving tag boundaries.

A string proposal is saved as the active regex before compilation and validation. The same source matching, candidate heuristics and model review of all extracted names then apply. An invalid, nonmatching, capture-less or semantically rejected regex stays in the field for inspection while Quick Start stops without harvesting names. A null response does not install a new regex.

## Knowledge base delta

The knowledge-generation prompt now explicitly requests an append-only delta, forbids echoing supplied reference lists or known names, excludes ordinary sentences, and defines an empty result (`kbase: []` or omission). At ingestion, existing KB keys and translated name-cache keys are excluded, preventing a model's echoed references from overwriting established translations. No existing entries are deleted or migrated.

## Verification boundary

Tests cover MT/runtime source-key parity, font presentation, enabled-alias detection, randomized name samples, rejection of the 1,300-unique-line fallback, strict review selection, rejected-pattern handling, MZ review bypass, and duplicate KB ingestion. Game files were read-only. No deployment or live game validation was performed; splitting experiments were not continued.

### Name-list review prompt (2.2.44)

The reviewer sees `{ "pattern1": ["Name A", "Name B"], "pattern2": ["Name C"] }`, containing all extracted names in descending frequency order. Input names are never filtered or rewritten for the review, so malformed tags and other garbage remain visible to the model. Original maps/counts remain unchanged for local ranking and the Quick Start preview.

The prompt penalizes RPG Maker tags, HTML and technical fragments, accepts intentional decoration such as `Princess ♥ Penny`, tolerates a small number of short false positives such as `Hint`, and heavily penalizes full sentences while allowing very few if everything else consists of names. It still selects one known candidate ID or `none`; no name-cache writes occur before a valid selection. Request/response unit tests verify the payload and prompt contract, not live model selection quality.
