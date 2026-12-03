import { parse } from '../../libs/acorn.js';
import {
    extractJavaScriptTextCatalog,
    readJavaScriptLiteralData,
} from './translators/JavaScriptTextCatalog.js';

/** Parse native profile assignments and battle-log display calls without evaluating scripts. */
export function collectEventScriptDisplaySources(list = []) {
    const profiles = new Set(),
        logs = new Map(),
        variables = new Map();
    for (let index = 0; index < list.length; index++) {
        const command = list[index],
            p = command.parameters;
        if (command.code === 325) profiles.add(p[1]);
        if (command.code === 122) {
            let value;
            if (p[2] === 0 && p[3] === 4) {
                try {
                    value = readJavaScriptLiteralData(`const value = ${p[4]}`, ['value']).bindings
                        .value;
                } catch {
                    /* Invalid authored expression. */
                }
            }
            for (const id of variables.keys()) if (id >= p[0] && id <= p[1]) variables.delete(id);
            if (typeof value === 'string')
                for (let id = p[0]; id <= p[1]; id++) variables.set(id, value);
        }
        if (command.code !== 355) continue;
        let source = p[0];
        while (list[index + 1]?.code === 655) source += '\n' + list[++index].parameters[0];
        if (!/setProfile|_logWindow/.test(source)) continue;
        let ast;
        try {
            ast = parse(source, { ecmaVersion: 'latest' });
        } catch {
            continue;
        }
        const visit = (node) => {
            if (!node || typeof node !== 'object') return;
            if (node.type === 'CallExpression') {
                const method = node.callee.property?.name,
                    owner = node.callee.object;
                if (
                    method === 'setProfile' &&
                    owner?.callee?.object?.name === '$gameActors' &&
                    owner.callee.property?.name === 'actor'
                ) {
                    const argument = node.arguments[0];
                    const value =
                        argument?.type === 'Literal'
                            ? argument.value
                            : argument?.callee?.object?.name === '$gameVariables' &&
                                argument.callee.property?.name === 'value'
                              ? variables.get(argument.arguments[0]?.value)
                              : null;
                    if (typeof value === 'string') profiles.add(value);
                }
                if (
                    owner?.object?.name === 'BattleManager' &&
                    owner.property?.name === '_logWindow'
                ) {
                    const argument =
                        method === 'addText'
                            ? node.arguments[0]
                            : method === 'push' && node.arguments[0]?.value === 'addText'
                              ? node.arguments[1]
                              : null;
                    if (argument) {
                        const entries = extractJavaScriptTextCatalog(
                            `({text:(${source.slice(argument.start, argument.end)})})`
                        ).entries;
                        const complete = entries.find((entry) => entry.parts) || entries[0];
                        if (complete) logs.set(complete.text, complete);
                    }
                }
            }
            for (const child of Object.values(node))
                if (Array.isArray(child)) child.forEach(visit);
                else if (child && typeof child === 'object') visit(child);
        };
        visit(ast);
        // Unknown script writes cannot establish a literal variable's provenance.
        for (const match of source.matchAll(/\$gameVariables\.setValue\(\s*(\d+)\s*,/g))
            variables.delete(Number(match[1]));
    }
    return { profiles: [...profiles], logs: [...logs.values()] };
}
