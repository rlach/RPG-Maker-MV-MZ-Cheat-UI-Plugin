# RJ01187104: stale map metadata

The game root is `D:\!NEWORDER\GAMES\RJ01187104\桜御前_v100`.
`data/MapInfos.json` retains map IDs 1 (`☆Devmap`) and 2 (`Dev_演出・システム検証`), while their JSON files are absent. Map 3 (`MainStage`) exists. A read-only inventory found 11 stale map IDs: 1, 2, 31, 35, 37, 38, 39, 95, 101, 164, and 191. Listing metadata therefore succeeds even though loading every listed map does not.

The shared translation scanner now isolates its temporary MZ DataManager requests from the engine's fatal error queue. Concurrent requests share a scoped error dispatcher, preserve unrelated engine errors, and restore the original handler after completion. The native loader still gets a chance to supply archived/custom map data. Only a failed load with a confirmed absent local file becomes an empty scan result; existing but invalid files still report errors. Missing results are cached, and map-event phases do not substitute the current map for a missing one. Original-source event enumeration also tolerates absent map files.

No game files were changed and no deployment was performed. Validation covers scanner behavior with simulated native loaders; gameplay was not tested with an installed build.
