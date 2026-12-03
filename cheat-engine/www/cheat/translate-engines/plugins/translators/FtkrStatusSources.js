import { readOriginalPluginJson, readOriginalPluginEventLists } from './TranslatorHelpers.js';
import { readJavaScriptLiteralData } from './JavaScriptTextCatalog.js';

/** Immutable database inputs for FTKR display fields, including event-assigned ranks. */
export async function readFtkrStatusSources() {
    const [actors, classes, lists] = await Promise.all([
        readOriginalPluginJson('Actors'),
        readOriginalPluginJson('Classes'),
        readOriginalPluginEventLists(),
    ]);
    const texts = actors.flatMap((actor) => (actor ? [actor.nickname, actor.profile] : []));
    for (const list of lists)
        for (const command of list || [])
            if ([324, 325].includes(command.code)) texts.push(command.parameters[1]);
    for (const record of [...actors, ...classes]) {
        const blocks =
            record?.note?.matchAll(
                /<CSS_(?:CUSTOM|カスタム)\s*:\s*\d+>([\s\S]*?)<\/CSS_(?:CUSTOM|カスタム)>/gi
            ) || [];
        for (const block of blocks)
            for (const field of block[1].split(/[;\r\n]+/)) {
                const name = /^(?:NAME|表示名):[ ]*(.+)$/i.exec(field);
                if (name) texts.push(name[1]);
            }
    }
    return texts.flatMap((text) =>
        typeof text === 'string' ? [text, ...text.split(/\r?\n/)] : []
    );
}

/** Parse static plugin tables without executing game JavaScript. */
export function readFtkrItemLabels(source) {
    const texts = [];
    for (const table of ['ITEM_TYPES', 'ITEM_SCOPE']) {
        const literal = new RegExp(`Window_Base\\.${table}\\s*=\\s*(\\[[\\s\\S]*?\\]);`).exec(
            source
        )?.[1];
        if (literal)
            texts.push(
                ...readJavaScriptLiteralData(`const labels = ${literal};`, ['labels']).bindings
                    .labels
            );
    }
    return texts;
}
