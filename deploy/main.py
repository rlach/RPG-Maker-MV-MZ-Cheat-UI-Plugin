import os
import shutil
from enum import Enum
import zipfile
import argparse
import json
from pathlib import Path, PurePosixPath


SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPT_DIR)
PACKAGE_JSON_PATH = os.path.join(REPO_ROOT, 'package.json')


class GameTypes(Enum):
    MV = 0
    MZ = 1


class CheatPaths:
    def __init__(self, root_dir):
        self.root_dir = root_dir
        self.cheat_dir = 'cheat'
        self.js_dir = 'js'
        self.initialize_dir = '_cheat_initialize'
        self.initialize_game_type_dirs = {
            GameTypes.MV: 'mv',
            GameTypes.MZ: 'mz'
        }

    def get_cheat_source_path(self):
        return os.path.join(self.root_dir, self.cheat_dir)

    def get_js_source_path(self):
        return os.path.join(self.root_dir, self.js_dir)

    def get_initialize_path(self, game_type=None):
        if game_type is None:
            return os.path.join(self.root_dir, self.initialize_dir)

        return os.path.join(self.root_dir, self.initialize_dir, self.initialize_game_type_dirs[game_type])


class Paths:
    def __init__(self):
        self.deploy_dir = SCRIPT_DIR
        self.repo_root = REPO_ROOT
        self.temp_root_path = os.path.join(self.deploy_dir, 'tmp')

        self.origin = CheatPaths(os.path.join(self.repo_root, 'cheat-engine', 'www'))
        self.temp = CheatPaths(os.path.join(self.temp_root_path, 'www'))

        self.deploy_output_dir = os.path.join(self.deploy_dir, 'output')
        self.output_files = {
            GameTypes.MV: 'rpg-mv-cheat-{}-core',
            GameTypes.MZ: 'rpg-mz-cheat-{}-core'
        }

    def get_output_file_path(self, game_type, version):
        return os.path.join(self.deploy_output_dir, self.output_files[game_type]).format(version)


def merge_directory(src, dest, inplace=True):
    if not os.path.exists(dest) and not os.path.isdir(dest):
        os.makedirs(dest, exist_ok=True)

    files = [os.path.join(src, file) for file in os.listdir(src)]

    dirs = [file for file in files if os.path.isdir(file)]
    files = [file for file in files if os.path.isfile(file)]

    for src_file in files:
        file_name = os.path.basename(src_file)
        dest_file = os.path.join(dest, file_name)

        # do not copy if not inplace mode and file exists in dest directory
        if not inplace and os.path.exists(dest) and os.path.isfile(dest_file):
            continue

        print(f'{src_file}  ->  {dest_file}')
        shutil.copy2(src_file, dest_file)

    for src_dir in dirs:
        dir_name = os.path.basename(src_dir)
        dest_dir = os.path.join(dest, dir_name)

        merge_directory(src_dir, dest_dir, inplace)


def create_cheat_version_file(version, paths):
    with open(os.path.join(paths.temp.root_dir, 'cheat-version-description.json'), 'w') as wf:
        data = {
            'version': f'v{version}'
        }
        json.dump(data, wf, indent=2)


def read_default_version():
    with open(PACKAGE_JSON_PATH, 'r', encoding='utf-8') as rf:
        package_data = json.load(rf)

    version = package_data.get('version')

    if not isinstance(version, str) or not version.strip():
        raise ValueError('package.json must contain a non-empty version string')

    return version.strip()


def write_cheat_payload(archive, paths, version, web_root=PurePosixPath('.')):
    for root, dirs, files in os.walk(paths.origin.get_cheat_source_path()):
        dirs.sort()
        for name in sorted(files):
            source = os.path.join(root, name)
            relative = Path(source).relative_to(paths.origin.root_dir)
            archive.write(source, (web_root / relative.as_posix()).as_posix())
    archive.writestr('www/cheat-settings/', '')
    archive.writestr((web_root / 'cheat-version-description.json').as_posix(),
                     json.dumps({'version': f'v{version}'}, indent=2))


def build_nwjs_patch(paths, version, manifest_path):
    original = manifest_path.read_bytes()
    manifest = json.loads(original.decode('utf-8-sig'))
    main = manifest.get('main')
    if main not in ('index.html', 'www/index.html', './index.html', './www/index.html'):
        raise ValueError('Expected a local NW.js manifest with main set to index.html or www/index.html')
    entry = PurePosixPath(main)
    if not (manifest_path.parent / entry.as_posix()).is_file():
        raise ValueError(f'Game entry point does not exist: {entry}')

    bootstrap = 'cheat/init/nwjs-end.js'
    if manifest.get('inject_js_end') or manifest.get('inject-js-end'):
        raise ValueError('This manifest already has an end injection hook. Use the existing loader integration.')
    manifest['inject_js_end'] = bootstrap
    install_start = not (manifest.get('inject_js_start') or manifest.get('inject-js-start'))
    if install_start:
        manifest['inject_js_start'] = 'cheat/init/nwjs-start.js'

    output = os.path.join(paths.deploy_output_dir, f'rpg-mv-mz-cheat-{version}-nwjs-{manifest_path.parent.name}.zip')
    end_script = Path(SCRIPT_DIR, 'epic-mod', 'CheatEngine.js').read_text(encoding='utf-8')
    is_main = f"decodeURIComponent(location.pathname).endsWith({json.dumps('/' + entry.as_posix())})"
    with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        write_cheat_payload(archive, paths, version, entry.parent)
        archive.writestr('package.json', json.dumps(manifest, ensure_ascii=False, indent=4) + '\n')
        archive.writestr('package.json.cheat-original', original)
        archive.writestr(bootstrap, f'if ({is_main}) {{\n{end_script}\n}}\n')
        if install_start:
            archive.writestr(manifest['inject_js_start'],
                             f'if ({is_main}) window.chromiumFetch ??= window.fetch.bind(window);\n')
    return output


def build_epic_mod(paths, version):
    output = os.path.join(paths.deploy_output_dir, f'rpg-mz-cheat-{version}-epic-mod.zip')
    with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        write_cheat_payload(archive, paths, version)
        archive.writestr('mods/cheat-engine/mod.json', json.dumps({
            'id': 'cheat-engine',
            'name': 'Cheat Engine',
            'version': version,
            'autoReplacePlugins': False,
            'plugins': [{'file': 'js/plugins/CheatEngine.js'}],
        }, indent=2))
        archive.write(os.path.join(SCRIPT_DIR, 'epic-mod', 'CheatEngine.js'),
                      'mods/cheat-engine/js/plugins/CheatEngine.js')
    return output


if __name__ == '__main__':
    # parse args
    parser = argparse.ArgumentParser(description='RPG Maker MV/MZ cheat deploy maker')
    parser.add_argument('--version', required=False, type=str, help='version of deployment')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--epic-mod', action='store_true', help='build a ZIP for an existing Epic Mod Loader installation')
    mode.add_argument('--nwjs-manifest', type=Path, help='build a patch ZIP from an MV/MZ game package.json')
    args = parser.parse_args()
    version = args.version or read_default_version()

    paths = Paths()
    os.makedirs(paths.deploy_output_dir, exist_ok=True)
    if args.epic_mod:
        print(build_epic_mod(paths, version))
        raise SystemExit(0)
    if args.nwjs_manifest:
        try:
            print(build_nwjs_patch(paths, version, args.nwjs_manifest.resolve()))
        except (OSError, ValueError) as error:
            parser.error(str(error))
        raise SystemExit(0)

    # Clean up temp directory at the start to avoid conflicts
    if os.path.exists(paths.temp_root_path):
        shutil.rmtree(paths.temp_root_path)

    for game_type in GameTypes:
        # clean up temp directory if it exists
        if os.path.exists(paths.temp.root_dir):
            shutil.rmtree(paths.temp.root_dir)

        # copy js sources to temp directory
        shutil.copytree(paths.origin.root_dir, paths.temp.root_dir)

        # merge cheat sources if the directory exists
        cheat_source = os.path.join(paths.temp.get_initialize_path(game_type), os.path.basename(paths.temp.get_cheat_source_path()))
        if os.path.exists(cheat_source):
            merge_directory(cheat_source, paths.temp.get_cheat_source_path())

        # copy js if the directory exists
        js_source = os.path.join(paths.temp.get_initialize_path(game_type), os.path.basename(paths.temp.get_js_source_path()))
        if os.path.exists(js_source):
            shutil.copytree(js_source, paths.temp.get_js_source_path())

        # remove initialize path
        shutil.rmtree(paths.temp.get_initialize_path())

        # compress to zip file
        idea_dir = os.path.join(paths.temp.root_dir, '.idea')
        if os.path.exists(idea_dir):
            shutil.rmtree(idea_dir)

        # Create version file before restructuring
        create_cheat_version_file(version, paths)

        # For MV: restructure to have everything under www/
        # For MZ: keep everything in root (cheat, js, www/cheat-settings)
        if game_type == GameTypes.MV:
            # Create temporary build directory for MV structure
            mv_build_dir = os.path.join(paths.temp_root_path, 'mv_build')
            os.makedirs(mv_build_dir, exist_ok=True)

            # Move everything to www subdirectory
            www_dir = os.path.join(mv_build_dir, 'www')
            shutil.move(paths.temp.root_dir, www_dir)

            # Use mv_build_dir as the archive root for MV
            archive_root = mv_build_dir
        else:
            # For MZ, use temp root directly
            archive_root = paths.temp.root_dir

        shutil.make_archive(paths.get_output_file_path(game_type, version), 'gztar', archive_root)
        shutil.make_archive(paths.get_output_file_path(game_type, version), 'zip', archive_root)

        # remove temp directory
        shutil.rmtree(paths.temp_root_path)
