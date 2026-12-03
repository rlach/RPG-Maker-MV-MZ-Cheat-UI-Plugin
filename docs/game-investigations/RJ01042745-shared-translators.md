# RJ01042745: shared translator fixes and stable cache browsing

## Installation and text sources

Read-only investigation used `G:\!NEWORDER\GAMES\RJ01042745\見習いモビィと風待ちの島 ver1.4.1 + DLC1-3\www`. No game source, save, graphics or translation-cache files were modified, and nothing was deployed.

The reported strings are rendered text. Icons and decorative window frames remain native images.

- **Outfit:** original armor 21 has name `\v[972]`. Common event 130 assigns `モビィの服` (and its upgrade form) to variable 972. `DynamicDatabase` expands that reference. FTKR's `drawCssActorEquip` reads `equip.name` directly instead of using the normal `drawItemName` path, explaining the difference between equipment and status/menu views. The existing `armor_name` cache contains `Mobi's Clothes`.
- **Quest name/header:** common event 494 composes variable 58 from item names, strips an icon prefix, and adds `進行中のクエスト`. It also passes that variable to GetInformation's ShowInfo notifications. Source item 316 contains an escaped icon and the full title `ミーツァと一日冒険者`. The existing item-name cache correctly translates it as `A Day as an Adventurer with Meetsa`. The visible `一日` belongs to this title; matching individual words instead of the full title caused the mixed result.
- **Quest footer:** SceneGlossary's configured collection message is `\v[519]`. Common events 934 and 938 compose its completion labels, percentages and icons. These expressions are collected as templates, with changing values preserved as slots.
- **Notifications:** GetInformation inserts database names and `_desc1`/`_desc2` into its message templates. Original item/armor/weapon/skill fields now resolve through their existing standard cache namespaces before splitting descriptions into rows. Quest notification variables use the same presentation catalog as the quest view.
- **Save info:** BB_CustomSaveWindow saves variable 916 as `value4`. Common event 928 supplies virginity/loop labels. Saved strings are translated in a temporary display copy, preserving existing save records.
- **Battle log:** common event 270 queues `BattleManager._logWindow.push('addText', enemy.name() + 'があらわれた！')`. EmpBtMesNonView suppresses native emergence messages; the queued event message needs its own complete template. It now uses the standard `message` namespace and preserves the dynamic enemy name.

## Shared implementation

Changes from `example/RJ01042745.js` were incorporated into reusable translators rather than installing the example:

- TsumioBattleResult resolves the configured EXP prefix before appending changing bonus percentages.
- A shared syntax-only event scanner handles literal and variable-forwarded actor profiles and native battle-log calls. TMSoloMenu and FTKR reuse profile extraction; FTKR resolves whole profiles before splitting rows.
- MPP_SmoothBattleLog reuses the event scanner. The dedicated EmpBtMesNonView translator activates only when that plugin is enabled.
- `PluginDisplayVariables` reads original event expressions, follows only references seeded by each plugin's displayed fields, and compiles source templates. Variable values are localized only during the specific rendering call; the original variable reader and source values are restored in `finally`.
- DynamicDatabase's FTKR equipment bridge uses temporary actor/equipment views. Item identities and logic-owned names are retained.
- SceneGlossary, BB_CustomSaveWindow and GetInformation use the shared variable catalog. Database title matching handles native escape decoding and icon-stripped titles before falling back to word fragments.
- MV DText keeps `dTextOriginal`/`originalValue` canonical while its display value is translated. Initial display and REAL_TIME refresh now use the same source. The interpreter and screen hooks no longer translate the same legacy payload twice.

All translators retain enabled-plugin detection and translation-disabled behavior. No locale filtering or Japanese-only source-key filter was added. Existing incorrect/duplicate cache entries were not deleted or migrated.

## Cache Manager

Only `message` and `message_portrait` seen events schedule automatic table refreshes. Other observed types increment a `new seens` counter; the refresh icon updates the table manually. Translation edits, completed translations and other cache changes still update normally. Harvesting a new empty key emits one seen notification, avoiding a separate cache-set refresh that would bypass this policy. Notifications continue through the existing root-window event bus.

## Verification

The installation-source probe found the dynamic quest header/footer expressions, saved info labels and the complete enemy-emergence template. A lookup against the actual, unchanged item-name cache returned `A Day as an Adventurer with Meetsa` for the icon-stripped original title.

Regression tests cover source extraction without script evaluation, the queued battle-log route, original keys across repeated DText refreshes, variable-reader restoration after errors, FTKR outfit/profile rendering, notification descriptions, saved-info preservation, bonus labels and the seen-refresh policy.

This is source, cache and automated-test verification; live gameplay was not performed. After updating the plugin separately, run Mass Translation for newly collected entries. The old example file should not also be installed alongside these shared fixes.

## Changed files

- Shared source/render support: `EventScriptDisplaySources.js`, `PluginDisplayVariables.js`.
- Translators: `DTextPictureTranslator.js`, `DynamicDatabaseTranslator.js`, `FtkrCustomSimpleActorStatusTranslator.js`, `GetInformationTranslator.js`, `SceneGlossaryTranslator.js`, `BBCustomSaveWindowTranslator.js`, `TsumioBattleResultTranslator.js`, `TMSoloMenuTranslator.js`, `MppSmoothBattleLogTranslator.js`, and the new `EmpBtMesNonViewTranslator.js`.
- Registry and declarations: `PluginTranslatorRegistry.js`, `types/rpgmaker-globals.d.ts`.
- Cache browsing: `TranslateCacheManagerPanel.js`, `CacheManagerRefreshPolicy.js`, `TranslateOnTheFlyCacheMethods.js`.
- Version: root `package.json` advances from 2.2.70 to 2.2.71.
- Tests: `tests/rj01042745-core.test.js`; existing original-source and battle-log fixtures updated in `tests/rj01332139-followup.test.js` and `tests/cheat-engine/www/cheat/translate-engines/plugins/translators/Rj01633285Ui.test.js`.

Final checks: `npm test` passed (1,530 tests in 286 files); `npm run check:translators` passed (363 translators); `npm run format` and `npm run lint` passed. `npm run check:duplicates` still exits nonzero for existing clones: 893 (76 same-file, 817 cross-file), down from the previous 894. None of the new shared modules or the new translator appears in that report.
