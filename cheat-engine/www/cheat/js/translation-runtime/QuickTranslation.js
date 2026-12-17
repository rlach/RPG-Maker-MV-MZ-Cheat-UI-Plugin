import { blockTranslationForServerError } from './TranslationServerStatus.js';
import { translationTaskbarFor } from '../TranslationTaskbar.js';
import { createNamePatternSample } from './NamePatternSamples.js';
import { createQuickNamePatternSelection } from './QuickNamePatternSelection.js';
import {
    ensureRootWindowStateValue,
    notifyRootWindowEvent,
    getRootWindow,
} from '../RootWindowState.js';
import { createTranslationBatchManager } from '../../translate-engines/batch-manager/TranslationBatchManagerFactory.js';
import { PREDEFINED_NAME_PATTERNS } from './NamePatterns.js';
import { addNamesToCache, countNamesInCache, getTranslationNames } from './TranslationNames.js';
import {
    chooseNamePattern,
    getAutomaticPluginNamePattern,
    getNameDetectionEvidence,
    getQuickTagConfigs,
    getNameFrequencySample,
    getNameDetectionSummary,
} from './QuickTranslationRules.js';
import { applyNamePatternRepair, previewNamePatternRepair } from '../NamePatternCacheRepair.js';
import { hasNativeSpeakerCoverage, loadNativeSpeakerEvidence } from './NativeSpeakerEvidence.js';
import { reviewNamePatternCandidates, generateNamePattern } from './NamePatternReview.js';

export const QUICK_TRANSLATION_EVENT = 'quick-translation';
export const getQuickTranslationState = () =>
    ensureRootWindowStateValue(QUICK_TRANSLATION_EVENT, () => ({
        active: false,
        message: '',
        error: false,
        showWidthPreview: false,
        suspicions: null,
        nameSamples: [],
        nameSummary: null,
        selectedPattern: null,
        continueAnyway: null,
        patternSelection: null,
    }));

export async function quickTranslate(runtime) {
    const state = getQuickTranslationState();
    if (state.active || state.patternSelection || blockTranslationForServerError(runtime)) return;
    state.showWidthPreview = false;
    state.suspicions = null;
    state.nameSamples = [];
    state.nameSummary = null;
    state.selectedPattern = null;
    state.continueAnyway = null;

    const update = (message, error = false) => {
        Object.assign(state, { message, error });
        notifyRootWindowEvent(QUICK_TRANSLATION_EVENT);
    };
    if (!runtime.engine?.scanForUnknownTagsAsync || !runtime.isEngineFullyConfigured()) {
        update('Configure the AI translation engine in Settings first.', true);
        return;
    }
    if (runtime.checkIfDataIsLoaded()) {
        update('Game data is still loading. Try again once the game is ready.', true);
        return;
    }
    if (!runtime.beginNonOtfTranslationProcess('quick translation')) {
        update('Another translation is already in progress.', true);
        return;
    }

    const originalManager = runtime.batchManager;
    const sourceLang = runtime.sourceLang;
    const targetLang = runtime.targetLang;
    const engine = runtime.engine;
    const ensureCurrent = () => {
        if (
            runtime.sourceLang !== sourceLang ||
            runtime.targetLang !== targetLang ||
            runtime.engine !== engine
        ) {
            throw new Error('Translation settings changed. Start Quick translate again.');
        }
        if (runtime.isBatchQueueAbortRequested()) throw new Error('Quick translation cancelled.');
    };
    const languagePrefix = sourceLang + '-' + targetLang + '-';
    const databaseNames = new Set(
        getTranslationNames(runtime)
            .actors.map(({ originalName }) => originalName.trim())
            .filter(Boolean)
    );
    state.active = true;
    let stage = 'Scanning game text (dry run)';
    const yieldToUi = () => new Promise((resolve) => setTimeout(resolve, 0));

    try {
        update(stage);
        await yieldToUi();
        ensureCurrent();
        const hud = runtime.getProgressUiAdapter?.();
        let showHud = false;
        runtime.batchManager = createTranslationBatchManager(runtime, {
            progressUi: {
                showSpinner() {
                    if (showHud) hud?.showSpinner();
                },
                hideSpinner() {
                    if (showHud) hud?.hideSpinner();
                },
                hideProgressBox() {
                    if (showHud) hud?.hideProgressBox();
                },
                updateProgressBox(title, message, ...details) {
                    if (showHud) hud?.updateProgressBox(title, message, ...details);
                    update(stage + ' · ' + title + ' · ' + message);
                },
            },
        });

        const requests = runtime.getObjectTranslationTypeDefs().map(({ id }) => ({
            kind: id,
            ...(id === 'names' && { translationPhaseLabel: 'names' }),
            ...(id === 'mapEvents' && { mapIds: runtime.getValidMapInfos().map(({ id }) => id) }),
            ...(id === 'cacheEmptyStrings' && {
                repeatUntilSuccess: !!runtime.cacheEmptyStringsRepeatUntilSuccess,
            }),
        }));
        const runMassTranslation = async (dryRun) => {
            const result = await runtime.batchManager.runBatchedTranslation(
                dryRun ? requests.filter(({ kind }) => kind !== 'cacheEmptyStrings') : requests,
                { dryRun, showSummary: false, backgroundJob: true }
            );
            ensureCurrent();
            if (result.cancelReason) throw new Error('Translation stopped: ' + result.cancelReason);
            return result;
        };
        await runMassTranslation(true);

        update('Finding unknown escape tags');
        const cacheKeys = [...runtime.translationCache.keys()].filter((key) =>
            key.slice(key.indexOf(':') + 1).startsWith(languagePrefix)
        );
        const tagRows = await engine.scanForUnknownTagsAsync(cacheKeys);
        ensureCurrent();
        const configs = getQuickTagConfigs(
            tagRows,
            engine.tagManager.getRegisteredDetectionPatterns()
        );
        for (const config of configs) await runtime.addAiCustomTag(config);

        let nativeSpeakers = null;
        const nativeNames = new Set();
        const engineName = getRootWindow().Utils?.RPGMAKER_NAME;
        if (engineName === 'MZ') {
            update('Checking built-in MZ speaker names');
            nativeSpeakers = await loadNativeSpeakerEvidence(
                runtime.getValidMapInfos().map(({ id }) => id),
                undefined,
                { keys: cacheKeys, languagePrefix },
                nativeNames
            );
            ensureCurrent();
        }
        const evidence = nativeSpeakers || { total: 0, named: 0 };
        const canContinueWithNativeNames = hasNativeSpeakerCoverage(engineName, evidence, 33);
        const { dialogueKeys, skillNames } = getNameDetectionEvidence(cacheKeys, languagePrefix);
        const automaticPattern = getAutomaticPluginNamePattern(
            getRootWindow().$plugins,
            (pattern) => countNamesInCache(dialogueKeys, pattern, languagePrefix)
        );
        const skipNamePatterns =
            !automaticPattern && hasNativeSpeakerCoverage(engineName, evidence, 66);
        const namePatternSample =
            skipNamePatterns || automaticPattern
                ? null
                : createNamePatternSample(cacheKeys, languagePrefix);
        let generatedPattern = null;
        let selected = automaticPattern;
        let manualCandidates = [];
        let useAiSelection =
            !!automaticPattern || runtime.quickStartUseAiNamePatternSelection === true;
        const evaluatePattern = (pattern) => {
            const names = countNamesInCache(dialogueKeys, pattern, languagePrefix, {
                includeActorReferences: true,
            });
            let actorReferences = 0;
            for (const [name, count] of names) {
                if (!/^\\N\[\d+\]$/i.test(name)) continue;
                actorReferences += count;
                names.delete(name);
            }
            return { pattern, names, actorReferences };
        };
        if (skipNamePatterns) {
            // Disable a previously selected regex too: it must not collect names
            // or affect translation when built-in speakers are sufficient.
            if (runtime.namePatternForEnforcing) {
                runtime.namePatternForEnforcing = '';
                runtime.saveSettings();
                runtime.notifyCacheRuntime('quick-translation-native-speakers');
            }
        } else if (!automaticPattern) {
            update('Checking name patterns in the cache');
            await yieldToUi();
            const patterns = new Set([
                runtime.namePatternForEnforcing,
                ...PREDEFINED_NAME_PATTERNS.map(({ pattern }) => pattern),
            ]);
            const candidates = [];
            for (const pattern of patterns) {
                if (!pattern) continue;
                try {
                    candidates.push(evaluatePattern(pattern));
                } catch (error) {
                    if (!(error instanceof SyntaxError)) throw error;
                }
                await yieldToUi();
                ensureCurrent();
            }

            const rankedCandidates = [];
            const remaining = [...candidates];
            for (let candidate; (candidate = chooseNamePattern(remaining, skillNames)); ) {
                rankedCandidates.push(candidate);
                remaining.splice(
                    remaining.findIndex((item) => item.pattern === candidate.pattern),
                    1
                );
            }
            manualCandidates = rankedCandidates;
            const actorPattern = candidates.reduce(
                (best, candidate) =>
                    candidate.actorReferences > (best?.actorReferences ?? 0) ? candidate : best,
                null
            );
            if (actorPattern) {
                selected = actorPattern;
                useAiSelection = true;
            } else if (rankedCandidates.length) {
                update('Reviewing speaker-name pattern samples with AI');
                selected = await reviewNamePatternCandidates(engine, rankedCandidates);
                ensureCurrent();
                if (
                    useAiSelection &&
                    !selected &&
                    rankedCandidates.some(
                        (item) => item.pattern === runtime.namePatternForEnforcing
                    )
                ) {
                    runtime.namePatternForEnforcing = '';
                    runtime.saveSettings();
                    runtime.notifyCacheRuntime('quick-translation-rejected-name-pattern');
                }
            }
        }
        const warnings = [];
        if (!selected && !skipNamePatterns) {
            update('Asking AI to generate a speaker-name pattern');
            const generated = await generateNamePattern(
                engine,
                cacheKeys,
                languagePrefix,
                runtime,
                namePatternSample
            );
            ensureCurrent();
            if (generated !== null) {
                // Trust mode keeps the previous persistence behavior. Human mode
                // stages even an invalid proposal in My own without saving it.
                generatedPattern = generated;
                if (useAiSelection) {
                    runtime.namePatternForEnforcing = generated;
                    runtime.saveSettings();
                    runtime.notifyCacheRuntime('quick-translation-generated-name-pattern');
                }
                let candidate = null;
                try {
                    const evaluated = evaluatePattern(generated);
                    if (evaluated.actorReferences) {
                        selected = evaluated;
                        useAiSelection = true;
                    } else {
                        candidate = chooseNamePattern([evaluated], skillNames);
                    }
                } catch (error) {
                    if (!(error instanceof SyntaxError)) throw error;
                }
                if (candidate) {
                    update('Reviewing the AI-generated speaker-name pattern');
                    selected = await reviewNamePatternCandidates(engine, [candidate]);
                    ensureCurrent();
                }
                if (useAiSelection && !selected && !canContinueWithNativeNames)
                    warnings.push(
                        'The AI-generated regex did not pass speaker-name validation. It remains in the regex field for inspection.'
                    );
            }
        }
        if (useAiSelection && !selected && !canContinueWithNativeNames) {
            warnings.push(
                'No reliable name pattern found. Check the pattern this game uses in Names Manager and search for names manually.' +
                    (nativeSpeakers
                        ? ` Built-in MZ speaker names: ${nativeSpeakers.named}/${nativeSpeakers.total} message and portrait cache entries (${nativeSpeakers.total ? ((nativeSpeakers.named * 100) / nativeSpeakers.total).toFixed(1) : '0.0'}%); at least 33% is required to continue without a pattern.`
                        : '')
            );
        }
        const acceptPattern = (candidate) => {
            selected = candidate;
            state.selectedPattern = candidate?.pattern ?? null;
            state.nameSamples = candidate
                ? getNameFrequencySample(candidate.names, databaseNames)
                : [];
            state.nameSummary = getNameDetectionSummary(
                candidate?.names,
                databaseNames,
                nativeNames
            );
            runtime.namePatternForEnforcing = candidate?.pattern || '';
            runtime.saveSettings();
            runtime.notifyCacheRuntime('quick-translation-name-pattern');
            if (candidate)
                addNamesToCache(runtime, candidate.names.keys(), 'quick-translation-found-names');
        };
        if (useAiSelection && selected) acceptPattern(selected);
        state.nameSummary = getNameDetectionSummary(selected?.names, databaseNames, nativeNames);
        const finishTranslation = async () => {
            stage = 'Translating game text';
            update(
                stage +
                    ' · ' +
                    (selected
                        ? selected.names.size + ' names detected'
                        : nativeSpeakers
                          ? `${nativeSpeakers.named}/${nativeSpeakers.total} messages use built-in MZ speaker names`
                          : 'Continuing without a validated speaker-name pattern')
            );
            await yieldToUi();
            ensureCurrent();
            runtime.applyCachedTranslationsToData();
            showHud = true;
            const { successes, failures } = await runMassTranslation(false);
            update('Checking names in the translation cache');
            await yieldToUi();
            ensureCurrent();
            const repairPlan = selected
                ? previewNamePatternRepair(runtime, selected.pattern)
                : null;
            const repaired = repairPlan?.changes.length
                ? applyNamePatternRepair(runtime, repairPlan)
                : 0;
            state.suspicions = runtime
                .getTranslationSuspicionStore()
                .summarize(runtime.translationCache);
            update(
                'Quick translation finished. ' +
                    successes.length +
                    ' translated, ' +
                    failures.length +
                    ' failed.' +
                    (repaired ? ` Repaired names in ${repaired} cache entries.` : ''),
                failures.length > 0
            );
        };
        const preparedManager = runtime.batchManager;
        const resumePrepared = async (prepare = () => {}) => {
            if (state.active || blockTranslationForServerError(runtime)) return;
            let acquired = false;
            const previousManager = runtime.batchManager;
            try {
                ensureCurrent();
                if (!runtime.beginNonOtfTranslationProcess('quick translation')) {
                    update('Another translation is already in progress.', true);
                    return;
                }
                acquired = true;
                state.active = true;
                state.continueAnyway = null;
                state.patternSelection = null;
                runtime.batchManager = preparedManager;
                prepare();
                await finishTranslation();
            } catch (error) {
                state.continueAnyway = null;
                state.patternSelection = null;
                update(error.message || String(error), true);
            } finally {
                if (acquired) {
                    runtime.batchManager = previousManager;
                    runtime.endNonOtfTranslationProcess();
                    state.active = false;
                }
                notifyRootWindowEvent(QUICK_TRANSLATION_EVENT);
            }
        };
        if (!skipNamePatterns && !useAiSelection) {
            let picker;
            picker = createQuickNamePatternSelection({
                candidates: manualCandidates,
                initialPattern: generatedPattern ?? runtime.namePatternForEnforcing,
                recommendedPattern: generatedPattern === null ? selected?.pattern || null : null,
                preferOwn: generatedPattern !== null || !selected,
                namePatternSample,
                dialogueKeys,
                cacheKeys,
                languagePrefix,
                databaseNames,
                nativeNames,
                engine,
                runtime,
                ensureCurrent,
                isCurrent: () => state.patternSelection === picker,
                onPreview: (samples, summary) => {
                    state.nameSamples = samples;
                    state.nameSummary = summary;
                },
                onSelect: (candidate) =>
                    resumePrepared(() => {
                        if (!candidate) return acceptPattern(null);
                        const currentKeys = [...runtime.translationCache.keys()].filter((key) =>
                            key.slice(key.indexOf(':') + 1).startsWith(languagePrefix)
                        );
                        const currentDialogue = getNameDetectionEvidence(
                            currentKeys,
                            languagePrefix
                        ).dialogueKeys;
                        const names = countNamesInCache(
                            currentDialogue,
                            candidate.pattern,
                            languagePrefix
                        );
                        if (!names.size)
                            throw new Error(
                                'No names found in the current cache. Test another pattern.'
                            );
                        acceptPattern({ pattern: candidate.pattern, names });
                    }),
                onCancel: () => {
                    state.patternSelection = null;
                    state.nameSamples = [];
                    state.nameSummary = null;
                    update('Speaker-name selection cancelled.');
                },
                notify: () => notifyRootWindowEvent(QUICK_TRANSLATION_EVENT),
            });
            state.patternSelection = picker;
            picker.test();
            update(
                'Choose a speaker-name pattern to continue Quick Start. Previews do not change the names cache.'
            );
            translationTaskbarFor(runtime).flash();
            return;
        }
        if (warnings.length) {
            state.continueAnyway = async function resumePreparedTranslation() {
                if (state.continueAnyway !== resumePreparedTranslation) return;
                await resumePrepared(() => acceptPattern(null));
            };
            update(warnings.join('\n'), true);
            return;
        }
        await finishTranslation();
    } catch (error) {
        update(error.message || String(error), true);
    } finally {
        if (!state.patternSelection && !state.selectedPattern) {
            state.nameSamples = [];
            state.nameSummary = null;
        }
        runtime.batchManager = originalManager;
        runtime.endNonOtfTranslationProcess();
        state.active = false;
        notifyRootWindowEvent(QUICK_TRANSLATION_EVENT);
    }
}
