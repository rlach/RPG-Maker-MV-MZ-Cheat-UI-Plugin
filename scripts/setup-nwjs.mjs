import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

if (process.platform !== 'win32' || process.arch !== 'x64')
    throw new Error(
        'Automatic setup supports Windows x64. On other platforms set NWJS_EXECUTABLE to NW.js 0.49.2.'
    );
const directory = fileURLToPath(new URL('../tmp/nwjs/', import.meta.url));
const archive = 'nwjs-v0.49.2-win-x64.zip';
const base = 'https://dl.nwjs.io/v0.49.2/';
async function download(name) {
    const response = await fetch(base + name);
    if (!response.ok) throw new Error(`Cannot download ${name}: HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
}
const checksums = (await download('SHASUMS256.txt')).toString('utf8');
const expected = checksums
    .split(/\r?\n/)
    .find((line) => line.endsWith(archive))
    ?.split(/\s+/)[0];
if (!/^[a-f0-9]{64}$/i.test(expected || ''))
    throw new Error('Official SHA-256 checksum is missing.');
const bytes = await download(archive);
if (createHash('sha256').update(bytes).digest('hex') !== expected.toLowerCase())
    throw new Error('NW.js archive checksum mismatch.');
mkdirSync(directory, { recursive: true });
const zip = path.join(directory, archive);
writeFileSync(zip, bytes);
const result = spawnSync('tar.exe', ['-xf', zip, '-C', directory], {
    windowsHide: true,
    stdio: 'inherit',
});
if (result.error) throw result.error;
if (result.status !== 0) throw new Error('NW.js extraction failed.');
if (!existsSync(path.join(directory, 'nwjs-v0.49.2-win-x64/nw.exe')))
    throw new Error('The extracted NW.js executable is missing.');
console.log(`Installed the isolated test runtime: ${directory}`);
