# RJ01187104: stale map metadata

The game root is `D:\!NEWORDER\GAMES\RJ01187104\桜御前_v100`.
`data/MapInfos.json` retains map IDs 1 (`☆Devmap`) and 2 (`Dev_演出・システム検証`), while their JSON files are absent. Map 3 (`MainStage`) exists. A read-only inventory found 11 stale map IDs: 1, 2, 31, 35, 37, 38, 39, 95, 101, 164, and 191. Listing metadata therefore succeeds even though loading every listed map does not.

The shared translation scanner now isolates its temporary MZ DataManager requests from the engine's fatal error queue. Concurrent requests share a scoped error dispatcher, preserve unrelated engine errors, and restore the original handler after completion. The native loader still gets a chance to supply archived/custom map data. Only a failed load with a confirmed absent local file becomes an empty scan result; existing but invalid files still report errors. Missing results are cached, and map-event phases do not substitute the current map for a missing one. Original-source event enumeration also tolerates absent map files.

No game files were changed and no deployment was performed. Validation covers scanner behavior with simulated native loaders; gameplay was not tested with an installed build.

## NW.js origin follow-up (2.3.4)

The initial filesystem check accepted only `file:` URLs. NW.js can serve the same local game under a `chrome-extension:` origin, causing the absence check to return false and rethrow the isolated load error. The check now uses the root game window's Node loader and entry-point directory for NW.js extension origins, including calls from a separate Cheat UI window. HTTP origins remain unclassified, and permission errors are not treated as missing files. Regression coverage exercises the extension origin through the map loader and checks that existing-map failures remain visible.

## Native speaker evidence follow-up (2.3.5)

Quick Start's native-speaker analysis retried maps which the shared map scanner had already classified as absent (`null`), then rejected the result as invalid evidence. It now preserves that explicit missing result and contributes zero messages for it, without retrying fetch or DataManager. Undefined, malformed map data and invalid non-map databases still fail validation. Regression tests exercise the default reader, surviving map/common-event evidence, duplicate map IDs and strict validation.
