# RJ243859 EventInformation initialization

The game bundles **EventInformation v1.0.0 (MV)**. This version is closure-local and does not expose `_PD_EventInfomation.convertEscapeCharacters`; requiring that newer API caused translator initialization to fail.

The translator retains the v1.1 conversion hook and adds a v1.0 presentation hook on `Game_Event.pd_EI_setInformation`. Translation occurs after the plugin parses `info:` / `infoMove:` directives, but before it measures and draws the label. Spaces and commas in translated captions therefore cannot change directive parsing, font size or movement offsets. Event comments and source strings remain original; repeated page setup resolves only the original cache keys. Disabled translation calls the native drawing method with its original text.

MT now reads leading event comments from immutable original data JSON through the shared event-list reader, rather than mutable runtime lists. Native lowercasing and directive tokenization are preserved. No custom escape codes are introduced by v1.0.

Regressions cover legacy initialization, repeated page setup, translated spaces/commas, native sizing, preserved offsets/source comments, modern variable escape conversion, immutable MT extraction, leading-comment boundaries and translation disabled. No game files were modified, no deployment was performed, and no live game validation was performed.
