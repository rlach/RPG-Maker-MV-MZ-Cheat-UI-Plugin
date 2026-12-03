# Soulnite UI translation (2.2.22)

Read-only inspection of `D:\!NEWORDER\GAMES\RJ275325\[200304][同人ゲーム][BAROQUPID] Soulnite～魂の精晶石～ [RJ275325]\www`.

## Dynamic text

- FTKR_CustomSimpleActorStatus 3.5.3 owns custom labels, gauge labels, item type/scope tables and actor nickname/profile ranks. Original Actors/Classes JSON, original plugin parameters/script and commands 324/325 in every original map/common event/troop supply source keys. Repeated scans never read localized runtime labels. The game scan finds 68 unique strings, including all authored rank changes.
- FTKR_CSS_DetailedStatus 2.1.4 owns only its own literal layout captions. Shared Simple Actor Status labels remain in the Simple namespace. This game's detailed layout has no additional literal captions. Known-source gates and the shared drawing guard prevent translated equipment/system labels from becoming new plugin keys. Existing cache entries are not migrated or deleted.
- dsJobChange 1.11.5 and dsJobChangeMenuAlt01: original class `jobInfo` notes and display parameters supply 38 strings, including the formation/class selection help shown in the report. Presentation hooks translate the description before glyph drawing; class IDs, battler filenames and requirements remain original.
- Torigoya_BalloonInBattle, legacy MV: actor/enemy `Speech/type[id]` note tags supply 28 dialogue entries in the standard `message` namespace. All custom speech types, randomized comma-separated variants, escaped commas and dynamic `\1` substitutions are covered. The exported balloon window's `setSpeech` method translates the selected text before sizing; the battler's speech and metadata stay original. Manual BalloonBattle commands use the same speech tags and display route.
- BattleEffectPopup 1.8.1: original popup parameters, BEP message note tags and BEP user/target popup commands supply text. The game has nine labels, including `弱点！`. The display getter returns translated text without mutating queued battler messages. Picture mode excludes filenames entirely. This covers the probable enemy-hit popup source; the report did not include a screenshot of that text.

## Confirmed image text

Decrypted inspection copies were created only under the repository's ignored `tmp` directory. The original game assets were not modified.

- `www/img/pictures/名前_イチカ.rpgmvp`: the complete framed speaker-name plate contains the baked name イチカ. Other `名前_*.rpgmvp` plates follow the same arrangement. Actor Names translation cannot replace these pixels.
- `www/img/battlehud/Layout_Party.rpgmvp`: contains the baked caption `←キー：状態異常説明`.

These require the image translation workflow; no overlays or asset replacements were added.

## Quick Start threshold correction

Native MZ speaker-name usage is now measured only over the active language pair's `message` and `message_portrait` cache entries. Original source blocks establish whether a cached body uses a native name. Troop/plugin/choice namespaces and other language pairs do not enter the threshold. Speaker-pattern detection remains unchanged and still runs first for mixed games.

## Validation boundaries

Regression tests cover original scanning, canonical cache ownership, repeated rendering, disabled translation, balloon sizing/substitution, popup picture-mode safety and cache-based threshold counting. The source scan above ran against the original game files separately from unit fixtures. Live gameplay and deployment were not performed.
