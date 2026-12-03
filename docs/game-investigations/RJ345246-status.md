# RJ345246 status and Special Info

Target: `G:\!NEWORDER\GAMES\RJ345246\[Kimochi] Mercenary Band NTR [Ver21.12.20]\www`.

## Findings and changes

All reported labels, profiles and locations are rendered text. The relevant native drawing routes were inspected; no graphic editing or text overlays are needed.

FTKR_CustomSimpleActorStatus already owns the XPARAM/SPARAM labels, including accuracy and evasion. The installed game already has usable Accuracy/Evasion cache entries. FTKR_CSS_DetailedStatus could nevertheless block the simple translator: it marked an unchanged string as translated while its internal simple-source scan was still warming. It now lets unchanged strings continue through the remaining drawing hooks. Regression coverage exercises both hook orders and the warming case.

Full actor profiles contain references such as \N[21]. DynamicDatabase expands those names before the profile renderer observes them, preventing exact source matching. The simple translator now indexes original full profiles and their reference patterns, resolves the canonical actor_profile key before native line splitting, and passes a temporary actor view to drawing. Original actor data and names remain intact. Default profiles no longer create redundant plugin-specific full-profile/row sources.

Detailed status text(%1) layout values can be JavaScript expressions. The scanner extracts their display literals rather than sending executable expressions to translation. Original event assignments to the array slots explicitly read by those expressions provide the possible location strings, including 詰所２Ｆ. Array fields and numeric variables stay original. No safeVariableIds were enabled because these variables also contain game state and arrays; localization happens only at drawing.

CBR_eroStatus_NPC v1.0.1 is a separate MV plugin from the existing CBR variants. Its dedicated translator reads original addTxt definitions and changeChara substitutions in common events, troops and map events. Only fields proven to belong to text records are scanned. Text-variable bindings lead to their original event assignments; dynamic names become catalog slots. Picture references, control fields and pure dynamic placeholders are excluded. Event scripts are parsed with Acorn and never evaluated during scanning.

The NPC renderer expands variables and expressions itself, then uses canvas measureText and Bitmap.drawText directly. The translator temporarily wraps only that window's canvas measurement and drawing during update, restoring both methods in finally, including on exceptions. It translates evaluated text after native expression handling, so translated text never becomes executable input. Image loading, global CBR records, page state and saved data remain native. Shared catalog drawing guards preserve canonical seen keys under nested renderers.

## Validation

Original-source probes found 121 simple FTKR entries, 20 detailed-status entries (including repeated source occurrences before pending-key deduplication), and 62 CBR NPC entries. These are source entries, not counts of newly untranslated cache keys.

A read-only native-code probe exercised the game's actual CBR window update with a dynamic biography, confirming identical translated measurement/drawing text and unchanged CBR records. It also exercised native FTKR xparam drawing and full-profile rendering using the original actor_profile key. This is isolated native-code validation, not live gameplay verification.

Regression tests cover display-bound source extraction, exclusion of image IDs and unrelated array fields, dynamic names/counters, canonical seen keys, disabled translation, exception-safe restoration, full-profile identity and FTKR hook ordering while sources warm.

Implementation: CbrEroStatusNpcTranslator.js, BoundDisplaySources.js, FtkrCustomSimpleActorStatusTranslator.js, FtkrCssDetailedStatusTranslator.js, DisplaySourceCatalog.js, SourceTextCatalogTranslator.js, PluginTranslatorRegistry.js and types/rpgmaker-globals.d.ts. Tests: tests/rj345246-status.test.js and the existing FtkrCssSourceKeys.test.js. Package version: 2.2.78.

After updating, run Mass Translation for CBR NPC and the FTKR sections. Existing stat-label and actor-profile cache entries are reused. No game files, variable settings, caches or saves were edited; no deployment was performed.

Required check results: 292 test files / 1,561 tests passed. Formatting, lint and all 369 translator registrations passed. Duplicate checking still reports the existing 893 clones and exits unsuccessfully; none of the new files is listed in the clone report.

## 2.2.79 equipment follow-up

The equipment scene uses MPP_EquipStatusEX independently of FTKR. Its existing translator recognized MZ Terms parameters but missed this MV build's JSON xparams/sparams structs and separate resistance formats. It now reads those fields from the original manifest, scopes drawing/measurement to Window_EquipStatus, hydrates its source catalog on activation and reuses exact FTKR cache entries as a fallback. The original MPPlugin terms and numeric IDs remain unchanged. Unit tests cover MV/MZ extraction, captured equipment draw callbacks, repeated rendering, disabled mode and original-key seen tracking. A read-only probe exercised the actual native drawParamName function with the installed game's existing Accuracy/Evasion cache. No deployment or game-file changes were performed.
