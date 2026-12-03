# RJ241915 Darkelf menu CPU investigation

Game root: `D:\!NEWORDER\GAMES\RJ241915\Darkelf`. RPG Maker MV. Repository fix: 2.2.69.

## Observed source behavior

MenuCommonEvent's active configuration runs common event 17 only in Scene_Menu. The event shows static picture layers and rebuilds a DTextPicture containing four blank rows and fifteen variable-driven statistics on every interpreter cycle. There is no wait command. MenuCommonEvent updates that common event every frame, explaining why the work is concentrated in the main menu.

The bundled native DTextPicture MV implementation assigns `Date.now().toString()` to the generated picture name on each Show Picture. Sprite_Picture treats that new name as a new image and runs makeDynamicBitmap: a virtual text measurement pass, then allocation and drawing of a real text bitmap. Repeated layout/glyph rendering also repeatedly crosses translation hooks. Disabling image replacement cannot remove that dynamic-bitmap work.

The installed game did not contain the new shared CatalogDrawingContext from 2.2.68, so that new code was not the cause of the reported regression. The added CPU cost from all individual hooks has not been measured in a live CPU profile. The source establishes a repeated-work hotspot, not an exact attribution of total CPU time.

## Fix

DTextPictureTranslator now wraps Game_Screen.showPicture for MV. It compares the previous and newly created text pictures **after** native showPicture has run, then preserves the prior generated name only when all DText info fields match. Primitive fields and the variable-ID arrays are compared by value. Thus an unchanged picture can retain its existing rendered bitmap. Changed text, resolved variable values, size, font, alignment, color, window frame or variable dependencies invalidate reuse normally. Ordinary named image pictures do not participate. Native picture position/opacity/animation state still updates normally because native showPicture always runs.

Comparing inside Game_Picture.show is insufficient in native MV: Game_Screen creates a fresh Game_Picture on each invocation, with no previous instance state. The fix is therefore at the screen boundary. It applies independently of whether translation is enabled and does not change event timing or game logic. No game files or cache values were edited, and no files were deployed.

## Validation and limits

A read-only VM probe executed the game's actual DTextPicture plugin against minimal engine boundary stubs, along with the exact repository reuse method. For 120 identical refreshes, the native path produced 120 name invalidations; the fixed path produced one. This measures invalidation count, not live canvas time, FPS or CPU percentage. The inexpensive command-assembly timings were similar, as expected; the avoided bitmap drawing was not simulated.

Unit coverage reproduces MV's fresh-picture allocation, repeated menu frames, position updates, variable-value changes, style changes and transitions to/from ordinary image pictures. A live gameplay check after a separate update is still required to confirm the reported responsiveness and CPU improvement. If significant CPU remains, a live profile should separate the per-frame command/escape conversion cost from canvas rendering and hook overhead rather than assuming this is the only contributor.


Implementation files: `cheat-engine/www/cheat/translate-engines/plugins/translators/DTextPictureTranslator.js` and `tests/dtext-menu-reuse.test.js` (shared release metadata in package.json).

Final combined validation: 1,512 tests passed across 284 files; all 360 translator registrations passed; formatting, lint and whitespace checks passed. Duplicate checking still exits with the existing 894 clones, with no new duplicate pairs relative to 2.2.68.
