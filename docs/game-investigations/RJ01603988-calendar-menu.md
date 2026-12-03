# RJ01603988 calendar and menu labels

Source: `D:/!NEWORDER/GAMES/RJ01603988/あたしの夏休み露出性活` (MZ).

## Findings

- The calendar is Chronus v2.4.1, rendered as text. Its authored formats are `MM月 DD日 DY` and `AMHH時 MI分`. Existing `plugin_chronus.ja-en.cache.json` translations changed them to `%M月 %D日 %Y` and `%H時 %M分`. Chronus does not understand these percent-based codes. This is model damage admitted by a translator that did not protect native format tokens.
- Money and playtime headings are text from NUUN_MenuScreen v1.8.0. This alias was missing from NuunMenuScreenExTranslator. The screenshot shows a valid money amount (`0 Yen`), but an untranslated heading; the visible percent codes belong to the date/time HUD. No evidence of corrupted money arithmetic was found.
- NUUN v1.8 stores status rows in `StatusList`, header rows in `InfoHeaderList`, footer rows in `InfoList`, and side rows in `InfoSideList`. Its presentation entry point is `Window_InfoMenu.dateDisplay`, inherited by the actual header/footer windows. Help command names remain logic-owned lookup tokens.

## Changes

Chronus scans immutable manifest parameters and exposes native format tokens as masked, consistency-checked `\CHR[...]` tags. At presentation it expands each token separately through Chronus's formatter, so translated literal English such as `Month` cannot accidentally be interpreted as `MON`. Existing corrupt cache entries are left untouched and no longer selected by the protected source keys; until the new keys are translated the original functional date format is displayed. Run Mass Translation for Chronus again.

NUUN_MenuScreen is now an enabled-plugin alias. Its original manifest supplies labels and help text for Mass Translation. The dateDisplay hook passes a translated copy of each row, preserving original settings, money values, playtime values and repeated-redraw source keys. Shared drawing hooks retain existing seen tracking. Run Mass Translation for NUUN MenuScreenEX to populate these newly detected labels.

Tests cover token protection, rejection of old percent-based cache entries, English literal preservation, repeated redraws, unchanged original data, translation disabled, immutable menu parameter scanning, and all v1.8 row sections. No game source files or cache files were edited, no graphics were changed, and no deployment or live game validation was performed.
