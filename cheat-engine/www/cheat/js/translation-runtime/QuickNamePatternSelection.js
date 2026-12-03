import { createNamePatternSample } from './NamePatternSamples.js';
import { countNamesInCache } from './TranslationNames.js';
import { getNameFrequencySample, getNameDetectionSummary } from './QuickTranslationRules.js';
import { generateNamePattern } from './NamePatternReview.js';

/** Root-owned pending selection; previews never write settings or cache entries. */
export function createQuickNamePatternSelection({
    candidates,
    initialPattern,
    recommendedPattern = null,
    preferOwn = false,
    namePatternSample = null,
    dialogueKeys,
    cacheKeys,
    languagePrefix,
    databaseNames,
    nativeNames,
    engine,
    runtime,
    ensureCurrent,
    isCurrent,
    onPreview,
    onSelect,
    onCancel,
    notify,
}) {
    let testedPattern = null;
    let sample = namePatternSample || createNamePatternSample(cacheKeys, languagePrefix);
    const initialIndex =
        preferOwn || !candidates.length
            ? candidates.length
            : Math.max(
                  0,
                  candidates.findIndex(({ pattern }) => pattern === recommendedPattern)
              );
    const picker = {
        index: initialIndex,
        candidateCount: candidates.length,
        ownPattern: initialPattern || '',
        pattern: '',
        isOwn: initialIndex === candidates.length,
        recommendedPattern: preferOwn ? initialPattern : recommendedPattern,
        examples: sample.examples,
        examplePoolSize: sample.poolSize,
        rerandomize() {
            if (picker.busy || !isCurrent()) return;
            try {
                ensureCurrent();
                sample = createNamePatternSample(cacheKeys, languagePrefix);
                picker.examples = sample.examples;
                picker.examplePoolSize = sample.poolSize;
            } catch (error) {
                picker.error = error.message || String(error);
            }
            notify();
        },
        busy: false,
        error: '',
        canSelect: false,
        move(delta) {
            if (picker.busy || !isCurrent()) return;
            picker.index = (picker.index + delta + candidates.length + 1) % (candidates.length + 1);
            picker.isOwn = picker.index === candidates.length;
            picker.pattern = picker.isOwn ? picker.ownPattern : candidates[picker.index].pattern;
            picker.test();
        },
        edit(pattern) {
            if (picker.busy || !isCurrent()) return;
            picker.index = candidates.length;
            picker.isOwn = true;
            picker.ownPattern = String(pattern ?? '');
            picker.pattern = picker.ownPattern;
            picker.error = '';
            testedPattern = null;
            picker.canSelect = false;
            onPreview([], null);
            notify();
        },
        test() {
            if (picker.busy || !isCurrent()) return;
            picker.error = '';
            picker.canSelect = false;
            testedPattern = null;
            try {
                ensureCurrent();
                if (!picker.pattern)
                    throw new Error('Enter a regex with the speaker name in capture group 1.');
                const names = countNamesInCache(dialogueKeys, picker.pattern, languagePrefix);
                onPreview(
                    getNameFrequencySample(names, databaseNames),
                    getNameDetectionSummary(names, databaseNames, nativeNames)
                );
                if (!names.size)
                    throw new Error(
                        'No names found. Check capture group 1 and test another pattern.'
                    );
                testedPattern = picker.pattern;
                picker.canSelect = true;
            } catch (error) {
                picker.error = error.message || String(error);
                if (testedPattern === null)
                    onPreview([], getNameDetectionSummary(new Map(), databaseNames, nativeNames));
            }
            notify();
        },
        async suggest() {
            if (picker.busy || !picker.isOwn || !isCurrent()) return;
            picker.busy = true;
            picker.error = '';
            notify();
            try {
                ensureCurrent();
                const pattern = await generateNamePattern(
                    engine,
                    cacheKeys,
                    languagePrefix,
                    runtime,
                    sample
                );
                if (!isCurrent()) return;
                ensureCurrent();
                if (pattern === null) throw new Error('AI did not suggest a speaker-name pattern.');
                picker.busy = false;
                picker.recommendedPattern = pattern;
                picker.edit(pattern);
                picker.test();
            } catch (error) {
                if (isCurrent()) picker.error = error.message || String(error);
            } finally {
                picker.busy = false;
                notify();
            }
        },
        async select() {
            if (!picker.canSelect || testedPattern !== picker.pattern) return;
            // Recompute rather than committing the preview or AI-filtered names.
            await commit(() => ({
                pattern: picker.pattern,
                names: countNamesInCache(dialogueKeys, picker.pattern, languagePrefix),
            }));
        },
        async skip() {
            await commit(() => null);
        },
        cancel() {
            if (isCurrent()) onCancel();
        },
    };
    async function commit(candidate) {
        if (picker.busy || !isCurrent()) return;
        picker.busy = true;
        notify();
        try {
            ensureCurrent();
            await onSelect(candidate());
        } catch (error) {
            if (isCurrent()) picker.error = error.message || String(error);
        } finally {
            picker.busy = false;
            notify();
        }
    }
    // The owner attaches the controller before evaluating the initial preview.
    picker.pattern = picker.isOwn ? picker.ownPattern : candidates[initialIndex].pattern;
    return picker;
}
