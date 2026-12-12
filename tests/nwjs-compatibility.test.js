import { expect, it } from 'vitest';
import { ESLint } from 'eslint';

it('rejects newer static and instance APIs against Chromium 86 while allowing supported equivalents', async () => {
    const eslint = new ESLint({ overrideConfigFile: 'eslint.compat.config.mjs' });
    const [unsupported] = await eslint.lintText(
        'const values = []; Object.hasOwn({}, "key"); values.at(-1); structuredClone({});',
        { filePath: 'cheat-engine/www/compatibility-probe.js' }
    );
    expect(unsupported.messages.filter((message) => message.severity === 2)).toHaveLength(3);
    const [supported] = await eslint.lintText(
        'const values = []; Object.prototype.hasOwnProperty.call({}, "key"); values.slice(-1)[0]; "x".replaceAll("x", "y");',
        { filePath: 'cheat-engine/www/compatibility-probe.js' }
    );
    expect(supported.errorCount).toBe(0);
});
