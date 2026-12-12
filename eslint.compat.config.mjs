import base from './eslint.config.mjs';
import compat from 'eslint-plugin-compat';

export default [
    ...base,
    {
        files: ['cheat-engine/www/**/*.{js,vue}'],
        plugins: { compat },
        settings: { browsers: ['chrome 86'], lintAllEsApis: true },
        rules: {
            'compat/compat': 'error',
            // Compat cannot infer the type of arbitrary receivers such as path.at().
            'no-restricted-syntax': [
                'error',
                ...['at', 'findLast', 'findLastIndex', 'toSorted', 'toReversed', 'toSpliced'].map(
                    (name) => ({
                        selector: `CallExpression[callee.type="MemberExpression"][callee.computed=false][callee.property.name="${name}"]`,
                        message: `${name}() is unavailable in the NW.js 0.49.2 / Chromium 86 baseline.`,
                    })
                ),
            ],
        },
    },
];
