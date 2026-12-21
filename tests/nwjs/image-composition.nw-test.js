import { usePaintedBitmapForComposition } from '../../cheat-engine/www/cheat/js/translation-runtime/TranslatedImageResource.js';

export async function run(test) {
    await test('MV composition retains the pixels painted onto translated image layers', () => {
        function canvas(color) {
            const result = document.createElement('canvas');
            result.width = result.height = 1;
            const context = result.getContext('2d');
            context.fillStyle = color;
            context.fillRect(0, 0, 1, 1);
            return result;
        }

        class Bitmap {
            constructor() {
                this.canvas = canvas('black');
                this.context = this.canvas.getContext('2d');
            }

            bltImage(source, ...args) {
                this.context.drawImage(source._image, ...args);
            }

            blt(source, ...args) {
                this.context.drawImage(source.canvas, ...args);
            }
        }

        const source = { _image: canvas('red'), canvas: canvas('lime') };
        const destination = new Bitmap();
        const compose = () => {
            destination.bltImage(source, 0, 0, 1, 1, 0, 0, 1, 1);
            return String(destination.context.getImageData(0, 0, 1, 1).data);
        };
        if (compose() !== '255,0,0,255') throw Error('Expected the original pixels');
        usePaintedBitmapForComposition(Bitmap, source);
        if (compose() !== '0,255,0,255') throw Error('Expected the translated canvas pixels');
    });
}
