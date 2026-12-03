import { expect, it } from 'vitest';
import {
    getNameFrequencySample,
    getNameDetectionSummary,
} from '../cheat-engine/www/cheat/js/translation-runtime/QuickTranslationRules.js';
it('shows the frequency extremes rather than a random or middle sample', () => {
    const names = new Map(Array.from({ length: 14 }, (_, i) => ['Name ' + i, i + 1]));
    const rows = getNameFrequencySample(names);
    expect(rows.map((row) => row.count)).toEqual([14, 13, 12, 11, 10, 1, 2, 3, 4, 5]);
    expect(new Set(rows.map((row) => row.name)).size).toBe(10);
});
it.each([0, 1, 5, 6, 9, 10])(
    'shows each name once for %i available names, including ties',
    (count) => {
        const names = new Map(Array.from({ length: count }, (_, i) => ['Name ' + i, 1]));
        const rows = getNameFrequencySample(names);
        expect(rows).toHaveLength(count);
        expect(new Set(rows.map((row) => row.name)).size).toBe(count);
        expect(rows.every((row) => row.count === 1)).toBe(true);
        expect(getNameFrequencySample(new Map([...names].reverse()))).toEqual(rows);
    }
);

it('excludes database names before selecting the most and least common samples', () => {
    const names = new Map([
        ['Ayaka', 100],
        ['John', 90],
        ['Alice', 20],
        ['Bob', 1],
    ]);
    expect(
        getNameFrequencySample(names, new Set(['Ayaka', 'John'])).map((row) => row.name)
    ).toEqual(['Alice', 'Bob']);
    expect(getNameFrequencySample(new Map([['Ayaka', 3]]), new Set(['Ayaka']))).toEqual([]);
});

it('measures database intersection, not the fraction of regex matches that are database names', () => {
    expect(
        getNameDetectionSummary(
            new Map([
                ['Ayaka', 3],
                ['Alice', 8],
                ['Bob', 1],
            ]),
            new Set(['Ayaka', 'John']),
            new Set(['MZ Speaker'])
        )
    ).toEqual({
        patternCount: 3,
        databaseCount: 2,
        nativeCount: 1,
        matchedDatabaseNames: 1,
        databaseCoverage: 50,
    });
    expect(getNameDetectionSummary(new Map(), new Set(['John']), new Set()).databaseCoverage).toBe(
        0
    );
    expect(
        getNameDetectionSummary(new Map([['Alice', 1]]), new Set(), new Set()).databaseCoverage
    ).toBeNull();
    expect(getNameDetectionSummary(null, new Set(['John']), new Set()).patternCount).toBeNull();
});
