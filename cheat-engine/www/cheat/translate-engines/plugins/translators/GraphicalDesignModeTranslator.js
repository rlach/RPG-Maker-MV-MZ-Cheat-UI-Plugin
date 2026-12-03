import { registerTextLayoutProvider } from '../../../js/translation-runtime/TextLayoutProviders.js';
import { describeTextLayoutWindow } from '../../../js/translation-runtime/TextLayoutGeometry.js';
import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { readJavaScriptLiteralData } from './JavaScriptTextCatalog.js';

/**
 * Triacontane GraphicalDesignMode 2.10.7, MV (including RJ293625).
 * Its private settings table adds custom windows to menu/title/battle scenes.
 * Read only windows[].lines; image names, switches and ContainerProperties
 * geometry remain technical. Inherited drawing hooks translate before escape
 * conversion without replacing the private source table or switch conditions.
 */
export class GraphicalDesignModeTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'GraphicalDesignMode';
    }
    getPluginLabel() {
        return 'GraphicalDesignMode custom windows';
    }
    getCacheType() {
        return 'plugin_graphical_design_mode';
    }
    shouldScanEventData() {
        return false;
    }
    enablePluginTranslation() {
        if (!super.enablePluginTranslation()) return false;
        const measured = new WeakMap();
        registerTextLayoutProvider(this.getPluginName(), ({ type, window: source, root }) => {
            if (!source || root.Utils?.RPGMAKER_NAME !== 'MV') return null;
            const description = type === 'description';
            const target = description ? 'Window_Help' : 'Window_Message';
            const scenes = description
                ? ['Scene_Item', 'Scene_Skill', 'Scene_Equip', 'Scene_Shop', 'Scene_Battle']
                : ['Scene_Map', 'Scene_Battle'];
            let properties;
            for (const scene of scenes) {
                const entries = root.$dataContainerProperties?.[scene]?.WindowLayer || {};
                properties = Object.entries(entries).find(
                    ([key]) => key.split(',')[1] === target
                )?.[1];
                if (properties) break;
            }
            if (!properties) return null;
            let layouts = measured.get(properties);
            if (!layouts) measured.set(properties, (layouts = new WeakMap()));
            let layout = layouts.get(Object.getPrototypeOf(source));
            if (!layout) {
                // Copy geometry only: never loadProperty(), refresh, attach, or mutate live windows.
                const probe = Object.create(source);
                for (const field of [
                    'width',
                    'height',
                    '_customFontSize',
                    '_customPadding',
                    '_customLineHeight',
                    '_customFontFace',
                ])
                    Object.defineProperty(probe, field, {
                        value: properties[field],
                        configurable: true,
                    });
                Object.defineProperty(probe, 'padding', {
                    value: probe.standardPadding(),
                });
                probe.windowWidth = () => properties.width;
                layout = describeTextLayoutWindow(probe, root, description, true);
                if (!layout) return null;
                layouts.set(Object.getPrototypeOf(source), layout);
            }
            return { width: layout.width, font: layout.font, maxRows: layout.maxRows };
        });
        return true;
    }
    collectSourceCatalog(source) {
        const { bindings } = readJavaScriptLiteralData(source, ['settings']);
        const entries = [];
        for (const scene of Object.values(bindings.settings || {})) {
            for (const win of scene?.windows || []) {
                for (const line of win.lines || []) {
                    if (!this.isUsableText(line)) continue;
                    // Window_Custom strips the alignment command before drawing.
                    const text = line.replace(/\\al\[[^\]]*\]/gi, '');
                    // Pure variable/icon/color chains and numeric gauges do not
                    // contain words to translate, but Japanese units do.
                    const visible = text.replace(/\\[a-z]+\[[\d, .+-]*\]/gi, '');
                    if (/\p{L}/u.test(visible)) entries.push({ text });
                }
            }
        }
        return { entries };
    }
}
