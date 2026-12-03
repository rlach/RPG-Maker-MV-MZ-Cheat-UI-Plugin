import { expect, it } from 'vitest';
import {
    normalizeVariableEscapeText,
    resolveInsertedReferences,
    resolveReferenceName,
} from '../cheat-engine/www/cheat/js/translation-runtime/VariableEscapeText.js';
it('normalizes inserted standard/plugin controls without rewriting escaped slashes or paths', () => {
    const e = String.fromCharCode(27);
    expect(normalizeVariableEscapeText('\\>\\C[1]x\\I[5]\\N[1]\\V[2]\\IS[3,18]\\{a\\}')).toBe(
        e +
            '>' +
            e +
            'C[1]x' +
            e +
            'I[5]' +
            e +
            'N[1]' +
            e +
            'V[2]' +
            e +
            'IS[3,18]' +
            e +
            '{a' +
            e +
            '}'
    );
    expect(normalizeVariableEscapeText('C:\\Games\\file.txt \\\\C[1]')).toBe(
        'C:\\Games\\file.txt \\\\C[1]'
    );
});
it('resolves deeply inserted references with bounded cycles', () => {
    const e = String.fromCharCode(27);
    const vars = { 1: '\\V[2]', 2: '\\V[3]', 3: '\\N[1] \\P[1] \\G', 4: '\\V[4]' };
    const renderer = { actorName: () => 'Misa', partyMemberName: () => 'Ally' };
    expect(resolveInsertedReferences(e + 'V[1]', renderer, (id) => vars[id], 'Gold')).toBe(
        'Misa Ally Gold'
    );
    expect(resolveInsertedReferences(e + 'V[4]', renderer, (id) => vars[id])).toBe(e + 'V[4]');
});
it('localizes reference names and enemy level suffixes from existing canonical caches only', () => {
    const seen = [];
    const r = {
        isTranslationEnabled: () => true,
        isNonOtfTranslationProcessActive: () => false,
        getCacheKey: (s, type) => type + ':' + s,
        hasUsableCacheValue(key) {
            return this.translationCache.has(key);
        },
        translationCache: new Map([['enemy_name:アスモデウス', 'Asmodeus']]),
        trackCacheKeyUsage: (k) => seen.push(k),
    };
    expect(resolveReferenceName('アスモデウス Lv17', r)).toBe('Asmodeus Lv17');
    expect(resolveReferenceName('Asmodeus Lv17', r)).toBe('Asmodeus Lv17');
    expect(seen).toEqual(['enemy_name:アスモデウス']);
    r.isTranslationEnabled = () => false;
    expect(resolveReferenceName('アスモデウス Lv17', r)).toBe('アスモデウス Lv17');
});
