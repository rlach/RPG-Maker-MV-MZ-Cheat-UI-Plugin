// This runner deliberately uses native browser modules, without Vite, transforms or polyfills.
(async () => {
    const versions = require('process').versions;
    const result = {
        nw: versions.nw,
        chromium: versions.chromium,
        node: versions.node,
        failures: [],
        passed: 0,
        syntaxCount: 0,
    };
    try {
        const manifest = await (await fetch('/__nwjs__/manifest')).json();
        if (
            result.nw !== manifest.version ||
            Number(result.chromium.split('.')[0]) !== manifest.chromiumMajor
        )
            throw new Error(
                `Expected NW.js ${manifest.version} / Chromium ${manifest.chromiumMajor}.`
            );
        if (!manifest.tests.length) throw new Error('No native NW.js tests were discovered.');
        for (const source of manifest.sources) {
            try {
                new Function(source.code);
                result.syntaxCount++;
            } catch (error) {
                result.failures.push(`${source.file}: ${error.message}`);
            }
        }
        const test = async (name, body) => {
            try {
                await body();
                result.passed++;
            } catch (error) {
                result.failures.push(`${name}: ${error.stack || error.message}`);
            }
        };
        for (const file of manifest.tests) {
            try {
                await (await import(file)).run(test);
            } catch (error) {
                result.failures.push(`${file}: ${error.stack || error.message}`);
            }
        }
    } catch (error) {
        result.failures.push(error.stack || error.message);
    }
    await fetch('/__nwjs__/result', { method: 'POST', body: JSON.stringify(result) });
    nw.App.quit();
})();
