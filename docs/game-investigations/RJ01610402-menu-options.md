# RJ01610402 menu quantities, variable output and options

Source: `D:/!NEWORDER/GAMES/RJ01610402/Game` (MZ).

All reported strings are dynamically drawn text, not graphics.

- **Quantity units:** NUUN_MenuScreenEX stores `　回`, `　歩` and `ml` in `paramUnit` on MenuLayout status rows. The scanner and presentation-copy translation omitted this field. Both now include it, preserving authored leading whitespace and leaving numerical values unchanged. Original manifest parameters supply scan keys.
- **Variable 412:** the bottom status row evaluates `$gameVariables.value(412)` through `nuun_DrawMenuStatusContentsOrgParam`, instead of expanding a `\V[...]` escape. Safe variable translation previously did not recognize this as a display context. Only that rendering method now enters the existing variable display context; core safe-variable selection and cache lookup remain authoritative. General reads and condition checks stay raw, and exceptions unwind the context. The game's existing safe-variable configuration already contains 412; no configuration or cache files were changed.
- **Custom options:** NUUN_OptionEx v1.3.2 supplies category and option labels, keyboard/gamepad labels and configurable value captions in nested `OptionName` and `OptionsStringList` parameters. A dedicated generic translator scans the original manifest, plus visible built-in source strings. It uses the shared source-catalog presentation hooks and seen tracking. Command symbols, switch/variable IDs, key mappings, script expressions and saved configuration remain unchanged. Activation requires the enabled plugin.

Run Mass Translation for **NUUN MenuScreenEX** (units) and **NUUN_OptionEx** (options). Existing variable-value translations for 412 are reused automatically when enabled.

Regression coverage includes original source scanning, units with leading spaces, repeated redraws without translated source keys, approved variable rendering, raw condition evaluation, exception cleanup, disabled translation, nested option values and exclusion of configuration symbols. No deployment or live game validation was performed.
