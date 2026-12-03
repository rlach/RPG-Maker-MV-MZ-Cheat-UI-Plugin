# RJ243859: nested XML and server truncation

## Independent defects

The tag encoder matched XML values with `[^>]*`. For the valid source
`<SG説明:one<SG説明2:two>>`, it assigned the inner closing bracket to the
outer token. Decoding then leaked a transport delimiter. This reproduces
without a model. The encoder now reads balanced values; decoding also walks
nested tokens with the same tag identifier. Eight regression cases cover
different tag orders, repeated identifiers, deeper nesting, translated values,
actor references, newlines, and the original item note.

The shipped item 150 (`千代と明彦`) has an unclosed first SG description and
repeats `SG説明2` for its third page. Incomplete outer markup is now retained
literally while complete inner tags remain translatable. The game data was not
changed. Encoding followed by decoding preserves the full original note.

## Live server experiment

Endpoint: `http://127.0.0.1:5001/v1/chat/completions`.
Model: `gemma-4-26b-a4b-heretic-q4_k_m`.
The supplied request was replayed with streaming, temperature 1, top-p 0.95,
top-k 64, repetition penalty 1, presence penalty 0, max_tokens 4985,
reasoning effort none, the supplied JSON schema, and Strata constrained enabled.
Sampling settings were unchanged in every control.

Each variant used one call, including all its translation keys. SSE content was
concatenated directly and parsed with strict JSON parsing, without the app's
JSON fixer or partial-response repair. Raw requests/responses are retained in
the ignored `tmp/rj243859-nested-experiment` directory. Compact measurements are
in the adjacent JSON report.

| Variant                                                            | Result                                                            | Time        |
| ------------------------------------------------------------------ | ----------------------------------------------------------------- | ----------- |
| Exact attached request                                             | Truncated at the quoted phrase; 27/37 newline tags                | 2.12 s      |
| Two transport fragments                                            | Same truncation                                                   | 2.48 s      |
| Four transport fragments                                           | Same truncation; only three keys returned                         | 2.39 s      |
| Eight transport fragments                                          | Same truncation; only six keys returned                           | 2.52 s      |
| One key per SG page occurrence                                     | Same truncation                                                   | 2.45 s      |
| Two/four/eight content-only fragments                              | Same truncation in all three calls                                | See JSON    |
| Constrained disabled, schema retained                              | Server `structured_output_failed`, invalid JSON at character 1398 | 2.93 s      |
| Eight fragments, schema keys required                              | Reached the ending, but only 35/37 newline tags                   | 3.54 s      |
| Exact full key plus single-quote instruction, three repeated calls | Ending present and 37/37 newline tags in all three                | 2.77–3.25 s |

Transport-fragment tests never cut a tag header, simple token, or closing
delimiter, but translatable container values can span keys. Because this is
not equivalent to keeping whole container tags atomic, separate content-only
tests held SG container syntax outside the request and split prose while
keeping every remaining tag intact. These also failed at the same phrase.
The page test partitions by authored page occurrences, including the duplicated
page-2 tag; it does not repair or renumber the source.

## Interpretation and workaround

All five initial responses were valid JSON, ended with `finish_reason: stop`,
and used only 515–538 completion tokens. Their translation ended immediately
before the quoted phrase `”魔が差しただけ”`, omitting the remainder of the
story. This is present in the raw server response, before our decoder runs.
It is not the configured output-token limit. The unconstrained control's server
JSON error also points to quotation handling, though server internals were not
inspected, so responsibility cannot be isolated further between generation and
the server's constrained-output implementation.

Adding this instruction to the supplied system prompt avoided truncation in
three exact full-key replays (and four additional exploratory calls):

> Never use double quotation marks inside translated string values; use single quotes for quoted speech instead.

This is a tested prompt workaround, not a production change or a guarantee of
all tag validation or translation quality. No sampling settings, server
configuration, or production translation prompts were changed. Splitting alone
is not a remedy for this case. Required schema keys prevented missing trailing
keys in one control but did not preserve all tags.

## Verification

- 1392 tests passed across 269 files.
- All 347 translators passed registry checks; formatting and lint passed.
- Duplicate check remains at the existing 897 clones (77 same-file, 820
  cross-file), with a failing baseline exit status.
- Package version: 2.2.47. No deployment or game-source edits.
