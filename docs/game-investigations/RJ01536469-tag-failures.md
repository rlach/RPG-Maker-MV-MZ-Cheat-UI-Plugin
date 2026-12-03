# HZ tag-validation failures

## Evidence

The four captured request/response pairs are reproduced in `tests/fixtures/hz-tag-failures.json`. All original preprocessed inputs round-trip through the decoder successfully with the relevant SceneGlossary and portrait tags. Replaying the model responses reproduces their rejection:

| Entry              | Change in newline tokens | Change in full-width indentation tokens |
| ------------------ | -----------------------: | --------------------------------------: |
| i0t, glossary note |                       +2 |                                      +2 |
| m1                 |                       -1 |                                      -1 |
| m2                 |                       -1 |                                      -1 |
| m3                 |                       -1 |                                      -1 |

For the glossary note, newline counts change from 28 to 30, and indentation runs from 17 to 19. The model splits a three-line list of actions into four lines and adds an indented line before the closing glossary delimiter. It also replaces the initial full-width space after the opening glossary delimiter with U+202A LEFT-TO-RIGHT EMBEDDING. That character substitution is additional model corruption, not the reason for the reported count mismatch. The three dialogue outputs merge source lines and omit the corresponding indentation tokens. Portrait commands remain present.

`longRun3000` refers to Unicode U+3000, the full-width space. The hex suffix does not indicate a run of 3,000 characters. Each `sw1` in this report represents one authored indentation character. Regular-space runs use `longRun20` (U+0020).

The game's SceneGlossary plugin reads `<SG説明:...>` note bodies dynamically. These failures involve translated text, not image assets. Original game code and caches were inspected read-only.

## Changes

TagManager returns its validation details without emitting separate count/unresolved-tag warnings. AIEngine attaches those details to the corresponding batch failure, alongside the request key, original value, encoded input, model output, decoded output and rejection reason. The details include count differences, expected/actual indentation-run lengths, masked identifiers, and unresolved tokens where applicable. Newline-only rejection also retains the decoded output and validation details. Successful validation no longer carries a misleading error reason.

The old default newline hint invited the model to place newlines where they would typically occur. This conflicted with strict preservation and with authored indentation. Its replacement describes authored line structure. When full newline consistency is enabled, the generated prompt explicitly requires identical per-value counts and forbids merging or splitting lines, even if an existing custom hint suggests reflow. The allow-missing mode receives its corresponding no-additions instruction. Saved tag settings are not migrated or overwritten.

## Repetition

The game's saved `www/cheat-settings/translate-on-the-fly.json` has `cacheEmptyStringsRepeatUntilSuccess: true`. The cache-empty phase intentionally repeats indefinitely with that setting while unresolved keys remain. This explains how these persistently rejected responses can keep repeating. The supplied excerpt does not identify the active operation, so it cannot prove that route was active at that exact moment. With that option disabled, an ordinary rejected batch is returned as failed rather than recursively retried for count mismatches. JSON repair cannot fix this particular failure: the captured JSON is valid.

The count checks are correct for these examples. No automatic insertion/deletion or relaxed indentation validation was added: counts alone cannot establish the correct semantic placement of missing or extra line breaks. User-configured repeat behavior remains unchanged.

## Recovery options

1. Retry only failed keys in smaller batches or individually. This reduces simultaneous formatting obligations but cannot guarantee success for a single long glossary note.
2. Use a model that preserves structured text more reliably. A different transport format may help malformed token delimiters; these responses preserve the delimiters but change their occurrences, so changing delimiters alone does not address the root issue.
3. Disable repeat-until-success while investigating and manually correct the affected cached entry, preserving the source line structure and game commands. Do not accept the supplied malformed layout just to silence validation.
4. A possible future recovery mode could split a source into line payloads, keep indentation/newline boundaries outside the model request, and reconstruct them deterministically. It must handle nested glossary tags, cross-line commands, context and wrapping explicitly. This would preserve layout by construction but may reduce translation fluency; it is a separate feature, not silently enabled here.

## Validation

Regression tests replay all four captured failures, verify original-input round trips, inspect combined batch diagnostics, and verify strict prompt generation. No deployment or live model call was performed; model identity, sampling settings and the original retry session are absent from the supplied log.
