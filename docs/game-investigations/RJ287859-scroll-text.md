# RJ287859: request scroll-text cache identity

The request boards use authored Show Scrolling Text commands (105/405) in CommonEvents.json, displayed by Window_ScrollText with EasyLongMessage. They are dynamic text, not image labels.

YEP_MessageCore's traversal extension intercepted both Show Text and Show Scrolling Text, assigning the latter the `message` namespace. The native runtime scroll hook correctly used `scroll_text`, so Mass Translation and runtime produced different keys for identical original text. The initial investigation tested the generic scan without enabled YEP traversal and missed this discrepancy.

The YEP traversal now preserves `scroll_text`, and the dedicated plugin scan includes that type as well. Tests cover both collection routes, repeated scans, source preservation and ordinary message identity. A read-only probe against the game's original CommonEvents.json found all 12 scroll blocks through the CommonEvents phase with YEP traversal enabled; both reported request texts had exactly one entry under `scroll_text`.

Existing cache entries are not migrated or removed. No game files were changed and no deployment was performed. Live gameplay was not tested.
