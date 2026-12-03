import { parse } from '../../../libs/acorn.js';
import { extractJavaScriptTextCatalog } from './JavaScriptTextCatalog.js';

function tree(source) {
    try {
        return parse(source, { ecmaVersion: 'latest', allowReturnOutsideFunction: true });
    } catch {
        return null;
    }
}
function visit(node, callback) {
    if (!node || typeof node !== 'object') return;
    callback(node);
    for (const child of Object.values(node))
        if (Array.isArray(child)) child.forEach((n) => visit(n, callback));
        else if (child && typeof child === 'object') visit(child, callback);
}
export function readEventScripts(lists) {
    const scripts = [];
    for (const list of lists)
        for (let i = 0; i < (list || []).length; i++)
            if (list[i].code === 355) {
                let source = list[i].parameters[0];
                while (list[i + 1]?.code === 655) source += '\n' + list[++i].parameters[0];
                scripts.push(source);
            }
    return scripts;
}
function variableSlot(node) {
    if (
        node?.type !== 'MemberExpression' ||
        !node.computed ||
        !Number.isInteger(node.property?.value)
    )
        return null;
    const owner = node.object;
    if (
        owner?.type === 'CallExpression' &&
        owner.callee.object?.name === '$gameVariables' &&
        owner.callee.property?.name === 'value'
    )
        return node.property.value;
    if (
        owner?.type === 'MemberExpression' &&
        owner.object?.object?.name === '$gameVariables' &&
        owner.object.property?.name === '_data'
    )
        return node.property.value;
    return null;
}
/** Follow display-bound variables/array slots into original literal assignments. Never evaluate scripts. */
export function collectBoundDisplaySources(lists, expressions, variableIds = new Set()) {
    const entries = new Map(),
        slots = new Set();
    function expression(source) {
        const ast = tree(source);
        if (!ast) return;
        visit(ast, (node) => {
            const slot = variableSlot(node);
            if (slot !== null) slots.add(slot);
            if (
                node.type === 'ExpressionStatement' &&
                [
                    'Literal',
                    'TemplateLiteral',
                    'ConditionalExpression',
                    'BinaryExpression',
                ].includes(node.expression.type)
            ) {
                const text = source.slice(node.expression.start, node.expression.end);
                for (const entry of extractJavaScriptTextCatalog('({text:(' + text + ')})').entries)
                    if (!entry.parts || entry.parts.join('').trim()) entries.set(entry.text, entry);
            }
        });
    }
    for (const source of expressions) expression(source);
    for (const list of lists)
        for (const command of list || []) {
            const p = command.parameters;
            if (
                command.code === 122 &&
                p[3] === 4 &&
                [...variableIds].some((id) => id >= p[0] && id <= p[1])
            )
                expression(p[4]);
        }
    for (const source of readEventScripts(lists))
        visit(tree(source), (node) => {
            if (node.type === 'AssignmentExpression' && slots.has(variableSlot(node.left)))
                expression(source.slice(node.right.start, node.right.end));
        });
    return [...entries.values()];
}
/** Extract CBR text records and substitutions, keeping picture identifiers out of display sources. */
export function collectCbrNpcSources(lists) {
    const entries = new Map(),
        textFields = new Set(),
        substitutions = [],
        variableIds = new Set();
    const scripts = readEventScripts(lists).map((source) => ({ source, ast: tree(source) }));
    function fields(node, method) {
        if (
            node.type !== 'CallExpression' ||
            node.callee.object?.name !== 'CBR_eroStaNPC' ||
            node.callee.property?.name !== method
        )
            return [];
        return (node.arguments[0]?.elements || [])
            .filter((n) => typeof n?.value === 'string')
            .map((n) => n.value.split(/^([^=\s]+)\s*=\s?/));
    }
    for (const { ast } of scripts)
        visit(ast, (node) => {
            for (const [, key, value] of fields(node, 'addTxt'))
                if (key === 'テキスト') {
                    const reference = /^[<＜](.+)[>＞]$/.exec(value);
                    if (reference) textFields.add(reference[1]);
                    else substitutions.push(value);
                }
        });
    for (const { ast } of scripts)
        visit(ast, (node) => {
            for (const [, key, value] of fields(node, 'changeChara'))
                if (textFields.has(key)) substitutions.push(value);
        });
    for (const text of substitutions) {
        for (const m of text.matchAll(/\\V\[(\d+)\]/gi)) variableIds.add(Number(m[1]));
        if (text.replace(/\\[VNP]\[\d+\]/gi, '').trim()) entries.set(text, { text });
    }
    for (const entry of collectBoundDisplaySources(lists, [], variableIds))
        entries.set(entry.text, entry);
    return [...entries.values()];
}
