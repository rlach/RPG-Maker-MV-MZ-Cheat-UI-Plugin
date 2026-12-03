# RJ01428940 MEA: BattleEffectPopup initialization

The game uses Triacontane BattleEffectPopup 2.8.0 for MZ. The existing translator
expected the MV getter `Game_Battler.getMessagePopupText`; this version exposes
`getMessagePopup`, returning a structured popup object, so initialization failed.

The translator now supports both APIs. MZ scanning covers structured action
popup parameters, Buff/Debuff, StateGuard, Substitute, StateList, ParamName, and
both USER_POPUP/TARGET_POPUP event commands. The `%1` buff argument is protected
by the shared masked COT tag during translation and restored for native popup
formatting. Picture-mode filenames are excluded.

The runtime getter returns a presentation view when text changes. The queued
source object stays original. PluginCommonBase uses non-enumerable accessors,
so the view inherits original properties rather than spreading away flash,
sound, and style fields. Disabled translation and picture popups return the
original object unchanged. Existing MV support is retained.

Tests cover both versions, state/command scanning, templates, parameter names,
non-enumerable styling properties, repeated redraws, unchanged queued source,
picture filenames, and disabled translation. No deployment or live-game test
was performed. After updating the Cheat UI, run MT for Battle Effect Popup.
