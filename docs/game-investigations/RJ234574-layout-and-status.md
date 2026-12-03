# RJ234574: layout and status

## Changed files

- `cheat-engine/www/cheat/js/translation-runtime/TextLayoutGeometry.js`: reusable native window measurement.
- `cheat-engine/www/cheat/translate-engines/plugins/translators/GraphicalDesignModeTranslator.js`: independent authored geometry provider.
- `cheat-engine/www/cheat/translate-engines/ai-engine/AIEngine.js`: final cached description height check.
- `cheat-engine/www/cheat/translate-engines/plugins/translators/ExpandStatusSceneTranslator.js`: original-text extraction and whole-caption display hooks.
- `cheat-engine/www/cheat/translate-engines/plugins/PluginTranslatorRegistry.js`: translator registration.
- `tests/rj234574-layout-status.test.js`, `types/rpgmaker-globals.d.ts`, and `package.json`: regressions, declared plugin data, and version 2.2.61.

## Geometry and cached descriptions

The enabled GraphicalDesignMode plugin loads `data/ContainerProperties.json` when a window is attached to its scene. Standalone title-screen probes therefore used the default 28px font instead of the configured 20px font. Opening an actual item or map window applied only that window's settings, causing the two independently displayed capacities to appear inconsistent.

The existing GraphicalDesignMode translator now provides authored window geometry through the shared layout-provider interface. Dialogue uses Scene_Map's Window_Message settings; descriptions use Scene_Item, then Scene_Skill/Scene_Equip settings, with Scene_Battle as a fallback. These choices do not depend on the current scene. Measurements use a detached presentation probe and native font metrics; game windows and configuration are not mutated. The supplied item settings produce 77 digits at base font size. Other games without this enabled plugin retain the existing geometry path.

AIEngine checked newline counts before its final translation postprocessing. Wrapping can introduce more lines afterward. Final description strings are now checked against the row limit before they enter the translation cache, independently of whether box dimensions were included in the LLM prompt. Overflow remains a suspicion, not an instruction to truncate content. No runtime wrapping was added. Existing cache entries are not migrated or rewritten.

## Status text

ExpandStatusScene 1.1.2 draws captions as separate glyphs on two bitmaps. A dedicated translator reads the original plugin manifest's label fields, its two fixed keyboard hints, and actor `<tsumio>` note payloads from the original Actors.json. The private status window is reached through Scene_Status.refreshActor; whole strings are translated and tracked before createBasicText_ESS splits them into glyphs. Actor notes are resolved at their return boundary. Parameters, actors, class identifiers, and saves remain original.

## Graphics

These screenshot elements are image content, verified in separate decrypted inspection copies. All paths are under:

`D:\!NEWORDER\GAMES\RJ234574\今日から私が悪の首領！？_ver1.02\www\img\pictures\`

- Operation button: `btn_a00d.rpgmvp`, `btn_a00e.rpgmvp`.
- Operation explanatory panel: `tips_a00.rpgmvp`.
- Other base explanatory panels: `tips_a01.rpgmvp`, `tips_a02.rpgmvp`, `tips_a03.rpgmvp`.
- Mouth label and state: `05kuti0.rpgmvp`, `05kuti1.rpgmvp`.

No graphics, overlays, target-game code, or installed Cheat UI files were changed.

## Verification

Regression coverage exercises title/item/title transitions with simultaneous independent geometry, private status windows before per-glyph drawing, repeated redraws, original-key tracking, translation disabled, original-file extraction, and final description row overflow. Live gameplay was not tested and no deployment was performed.
