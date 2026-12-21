import { ensureImageExporterRuntime } from '../../cheat-engine/www/cheat/js/ImageExporterRuntime.js';

export async function run(test) {
    await test('WebP sources decode into transparent PNG cache images', async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 12;
        canvas.height = 9;
        canvas.getContext('2d').fillRect(0, 0, 5, 5);
        const webp = canvas.toDataURL('image/webp');
        if (!webp.startsWith('data:image/webp;')) throw Error('WebP encoding unavailable');
        const exporter = ensureImageExporterRuntime();
        const bitmap = await exporter.loadBitmapByUrl(webp);
        const png = exporter.bitmapToPngBuffer(bitmap);
        if (
            png.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
            png.readUInt32BE(16) !== 12 ||
            png.readUInt32BE(20) !== 9
        )
            throw Error('Invalid PNG');
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap._image, 0, 0);
        if (ctx.getImageData(11, 8, 1, 1).data[3] !== 0) throw Error('Lost transparency');
    });
}
