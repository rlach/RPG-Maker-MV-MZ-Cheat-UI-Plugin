# Nightmare: RubyText

The enabled RubyText 1.0.0 plugin renders dialogue ruby dynamically. Its balanced `\rb[base,reading]` syntax uses the final comma as the separator.

The RubyText translator registers a translation-only `rubyBase` tag mode. TagManager expands the base before ordinary tag masking, preserving nested control codes while omitting readings and ruby wrappers from model input and translated output. AIEngine retains the full original value and cache key. Native rendering and game/save data remain unchanged.

Example: `ルイ、\rb[大丈夫,だいじょうぶ]？` is submitted as `ルイ、大丈夫？`. Existing cached translations are not rewritten.

The game's user-defined escape RB tag is removed from game-settings.json with an adjacent backup. No game source or deployed Cheat Engine files are changed.

Validation covers both tag formats, enabled-plugin detection, nested brackets, nested ruby, control codes, malformed input, and the complete AI request/cache identity path. Live game rendering has not been verified.

## UI suite and ruby validation follow-up (2.4.3)

`TranslationSuspicions` previously deleted the complete ruby token, including its base. This made a medial ellipsis look like final punctuation and incorrectly rejected translations such as `Charm... complete`. Validation now expands translation-only tags first; actual final punctuation remains checked.

`NightmareUiTranslator` covers the enabled author-written suite: SkillStreet, SkillPointHud, ObjectiveDisplay, SaveScreen, QuestAcceptScreen, EquipViewOnly, CheatMenu, NekoShop, InfoDealer, HelpScreen, Recollection, WorldMapSelect, ShopScreen, TreasureInfo, and SoundtrackScreen. It reads original plugin JavaScript and the authored plugin manifest. Quest names, descriptions, locations and clear conditions come from original `data/Quests.json`; save locations come from map display names, using the existing `map_name` namespace. Event scripts and unrelated map/event fields are not scanned.

Shared source-catalog hooks translate at Window_Base.drawText/drawTextEx and Bitmap.drawText, with textWidth measurement using the same presentation lookup. Shared drawing guards prevent nested rendering from collecting translated output. Seen tracking uses BasePluginTranslator.resolveRuntimeTranslation. Quest records, IDs, numeric values and save records are never rewritten. Crystal `<C>` centering and `<Y>` colors are normalized to their rendered form; skill references become protected dynamic catalog slots.

A read-only scan of the installed game's enabled sources produced 755 entries and found all sampled reported labels, objectives, quest names and save locations. Unit coverage includes both reported ruby failures, real final-punctuation rejection, original parameter/quest scanning, crystal formatting, nested redraw identity and translation-disabled behavior. This is source/test validation, not live game verification.

The main-menu chapter heading is baked into images loaded by ObjectiveDisplay.createChapterSprite. These graphics are outside translator scope:

- `G:\!NEWORDER\GAMES\d_667531\Nightmare\img\pictures\chapter_1.png_`
- `G:\!NEWORDER\GAMES\d_667531\Nightmare\img\pictures\chapter_2.png_`
- `G:\!NEWORDER\GAMES\d_667531\Nightmare\img\pictures\chapter_3.png_`
- `G:\!NEWORDER\GAMES\d_667531\Nightmare\img\pictures\chapter_4.png_`
- `G:\!NEWORDER\GAMES\d_667531\Nightmare\img\pictures\chapter_5.png_`
- `G:\!NEWORDER\GAMES\d_667531\Nightmare\img\pictures\chapter_6.png_`
- `G:\!NEWORDER\GAMES\d_667531\Nightmare\img\pictures\chapter_7.png_`
- `G:\!NEWORDER\GAMES\d_667531\Nightmare\img\pictures\chapter_8.png_`
- `G:\!NEWORDER\GAMES\d_667531\Nightmare\img\pictures\chapter_9.png_`
- `G:\!NEWORDER\GAMES\d_667531\Nightmare\img\pictures\chapter_10.png_`
- `G:\!NEWORDER\GAMES\d_667531\Nightmare\img\pictures\chapter_11.png_`
- `G:\!NEWORDER\GAMES\d_667531\Nightmare\img\pictures\chapter_12.png_`
- `G:\!NEWORDER\GAMES\d_667531\Nightmare\img\pictures\chapter_13.png_`
- `G:\!NEWORDER\GAMES\d_667531\Nightmare\img\pictures\chapter_14.png_`
- `G:\!NEWORDER\GAMES\d_667531\Nightmare\img\pictures\chapter_15.png_`

## Cache integrity follow-up (2.4.4)

The reported mixed-language messages were synthesized by the catalog bridge, not by seen harvesting inserting source text into a target. A particle-only template (`\COT[0]で\COT[1]`) matched arbitrary dialogue, substituted untranslated source captures into its cached English translation, and wrote the result into the message cache without AI validation. This also explains why no foreign-character warning was attached.

The shared bridge now accepts exact catalog sources or templates explicitly declared as message/message_portrait sources, and preserves existing usable message translations. Copied results receive foreign-script suspicion checks. XoMgrSentence explicitly recognizes canonical source text behind rotating variable references; AddPartyloser retains its explicitly message-owned recruitment templates. Nightmare rejects unanchored short particle templates, including punctuation-only anchors.

WorldMapSelect destination names are scanned from original Destinations parameters into the `command` namespace used by addCommand, including locked destinations. Map and quest location hydration preserves this namespace. SkillStreet CenterConfirm prompts are scanned from original common events and map event scripts: only literal text arguments of that specific call are collected, never action IDs or unrelated script strings.

A read-only installed-game probe confirms `現実に戻りますか？` is present before observation, `ウィトラの塔` uses `command`, and no short particle templates remain. Regressions cover both reported mixed-language messages, preserving existing cache values, foreign-script warnings on direct copies, locked travel destinations, and narrow event-script extraction. Existing cache values are not migrated or deleted; no game source/settings are changed or deployed by this follow-up.

## Informant, battle-skip and SP follow-up (2.4.5)

BattleSkip v1.1.1 and EnemySpReward v1.0.0 are part of the same Nightmare author suite and are now enabled aliases. Their original ConfirmMessage, SkipCommandName and MessageFormat parameters are scanned. The SP notification includes the native leading `\.` control code and a protected dynamic amount, declared explicitly as a message template so it can feed the standard message cache without general UI-template composition.

InfoDealer's original external `data/InfoDealer.json` is scanned regardless of topic availability or purchase state. Full titles and their free/purchased/price choice variants use the standard choice namespace; message blocks use message, retaining original ruby markup in source keys. Optional quest acceptance names are also cataloged. Original menu/insufficient-money parameters and the complete purchase confirmation (including current-gold value) are included. Prices, switches, topic IDs, callbacks and purchased save state remain unchanged.

Read-only validation against the installed game confirmed the battle-skip question, the complete purchased Asdrift Forest hint, and the colored SP reward template. The two current Asdrift choice entries had empty targets; the partial on-screen result came from display fragment replacement. Complete choice keys can now be found and translated by Mass Translation before the topic is encountered. Regression coverage verifies original source identity, protected SP amount/color controls, and repeated full-title resolution without translated seen keys. No cache cleanup, deployment or live-game validation was performed.
