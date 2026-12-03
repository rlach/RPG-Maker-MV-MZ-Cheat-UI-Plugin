# RJ01291815 Evilcat custom UI

Game root: `G:\!NEWORDER\GAMES\RJ01291815\The Fallen Angel - JP V3.0`. Engine: RPG Maker MZ. Repository version: 2.2.66.

## Reported surfaces

| Surface | Original source | Fix |
| --- | --- | --- |
| Player and heroine name input headings | CustomTitleScreen.js, Window_NameEdit.refresh | Original source catalog; shared Window_Base drawing translation |
| Skip-time and return-to-title questions | CustomMenu.js, Window_GameSkip.drawItem and Window_GameEnd.drawItem | Both original prompts collected before gameplay, translated at drawing |
| Movement speed choices | CustomSaveSetttings.js, Window_Options.statusText | All three return values collected: Normal, Fast and Super Fast source labels; config values 5/6/7 stay unchanged |
| Mail sender heading | CustomConversation.js, Window_Message.updateSpeakerName | Original concatenated template collected; speaker substitution preserved |
| Speech balloon clipping | CustomConversation.js and authored Show Text commands | Per-source cache-time geometry based on the original balloon index |

## Balloon finding

The bubbles are **not dynamically sized from Japanese or English text**. Visual inspection of a decrypted read-only copy of `img/faces/textballoon2.png_` shows a fixed atlas, 706 by 1344 pixels. CustomConversation draws slices from this atlas and chooses the text start from the face index. These are empty frame graphics, not baked Japanese text. No game images are edited, resized or replaced.

| Face index | Native text inset | Usable text width | Rows |
| --- | --- | --- | --- |
| 0 | 430 | 266 | 2 |
| 4 | 240 | 456 | 2 |
| 8 | 10 | 686 | 3 |
| 12 | 10 | 266 | 2 |
| 16 | 10 | 456 | 2 |
| 20 | 10 | 686 | 3 |
| 24 | 10 | 374 | 2 |

Original event scans associate full message text with the appropriate width. If the identical message occurs in multiple shapes, the smallest available width is used because the shared cache has one translation per source. The reported fishing sentence is in Map031.json, index 20, and uses 686 pixels / three rows. Across original maps/common events, 781 unique balloon messages were identified: 94 at width 266, 222 at 456, 461 at 686 and four at 374.

The shared translation postprocessor now passes the original source text through automatic geometry resolution to layout providers. Evilcat's provider uses that source to choose the fixed shape. Wrapping still runs only while creating the translated cache value. The drawing path receives the cached line breaks unchanged. Preview without a source uses the large balloon width, with no incorrect portrait gutter (the face graphic here is the whole frame).

## Source identity and coverage

EvilcatUiTranslator covers the authored CustomConversation, CustomTitleScreen, CustomSaveSetttings, CustomMenu, CustomChoice, CustomCore, CustomDayStatus, CustomWalking, CustomBattleSystem and CustomAudio family, plus its cooking, fishing and cleaning plugins. Source JavaScript is parsed, not executed. Exact literals and concatenated presentation templates are collected; command symbols and logic fields remain native. Activation requires three enabled suite members to avoid matching unrelated games with generic CustomMenu names.

Presentation uses the shared source-catalog Window_Base/Bitmap hooks and canonical seen tracking. The original source and event data are never modified. No saved names, option values, speaker coordinates or game identifiers are replaced. No cache migration or deletion is performed.

## Validation and follow-up

A read-only source probe found both input headings, both confirmation prompts, all movement-speed values and the mail sender template. Regression coverage verifies enabled-suite detection, source extraction, per-message geometry, repeated-source constraints, source forwarding into cache-time wrapping, unchanged cached line breaks at display, canonical seen keys, repeated redraws and translation-disabled behavior.

Validation: all 1,492 tests across 281 files passed; translator registration passed for 359 classes; formatting and lint passed. Duplicate checking still exits with the existing 897 clones (77 same-file, 820 cross-file), with no new or removed duplicate pairs compared with the pre-request report. This is offline/source-level validation; the game was not driven interactively and no translator files were deployed. After updating separately, run plugin Mass Translation and explicitly retranslate previously clipped dialogue: existing translated cache values are intentionally retained and are not silently rewrapped.
