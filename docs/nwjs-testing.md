# NW.js 0.49.2 compatibility tests

The supported baseline is NW.js **0.49.2**, Chromium **86.0.4240.111**, Node **15.0.1**.
See the [official release notes](https://nwjs.io/blog/v0.49.2/).

`npm test` runs three complementary checks:

1. `check:compat`: ESLint API compatibility checks targeting Chrome 86. Additional
   restrictions catch newer array methods on receivers whose types cannot be inferred.
2. `test:unit`: the existing Vitest suite on the development Node installation.
3. `test:nwjs`: a hidden, isolated application in the actual pinned NW.js runtime.
   It compiles shipped JavaScript and Vue script bodies without transpilation, and
   executes `tests/nwjs/*.nw-test.js` using native browser modules and builtins.

## Setup

On Windows x64, run `npm run setup:nwjs` once. The installer verifies the official
SHA-256 checksum and extracts the runtime under ignored `tmp/nwjs/`.
Alternatively, set `NWJS_EXECUTABLE` to an existing NW.js 0.49.2 executable.
For example in PowerShell:

```powershell
$env:NWJS_EXECUTABLE = 'C:\tools\nwjs-v0.49.2-win-x64\nw.exe'
npm test
```

The existing local `deploy/output/vue3-qa/runtime49/nw.exe` fixture is also detected
when present. A missing runtime or a different NW.js/Chromium version fails the
check instead of silently substituting a modern browser. Normal game windows are
never used. Each test invocation has its own hidden window and profile, a loopback
HTTP server and a 60-second timeout. Reports are saved in `tmp/nwjs-tests/<pid>/`.

## Adding native regressions

Add a module ending in `.nw-test.js` under `tests/nwjs/`. Export an asynchronous
`run(test)` function and register cases using `await test('name', callback)`.
Import application modules directly with relative paths. No test-time polyfills
or transpilation are installed: unsupported APIs must fail here as in the game.
Keep modern Node filesystem tests in Vitest; they do not belong in this renderer.

This is not a claim that every Vitest test executes in Chromium. The compatibility
suite exercises only its registered native cases. Syntax compilation does not
execute every application branch or third-party library API, and static analysis
cannot infer every receiver type. Add native regressions for affected runtime paths.
Static import/export declarations are removed only for the compile-only pass;
native regressions load their actual module graphs unchanged. This check is not a
replacement for live MV/MZ game testing.
