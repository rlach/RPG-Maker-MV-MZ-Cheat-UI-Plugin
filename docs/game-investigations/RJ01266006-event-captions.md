# RJ01266006 event captions

Source root: `D:/!NEWORDER/GAMES/RJ01266006/[RJ01266006](同人ゲーム)[WILD FLOWER] 寝取り勇者 ～親友の母ちゃん妊娠させれば即クリア～ Ver24.11.12` (MZ).

## Reported text sources

The reported captions are dynamic text, not images. Map005 event 9 uses a `<Proximity Message>` comment block containing `最近は物騒だね。`; event 10 uses the same syntax for `退屈だわ…`. Event 11 uses `<Label>` for `\{親友の家`.

- **VisuMZ_4_ProximityMessages v1.00:** a dedicated translator covers original event notes, page comments, common/troop comments, tag aliases (`Prox`/`Proximity`, `Msg`/`Message`) and the `EventSetProximityMessageText` command's `Text:json` payload. The runtime getter `Game_Event.getProximityMessageText` supplies translated text before the plugin measures its window. Native range, tail, scale, event IDs and setter data are unchanged. Speech reuses the standard `message` cache rather than a duplicate plugin dialogue namespace.
- **VisuMZ_1_EventsMoveCore v1.60:** a separate translator covers inline `<Label: ...>` and multiline `<Label>` notes/comments. `Game_Event.labelWindowText` resolves the original template from `_labelWindow.originalText`, including after native variable expansion. When translation is present, the plugin's own `updateEventLabelText` expands variables using a temporary record; `finally` restores the exact original record. Conditions, offsets, movement settings, IDs, source text and save data remain unchanged. Cache namespace: `plugin_visu_event_labels`.

Both translators activate only for their enabled target plugins. Shared collection reads immutable data JSON, never translated runtime comment lists. Their getters leave source fields raw, so repeated measurement/drawing cannot harvest translated outputs. Translation disabled returns original results. No additional wrapping is performed at display time.

A read-only scan of the actual game found **17 unique proximity captions** and **14 unique event labels**, including all three reported examples. Unit tests cover source notes/comments and commands, all scan containers, cache namespaces, repeated lookups, native variable expansion, source-record restoration on exceptions, and translation disabled.

Run Mass Translation for the two new plugin phases. Proximity lines appear in `message`; labels appear in the plugin cache. No images were changed, no files were deployed to the game, and no live game validation was performed.
