import { ensureRootWindowStateValue } from './RootWindowState.js';
import { rectangleOverlaps } from './ImageOcrReview.js';

export function spineSectionOverlapsDetection({ x, y, width, height, rotation }, polygons) {
    const turned = rotation % 180 !== 0;
    const bounds = [x, y, x + (turned ? height : width), y + (turned ? width : height)];
    return polygons.some((polygon) => rectangleOverlaps(polygon, bounds));
}

export function addAtlasSection(page, name, x, y, width, height, rotation) {
    if (
        ![x, y, width, height].every(Number.isSafeInteger) ||
        x < 0 ||
        y < 0 ||
        width < 1 ||
        height < 1 ||
        ![0, 90, 180, 270].includes(rotation)
    )
        return;
    const id = [x, y, width, height, rotation].join(',');
    if (!page.sections.has(id)) page.sections.set(id, { id, name, x, y, width, height, rotation });
}

export function parseSpineAtlas(text, directory) {
    const pages = [];
    let page;
    let section;
    const finish = () => {
        if (!section || !page) return;
        const [x, y, width, height] = section.bounds || [
            ...(section.xy || []),
            ...(section.size || []),
        ];
        const rotation = section.rotation;
        addAtlasSection(page, section.name, x, y, width, height, rotation);
    };
    for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) {
            finish();
            section = page = null;
            continue;
        }
        const colon = line.indexOf(':');
        if (colon < 0) {
            finish();
            if (!page && /^[^/\\:]+\.(?:png|webp)$/i.test(line)) {
                page = { key: atlasPageKey(directory, line), sections: new Map() };
                pages.push(page);
                section = null;
            } else if (page) section = { name: line, rotation: 0 };
            continue;
        }
        if (!section) continue;
        const field = line.slice(0, colon);
        const value = line.slice(colon + 1).trim();
        if (field === 'rotate')
            section.rotation = value === 'true' ? 90 : value === 'false' ? 0 : Number(value);
        if (field === 'bounds') section.bounds = value.split(',').map(Number);
        if (field === 'xy' || field === 'size') section[field] = value.split(',').map(Number);
    }
    finish();
    return pages;
}

export function atlasPageKey(directory, file) {
    return (
        (directory === '.' || !directory ? '' : directory + '/') +
        file.replace(/\.(png|webp)$/i, '')
    );
}

function atlasReaders() {
    return ensureRootWindowStateValue('__CHEAT_ATLAS_READERS__', () => new Map());
}
export function registerAtlasReader(extension, parser) {
    atlasReaders().set(extension, parser);
}

export function discoverSpineAtlases(fs, path, root, candidateKeys) {
    const directories = new Set();
    for (const key of candidateKeys) {
        const directory = path.dirname(key).replace(/\\/g, '/');
        if (root && !/^(?:[a-z]:|[/\\])/i.test(key) && !directory.split('/').includes('..'))
            directories.add(directory);
    }
    const atlases = [];
    for (const directory of directories) {
        const folder = path.join(root, directory);
        if (!fs.existsSync(folder)) continue;
        for (const file of fs.readdirSync(folder)) {
            const parse = /\.atlas$/i.test(file)
                ? parseSpineAtlas
                : typeof window !== 'undefined' &&
                  atlasReaders().get(file.slice(file.lastIndexOf('.')).toLowerCase());
            if (!parse) continue;
            try {
                const pages = parse(fs.readFileSync(path.join(folder, file), 'utf8'), directory);
                if (pages.some(({ key }) => candidateKeys.has(key)))
                    atlases.push({ name: file.replace(/\.[^.]+$/, ''), pages });
            } catch (error) {
                console.warn('[ImageTranslation] Cannot read atlas metadata', file, error);
            }
        }
    }
    return atlases;
}

export function spineSectionBox(section, box) {
    if (box.spineSection !== undefined) return box.spineSection === section.id;
    const { x, y, width, height, rotation } = section;
    const turned = rotation % 180 !== 0;
    return box.polygon.every(
        ([px, py]) =>
            px >= x &&
            px <= x + (turned ? height : width) &&
            py >= y &&
            py <= y + (turned ? width : height)
    );
}

export function buildSpineSectionTasks(atlases, entries, needsReview = (box) => box.review) {
    const tasks = new Map();
    const skipped = new Set(
        atlases
            .filter(({ pages }) => pages.some(({ key }) => entries.get(key)?.spineDeleted))
            .flatMap(({ pages }) => pages.map(({ key }) => key))
    );
    for (const { name, pages } of atlases) {
        for (const { key, sections } of pages) {
            if (skipped.has(key)) continue;
            const record = entries.get(key);
            if (record?.accepted) continue;
            for (const section of sections.values()) {
                const state = record?.spineSections?.[section.id];
                const dirty = record?.boxes.some(
                    (box) => needsReview(box) && spineSectionBox(section, box)
                );
                if (state?.complete && !dirty && record.imageReviewStage !== 'detect') continue;
                tasks.set('\0' + key + '\0' + section.id, { key, name, section });
            }
        }
    }
    return tasks;
}

export function cropSpineSection(document, image, { x, y, width, height, rotation }) {
    const turned = rotation % 180 !== 0;
    const packedWidth = turned ? height : width;
    const packedHeight = turned ? width : height;
    if (x + packedWidth > image.naturalWidth || y + packedHeight > image.naturalHeight)
        throw new Error('Spine section is outside its atlas page');
    const scale = Math.min(1, 2048 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    const sx = canvas.width / width;
    const sy = canvas.height / height;
    const transforms = {
        0: [sx, 0, 0, sy, 0, 0],
        90: [0, sy, -sx, 0, canvas.width, 0],
        180: [-sx, 0, 0, -sy, canvas.width, canvas.height],
        270: [0, -sy, sx, 0, 0, canvas.height],
    };
    const [a, b, c, d, tx, ty] = transforms[rotation];
    context.setTransform(a, b, c, d, tx, ty);
    context.drawImage(image, x, y, packedWidth, packedHeight, 0, 0, packedWidth, packedHeight);
    const det = a * d - b * c;
    return {
        canvas,
        fromAtlas: ([px, py]) => [
            a * (px - x) + c * (py - y) + tx,
            b * (px - x) + d * (py - y) + ty,
        ],
        toAtlas: ([px, py]) => [
            x + (d * (px - tx) - c * (py - ty)) / det,
            y + (a * (py - ty) - b * (px - tx)) / det,
        ],
    };
}
