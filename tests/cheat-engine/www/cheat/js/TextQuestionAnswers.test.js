import { describe, expect, it, vi } from 'vitest';
import { collectEventCommandEntries } from '../../../../../cheat-engine/www/cheat/js/EventCommandTraversal.js';
import {
    buildTextQuestionOptions,
    collectTextQuestionAnswers,
    resolveTextQuestionAnswer,
} from '../../../../../cheat-engine/www/cheat/js/TextQuestionAnswers.js';

const command = (code, indent, ...parameters) => ({ code, indent, parameters });

describe('text question answers', () => {
    it('recognizes numeric codes from equality checks on the input variable', () => {
        const list = [
            command(103, 0, 1, 4),
            command(111, 0, 1, 1, 0, 905, 0),
            command(412, 0),
            command(111, 0, 1, 1, 0, 500, 1),
            command(412, 0),
        ];
        expect(collectTextQuestionAnswers(list, 0)).toEqual([905]);
    });
    it('collects original values from the paths checked by the event on every scan', () => {
        const list = [
            command(303, 0, 9, 4),
            command(111, 0, 4, 9, 1, 'ちんかす'),
            command(111, 1, 4, 9, 1, 'unrelated nested condition'),
            command(412, 1),
            command(411, 0),
            command(111, 1, 4, 9, 1, 'てんし'),
            command(412, 1),
            command(412, 0),
            command(320, 0, 9, ''),
            command(111, 0, 4, 9, 1, 'unrelated name change'),
        ];
        const originals = ['ちんかす', 'てんし'];
        const translations = new Map([
            ['ちんかす', 'Smegma'],
            ['てんし', 'Angel'],
        ]);
        const options = buildTextQuestionOptions(collectTextQuestionAnswers(list, 0), (text) =>
            translations.get(text)
        );
        expect(resolveTextQuestionAnswer(' SMEGMA ', options)).toBe('ちんかす');
        expect(resolveTextQuestionAnswer('Angel', options)).toBe('てんし');
        expect(resolveTextQuestionAnswer('wrong guess', options)).toBe('wrong guess');
        for (let scan = 0; scan < 2; scan++) {
            expect(
                collectEventCommandEntries(list)
                    .filter(({ type }) => type === 'choice')
                    .map(({ value }) => value)
            ).toEqual(originals);
        }
    });

    it('ignores open name entry and stops before another input or unrelated check', () => {
        const list = [
            command(303, 0, 1, 12),
            command(111, 0, 4, 2, 1, 'someone else'),
            command(412, 0),
            command(303, 0, 2, 4),
            command(108, 0, 'comment'),
            command(111, 0, 4, 2, 1, 'yes'),
            command(412, 0),
            command(111, 0, 4, 2, 1, 'no'),
            command(412, 0),
        ];
        expect(collectTextQuestionAnswers(list, 0)).toEqual([]);
        expect(collectTextQuestionAnswers(list, 3)).toEqual(['yes', 'no']);
    });

    it('keeps original answers usable when cached labels collide or are missing', () => {
        const options = buildTextQuestionOptions(['one', 'two', 'three'], (text) =>
            text === 'three' ? null : 'Same'
        );
        expect(options.map(({ label }) => label)).toEqual(['one', 'two', 'three']);
        expect(resolveTextQuestionAnswer('Same', options)).toBe('Same');
        expect(resolveTextQuestionAnswer('two', options)).toBe('two');
    });

    it('widens MV and MZ input and submits the original token through the bound OK callback', async () => {
        let nextScene;
        class SceneName {
            prepare(actorId, maxLength) {
                this.maxLength = maxLength;
                this.ok = this.onInputOk.bind(this);
            }

            onInputOk() {
                this.submitted = this._editWindow._name;
            }
        }
        class Interpreter {
            command303(params = this._params) {
                nextScene = new SceneName();
                nextScene.prepare(...params);
                return true;
            }
        }
        const submit = { value: '' };
        Interpreter.prototype._inputForm = function () {
            submit.value = '\u6c7a\u5b9a';
            return 'form opened';
        };
        vi.stubGlobal('window', {
            Game_Interpreter: Interpreter,
            Scene_Name: SceneName,
            document: { getElementById: (id) => id === '_111_submit' ? submit : null },
        });
        try {
            const { installTextQuestionInput } =
                await import('../../../../../cheat-engine/www/cheat/js/translation-runtime/TextQuestionInput.js');
            let enabled = true;
            const trackCacheKeyUsage = vi.fn();
            const translationCache = new Map([['choice:てんし', 'Angel']]);
            installTextQuestionInput({
                isTranslationEnabled: () => enabled,
                getCacheKey: (text, type) => `${type}:${text}`,
                hasUsableCacheValue: (key) => translationCache.has(key),
                translationCache,
                trackCacheKeyUsage,
            });
            const interpreter = new Interpreter();
            interpreter._index = 0;
            interpreter._list = [
                command(303, 0, 9, 4),
                command(111, 0, 4, 9, 1, 'てんし'),
                command(412, 0),
            ];
            interpreter._params = interpreter._list[0].parameters;
            for (const args of [[], [interpreter._params]]) {
                expect(interpreter.command303(...args)).toBe(true);
                expect(nextScene.maxLength).toBe(5);
                nextScene._editWindow = { _name: 'angel' };
                nextScene.ok();
                expect(nextScene.submitted).toBe('てんし');
                expect(nextScene._editWindow._name).toBe('angel');
            }
            expect(trackCacheKeyUsage.mock.calls).toEqual([['choice:てんし'], ['choice:てんし']]);
            enabled = false;
            expect(interpreter._inputForm()).toBe('form opened');
            expect(submit.value).toBe('OK');
            interpreter.command303();
            expect(nextScene.maxLength).toBe(4);
            nextScene._editWindow = { _name: 'Angel' };
            nextScene.ok();
            expect(nextScene.submitted).toBe('Angel');
            expect(interpreter._params).toEqual([9, 4]);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
