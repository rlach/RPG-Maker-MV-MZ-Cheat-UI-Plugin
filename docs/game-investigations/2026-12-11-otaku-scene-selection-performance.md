# OtakuUI Scene Selection performance regression

## Profile evidence

Inputs supplied by the user:

- `D:/Downloads/TRANS Profile-20261211T155951.json`
- `D:/Downloads/NO TRANS Profile-20261211T155909.json`

Both files are Chrome trace-event arrays with V8 `ProfileChunk` samples. Samples
were joined by process/profile ID, node parents reconstructed, and `timeDeltas`
attributed to self and ancestor frames. Recursive occurrences of the same frame
were counted once per sample for inclusive attribution.

| Sample-weighted metric                          | Translation on |               Translation off |
| ----------------------------------------------- | -------------: | ----------------------------: |
| Sampled interval                                |       9,279 ms |                      7,023 ms |
| Non-idle samples                                |       4,561 ms |                      2,010 ms |
| `copyOtakuPresentation`, inclusive              |       3,138 ms |                  Not observed |
| `SourceTextCatalogTranslator.resolveText`, self |       2,339 ms | Not a leading self-time entry |

The recursive presentation copy accounts for about 69% of non-idle sampled time
in the translated trace. Its cost includes translation descendants; the rows must
not be added together. The recordings differ in duration and actions, so their
total times do not establish an end-to-end speedup or a frame-rate ratio.

## Cause

Every `Window_ScenePreview.drawItem(item)` traversed and translated `_items`,
`_scene`, `_record`, owner fields and arguments. `_items` contains the scene index;
its scenes include node graphs and records include choice histories. Repeating
this traversal for every visible row creates work proportional to the whole
catalog for each row, although the native renderer reads only a few captions.

The fragment matcher also included thousands of full dialogue strings. Unknown
UI strings were tested against this large regex even though opening-dialogue
previews already resolve through exact canonical message sources.

## Change

- Use lazy, isolated presentation copies. Unread children/getters are not visited;
  accessed fields are resolved once per copy. Writes remain local to the copy.
- Share copies and field/text results within a nested rendering transaction only.
  A later redraw observes updated source text and cache translations without a
  persistent cache or invalidation subscription.
- Keep `Window_ScenePreview._items` native. Its drawing method receives the one
  visible item as an argument; layout continues writing native row geometry.
- Return lazy chat-message presentation copies instead of translating every
  message when only the latest preview or unread flags are needed.
- Exclude message, portrait-message and scroll-text entries from the Otaku UI
  fragment regex. Exact dialogue lookup and canonical preview aliases remain.

## Validation and limits

The deterministic workload models 100 rows, 30 nodes per scene, 10 choice records
per row, and 50 row draws. The previous eager traversal performed 418,200 text
resolutions; the new rendering path performed 100. Five Node runs measured about
104–121 ms before and 0.4–1.6 ms after, using a trivial translation callback.
These are microbenchmark results, not live-game frame times.
Reproduce it with `node scripts/bench-otaku-presentation.mjs`.

Regressions assert that rendering one item does not access hidden rows, graph
nodes or choice history, even with 10,000 hidden rows. They also check repeated
reads, cache edits on the next redraw, native reference restoration, geometry,
frozen/cyclic data and isolated writes. The visibility regression also runs in
NW.js 0.49.2. Existing dialogue, date, disabled-translation and failure-restoration
tests remain in place.

The game and its cache were not modified or deployed. A post-fix live-game trace
has not been captured; the supplied profiles diagnose the old implementation.
