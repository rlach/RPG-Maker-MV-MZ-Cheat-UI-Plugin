# RJ01713398: SoloPortraitMenu labels

The enabled MZ plugin `js/plugins/SoloPortraitMenu.js` renders both reported
labels dynamically. `locationLabel` defaults to `現在地` and `playtimeLabel`
defaults to `時間`; the original manifest explicitly supplies those values.
`Window_SoloInfo.refresh` draws them separately from the map name, playtime,
and currency. These labels are not images.

The dedicated translator reads label parameters from the original plugin
manifest and scans the plugin's display literals. Mass Translation can collect
them before their first display under `plugin_solo_portrait_menu`. Drawing
hooks are scoped to the plugin's info, status, and equipment windows, covering
its other custom display text while standard actor/item/term translations
continue to handle their respective values. Time, gold, map identifiers,
portrait filenames, plugin parameters, and save data are not mutated.

Tests cover original parameters despite translated runtime parameters, defaults,
enabled-plugin detection, repeated drawing, source-key identity, unmodified
time/location values, and translation disabled. Game files were inspected
read-only; no deployment or live-game validation was performed. After updating
the installed Cheat UI, run Mass Translation for SoloPortraitMenu.
