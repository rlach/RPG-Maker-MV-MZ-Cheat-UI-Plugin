# RJ238351: enemy-help captions

The reported private Window_EenmyHelp is created by Mano_EnemyHelpWindow v1.0 (MV, 2017-07-16). Its WeakName and ResistanceName parameters are configured as `良いな` and `ダメだ` in this game. They are drawn as text, not images.

The dedicated translator reads the original enabled-plugin manifest and original System.json element names. It translates captions under plugin_mano_enemy_help_window and reuses the standard element namespace for textual element lists, including single-character names. Drawing and text measurement are scoped to Window_EenmyHelp; icon lists, hidden-state rules, rates and source parameter/data objects remain native.

Regression coverage checks enabled detection, original-source scanning, repeated drawing, translated measurement, element concatenation, disabled translation and source preservation. A separate read-only probe evaluated the actual game plugin against lightweight native-class fixtures and invoked Window_BattleEnemy.callUpdateHelp: both captions translated, while the original weakness/resistance icons remained 77 and 64.

Run Mass Translation for Plugins after updating. No game files or settings were edited or deployed. Live gameplay was not tested.
