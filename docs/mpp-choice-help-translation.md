# MPP ChoiceEX help on selection

Verified source: MPP_ChoiceEX 4.3.5 (MV/MZ), bundled with RJ01438753 DLC
v1.13.2 under the RJ01612098 game directory. The reported texts are reusable
plugin help messages, not pictures or standard Show Text events.

Common event 86 stores the advance-time explanation as comment command 108
`選択肢ヘルプ` followed by three continuation comments (408). Common event 67
uses the same format for patrol investment, including variable and currency
escapes. The existing scanner already collects these multiline blocks into
`plugin_mpp_choice_ex`; both reported source blocks already had translations
in the inspected cache.

MPP's `Window_ChoiceList.updateHelp` copies the selected help into the message
buffer and invokes `Window_Message.startMessage` directly. Resolve the selected
source at this presentation boundary instead of permanently translating the
entire help table in `Game_Interpreter.setupChoices`. This supports cache updates
after choices open and only marks actually selected help entries as seen.

The integration waits for MPP's setChoiceHelpTexts API before installing, so
finding the core Game_Interpreter class alone cannot finalize the hook early.
The source table and public getter are temporarily replaced only during the
native updateHelp call and restored in finally. Variable escapes are left for
the native message renderer; choice result indexes and source event commands
are unchanged. Both public helpTexts and older private \_helpTexts builds are
supported, and disabling translation restores original display behavior.

Tests cover hover-time cache updates, repeated selections, variable escapes,
source-key seen tracking, private tables, missing help, translation disabled,
exception cleanup and scanner/runtime block parity. Existing cache translations
can be used after restarting the game; a new mass-translation run is unnecessary
for already translated blocks. No game files or cache entries were modified.
A live NW.js playthrough has not been performed.

## MV 2.1 compatibility (RJ178128)

The enabled MPP_ChoiceEX in `D:/!NEWORDER/GAMES/RJ178128/[RJ178128] Sexy Pharmacist Itori-chan [English]/www/js/plugins/MPP_ChoiceEX.js` is version 2.1. It provides conditional/enabled choices and choice placement, but no choice-help methods. Requiring setChoiceHelpTexts/updateHelp therefore caused initialization retries to fail.

This version now installs a presentation-only drawItem integration. A scoped commandName override resolves existing standard `choice` cache entries while the native choice item is drawn, then restores the original getter, including on exceptions. Command names, symbols, enabled flags, branch offsets, conditions and event lists stay original. Unknown or already translated captions do not create new source keys through this bridge. Modern help-window behavior remains available on versions that provide its APIs.

Help translations are displayed exactly as saved in the cache; the runtime no longer cleans or rewraps them during hover. Wrapping belongs to translation creation, before cache persistence.

Regression tests cover legacy initialization, repeated drawing, preserved command/branch data, disabled translation, exception cleanup, output-key avoidance, and preservation of cached help line breaks. No deployment or live game test was performed.
