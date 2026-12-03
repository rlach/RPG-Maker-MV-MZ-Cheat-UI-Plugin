# RJ01476568: custom menu, half-width labels and display names

## Changed implementation

- SceneCustomMenuTranslator reads original Scene1-Scene20 settings from js/plugins.js, rather than potentially localized runtime parameters. Both ItemDrawScript and ItemDrawMultiLineScript are scanned. Text-drawing arguments and automatically drawn expression results supply static variable references to the existing display-variable catalog. Conditions and unrelated writes do not become display references. The scanner follows their original event assignments; it never evaluates scripts or changes stored values.
- ScriptVariableAssignments provides the shared syntax-only display-reference reader.
- JavaScriptTextCatalog now recognizes half-width katakana U+FF66-U+FF9F. The three reported status labels are authored as `ﾋﾟｱｽ`, `ﾃﾞｨﾙﾄﾞ`, and `ﾌﾟﾗｸﾞ`. Their exact original spelling is preserved as the cache key; no normalization is applied.
- TranslateOnTheFlyRuntimeMethods resolves safe string variables through variable_value first, then actor_name, only inside the existing display context. The successful original key is tracked without harvesting a redundant variable-value key. Game logic and saves still receive the original string.
- Version: 2.2.63. Regression files cover original manifest extraction, half-width strings, multiline drawing, variable references versus conditions, repeated display, and safe actor-name substitution.

## Game evidence

Common event 57 builds variable 10 from `パーティーの並び順を`, a newline and `変更してください。`. Common event 155 prepares skill/status captions such as `【習得中のスキル】`. Existing custom windows read these variables through JavaScript expressions, which the previous scan did not register as display references. A read-only probe against the complete game data now collects these strings and the hypnosis skill-tree captions.

Variable 442 receives the selected character name from variable 440's array element 1 in common events 130 and 137. Common events 401, 403, 407 and 408 display it via `\V[442]`. An audit of event conditional branches and script reads found no string-comparison dependency on variable 442. It was added to the game's `www/cheat-settings/translate-cache/variable-translation-settings.json` safeVariableIds while preserving other settings. Run Variable translation in Mass Translation; an existing actor_name hit can also supply the display name immediately. The game's existing cache translates `ミスティー` as `Mistie`.

## Reported dialogue

A read-only call to the standard event-command traversal finds the complete reported three-line dialogue in Map025 event 1, beginning `このゲームにおいてHイベントを見る為に必要な手順はたったの2つです。`. Its source text matches an existing empty message cache entry. A missing-extraction bug was not reproduced for this example. No cache entry was deleted or rewritten, and no LLM translation was requested in this investigation. Translate the empty entry again and inspect a translation failure if it remains empty.

## Graphics

Verified directly from the image files; no overlay or image edits were added. The reported point/gold and alertness captions are baked into images under:

`D:\!NEWORDER\GAMES\RJ01476568\マスターマインド\img\pictures\UI\`

- `SaiminP_Frame.png`: hypnosis points.
- `ActionP_Frame.png`: action points.
- `Gold_Frame.png`: held gold.
- `Care_gage_Frame_Care.png`: alertness.
- `Care_gage_Frame_Main.png`: required hypnosis points and frame.
- `Care_gage_Frame_Fan.png`: affection variant of the same UI family.

Other inspected images, including `Hypnotree_explain.png`, `LearnPoint.png`, `GrowthPoint.png` and `ErasePoint.png`, also contain baked Japanese labels.

No game scripts, database files, installed Cheat UI files or existing translation cache contents were modified. Only the explicitly permitted safe-variable settings were configured. Changes were not deployed or verified in live gameplay.
