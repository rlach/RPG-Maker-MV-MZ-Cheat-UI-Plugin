# RJ262401 custom menu translation

## Coverage and source identity

The enabled Wataridori author suite shares one presentation translator. It covers the title, main menu, items and their confirmation, equipment, skills, shops, synthesis, status information, encyclopedia, journey progress, story memories, diaries, map and save/load windows. Scene_Original_Config remains covered by its existing dedicated translator. The generic KMS_ExtendStatusScene plugin has a separate translator, including this game's optional adventure tips extension.

Original JavaScript catalogs and declared Text_* tables supply the sources. The inspected game yielded 3,025 Wataridori entries across 58 window constructors, plus 45 KMS entries. These are source entries, not a count of newly untranslated cache keys.

Tables: Text_NextPurpose, Text_Infomation, Text_Zukan, Text_ZukanItem, Text_Diary, Text_Story, Text_StoryItem, Text_Tyougou and Text_Tyougou_Speak. KMS reads Text_Tips only when the enabled source explicitly declares it. Discovery booleans are not translation entries. Crypto data is excluded.

Synthesis and menu conversations use the standard message cache; speaker/actor names use actor_name and recipe item names use item_name. Other authored labels and book text use the owning plugin namespace. Source text, whitespace and numbered encyclopedia row boundaries are preserved.

Drawing and width measurement are scoped to discovered plugin windows. Escape conversion also covers closure-local windows; globally accessible own renderer overrides are intercepted directly. Catalogs share canonical source resolution to avoid harvesting translated output during nested drawing. Ordinary message windows remain owned by the core translator. Translation-disabled drawing returns native text.

Command symbols, discovery flags, recipe keys, asset names, replay IDs, routing targets and save data remain original. Runtime table records and logic-dependent speaker names are not replaced.

## Graphics boundary

The reported blue labels, item confirmation, status tips, encyclopedia prose, journey labels and surrounding memory descriptions are dynamically drawn text. The dialogue and speaker name inside the opening memory thumbnail are baked into an image and require graphic editing:

`D:\!NEWORDER\GAMES\RJ262401\【完全版】レティシア物語～スフェール王国の若き三姉妹～頒布用\www\img\pictures\thumbnail\story0B_1.rpgmvp`

The thumbnail was inspected read-only. No graphic replacement or text overlay was added.

## Validation and application

Regression tests cover original source/table collection, enabled-plugin detection, typed cache reuse, source identity under repeated drawing, closure-local escape conversion, measurement, own renderer overrides, disabled translations, encyclopedia command/discovery preservation and optional KMS tables. A read-only catalog probe used the actual installed game's enabled manifest and original sources. This is not live gameplay validation.

Run Mass Translation for the new Wataridori Custom Menus and KMS status entries after updating the plugin through the normal workflow. No game files were changed and no deployment was performed.

Validation results: 289 test files / 1,548 tests passed; all 365 translators registered exactly once; formatting and lint passed. Duplicate checking still reports the existing 893 clones and exits unsuccessfully; none of the new suite files is listed in the report.
