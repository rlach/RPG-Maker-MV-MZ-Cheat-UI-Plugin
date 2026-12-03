# RJ287859: map log provenance after save/load

TMLogWindow expands escape references when adding a log, while the translator keeps the authored source and mirrored message grouping in a transient map. A new log restores that map for identical stored lines, explaining why old visible entries suddenly translate. A new application session loses it.

TMLogWindow (MV) and MNKR_TMLogWindowMZ now retain original-only provenance alongside newly recorded saved log entries. Rendered translations remain transient; native log strings and identifiers are not localized in save data. Drawing recovers this metadata before falling back to exact authored-command matches. Metadata is bounded to the native retained log count. No existing save or translation cache is migrated.

Regression coverage serializes the system, rebuilds native classes and the translator, restores the system, and verifies immediate cached display translation before any new notification. It also checks repeated drawing and unchanged original save content. Old save entries without provenance continue to use the existing exact-source fallback; historical expanded references cannot always be reconstructed.

No game code was modified or deployed. Live gameplay was not tested.
