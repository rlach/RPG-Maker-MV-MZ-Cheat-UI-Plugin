# RJ01310700: read-only network investigation

Investigated `スーパーむちフェチ大戦DX改良版` on 2026-11-30. No game files,
network policy, translator, or application networking code was changed.

## Confirmed blocking layer

`package.json` sets `bg-script` to `bg.js`. That NW.js background script loads
`disable-child.js` and `disable-net.js`, then installs a blocking
`chrome.webRequest.onBeforeRequest` listener for `<all_urls>`. It permits only
`file:` and `chrome-extension:`; all HTTP, HTTPS, WebSocket, and other schemes
are canceled. This includes loopback requests made by Chromium fetch.

The game's saved OpenAPI host is `http://localhost:5001`. The translator's model
connection check uses fetch, so this listener blocks the configured server even
though it is local. Changing localhost to 127.0.0.1 or changing CORS headers
does not remove this cancellation rule.

The actual listener was evaluated in an isolated VM with mocked NW.js APIs.
No game process was started and no network requests were sent:

| Request                                     | Listener result |
| ------------------------------------------- | --------------- |
| `http://localhost:5001/v1/models`           | cancel          |
| `http://127.0.0.1:5001/v1/chat/completions` | cancel          |
| `https://example.com`                       | cancel          |
| `file:///game/data/Actors.json`             | allow           |

## Additional Node.js guard

`disable-net.js` wraps module loading for http/https, net/tls, and DNS. Its
allowlist contains localhost, 127.0.0.1, and ::1. This is separate from the
Chromium rule: permitting loopback in Node does not permit browser fetch.

The TCP wrapper also misreads positional arguments: `net.connect(5001,
'localhost')` is treated as a connection to host `5001` and throws
`ERR_NET_BLOCKED`. An options object with `host: 'localhost', port: 5001` passes
its check. This was reproduced with the shipped guard and fake networking
modules; it is not a live socket test. The guard wraps methods again on each
matching require, so repeatedly loading those modules stacks wrappers.

## Possible repair, not implemented

The narrow repair is an explicit exception in the background listener for the
intended server: exact protocol, loopback host, and port 5001, while retaining
the existing rejection for other destinations. The corresponding server API
paths and preflight requests must be permitted if path filtering is used.
NW.js must be restarted after changing its background script.

If Node transport is used, the TCP guard also needs correct normalization of
Node's options-object and positional connection signatures. A remote server
would require matching host exceptions in both relevant layers. Fixing only
the Node allowlist is insufficient for the current fetch-based connection
check. Removing the background script wholesale would also remove its other
protections and is broader than necessary.

All proposed changes remain research only, as requested. The origin and purpose
of any downloader code in the game were not audited; script comments describe
these guards as protection against downloader behavior.
