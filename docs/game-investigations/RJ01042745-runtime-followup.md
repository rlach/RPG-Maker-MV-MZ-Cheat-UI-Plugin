# RJ01042745 follow-up: runtime source hydration, quest rows, gauges and forced victory

## Confirmed causes

The existing cache already contains translations for the reported quest footer, battle-emergence template, and both gauges. The remaining failures were runtime lookup/initialization problems, not missing LLM output.

- Source catalogs used by SceneGlossary, FTKR status and the custom battle log were initialized through the Mass Translation counting path. After restarting with an existing cache, runtime hooks could have empty source catalogs. Runtime source hydration now begins when the enabled plugin's hooks activate and shares the scanner promise with later count requests.
- Common event 934 concatenates independently authored quest-completion rows into variable 519. The persisted cache contains the row templates without the authored final newline. The variable catalog now recognizes those explicit row forms and resolves concatenated rows independently, retaining the native line boundaries and leading spaces.
- SceneGlossary's help field reads variable 1496, which selects an entry from array variable 1497. Common event 494 populates that array with `value(1497).push(value(58))`. The shared syntax-only assignment scanner now recognizes literal-ID `push`/`unshift` data flow. This makes the original quest-header expressions reachable without executing game scripts or changing the array.
- The quest header's existing translations belong to `plugin_dtext`. A source-owned display variable can reuse that cache when DTextPicture is enabled. No cache entries are migrated or removed.
- FTKR passes gauge labels after converting escape prefixes to ESC characters. The gauge renderer can also bypass the parent status renderer used by the earlier hook. A narrow `drawCssActorGauge` bridge resolves the original normalized label before width measurement and drawing, using a temporary gauge copy. Values, formulas, colors, actor data and save data remain unchanged.

All reported labels are dynamic text: quest labels originate in event expressions; gauge names come from actor 1's `CSS_CUSTOM` note blocks (`性欲`, `衣装`). Images and the reported quest-icon issue were outside this follow-up's implementation scope.

## Seen counter

The Cache Manager snapshots already observed keys at refresh. It counts only new distinct deferred keys. Re-observing an existing key with a different timestamp does not increment the counter; repeated observations of a pending new key also count once. The existing message/message_portrait auto-refresh policy and manual refresh button remain in place. The counter is view state; source timestamps continue updating in the shared runtime.

## Forced victory

The original shortcut called `BattleManager.processVictory()` while target and command input windows remained active. FTKR_ExBattleEvent intercepts that call to schedule its victory event instead of immediately ending the battle. Native MV `Scene_Battle.updateBattleProcess()` skips manager updates while any input window is active, leaving the victory event stalled. Confirming the stale target then reaches RestrictionTargetSkill after the current action has disappeared.

`prepareForcedBattleVictory` deactivates native battle input windows and hides selection windows before victory processing. If the manager is inputting, it leaves the input phase and clears the active actor; MZ's separate input flag is handled too. The existing victory/plugin/reward path is still called once. Startup behavior before command selection is preserved. No plugin-specific game source is patched.

A read-only VM probe loaded the actual game's FTKR battle-end functions and native scene update methods into an isolated fixture. Before the fix, one activation left phase `input`, an active enemy selector and zero reward completions. After the fix, the same activation ran one victory event, reached `battleEnd`, and completed rewards once with the selector inactive. This is native-code fixture verification, not live gameplay.

## Validation and files

A read-only source/cache probe against the installed game resolved both quest footer rows, the active-quest header/full title, and the two gauge labels using the existing cache. Regression tests cover startup battle-log hydration without opening MT, deferred seen-key uniqueness, original quest-stack data flow, concatenated footer rows, direct FTKR gauge drawing, MV/MZ asynchronous victory and pre-command startup.

Implementation files:

- `PluginDisplayVariables.js`, `ScriptVariableAssignments.js`.
- `SceneGlossaryTranslator.js`, `FtkrCustomSimpleActorStatusTranslator.js`, `MppSmoothBattleLogTranslator.js` (also used by the enabled EmpBtMesNonView translator).
- `CacheManagerRefreshPolicy.js`, `TranslateCacheManagerPanel.js`.
- `ForcedBattleVictory.js`, `CheatHelper.js`.
- `types/rpgmaker-globals.d.ts`, root `package.json` (2.2.71 -> 2.2.72).
- `tests/rj01042745-followup.test.js`.

No game files, saves or translation-cache files were edited. No deployment or live-game input was performed.

Final repository checks: `npm test` passed (1,539 tests across 287 files), `npm run check:translators` passed (363 translators), and `npm run format` / `npm run lint` passed. `npm run check:duplicates` still exits nonzero for the unchanged existing baseline of 893 clones (76 same-file, 817 cross-file). No new clone was introduced by this follow-up.
