# RJ01778821: Hitozuma clicker UI translation

Version: 2.4.26.

The installed MZ game uses an author-written suite: HitozumaDifficulty, AppMenu, AppShopScene, ClickerUpgrade, OsawariPlus, OsawariHUD, HitozumaExpBar, HitozumaWindow and HitozumaMobRecall. A single enabled-plugin-detected source-catalog translator covers these related plugins.

## Sources and rendering

Plugin JavaScript and original parameters provide difficulty labels/descriptions, upgrade names/descriptions/shop dialogue, units and remaining EXP. Original event script blocks referencing $bossData, OSW, Upg or HzDiff provide reaction tables. Control Variables expressions for display variables 28, 37 and 57 provide names and damage/counterattack templates. Unrelated map names, scripts and numeric game state are not harvested. Sources are parsed, never evaluated.

Shared Window_Base.drawText/drawTextEx and Bitmap.drawText hooks resolve the catalog only at presentation; textWidth uses the same translated values. Game_Picture.getDText resolves expanded DTextPicture text, including multi-line logs. Author-inserted wrapping maps to an unambiguous original source before lookup. Without a cached translation, original wrapping remains intact. ESC controls are preserved. Seen tracking uses BasePluginTranslator.resolveRuntimeTranslation on original keys. No variables, boss tables, save state or logic-owned names are translated in place.

The installed-game read-only scan found 770 entries and 15 templates, including the reported difficulty description, shop title, upgrade labels, remaining-EXP prefix, reaction sentence and both damage formats. Unit coverage includes repeated nested drawing, original-only seen keys, disabled translation, source preservation, runtime wrapping and ESC controls. Live game behavior has not been verified. No game files/settings were edited or deployed.

## Baked text assets

The illustrated nameplate, stage progression labels and weakness-display toggle are baked text. Use **Images → Image Translation** for these assets; the translator adds no image overlays. Exact installed asset paths:

- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\visual_on.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\visual_off.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\nameplate_1000.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\stages_1000_0.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\stages_1000_1.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\stages_1000_2.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\nameplate_2000.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\stages_2000_0.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\stages_2000_1.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\stages_2000_2.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\nameplate_3000.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\stages_3000_0.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\stages_3000_1.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\stages_3000_2.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\nameplate_4000.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\stages_4000_0.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\stages_4000_1.png_`
- `G:\!NEWORDER\GAMES\RJ01778821\RJ01778821\人妻ハーレム支配\img\pictures\osw\stages_4000_2.png_`
