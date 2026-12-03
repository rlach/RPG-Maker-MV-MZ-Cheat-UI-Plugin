# Touch access and menu compatibility

## Original game evidence

- RJ01558063: MV MOG_BattleCommands v1.3 defines its renderer only when MOG_BattleHud is enabled. This game's manifest disables MOG_BattleHud. The translator now skips that unavailable renderer, while retaining support for custom standalone renderers.
- RJ01252355: the active Japanese-to-English message and message_portrait cache contains 8,207 entries, of which 2,172 use native MZ speaker names (26.5%). The inclusive 50% fallback threshold is therefore not met. The original-data speaker scan remains unchanged; Quick Start now explains the numerator, denominator and threshold.
- RJ01521518: K_OriginalMenuScreen draws the current map display name; SaveFileExtras v1.07 draws saved location metadata. Both presentation boundaries use standard map_name translations and Seen tracking. Save metadata and map identifiers remain original. Standard map-name Mass Translation supplies the strings; no separate plugin text cache is needed.
- RJ01496131: Map018 displays the quest log as picture layers. The reported bullets are baked into `D:\!NEWORDER\GAMES\RJ01496131\onagono_new\img\pictures\quest1.rpgmvp` and `quest2.rpgmvp`. Other layers are `quest_note.rpgmvp`, `quest3.rpgmvp` through `quest17.rpgmvp`, and `quest8plus.rpgmvp` in the same directory. These require the image translation workflow; no runtime overlays were added.

## Touch and save-path behavior

The startup notification offers an action to open the overlay. General settings expose an optional compact, translucent launcher in any corner, defaulting to top left. Settings are persisted independently of window geometry and shared through root-window state and events. Button input stops propagation to the game.

MV local save paths resolving exactly to a drive-root save directory produce a persistent amber warning when the existing save-path fix is disabled. Its action enables and persists that fix. Existing saves are neither moved nor deleted. MZ, web storage, and ordinary game-local/custom paths do not produce this warning.

## Validation boundary

Unit coverage exercises plugin dependency detection, original asset identities, translation-disabled behavior, immutable save metadata, launcher persistence and corner placement, root/external-window synchronization, save-path classification, startup actions and queued notification callbacks. Game files were inspected read-only. No deployment or live in-game UI validation was performed.
