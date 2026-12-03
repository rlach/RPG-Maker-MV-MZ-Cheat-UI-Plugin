# Bare speaker names: prompt refinement and live probe

Both regex generation and candidate review now explicitly require bare names.
Capture group 1 should contain `香織`, not `香織：` or `【香織】`; delimiters
belong outside capture group 1. Review instructions distinguish reliable
speaker-label recognition from clean name extraction, and prioritize the clean
list when candidates represent the same speakers. Systematic formatting
pollution is not justified by a larger list or frequent-looking entries.
Intentional name decorations such as `Princess ♥ Penny` remain acceptable.

The request still contains only the full frequency-ordered name arrays, without
regexes or counts. No source names are silently stripped or normalized, and
the human-confirmation workflow is unchanged.

## Live server probe

The production review function was called against
`http://127.0.0.1:5001/v1/chat/completions`, using
`gemma-4-26b-a4b-heretic-q4_k_m`, temperature 1, top-p 0.95, top-k 64,
repetition penalty 1, presence penalty 0, constrained schema output, reasoning
none, and max_tokens 512. The controlled lists contained four speaker names:
`香織`, `美咲`, `太郎`, and `謎の男`.

| Formatting in competing list  | Clean list position | Selected | Time   |
| ----------------------------- | ------------------- | -------- | ------ |
| Trailing full-width colon     | First               | Clean    | 308 ms |
| Trailing full-width colon     | Second              | Clean    | 231 ms |
| Enclosing lenticular brackets | First               | Clean    | 232 ms |
| Enclosing lenticular brackets | Second              | Clean    | 250 ms |

All four controlled probes selected bare names. This is a focused prompt test,
not an A/B comparison or a guarantee for every full-game candidate list. No
deployment or target-game data changes were performed.
