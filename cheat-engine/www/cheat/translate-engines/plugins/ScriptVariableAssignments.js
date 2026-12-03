import { parse } from '../../libs/acorn.js';

/** Read literal-ID setValue calls as syntax; never execute event scripts. */
export function collectScriptVariableAssignments(list = []) {
    const assignments = [];
    for (let i = 0; i < list.length; i++) {
        if (list[i]?.code !== 355) continue;
        const lines = [list[i].parameters?.[0] || ''];
        while (list[i + 1]?.code === 655) lines.push(list[++i].parameters?.[0] || '');
        const source = lines.join('\n');
        // A displayed variable can be read from an array populated by another
        // variable (for example a quest-history stack). Preserve that data flow.
        if (/\.(?:push|unshift)\s*\(/.test(source) && source.includes('$gameVariables.value')) {
            let syntax;
            try {
                syntax = parse(source, { ecmaVersion: 'latest', allowReturnOutsideFunction: true });
            } catch {
                syntax = null;
            }
            const visit = (node) => {
                if (!node || typeof node !== 'object') return;
                const target = node.callee?.object;
                if (
                    node.type === 'CallExpression' &&
                    ['push', 'unshift'].includes(node.callee.property?.name) &&
                    target?.type === 'CallExpression' &&
                    target.callee.object?.name === '$gameVariables' &&
                    target.callee.property?.name === 'value' &&
                    Number.isInteger(target.arguments[0]?.value)
                ) {
                    const id = target.arguments[0].value;
                    for (const value of node.arguments)
                        assignments.push([id, id, 1, 4, source.slice(value.start, value.end)]);
                }
                for (const child of Object.values(node))
                    if (Array.isArray(child)) child.forEach(visit);
                    else if (child && typeof child === 'object') visit(child);
            };
            visit(syntax);
        }
        const pattern = /\$gameVariables\.setValue\(\s*(\d+)\s*,/g;
        for (const match of source.matchAll(pattern)) {
            const start = match.index + match[0].length;
            let depth = 1,
                quote = '',
                escaped = false;
            for (let cursor = start; cursor < source.length; cursor++) {
                const char = source[cursor];
                if (quote) {
                    if (escaped) escaped = false;
                    else if (char === '\\') escaped = true;
                    else if (char === quote) quote = '';
                } else if (char === '"' || char === "'" || char === '`') quote = char;
                else if (char === '(') depth++;
                else if (char === ')' && --depth === 0) {
                    const id = Number(match[1]);
                    assignments.push([id, id, 0, 4, source.slice(start, cursor).trim()]);
                    break;
                }
            }
        }
    }
    return assignments;
}

/** Static variable IDs read by text-drawing payloads, excluding unrelated logic. */
export function collectScriptDisplayVariableIds(source) {
    const ids = new Set();
    function read(node) {
        if (!node || typeof node !== 'object') return;
        if (
            node.type === 'CallExpression' &&
            node.callee?.type === 'MemberExpression' &&
            node.callee.object?.name === '$gameVariables' &&
            node.callee.property?.name === 'value' &&
            Number.isInteger(node.arguments[0]?.value) &&
            node.arguments[0].value > 0
        )
            ids.add(node.arguments[0].value);
        for (const child of Object.values(node))
            if (Array.isArray(child)) child.forEach(read);
            else if (child && typeof child === 'object') read(child);
    }
    function visit(node) {
        if (!node || typeof node !== 'object') return;
        // SceneCustomMenu draws a string-valued expression result automatically.
        if (node.type === 'ExpressionStatement') {
            const expression = node.expression;
            if (
                ['TemplateLiteral', 'BinaryExpression', 'MemberExpression'].includes(
                    expression.type
                ) ||
                (expression.type === 'CallExpression' &&
                    expression.callee?.object?.name === '$gameVariables' &&
                    expression.callee.property?.name === 'value')
            )
                read(expression);
        }
        if (
            node.type === 'CallExpression' &&
            /^(?:drawText\w*|textWidth|textSizeEx)$/.test(node.callee?.property?.name || '')
        )
            read(node.arguments[0]);
        for (const child of Object.values(node))
            if (Array.isArray(child)) child.forEach(visit);
            else if (child && typeof child === 'object') visit(child);
    }
    visit(parse(source, { ecmaVersion: 'latest', allowReturnOutsideFunction: true }));
    return ids;
}
