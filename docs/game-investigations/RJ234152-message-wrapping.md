# RJ234152: message wrapping contaminated by popup geometry

## Evidence

The reported source is an ordinary Show Text block (101/401, no portrait) in event 12 on Map014.json and Map017.json. Its canonical message cache entry contains the reported unbroken English line. The installed Cheat Engine is v2.3.9; wrapping is enabled, manual widths are disabled, and the saved fallback widths are 55/43.

This game enables MessageWindowPopup with font size 22 and padding 10; standard MV dialogue uses font size 28 and padding 18. TextLayoutGeometry cached a single measured layout per live message window. Measuring it while isPopup() was true captured the popup font/padding and reused that capacity for unrelated batch entries. With the standard 816-pixel window and half-em digit advances, this yields floor((816 - 20) / 11) = 72 rather than floor((816 - 36) / 14) = 55. The cache's longest raw message line is 72 characters. This is a reproducible geometry-selection bug, not a bypass by a plugin's message scanner. Historical cache files contain no measurement provenance, so the exact original run state cannot be independently recovered.

The regression reproduces the reported unchanged line through BaseTranslationEngine.postprocessTranslatedItem before the fix. Both geometry and wrapping assertions fail before the change, then pass after it.

## Change

MV popup-capable windows are measured through a read-only standard-dialogue view with isPopup disabled. The live window, font, popup target, size and message state are not mutated. Baseline geometry is cached consistently; source-aware layout providers still receive the actual window and original source text and can override the standard baseline. Automatic preview and pre-cache postprocessing consequently use the same standard capacity.

Tests cover popup-to-normal reuse, 55/43 capacities, wrapping of the exact example before cache persistence, unchanged live window state, and source-specific provider overrides. Existing geometry/provider tests are included. Settings comments were corrected to describe pre-cache wrapping rather than obsolete display-only reflow.

No existing cache, game files or installed runtime were edited or deployed. Existing translations retain their old line breaks until reprocessed; the fix applies to future translation postprocessing. Live gameplay was not tested.
