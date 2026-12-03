# Automatic plugin speaker patterns

Version: 2.2.69.

Quick Start selects explicit speaker escapes automatically when the matching parser is enabled and at least one name is found in message/message_portrait cache sources:

| Pattern syntax | Enabled parser |
| --- | --- |
| `\\n\<([^<>]+)\>` (`\N<name>`) | YEP_MessageCore or Lunatlazur_ActorNameWindow |
| `\\nw\[([^\[\]]+)\]` (`\NW[name]`) | MPP_MessageEX |

These matches bypass AI candidate review, AI regex generation and the human chooser regardless of Trust AI, bro. The normal commit path persists the pattern, harvests canonical names and continues translation. Only these two built-in escape patterns qualify, without the heuristic candidate filters. If both qualify, predefined pattern order provides deterministic priority. The override is checked before the MZ native-speaker threshold; a known parser with actual matching speaker escapes takes precedence.

An absent/disabled parser or zero matches preserves the ordinary Quick Start flow. YEP_MessageCore's numeric NW escape names weapons, so it does not authorize the MPP speaker pattern. Matching plugin basenames is case insensitive.

Implementation: NamePatterns.js metadata, QuickTranslationRules.js selection helper and QuickTranslation.js orchestration. Integration regressions cover both Trust settings and parser variants; unit regressions cover disabled parsers and zero matches. No AI server call is used to establish this override.


Release checks: 1,512 tests / 284 files passed, translator registry (360) passed, formatting and lint passed. Repository duplicate checking remains nonzero at 894 clones, with no new pairs.
