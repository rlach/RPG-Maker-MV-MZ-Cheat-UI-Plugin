import { BasePluginTranslator } from '../BasePluginTranslator.js';
import { parseJsonSafely } from './TranslatorHelpers.js';
import {
    addAtlasSection,
    atlasPageKey,
    registerAtlasReader,
} from '../../../js/SpineSectionReview.js';

/** Nore_Tachie and Nore_EroImg (MZ, unversioned). TexturePacker sheets loaded through ImageManager.loadSpriteSheet. */
export function parseTextureAtlas(text, directory) {
    const data = parseJsonSafely(text.replace(/^\uFEFF/, ''), null);
    const image = data?.meta?.image;
    if (typeof image !== 'string' || !/^[^/\\:]+\.(png|webp)$/i.test(image) || !data.frames)
        return [];
    const page = { key: atlasPageKey(directory, image), sections: new Map() };
    for (const [name, entry] of Object.entries(data.frames)) {
        if (!entry?.frame) continue;
        const { x, y, w, h } = entry.frame;
        addAtlasSection(page, entry.filename || name, x, y, w, h, entry.rotated ? 270 : 0);
    }
    return page.sections.size ? [page] : [];
}

export class NoreSpriteSheetTranslator extends BasePluginTranslator {
    getPluginName() {
        return 'Nore_Tachie';
    }
    getPluginAliases() {
        return [this.getPluginName(), 'Nore_EroImg'];
    }
    getCacheType() {
        return 'plugin_nore_sprite_sheet';
    }
    enablePluginTranslation() {
        registerAtlasReader('.json', parseTextureAtlas);
        return true;
    }
}
