import { createSharedUiState, bindSharedUiState } from '../js/SharedUiState.js';
import { TagSyntax } from '../translate-engines/ai-engine/TagSyntax.js';
import { parseCacheKeyForLangPair } from '../js/TranslateCacheRuntime.js';
import { ensureTranslationRuntime } from '../js/translation-runtime/TranslationRuntime.js';
import { DEFAULT_BOXING_PROMPT, TAG_CONFIGS } from '../translate-engines/ai-engine/constants.js';
import { createTranslationBatchManager } from '../translate-engines/batch-manager/TranslationBatchManagerFactory.js';

const DESCRIPTION_TYPES = [
    'item_description',
    'armor_description',
    'weapon_description',
    'skill_description',
    'actor_profile',
];

// Maps base entity type → short LLM key prefix
const BASE_TYPE_TO_PREFIX = {
    item: 'i',
    armor: 'a',
    weapon: 'w',
    skill: 's',
    class: 'c',
    enemy: 'e',
    actor: 'r',
    map: 'mp',
    state: 'st',
};

function getTypePrefix(cacheType) {
    if (cacheType.endsWith('_description')) {
        const base = cacheType.slice(0, -'_description'.length);
        return BASE_TYPE_TO_PREFIX[base] || base[0] || '?';
    }
    return BASE_TYPE_TO_PREFIX[cacheType] || cacheType[0] || '?';
}

function createEmptyTypeStat(type) {
    return { type, translatedCount: 0, untranslatedCount: 0 };
}

function shouldIncludeType(type, showAllTypes) {
    return showAllTypes || DESCRIPTION_TYPES.includes(type);
}

function ensureTypeStat(statsMap, type) {
    if (!statsMap[type]) {
        statsMap[type] = createEmptyTypeStat(type);
    }

    return statsMap[type];
}

function tallyCacheEntry(statsMap, parsed, value) {
    const typeStat = ensureTypeStat(statsMap, parsed.type);
    const currentValue = typeof value === 'string' ? value : '';

    if (currentValue === '') {
        const original = typeof parsed.original === 'string' ? parsed.original.trim() : '';
        if (original) {
            typeStat.untranslatedCount++;
        }
        return;
    }

    typeStat.translatedCount++;
}

const makeObservable = createSharedUiState;

function buildTagInfo() {
    // Find tags with reservedWidth > 0 (excluding simpleN/sn which is handled separately)
    const withWidth = TAG_CONFIGS.filter(
        (t) => typeof t.reservedWidth === 'number' && t.reservedWidth > 0
    );

    let base =
        'You must not edit ⟪TAG:...⟫ tags. Tags with a <value> part (e.g. ⟪TAG:na<Name>⟫) count as the length of their <value> in characters. All other ⟪TAG:...⟫ tags count as 0 characters';

    if (withWidth.length > 0) {
        const exceptions = withWidth
            .map((t) => `⟪TAG:${t.tagSymbol}⟫ (${t.reservedWidth} chars)`)
            .join(', ');
        base += `, with exception of: ${exceptions}`;
    }

    return base + '.';
}

function buildBoxingSystemMessage(
    basePrompt,
    cacheTypes,
    widthInChars,
    maxRows,
    tagFormat = 'tags'
) {
    const presentTypes = cacheTypes.filter((t) => t.endsWith('_description'));

    // Build type prefix hints for types present in the request
    const typeHints = presentTypes
        .map((t) => {
            const base = t.slice(0, -'_description'.length);
            const prefix = getTypePrefix(t);
            return `Keys starting with '${prefix}' are ${base} descriptions`;
        })
        .join(', ');

    const tagInfo = buildTagInfo();

    const dynamicSuffix =
        `\n\nBox size for descriptions is ${widthInChars}x${maxRows}.` +
        (typeHints ? `\n${typeHints}.` : '') +
        `\n\n${tagInfo}`;

    const promptBase = typeof basePrompt === 'string' ? basePrompt : DEFAULT_BOXING_PROMPT;
    return new TagSyntax(tagFormat).formatPrompt(promptBase + dynamicSuffix);
}

function removeShortNewlines(text, maxCount) {
    if (typeof text !== 'string' || text === '') {
        return '';
    }

    if (!Number.isFinite(maxCount) || maxCount <= 0) {
        return text;
    }

    const pattern = String.raw`(?<!\n)\n{1,` + maxCount + String.raw`}(?!\n)`;
    const regex = new RegExp(pattern, 'g');
    return text.replace(regex, ' ');
}

function normalizePositiveInteger(value, fallback, min = 1) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < min) {
        return fallback;
    }
    return Math.floor(parsed);
}

function normalizeNonNegativeInteger(value, fallback) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) {
        return fallback;
    }
    return Math.floor(parsed);
}

function readInitialBoxingSettings(runtime) {
    return {
        descriptionMaxLineWidth: normalizePositiveInteger(runtime.descriptionMaxLineWidth, 59, 20),
        descriptionMaxRows: normalizePositiveInteger(runtime.descriptionMaxRows, 2, 1),
        removeNewlinesBeforeWrappingMaxCount: normalizeNonNegativeInteger(
            runtime.removeNewlinesBeforeWrappingMaxCount,
            0
        ),
    };
}

const BOX_SIZE_LIMITS = {
    descriptionMaxLineWidth: [20, 200],
    descriptionMaxRows: [1, 20],
    removeNewlinesBeforeWrappingMaxCount: [0, 20],
};

class BoxingService {
    constructor() {
        this.state = makeObservable({
            dialogVisible: false,
            typeStats: [], // [{ type, translatedCount, untranslatedCount }]
            selection: {}, // type -> boolean
            showAllTypes: false,
            llmPrompt: DEFAULT_BOXING_PROMPT,
            onlyReformatWithoutLlm: false,
            isRunning: false,
            hasInitializedFromSettings: false,
            descriptionMaxLineWidth: 59,
            descriptionMaxRows: 2,
            removeNewlinesBeforeWrappingMaxCount: 0,
            committedBoxSize: {
                descriptionMaxLineWidth: 59,
                descriptionMaxRows: 2,
                removeNewlinesBeforeWrappingMaxCount: 0,
            },
        });
    }

    _buildTypeStats(runtime, showAllTypes = false) {
        const statsMap = {};
        const seenSources = new Set();

        if (!showAllTypes) {
            for (const type of DESCRIPTION_TYPES) {
                statsMap[type] = createEmptyTypeStat(type);
            }
        }

        for (const [cacheKey, value] of runtime.translationCache.entries()) {
            const parsed = parseCacheKeyForLangPair(
                cacheKey,
                runtime.sourceLang,
                runtime.targetLang
            );
            if (!parsed || !shouldIncludeType(parsed.type, showAllTypes)) {
                continue;
            }

            const identity = JSON.stringify([parsed.type, parsed.original]);
            if (seenSources.has(identity)) continue;
            seenSources.add(identity);
            tallyCacheEntry(statsMap, parsed, value);
        }

        return Object.values(statsMap).filter(
            (s) => s.translatedCount > 0 || s.untranslatedCount > 0
        );
    }

    refreshTypeStats(runtime) {
        const typeStats = this._buildTypeStats(runtime, this.state.showAllTypes);
        const selection = { ...this.state.selection };

        for (const stat of typeStats) {
            if (!(stat.type in selection)) {
                selection[stat.type] =
                    stat.translatedCount > 0 && DESCRIPTION_TYPES.includes(stat.type);
            }
        }

        this.state.typeStats = typeStats;
        this.state.selection = selection;
    }

    setShowAllTypes(showAllTypes) {
        const nextValue = !!showAllTypes;
        if (this.state.showAllTypes === nextValue) {
            return;
        }

        this.state.showAllTypes = nextValue;

        let runtime;
        try {
            runtime = ensureTranslationRuntime();
        } catch {
            return;
        }

        this.refreshTypeStats(runtime);
    }

    setTypeSelected(type, selected) {
        // Publish a new object so each window's Vue computed value changes too.
        this.state.selection = { ...this.state.selection, [type]: !!selected };
    }

    openModal() {
        let runtime;
        try {
            runtime = ensureTranslationRuntime();
        } catch {
            console.error('[BoxingService] Translation runtime not initialized');
            return;
        }

        if (runtime.isNonOtfTranslationProcessActive()) {
            const label = runtime.getActiveNonOtfTranslationProcessLabel();
            runtime.notify('warn', `Another translation is already in progress (${label}).`);
            return;
        }

        if (!runtime.translationCache || !runtime.sourceLang || !runtime.targetLang) {
            runtime.notify('warn', 'Translation runtime is not ready.');
            return;
        }

        if (!this.state.hasInitializedFromSettings) {
            const initialSettings = readInitialBoxingSettings(runtime);
            this.state.committedBoxSize = { ...initialSettings };
            this.state.descriptionMaxLineWidth = initialSettings.descriptionMaxLineWidth;
            this.state.descriptionMaxRows = initialSettings.descriptionMaxRows;
            this.state.removeNewlinesBeforeWrappingMaxCount =
                initialSettings.removeNewlinesBeforeWrappingMaxCount;
            this.state.hasInitializedFromSettings = true;
        }

        this.refreshTypeStats(runtime);
        this.state.dialogVisible = true;
    }

    closeModal() {
        this.state.dialogVisible = false;
    }

    runLocalReformat(runtime, selectedTypes, boxingSettings) {
        const typeSet = new Set(selectedTypes);
        const widthInChars = boxingSettings.descriptionMaxLineWidth;
        const removeShortCount = boxingSettings.removeNewlinesBeforeWrappingMaxCount;
        let updatedCount = 0;

        for (const [cacheKey, value] of runtime.translationCache.entries()) {
            const parsed = parseCacheKeyForLangPair(
                cacheKey,
                runtime.sourceLang,
                runtime.targetLang
            );
            if (!parsed || !typeSet.has(parsed.type)) {
                continue;
            }

            const currentValue = typeof value === 'string' ? value : '';
            if (currentValue === '') {
                continue;
            }

            const newlineNormalized = removeShortNewlines(currentValue, removeShortCount);
            const wrapped = runtime.wrapText(
                runtime.cleanTranslatedText(newlineNormalized),
                widthInChars,
                { flattenExistingNewlines: true }
            );

            if (wrapped === currentValue) {
                continue;
            }

            runtime.setCacheValue(cacheKey, wrapped, {
                persist: false,
                notify: false,
            });
            updatedCount += 1;
        }

        if (updatedCount > 0) {
            runtime.applyCachedTranslationsToData();
            runtime.persistCache();
            runtime.notifyCacheRuntime('cache-set');
        }

        runtime.notify('info', `Reformatted ${updatedCount} cached descriptions without LLM.`);
    }

    async runLlmBoxing(runtime, selectedTypes, boxingSettings) {
        const boxingSystemMessage = buildBoxingSystemMessage(
            this.state.llmPrompt,
            selectedTypes,
            boxingSettings.descriptionMaxLineWidth,
            boxingSettings.descriptionMaxRows,
            runtime.engine.aiTagFormat
        );

        if (!runtime.beginNonOtfTranslationProcess('descriptions cleanup')) {
            return;
        }

        this.state.isRunning = true;
        this.state.dialogVisible = false;

        const previousSettings = {
            descriptionMaxLineWidth: runtime.descriptionMaxLineWidth,
            descriptionMaxRows: runtime.descriptionMaxRows,
            removeNewlinesBeforeWrappingMaxCount: runtime.removeNewlinesBeforeWrappingMaxCount,
        };

        runtime.descriptionMaxLineWidth = boxingSettings.descriptionMaxLineWidth;
        runtime.descriptionMaxRows = boxingSettings.descriptionMaxRows;
        runtime.removeNewlinesBeforeWrappingMaxCount =
            boxingSettings.removeNewlinesBeforeWrappingMaxCount;

        try {
            if (!runtime.batchManager) {
                runtime.batchManager = createTranslationBatchManager(runtime);
            }

            const maxItems =
                Number(runtime.batchItemsLimit) > 0 ? Number(runtime.batchItemsLimit) : 300;
            const maxChars = Number(runtime.charLimit) > 0 ? Number(runtime.charLimit) : 1500;

            await runtime.batchManager.runBatchedTranslation([
                {
                    kind: 'descriptionsCleanup',
                    cacheTypes: selectedTypes,
                    boxingSystemMessage,
                    backgroundJob: false,
                    itemLimit: maxItems,
                    charLimit: maxChars,
                    showSummary: true,
                },
            ]);
        } catch (error) {
            console.error('[BoxingService] Boxing failed', error);
            const message = error instanceof Error ? error.message : String(error);
            runtime.notify('error', 'Boxing failed: ' + message);
        } finally {
            runtime.descriptionMaxLineWidth = previousSettings.descriptionMaxLineWidth;
            runtime.descriptionMaxRows = previousSettings.descriptionMaxRows;
            runtime.removeNewlinesBeforeWrappingMaxCount =
                previousSettings.removeNewlinesBeforeWrappingMaxCount;
            this.state.isRunning = false;
            runtime.endNonOtfTranslationProcess();
        }
    }

    runLocalBoxing(runtime, selectedTypes, boxingSettings) {
        this.state.isRunning = true;
        this.state.dialogVisible = false;

        try {
            this.runLocalReformat(runtime, selectedTypes, boxingSettings);
        } catch (error) {
            console.error('[BoxingService] Local reformat failed', error);
            const message = error instanceof Error ? error.message : String(error);
            runtime.notify('error', 'Local reformat failed: ' + message);
        } finally {
            this.state.isRunning = false;
        }
    }

    commitBoxSize() {
        const values = {};
        for (const [field, [min, max]] of Object.entries(BOX_SIZE_LIMITS)) {
            const input = this.state[field];
            const number = input === null || String(input).trim() === '' ? NaN : Number(input);
            values[field] = Number.isFinite(number)
                ? Math.min(max, Math.max(min, Math.floor(number)))
                : this.state.committedBoxSize[field];
            this.state[field] = values[field];
        }
        this.state.committedBoxSize = { ...values };
        return values;
    }

    async startBoxing() {
        let runtime;
        try {
            runtime = ensureTranslationRuntime();
        } catch {
            console.error('[BoxingService] Translation runtime not initialized');
            return;
        }

        if (runtime.isNonOtfTranslationProcessActive()) {
            const label = runtime.getActiveNonOtfTranslationProcessLabel();
            runtime.notify('warn', `Another translation is already in progress (${label}).`);
            return;
        }

        const selectedTypes = this.state.typeStats
            .filter((stat) => this.state.selection[stat.type])
            .map((stat) => stat.type);

        if (!selectedTypes.length) {
            runtime.notify('warn', 'No description types selected.');
            return;
        }

        const boxingSettings = this.commitBoxSize();

        this.state.descriptionMaxLineWidth = boxingSettings.descriptionMaxLineWidth;
        this.state.descriptionMaxRows = boxingSettings.descriptionMaxRows;
        this.state.removeNewlinesBeforeWrappingMaxCount =
            boxingSettings.removeNewlinesBeforeWrappingMaxCount;

        if (this.state.onlyReformatWithoutLlm) {
            this.runLocalBoxing(runtime, selectedTypes, boxingSettings);
            return;
        }

        await this.runLlmBoxing(runtime, selectedTypes, boxingSettings);
    }
}

export const BOXING_SERVICE = new BoxingService();

const component = {
    name: 'BoxingModal',

    template: `
<div>
  <v-dialog
    v-model="dialogVisible"
    max-width="640"
    @keydown.stop
    @mousedown.stop
    @mouseup.stop
    @click.stop
    @wheel.stop
  >
    <v-card>
      <v-card-title class="text-subtitle-1 font-weight-bold">Boxing</v-card-title>
      <v-card-text class="text-caption pb-1">
        Ask the LLM to reformat existing description translations to fit within a given box size.
        Only works for already-translated cache entries. Untranslated entries won't be processed.
      </v-card-text>

      <v-card-text class="pt-1 pb-0">
        <div class="text-subtitle-2 mb-2">Entries to adjust:</div>
        <template v-if="typeStats.length === 0">
          <div class="text-caption text-grey">No translated description entries found for current language pair.</div>
        </template>
        <template v-else>
                    <div class="d-flex align-center mb-2">
                        <v-checkbox
                            v-model="showAllTypes"
                            label="Show all types"
                            hide-details density="compact"
                            class="ma-0 pa-0"
                        ></v-checkbox>
                    </div>
          <div
            v-for="stat in typeStats"
            :key="stat.type"
            class="d-flex align-center justify-space-between py-1"
          >
            <v-checkbox
              :model-value="!!selection[stat.type]"
              @update:model-value="setTypeSelected(stat.type, $event)"
              :label="stat.type"
              :disabled="stat.translatedCount === 0"
              hide-details density="compact"
              class="ma-0 pa-0"
            ></v-checkbox>
            <span class="text-caption text-grey-lighten-1 ml-2">
              <template v-if="stat.untranslatedCount > 0">
                ({{ stat.translatedCount }}) ({{ stat.untranslatedCount }} still untranslated, won't be processed)
              </template>
              <template v-else>
                ({{ stat.translatedCount }})
              </template>
            </span>
          </div>
        </template>
      </v-card-text>

      <v-card-text class="pt-2">
        <div class="text-subtitle-2 mb-2">LLM Prompt:</div>
                <v-checkbox
                    v-model="onlyReformatWithoutLlm"
                    label="Only reformat, without LLM"
                    hide-details density="compact"
                    class="ma-0 mb-2 pa-0"
                ></v-checkbox>
        <v-textarea
          v-model="llmPrompt"
                    :disabled="onlyReformatWithoutLlm" variant="outlined" density="compact"
          rows="8"
          hide-details
          bg-color="grey-darken-3"
          @keydown.stop
        ></v-textarea>
      </v-card-text>

      <v-card-text class="pt-0">
        <div class="text-subtitle-2 mb-2">Box size:</div>
        <div class="d-flex align-center" style="gap: 8px;">
          <v-text-field
            v-model.number="descriptionMaxLineWidth"
            @blur="commitBoxSize"
            label="Width (chars)" variant="outlined" density="compact"
            type="number"
            min="20"
            max="200"
            hide-details
            bg-color="grey-darken-3"
            @keydown.stop
            @focus="$event.target.select()"
            style="flex: 1 1 auto;">
          </v-text-field>
          <v-text-field
            v-model.number="descriptionMaxRows"
            @blur="commitBoxSize"
            label="Max rows" variant="outlined" density="compact"
            type="number"
            min="1"
            max="20"
            hide-details
            bg-color="grey-darken-3"
            @keydown.stop
            @focus="$event.target.select()"
            style="flex: 0 0 120px; max-width: 120px;">
          </v-text-field>
        </div>
                <div class="d-flex align-center mt-2" style="gap: 8px;">
                    <v-text-field
                        v-model.number="removeNewlinesBeforeWrappingMaxCount"
                        @blur="commitBoxSize"
                        label="Remove existing newlines before wrapping if there are" variant="outlined" density="compact"
                        type="number"
                        min="0"
                        max="20"
                        hide-details
                        bg-color="grey-darken-3"
                        @keydown.stop
                        @focus="$event.target.select()"
                        style="flex: 0 0 auto; width: 80px;">
                    </v-text-field>
                    <span class="text-caption text-grey-lighten-1" style="white-space: nowrap;">or less in a row</span>
                </div>
      </v-card-text>

      <v-card-actions>
        <v-spacer></v-spacer>
        <v-btn variant="text" color="grey" @click="closeModal">Cancel</v-btn>
        <v-btn variant="text"
          color="primary"
          :disabled="!hasSelection"
          @click="startBoxing">
          Start
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</div>
`,

    computed: {
        dialogVisible: {
            get() {
                return BOXING_SERVICE.state.dialogVisible;
            },
            set(v) {
                if (!v) BOXING_SERVICE.closeModal();
            },
        },
        typeStats() {
            return BOXING_SERVICE.state.typeStats;
        },
        selection() {
            return BOXING_SERVICE.state.selection;
        },
        showAllTypes: {
            get() {
                return BOXING_SERVICE.state.showAllTypes;
            },
            set(v) {
                BOXING_SERVICE.setShowAllTypes(v);
            },
        },
        llmPrompt: {
            get() {
                return BOXING_SERVICE.state.llmPrompt;
            },
            set(v) {
                BOXING_SERVICE.state.llmPrompt = v;
            },
        },
        onlyReformatWithoutLlm: {
            get() {
                return BOXING_SERVICE.state.onlyReformatWithoutLlm;
            },
            set(v) {
                BOXING_SERVICE.state.onlyReformatWithoutLlm = !!v;
            },
        },
        descriptionMaxLineWidth: {
            get() {
                return BOXING_SERVICE.state.descriptionMaxLineWidth;
            },
            set(v) {
                BOXING_SERVICE.state.descriptionMaxLineWidth = v;
            },
        },
        descriptionMaxRows: {
            get() {
                return BOXING_SERVICE.state.descriptionMaxRows;
            },
            set(v) {
                BOXING_SERVICE.state.descriptionMaxRows = v;
            },
        },
        removeNewlinesBeforeWrappingMaxCount: {
            get() {
                return BOXING_SERVICE.state.removeNewlinesBeforeWrappingMaxCount;
            },
            set(v) {
                BOXING_SERVICE.state.removeNewlinesBeforeWrappingMaxCount = v;
            },
        },
        hasSelection() {
            return BOXING_SERVICE.state.typeStats.some(
                (stat) => BOXING_SERVICE.state.selection[stat.type]
            );
        },
    },

    methods: {
        commitBoxSize() {
            // Keep transient edits (empty input, the first digit of 40) intact.
            // Validate when editing ends; startBoxing also validates before use.
            BOXING_SERVICE.commitBoxSize();
        },
        setTypeSelected(type, selected) {
            BOXING_SERVICE.setTypeSelected(type, selected);
        },
        closeModal() {
            BOXING_SERVICE.closeModal();
        },
        startBoxing() {
            BOXING_SERVICE.startBoxing();
        },
    },
};

export default bindSharedUiState(component, BOXING_SERVICE);
