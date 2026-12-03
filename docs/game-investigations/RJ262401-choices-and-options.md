# RJ262401: separate choices and configuration help

## Sources and cause

The game enables `SeparateChoiceWindow` (MV, 2017/2018 build) and Wataridori's `Scene_Original_Config` 1.0 (2018-03-06).

The five wide choices in the report are dynamic text, not images. `SeparateChoiceWindow` stores captions from event command 356 (`選択肢： <caption>`) and draws them with its closure-local `Window_OriginalSepChoiceList`. That window implements its own text rendering and uses the `choice` command symbol, which ordinary command translation skips.

Configuration help comes from `data/Text_Config.json`, displayed as three independent rows by the closure-local `Window_OptinTips`. The header `HLEP` is also drawn by code. `img/system/tips_window.rpgmvp` is only a blank decorative frame, verified by inspecting the image; no graphic needs translation for these reports.

Paths above are relative to the game's `www` directory, located under `D:\!NEWORDER\GAMES\RJ262401\【完全版】レティシア物語～スフェール王国の若き三姉妹～頒布用\www`.

## Implementation

- `SeparateChoiceWindowTranslator` collects the plugin's captions from original common-event and map JSON files. Parsing follows the native ASCII-space tokenization and first-argument behavior. It uses the dedicated `plugin_separate_choice_window` cache type.
- Its render hook supplies a temporary command list so both native width measurement and drawing use translated captions. The original list is restored in `finally`. Choice indices, symbols, interpreter buffers and game-message data remain unchanged.
- The plugin's fixed-position `\S[n]` and `\E[n]` icon tags are preserved as numeric control tags.
- `SceneOriginalConfigTranslator` collects all original help rows and source-script display literals, including `HLEP`. Drawing is scoped to the plugin's options/help windows. Configuration symbols, values and original JSON data are preserved.
- Both translators use normal enabled-plugin detection and translation settings. Disabled translation retains native text. Repeated redraws resolve original source keys, rather than collecting translated captions.

## Validation

A read-only catalog probe against this installation found **417 unique separate-choice captions**, including all five captions in the screenshot, and **51 configuration catalog entries**, including the `HLEP` header and the reported dash explanation.

Four regression tests cover original event collection, native tokenization, translated measurement, restoration after rendering exceptions, repeated redraw source identity, scoped help rendering, and disabled translation.

No game files were edited and no Cheat Engine files were deployed. Live gameplay was not performed. After updating the plugin separately, run Mass Translation to fill the newly collected choices and configuration-help cache entries.

Repository checks: `npm test` passed (1,516 tests across 285 files); `npm run check:translators` passed (362 registered translators); `npm run format` and `npm run lint` passed. `npm run check:duplicates` still exits nonzero for the pre-existing baseline of 894 clones (77 same-file, 817 cross-file); neither new translator appears in that report.
