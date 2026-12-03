# Revenger Guidance translation (2.2.25)

Read-only inspection of `D:\!NEWORDER\GAMES\RJ276433\(同人ゲーム) [200208][RJ276433][さぁたいず] Revenger (files)\www` confirmed that Guidance is dynamic profile text, not an image.

Common Event 17 runs Common Event 168 before opening the menu. Event 168 updates actor 4 using `$gameActors.actor(4).setProfile("...")`. The reported text is one of these progress-dependent literal assignments. TMSoloMenu's `PROFILE` renderer passes the actor profile to `drawTextEx`; the previous translator covered labels and free-text variables but missed this route.

`TMSoloMenuTranslator.js` now reads original actor profiles, profile commands (325), and literal actor `setProfile` calls in original map/common-event/troop scripts, including multiline 355/655 scripts. Acorn parses syntax only; computed expressions and unrelated setters are excluded. Plugin parameters also come from the original manifest rather than mutable runtime parameters.

Only the created solo status window's drawing arguments are translated. Both `drawText` and `drawTextEx` share a nested-render guard. Original profile fields, setters, event lists, game logic and save data remain untouched. Known-source resolution tracks Seen without collecting translated redraw output. Source scanning found 73 unique TMSoloMenu strings, including 38 distinct event-assigned profiles and the exact reported Guidance text.

`tests/tm-solo-guidance.test.js` covers original inputs, common-event/map/troop extraction, multiline script parsing, excluded dynamic/unrelated calls, cache hits, repeated redraw, disabled translation and restoration after a rendering error. Existing TMSoloMenu tests remain applicable. After updating the translator, run the TMSoloMenu plugin phase in Mass Translation.

No game files or cache settings were modified and no deployment was performed. In-game rendering remains unverified; original-source scanning and unit tests were performed separately.
