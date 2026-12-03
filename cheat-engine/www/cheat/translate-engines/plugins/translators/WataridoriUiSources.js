import { parse } from '../../../libs/acorn.js';

/** Read declared presentation windows and text tables without executing plugin code. */
export function readUiSourceMetadata(source) {
    const windows = new Set(),
        tables = new Set();
    function visit(node) {
        if (!node || typeof node !== 'object') return;
        if (
            node.type === 'MemberExpression' &&
            node.property?.name === 'prototype' &&
            /^Window_/.test(node.object?.name || '')
        )
            windows.add(node.object.name);
        if (node.type === 'FunctionDeclaration' && /^Window_/.test(node.id?.name || ''))
            windows.add(node.id.name);
        if (
            node.type === 'CallExpression' &&
            node.callee.property?.name === 'push' &&
            node.callee.object?.property?.name === '_databaseFiles' &&
            node.callee.object.object?.name === 'DataManager'
        ) {
            for (const argument of node.arguments)
                for (const field of argument.properties || []) {
                    if (
                        (field.key.name || field.key.value) === 'src' &&
                        /^Text_[\w]+\.json$/.test(field.value.value)
                    )
                        tables.add(field.value.value.slice(0, -5));
                }
        }
        for (const child of Object.values(node))
            if (Array.isArray(child)) child.forEach(visit);
            else if (child && typeof child === 'object') visit(child);
    }
    visit(parse(source, { ecmaVersion: 'latest', allowReturnOutsideFunction: true }));
    windows.delete('Window_Base');
    windows.delete('Window_Message');
    return { windows: [...windows], tables: [...tables] };
}

/** Display fields only; discovery flags, recipe keys, event IDs and asset names stay technical. */
export function collectWataridoriTable(table, data, entries) {
    function visit(value, field = '') {
        if (Array.isArray(value)) {
            value.forEach((child) => visit(child, field));
            return;
        }
        if (value && typeof value === 'object') {
            for (const [key, child] of Object.entries(value)) visit(child, key);
            return;
        }
        const information = table === 'Text_Infomation';
        if (
            typeof value !== 'string' ||
            !value.trim() ||
            (!information &&
                !/^(?:text\d*|data\d+|discription\d+|description\d*|diary|date|weather|author|title|command|speak|character_name|actorName|name)$/i.test(
                    field
                ))
        )
            return;
        let cacheType;
        if (['speak', 'character_name', 'actorName', 'author'].includes(field))
            cacheType = field === 'speak' ? 'message' : 'actor_name';
        if (table === 'Text_NextPurpose' && field === 'text') cacheType = 'message';
        if (table === 'Text_Tyougou' && field === 'name') cacheType = 'item_name';
        entries.set(value, { text: value, ...(cacheType ? { cacheType } : {}) });
    }
    visit(data);
}
