# RJ01741303: protected MPP ChoiceEX conditions

Version: 2.4.33.

The enabled `MPP_ChoiceEX` plugin in `G:\!NEWORDER\GAMES\RJ01741303\[Kimochi] RJ01741303` parses choice text with `if(condition)` and `en(condition)`. The former controls visibility; the latter controls enablement. `checkChoiceConditions` removes these fragments from the displayed caption, while `meetsChoiceConditions` evaluates the original expressions against game switches and variables. They are executable game logic, not translatable words.

The dedicated MppChoiceExTranslator now registers both fragments as plain-style, masked custom-parameter tags with full consistency. The shared tag pipeline supports plain plugin syntax without manufacturing a backslash. Conditions, including bracketed switch references and operators, are replaced with indexed transport placeholders before the LLM request. Their original payload is restored from request-local masking metadata after translation. The original source and cache key are preserved.

Missing or altered placeholder IDs are rejected by tag validation. Invented raw conditions are also rejected. Restored masked plain controls must match original payloads in their original order, because the plugin uses the first occurrence of each condition type. These checks do not evaluate any expression or change the plugin's native condition evaluator. Native rendering, selection indexes, callbacks and save data remain unchanged.

Regression coverage exercises both transport formats, nested brackets/parentheses, missing and changed IDs, added raw code, reordered conditions, disabled-plugin detection and the full AI request/cache-identity path. The source expression is not exposed to the model. The same shared tag behavior is available wherever the registered engine is used, including Mass Translation and real-time requests.

Existing cached translations are not migrated or repaired. Choices already translated without their condition need retranslation. No game files/settings were edited or deployed, and live game behavior has not been verified.

The final typography-cleanup step also temporarily masks restored plain controls. This prevents ordinary dialogue spacing fixes (for example around `>` and quotation marks) from modifying valid condition expressions after tag validation.
