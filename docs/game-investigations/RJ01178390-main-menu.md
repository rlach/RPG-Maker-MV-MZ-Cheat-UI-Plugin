# RJ01178390 custom main menu

## Text versus graphics

The reported main menu is a common-event picture menu opened by MenuCallCommonMZ (event 8). PictureCallCommon provides button interaction. It is not the standard LL_MenuScreenCustom scene, even though that plugin is also enabled.

The selected-option description comes from variable 84, displayed by DTextPicture through \V[84]. Common event 10 assigns twelve original literal descriptions using event code 122. Original common events, map events and troops were audited: no variable-84 conditional comparisons or non-display script reads were found. No plugin directly reads value(84) or _data[84].

Variable 84 was added to the existing safeVariableIds in this game's www/cheat-settings/translate-cache/variable-translation-settings.json. All existing IDs were preserved. Run Variable translation in Mass Translation after reloading settings/restarting the game. The existing variable_value/DTextPicture presentation path handles these strings; no new translator or game-source edit is necessary.

The character name 黒上ルナ, all twelve side buttons (both selected and normal states), and the four time-of-day badges are baked into images. They were decoded and visually inspected read-only. They require the image extraction/replacement workflow or a graphic designer. No images were changed and no text overlays were added.

## Exact image files

- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts07.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts03_01.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts03_02.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts03_03.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts03_04.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts08off.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts08on.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts09off.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts09on.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts10off.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts10on.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts11off.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts11on.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts12off.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts12on.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts13off.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts13on.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts14off.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts14on.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts15off.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts15on.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts16off.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts16on.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts17off.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts17on.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts18off.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts18on.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts19off.png_`
- `D:\!NEWORDER\GAMES\RJ01178390\[RJ01178390](同人ゲーム)[くらいうぇ～ぶ] 黒上ルナの復讐 Ver1.01\img\pictures\rpg004_menuparts19on.png_`

07 contains the name; 03_01 through 03_04 contain morning/day/evening/late-night labels. Buttons 08 through 19 are Items, Equipment, Synthesis/Upgrade, Skills, Skill Tree, Quests, Sexual Experience, Status, Achievements, Options, Save and Quit.

Only the allowed per-game translation settings file was changed outside this repository. No game source, save, translation cache entry or graphics were modified; no deployment was performed. Repository package version: 2.2.80.


The real Variable assignment scanner was exercised on common event 10 with allowedVariableIds={84}; it collected all twelve menu descriptions.

Required checks passed: 293 test files / 1,563 tests; formatting; lint; all 369 translator registrations. Duplicate checking still reports 893 pre-existing clones and exits unsuccessfully.
