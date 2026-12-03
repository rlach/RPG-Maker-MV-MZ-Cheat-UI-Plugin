# RJ01233104: EventLabel labels

The reported label is dynamic text from the enabled Triacontane EventLabel plugin (MZ). Map077 event 6 has the original name `ノーマルエピソード` and no note override. The plugin's `showDefault` setting is true. Its `Sprite_EventLabel.updateLabel` reads `Game_Event.getEventLabel`, converts escape characters and redraws only when the text or size changes. It is not a baked image.

## Findings and changes

- EventLabelTranslator called `findPluginEntry()` without a plugin name. The current base helper requires that argument and returns null otherwise. The scanner consequently treated `showDefault` as false and could omit event-name labels. The call now supplies the detected plugin name.
- Scanning previously depended on live CommonEvents, Troops and MapInfos globals, which can still be unavailable during initialization. The scanner now reads original files and plugin parameters. It collects default event names, explicit LB notes and SHOW_LABEL commands from map pages, common events and troops without harvesting translated runtime data.
- Explicit LB note values preserve their authored leading spaces, matching native metadata extraction.
- Runtime labels use the shared cache resolver at `Game_Event.getEventLabel`, returning a presentation copy and preserving `_labelText`, font size, visibility conditions, switches and original event names. Seen tracking uses the original key; runtime-created labels can be harvested. Disabled translation returns native text. The base translator owns the hook guard.
- Scan failures propagate instead of silently finalizing an empty scan; parallel scans share one promise.

The existing game cache already contains `ノーマルエピソード` -> `Normal Episode` in `www/cheat-settings/translate-cache/plugin_event_label.ja-en.cache.json`. No cache values were changed. The previous renderer failing to display that existing entry was not reproduced in a live game; regression tests exercise the cache lookup on repeated native label reads.

## Files and validation

Implementation: `cheat-engine/www/cheat/translate-engines/plugins/translators/EventLabelTranslator.js`. Regressions: `tests/event-label.test.js`. Version: 2.2.64.

Tests cover configured default labels, EV-name hiding, LB_No and explicit labels, original-file scanning before live globals exist, command sources, repeated cached display, runtime misses, disabled translation and preservation of source text and size. No deployment, game-source modification or live-game validation was performed.
