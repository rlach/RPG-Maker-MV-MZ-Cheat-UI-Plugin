# HZ remaining HUD labels and SceneGlossary collection rate

Game root: `G:/!NEWORDER/GAMES/RJ01536469/マンチニールHz  (v1.0.1)/HZ`.

## Screenshot audit

All remaining Japanese labels visible in the supplied HUD screenshot were confirmed as pixels in the following original image assets. Their values/quantities are drawn separately and are not the reported Japanese labels.

| Element                                                                    | Image paths relative to the game root                                                                                                                                   |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Health, energy and satiety headings                                        | `img/pictures/Sys/MainUI.png_`                                                                                                                                          |
| Keyboard control hints                                                     | `img/pictures/Sys/guide_pc.png_`                                                                                                                                        |
| Other controller hint variants                                             | `img/pictures/Sys/guide_ps.png_`, `guide_switch.png_`, `guide_xbox.png_` in the same directory                                                                          |
| Status, weapon change, inventory, warehouse buttons                        | `img/pictures/Sys/ui_sc.png_`                                                                                                                                           |
| Second shortcut page: companion dismissal, skill upgrade, map, work orders | `img/pictures/Sys/ui_sc02.png_`                                                                                                                                         |
| Companion/leader/player captions and names                                 | `img/pictures/Sys/d_ruikou.png_`, `r_ruikou.png_`, `p_ruikou.png_`, `doukou_none.png_`; equivalent d*/r*/p\_ assets exist for other party members in the same directory |

Original common events 35, 36, 72 and 90 select these images; common event 31 also selects party-card graphics. The inspected assets were decoded only into ignored local temporary files for verification. No replacement image or text overlay was created. No additional missing dynamic Japanese HUD label was found in this screenshot.

## SceneGlossary fix

The tested SceneGlossary version is 3.8.1 (MZ). Collection-rate captions are part of `GlossaryInfo[].CompleteMessage`; older layouts can use top-level `CompleteMessage`.

The previous scanner called `findPluginEntry()` without its required plugin-name argument. Its fallback relied on mutable PluginManager parameters, whose nested structures can be converted by PluginCommonBase. Moreover, the authored template may contain doubled backslashes, while the runtime getter exposes ESC characters. As a result the MT key could be absent or differ from the first observed key.

The scanner now reads original enabled plugin parameters from `js/plugins.js` and covers both nested and top-level UI fields. UI source keys normalize color/control-code escapes to a canonical single-backslash form. The existing Game_Party.getGlossaryCompleteMessage hook uses the same canonical key before `%1` is replaced with a percentage. No language-specific constant or game-specific collection caption is hardcoded, and the progress value, padding and source configuration remain unchanged. Disabled translation returns the exact original getter result.

Run SceneGlossary Mass Translation again. Historical cache entries are left untouched; no migration, deployment or live game validation was performed.

Tests cover MT discovery before opening a glossary, authored versus runtime escapes, formatted collection percentages, repeated observation with original keys only, disabled translation and legacy top-level parameters.
