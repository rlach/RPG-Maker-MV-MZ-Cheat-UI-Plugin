# RJ01713398: world-map destination names and confirmation

`MapTravelSelect.js` v2.4 (MZ, PlatinumCorda) draws the reported destination
name with `Window_SpotName.drawText`. The name is text, not part of the map
graphic. Destinations come from the nested `spots` plugin parameter.

The same plugin renders the travel question with
`CONFIRM_TEXT.format(s.name)` and choices from `yesText` / `noText`. Defaults
are `%1へ行きますか？`, `はい`, and `いいえ`.

The dedicated translator reads the original manifest and collects destination
names, confirmation text, and both choices before display. The confirmation
placeholder is represented by the shared masked `\COT[0]` tag. Runtime hooks
attach to the scene's private name, question, and choice windows immediately
after `createAllWindows`, including a scene already open at initialization.
The original spot objects, transfer IDs, switch IDs, result variables, choice
symbols, and resources remain unchanged. Existing `map_name` translations can
also serve destination names; missing entries use `plugin_map_travel_select`.

Tests cover nested source parameters, defaults and overrides, repeated redraws,
confirmation substitution, choices, map-name cache reuse, source identity,
enabled-plugin detection, existing scenes, and translation disabled.

After updating the installed Cheat UI, run Mass Translation for MapTravelSelect.
Game files were read only. No deployment or live-game verification was performed.
