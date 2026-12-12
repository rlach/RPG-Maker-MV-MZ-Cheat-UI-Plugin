import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '../cheat-engine/www/cheat/libs/acorn.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const version = '0.49.2';
const executableArgument = process.argv.indexOf('--executable');
const executable =
    executableArgument >= 0
        ? process.argv[executableArgument + 1]
        : process.env.NWJS_EXECUTABLE ||
          [`tmp/nwjs/nwjs-v${version}-win-x64/nw.exe`, 'deploy/output/vue3-qa/runtime49/nw.exe']
              .map((file) => path.join(root, file))
              .find(existsSync);
if (!executable || !existsSync(executable)) {
    console.error(
        'NW.js 0.49.2 is required. Run npm run setup:nwjs or set NWJS_EXECUTABLE to its executable.'
    );
    process.exit(1);
}

function files(directory, extensions) {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(directory, entry.name);
        return entry.isDirectory()
            ? files(file, extensions)
            : extensions.includes(path.extname(file))
              ? [file]
              : [];
    });
}

// Compile the actual shipped syntax, without transpilation. Remove module-only
// declarations because Function compiles scripts; retain all executable syntax.
export function scriptSyntax(source) {
    const ast = parse(source, {
        ecmaVersion: 'latest',
        sourceType: 'module',
        allowAwaitOutsideFunction: true,
    });
    const edits = [];
    for (const node of ast.body) {
        if (
            node.type === 'ImportDeclaration' ||
            node.type === 'ExportAllDeclaration' ||
            (node.type === 'ExportNamedDeclaration' && !node.declaration)
        )
            edits.push([node.start, node.end, '']);
        else if (node.type === 'ExportNamedDeclaration')
            edits.push([node.start, node.declaration.start, '']);
        else if (node.type === 'ExportDefaultDeclaration')
            edits.push([node.start, node.declaration.start, 'void ']);
    }
    function visit(node) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'MetaProperty' && node.meta.name === 'import')
            edits.push([node.start, node.end, '({url:""})']);
        for (const child of Object.values(node)) {
            if (Array.isArray(child)) child.forEach(visit);
            else if (child && typeof child === 'object') visit(child);
        }
    }
    visit(ast);
    for (const [start, end, replacement] of edits.sort((a, b) => b[0] - a[0]))
        source = source.slice(0, start) + replacement + source.slice(end);
    return source;
}

const application = files(path.join(root, 'cheat-engine/www/cheat'), ['.js', '.vue']);
const sources = application.flatMap((file) => {
    const source = readFileSync(file, 'utf8');
    const scripts = file.endsWith('.vue')
        ? [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((match) => match[1])
        : [source];
    return scripts.map((code) => ({
        file: path.relative(root, file).replaceAll('\\', '/'),
        code: scriptSyntax(code),
    }));
});
const tests = files(path.join(root, 'tests/nwjs'), ['.js'])
    .filter((file) => file.endsWith('.nw-test.js'))
    .map((file) => '/' + path.relative(root, file).replaceAll('\\', '/'));
const work = path.join(root, 'tmp/nwjs-tests', String(process.pid));
mkdirSync(work, { recursive: true });
let complete;
const resultPromise = new Promise((resolve) => {
    complete = resolve;
});
const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (pathname === '/__nwjs__/manifest') {
        response.setHeader('Content-Type', 'application/json');
        response.end(JSON.stringify({ version, chromiumMajor: 86, sources, tests }));
        return;
    }
    if (pathname === '/__nwjs__/result' && request.method === 'POST') {
        let body = '';
        for await (const chunk of request) {
            body += chunk;
            if (body.length > 1024 * 1024) {
                response.writeHead(413).end();
                return;
            }
        }
        try {
            const result = JSON.parse(body);
            response.end('ok');
            complete(result);
        } catch {
            response.writeHead(400).end();
        }
        return;
    }
    const relative = decodeURIComponent(pathname).slice(1);
    const file = path.resolve(root, relative);
    if (
        !file.startsWith(root) ||
        !['cheat-engine/www/', 'tests/nwjs/'].some((prefix) => relative.startsWith(prefix))
    ) {
        response.writeHead(403).end();
        return;
    }
    try {
        response.setHeader(
            'Content-Type',
            file.endsWith('.html') ? 'text/html' : 'text/javascript'
        );
        response.end(readFileSync(file));
    } catch {
        response.writeHead(404).end();
    }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
writeFileSync(
    path.join(work, 'package.json'),
    JSON.stringify({
        name: `cheat-runtime-tests-${process.pid}`,
        main: `http://127.0.0.1:${server.address().port}/tests/nwjs/index.html`,
        window: { show: false },
        'node-remote': ['http://127.0.0.1/*'],
        'chromium-args': '--disable-gpu',
    })
);
const child = spawn(
    path.resolve(executable),
    [work, `--user-data-dir=${path.join(work, 'profile')}`],
    {
        windowsHide: true,
        stdio: 'ignore',
    }
);
child.on('error', (error) => complete({ failures: [error.message] }));
const timeout = setTimeout(
    () => complete({ failures: ['NW.js tests timed out after 60 seconds.'] }),
    60000
);
try {
    const result = await resultPromise;
    writeFileSync(path.join(work, 'results.json'), JSON.stringify(result, null, 2));
    console.log(
        `NW.js ${result.nw || 'unknown'} / Chromium ${result.chromium || 'unknown'} / Node ${result.node || 'unknown'}`
    );
    for (const failure of result.failures || []) console.error(failure);
    console.log(
        `NW.js: ${result.syntaxCount || 0} source scripts compiled, ${result.passed || 0} runtime tests passed.`
    );
    process.exitCode = result.failures?.length ? 1 : 0;
} finally {
    clearTimeout(timeout);
    server.close();
    // Let the renderer receive the HTTP response and run nw.App.quit() first.
    if (child.exitCode === null)
        await new Promise((resolve) => {
            const grace = setTimeout(resolve, 3000);
            child.once('exit', () => {
                clearTimeout(grace);
                resolve();
            });
        });
    // This is the isolated test process, never an existing game window.
    if (child.exitCode === null) child.kill();
}
