# RJ01042745: display source identity and duplicate keys

Version: 2.4.27.

## Evidence

The authored monologue is a single Control Variables expression in Common Event 705, variable 194. The expression contains a newline inside one complete quoted string. Common Event 934 assigns quest progress rows to variable 519 using variables 45 and 46 as dynamic values. SceneGlossary's authored collection-rate parameter references variable 519. Its display-variable catalog already resolves fixed row templates, which explains why quest progress was translated even when unrelated expanded YEP keys had empty targets.

The legacy YEP Core script translator scanned live common events and recursively walked current variable values on map/save load. It harvested all newline spellings and values such as `41%`, expanded progress combinations and already-localized strings, and permanently rewrote variable/script state. These values are not YEP Core-owned translation sources. Event UI and DText also independently collected the same variable text and parser-generated line fragments.

## Changes

- Replace the legacy YEP variable/script mutation path with the shared event-display scanner. Defer to dedicated display translators when present, including DText; never scan current variable contents or modify event script parameters/save state.
- Read Event UI commands from original data files. When DText is enabled, Event UI uses the canonical `plugin_dtext` namespace instead of collecting the same sources under a second type.
- Canonicalize newline/ESC source spelling, retain complete variable text blocks, and exclude numeric-only values and reference-only wrappers from translation sources.
- Resolve MV DText real-time updates as complete authored blocks, preserving native trailing-newline behavior and originalValue in a finally block. Expanded variable contents are handled by the display-variable catalog.
- Resolve cache fallbacks before tracking usage. Track the usable hit only; on a complete miss, harvest only the primary source namespace. Lookup aliases no longer create missing keys in other namespaces.
- Keep quest progress in its authored glossary row templates. Numeric captures remain dynamic; no key is created per percentage or pair of values.

## Validation and limits

Read-only source probes confirmed one complete monologue key in both scanning paths, sharing the same cache namespace, and YEP delegation with DText enabled. Regression tests cover the reported monologue, repeated redraw/realtime updates, percentages 0/8/33/41 crossed with 11/33/77, original-only seen keys, cache-fallback ownership, and an already-translated live database that must not affect scanning. Existing DText, glossary and event-UI tests remain included in the full suite.

No game files or existing cache entries were changed. Previously generated duplicate keys remain in existing cache until explicitly cleaned; no migration is introduced. No deployment or live-game validation was performed.
