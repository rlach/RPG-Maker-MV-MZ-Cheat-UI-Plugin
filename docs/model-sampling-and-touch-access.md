# Model sampling and touch access

The translation connection dialog exposes an Advanced section for temperature, Top P, Top K, Min P, repetition penalty, presence penalty and frequency penalty. Values are stored per provider, server URL and model identifier. A blank field explicitly omits that parameter from requests, allowing the server default. Reset removes the selected profile and restores the existing translator defaults. Parameters unsupported by a provider can be cleared individually.

Profiles are persisted with the existing engine settings, validated on load and shared through the root translation runtime. Existing profiles and request defaults are unaffected until a user changes a field. Sampling overrides are applied at the common outbound request boundary, including translation, language validation and repair requests. Output budgets, structured response schemas and reasoning settings remain independently controlled.

When Strata constrained mode is enabled for the OpenAPI provider, the reasoning effort selector is disabled and displays none, with an explanatory hint. The previously selected effort remains saved and becomes available after constrained mode is disabled. The existing constrained request behavior still forces reasoning effort to none.

Enabling the on-screen overlay launcher also adds a close button inside the overlay navigation. Closing hides the overlay without changing the launcher preference; the launcher becomes available again. The close action stops mouse, pointer and touch propagation to the game. Separate-window controls retain their existing behavior.

Unit coverage checks profile isolation, persistence, clearing/reset behavior, invalid saved values, actual outgoing request parameters, constrained reasoning behavior and keyboard-free open/close state. No deployment, live server request or live game UI validation was performed.
