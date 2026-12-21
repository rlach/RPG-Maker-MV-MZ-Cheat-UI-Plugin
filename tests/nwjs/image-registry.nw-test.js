import { ensureImageExporterRuntime } from '../../cheat-engine/www/cheat/js/ImageExporterRuntime.js';
import { ensureImageTranslationRuntime } from '../../cheat-engine/www/cheat/js/ImageTranslationRuntime.js';

export async function run(test) {
    await test('compares PNG transparency without ignoring visible color changes', async () => {
        const [original, exported, modified] = [
            'iVBORw0KGgoAAAANSUhEUgAAAAMAAAABCAYAAAAb4BS0AAAAFUlEQVR4nGP4z8DAkFLB1WBk4/YfABgsBBm64vayAAAAAElFTkSuQmCC',
            'iVBORw0KGgoAAAANSUhEUgAAAAMAAAABCAYAAAAb4BS0AAAAFUlEQVR4nGNgYGBgSC7nbDCycfsPAAwjAxc7gON9AAAAAElFTkSuQmCC',
            'iVBORw0KGgoAAAANSUhEUgAAAAMAAAABCAYAAAAb4BS0AAAAFUlEQVR4nGNgYGBgSCznbDCycfsPAAwTAxWRudKKAAAAAElFTkSuQmCC',
        ].map((png) => Buffer.from(png, 'base64'));
        const worker = ensureImageTranslationRuntime();
        if (!(await worker.sameImagePixels(original, exported))) throw Error('Equivalent alpha pixels differ');
        if (await worker.sameImagePixels(original, modified)) throw Error('Visible alpha color change ignored');
    });

    await test('registered images survive pixel-identical file cleanup while visual mods remain', async () => {
        const fs = require('fs');
        const path = require('path');
        const base = fs.mkdtempSync(path.join(require('os').tmpdir(), 'image-registry-nwjs-'));
        const source = path.join(base, 'game');
        const cache = path.join(base, 'translate-cache');
        const exporter = ensureImageExporterRuntime();
        const previousRoot = exporter.getImageRootAbsolutePath;
        exporter.getImageRootAbsolutePath = () => source;
        try {
            const png = (color) => {
                const canvas = document.createElement('canvas');
                canvas.width = canvas.height = 4;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = color;
                ctx.fillRect(0, 0, 4, 4);
                return Buffer.from(canvas.toDataURL('image/png').split(',')[1], 'base64');
            };
            const original = png('red');
            const runtime = { targetLang: 'en', getSplitCacheDirectoryPath: () => cache };
            const worker = ensureImageTranslationRuntime();
            const store = worker.store(runtime);
            const keys = ['pictures/menu', 'pictures/mod'];
            worker.addImagesToCache(runtime, keys);
            for (const key of keys) {
                const filename = path.join(source, key + '.png');
                fs.mkdirSync(path.dirname(filename), { recursive: true });
                fs.writeFileSync(filename, original);
            }
            const redundant = worker.pngPath(store, keys[0]);
            const mod = worker.pngPath(store, keys[1]);
            fs.mkdirSync(path.dirname(redundant), { recursive: true });
            fs.writeFileSync(redundant, Buffer.concat([original, Buffer.from([0])]));
            fs.writeFileSync(mod, png('blue'));
            const { removed, skipped } = await worker.removeRedundantImages(store);
            if (removed !== 1 || skipped !== 0 || fs.existsSync(redundant) || !fs.existsSync(mod)) throw Error('Incorrect physical cleanup');
            if (worker.listCachedImages(store).join(',') !== keys.join(',')) throw Error('Registration lost');
            if (worker.preview(store, keys[0]) !== 'data:image/png;base64,' + original.toString('base64')) throw Error('Original preview missing');
            if (worker.preview(store, keys[1]) !== 'data:image/png;base64,' + png('blue').toString('base64')) throw Error('Modified preview missing');
        } finally {
            exporter.getImageRootAbsolutePath = previousRoot;
            fs.rmSync(base, { recursive: true, force: true });
        }
    });
}
