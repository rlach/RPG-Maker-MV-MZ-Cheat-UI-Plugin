import { ensureImageTranslationRuntime } from '../../js/ImageTranslationRuntime.js';
import { BasePhase } from './BasePhase.js';

export class Images extends BasePhase {
    getKind() {
        return 'images';
    }

    getCacheType() {
        return 'images';
    }

    getTranslationPhaseLabel() {
        return 'translating images';
    }

    getItems(runtime, includeTranslated = false) {
        if (!runtime?.targetLang || !runtime.getSplitCacheDirectoryPath?.()) return [];
        const worker = ensureImageTranslationRuntime();
        return worker.collectImageTranslationItems(worker.store(runtime), includeTranslated);
    }

    collectUntranslated({ runtime }) {
        return this.getItems(runtime);
    }

    countAmountSync({ runtime }) {
        const total = this.getItems(runtime, true).length;
        const left = this.getItems(runtime).length;
        return { total, left, totalStrings: total, leftStrings: left };
    }

    filterResults(runtime, successes, failures) {
        const activeKeys = new Set(this.getItems(runtime, true).map(({ cacheKey }) => cacheKey));
        return {
            successes: successes.filter(({ cacheKey }) => activeKeys.has(cacheKey)),
            failures: failures.filter(({ cacheKey }) => activeKeys.has(cacheKey)),
        };
    }

    async createEntries({ request }) {
        return [
            {
                strategy: this,
                shouldRepeat: (_result, { runtime, executionOptions }) =>
                    request.repeatUntilSuccess &&
                    !executionOptions.dryRun &&
                    !executionOptions.requestOptions?.signal?.aborted &&
                    this.collectUntranslated({ runtime }).length > 0,
            },
        ];
    }
}
