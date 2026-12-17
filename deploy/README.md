# Deploy cheat engine core script

## Usage

```sh
python main.py
```

If `--version` is not provided, the script reads the version from [package.json](../package.json).

```sh
python main.py --version 1.10.2
```

From the repository root you can also run:

```sh
npm run deploy
```

Both ZIP and tar.gz archives are generated for MV and MZ.

## NW.js manifest installation

Run `python deploy/main.py --nwjs-manifest "C:\Games\My RPG\package.json"`
to build a game-specific ZIP in `deploy/output`. Extract it beside that
`package.json`, replacing the manifest. The ZIP includes the original manifest
as `package.json.cheat-original` for rollback. The build reads the game directory
and writes only the ZIP. Both MV's `www/index.html` and MZ's `index.html` layouts
are supported. The manifest uses NW.js document injection, so the game's HTML
and JavaScript files can be left untouched.

An existing start hook is preserved. An existing end hook requires an
integration with that loader. Packed games must allow changes to their NW.js
manifest and access to the added files.

## Epic Mod Loader

Run `python deploy/main.py --epic-mod` from the repository root to build an add-on ZIP
for a game that already has Epic Mod Loader configured. Extract it alongside the
game's `package.json`, keeping the ZIP's directory structure. The loader discovers
`mods/cheat-engine/mod.json` automatically and launches the shared Cheat Engine
bootstrap after the base plugins. The ZIP does not contain a game manifest or a
replacement for the game's startup scripts.

## Build output path

`{repository_root}/deploy/output`
