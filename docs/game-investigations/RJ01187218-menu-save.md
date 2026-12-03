# RJ01187218: Cherry menu variables and NUUN save details

The game uses Cherry_MenuScreenCustomAdd, Cherry_simstatus and an author-modified NUUN_SaveScreen v1.4.1-style layout. The reported text is drawn dynamically, including Bitmap.drawText labels; no image replacement is needed.

Cherry reads variable IDs 9 (lust state), 30 (recent event), and 26/27/28 (partner descriptions) directly in its display methods. These IDs are already enabled in the game's safe-variable settings. The new author-suite translator scopes all Cherry status render methods to the existing safe-variable display context and collects original JavaScript/parameter text for captions. Temporary window/bitmap drawing hooks are restored in finally blocks.

The modified NUUN layout stores variables in SaV01-SaV06 and CaV. Save display now resolves string values only for configured safe variable IDs, using the value in that save's info object. Current-session variables and save objects are untouched. The fallback AnyDefaultName caption and original label methods 3/4 are now included in label hooks.

Tests cover safe display contexts, repeated draws, rendering exceptions, disabled translation, cached saved values, unsafe variables and save immutability. No target game files/settings were edited or deployed. Run plugin Mass Translation to translate newly collected Cherry captions; existing selected variable translations are reused.
