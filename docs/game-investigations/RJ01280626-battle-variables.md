# RJ01280626 custom battle variable formatting

Target: `D:\!NEWORDER\GAMES\RJ01280626\ゲームデータ\www`.

## General runtime fix

The reported tutorial lines and battle notifications are rendered text, not graphics. Their original variables contain RPG Maker's internal ESC sentinel, while cached translations contain backslash notation such as \C[3], \N[1] and \V[718]. Native convertEscapeCharacters converts backslashes before expanding variables, so translated variable controls inserted later were printed literally.

Safe cached variable values are now normalized to the engine sentinel at the display-only value boundary. Standard and bracketed plugin controls, icons, font controls and wait/instant-text controls are handled; escaped literal slashes and ordinary paths are preserved. The variable store and ordinary gameplay reads remain original.

Native MV conversion only runs two variable passes. Display conversion now finishes deeper inserted variable references with a bounded cycle check, then resolves actor/party/currency references. Color and plugin formatting controls remain available for the native text renderer. The existing translation-mode policy controls this behavior, including cache mode. With translation disabled, native behavior remains unchanged.

Actor/party reference rendering now uses existing actor_name, enemy_name and command caches without modifying actor names. Enemy names with an Lv suffix reuse the canonical base-name key and retain the level, preventing dynamic full-name cache keys. Translated values are not harvested as new sources.

MPP_ChoiceEX builds with help windows now receive the existing draw-time caption fallback too; previously it was installed only for older builds without help APIs. Original command names, enable flags and branch data remain unchanged.

## Additional safe variables

The battle commands are variables too: common event 998 populates icon-bearing labels used by this.setupChoices and ordinary choices. IDs 4977 and 4981 through 4999 were missing from safeVariableIds. Original common events, troop pages, maps and plugins were checked for direct comparisons and script reads; the only detected script reference in this range assembles display choices, with enable/visibility conditions based on separate switches.

These twenty IDs were added to the target game's cheat-settings/translate-cache/variable-translation-settings.json. All existing settings were preserved. Run Variable translation in Mass Translation for these additional labels. Existing cached tutorial/notification translations need no retranslation for the formatting correction.

## Validation

Regression tests exercise the production Game_Variables hook and native-shaped conversion sequence, color/icon/font controls, nested values, names, bounded cycles, raw gameplay reads, disabled/cache modes, original enemy-name keys and modern MPP captions with help APIs.

A read-only probe used the actual game's convertEscapeCharacters and actorName methods with its existing cache. It produced internal color controls, Misa's translated name, 75%, and 100(+20), with unchanged raw variables. This is native-code verification in isolation, not live gameplay testing.

Implementation: VariableEscapeText.js, VariableDisplayContext.js, TranslateOnTheFlyRuntimeMethods.js and MppChoiceExTranslator.js. Tests: variable-escape-text.test.js, TranslateOnTheFlyRuntimeMethods.command.test.js and mpp-choice-help.test.js. Package version: 2.2.81.

Required checks: 294 test files / 1,568 tests passed; formatting, lint and all 369 translator registrations passed. Duplicate checking still reports 893 pre-existing clones and exits unsuccessfully.

No game source, saves, graphics or existing cache entries were changed. Only the permitted safe-variable settings were configured. No deployment was performed.
