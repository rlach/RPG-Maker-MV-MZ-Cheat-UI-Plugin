# RJ258729 message drawing offset

Source: `D:/!NEWORDER/GAMES/RJ258729/サモンクリエイションVer1.03/www` (MV).

The enabled **ALT_WindowTextMove v1.0.2** plugin has `zahyou_X: 25` and no vertical offset. It adds 25 pixels to text/icon drawing coordinates inside Window_Message, without changing `newLineX`, text-state advances, window width or padding. The generic geometry therefore saw the full contents width and omitted the extra left inset.

A dedicated enabled-plugin translator now registers a geometry provider for message and portrait-message layouts. It adds the positive pixel offset to the measured inset, preserving native font measurement and size steps. Description windows, manual widths and games without the plugin retain their previous geometry. Negative offsets do not advertise extra capacity outside the canvas. No game drawing method, message content or cache value is modified by the provider.

## Actual configured metrics

YEP_CoreEngine configures a width of 816, padding 18 and font size 28. The game's GameFont is `fonts/uzura.ttf`; its zero-glyph advance at 28 px is 14 px (verified from font units). Consequently:

- Before correction: 780 usable pixels, floor(780 / 14) = 55 digit advances.
- After accounting for ALT: 755 usable pixels, floor(755 / 14) = 53 digit advances.

This is a safe full-advance capacity. A visually readable 54th narrow glyph can fit with its trailing advance partly beyond the edge, which differs from the hard full-advance limit used by cache-time wrapping. No special one-character adjustment or hardcoded 54 was added.

The provider participates in the existing root-backed geometry/refresh mechanism. Wrapping remains translation postprocessing before cache persistence; there is no display-time reflow or cache migration. Existing cached translations need reboxing if their old line lengths should be corrected.

Tests cover the actual 816/18/28/25 configuration, portrait inset composition, description isolation, manual-width behavior, disabled plugin detection, invalid/negative offsets and unchanged renderer/font state. Full game execution was not tested and no files were deployed or modified in the game.
