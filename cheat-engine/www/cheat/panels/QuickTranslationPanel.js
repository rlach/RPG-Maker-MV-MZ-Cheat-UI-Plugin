import { copyTextToClipboard } from '../js/ClipboardText.js';
import { serializeNamePatternMessages } from '../js/translation-runtime/NamePatternSamples.js';
import NamePatternPicker from '../components/NamePatternPicker.js';
import {
    getTextLayoutCapacities,
    getManualTextLayoutCapacities,
    TEXT_LAYOUT_CHANGED_EVENT,
} from '../js/translation-runtime/TextLayoutProviders.js';
import { ensureTranslationRuntime } from '../js/translation-runtime/TranslationRuntime.js';
import { onTranslateCacheRuntimeChanged } from '../js/TranslateCacheRuntime.js';
import { getRootWindow, subscribeRootWindowEvent } from '../js/RootWindowState.js';
import { GLOBAL_SHORTCUT } from '../js/GlobalShortcut.js';
import TranslationConnection from '../components/TranslationConnection.js';
import {
    getQuickTranslationState,
    QUICK_TRANSLATION_EVENT,
    quickTranslate,
} from '../js/translation-runtime/QuickTranslation.js';

const TEXT_LAYOUT_FIELDS = [
    ['message', 'Dialogue'],
    ['message_portrait', 'Dialogue with portrait'],
    ['description', 'Descriptions'],
];

export default {
    name: 'QuickTranslationPanel',
    components: { TranslationConnection, NamePatternPicker },
    emits: ['open-suspicious-translations'],

    template: `
        <v-card flat>
            <v-card-title>Quick Start</v-card-title>
            <v-card-text>
                <translation-connection />
                <v-select
                    :model-value="sourceLang"
                    :items="languageOptions"
                    :disabled="status.active || !!status.patternSelection"
                    item-title="text"
                    label="Source Language"
                    variant="outlined"
                    density="compact"
                    @update:model-value="updateLanguage('sourceLang', $event)"
                />
                <v-select
                    :model-value="targetLang"
                    :items="languageOptions"
                    :disabled="status.active || !!status.patternSelection"
                    item-title="text"
                    label="Target Language"
                    variant="outlined"
                    density="compact"
                    @update:model-value="updateLanguage('targetLang', $event)"
                />
                <v-table density="compact" class="mb-3">
                    <caption class="text-left">
                        Detected digits per line
                        <span v-if="manualTextWidths"> · Manual widths in use
                            <v-btn variant="text" size="x-small" @click="showDetectedValues = !showDetectedValues">
                                {{ showDetectedValues ? 'Hide detected values' : 'Show detected values' }}
                            </v-btn>
                        </span>
                    </caption>
                    <thead>
                        <tr>
                            <th scope="col">Text</th>
                            <th scope="col" class="text-end">−1</th>
                            <th scope="col" class="text-end font-weight-bold">Base</th>
                            <th scope="col" class="text-end">+1</th>
                            <th scope="col" class="text-end">+2</th>
                            <th scope="col" class="text-end">Rows</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="row in textLayouts" :key="row.label">
                            <th scope="row" class="font-weight-regular">{{ row.label }}</th>
                            <td v-for="size in ['minus1', 'base', 'plus1', 'plus2']" :key="size"
                                class="text-end" :class="{ 'font-weight-bold': size === 'base' }">
                                {{ row[size] ?? '—' }}
                                <small v-if="manualTextWidths && showDetectedValues" class="text-medium-emphasis font-weight-regular">({{ row.detected[size] ?? '—' }})</small>
                            </td>
                            <td class="text-end">{{ row.maxRows ?? '—' }}</td>
                        </tr>
                    </tbody>
                </v-table>
                <v-btn color="primary" :loading="status.active" :disabled="!!status.patternSelection" @click="start">
                    Quick translate
                </v-btn>
                <div v-if="status.message" class="mt-3" :class="{ 'text-error': status.error }"
                    role="status" aria-live="polite" style="white-space: pre-line">
                    {{ status.message }}
                    <div v-if="status.showWidthPreview">
                        Replace current message with width preview ({{ widthPreviewShortcut }})
                    </div>
                </div>
                <v-btn v-if="status.continueAnyway" class="mt-2" color="warning"
                    :disabled="status.active || !!status.patternSelection" @click="status.continueAnyway()">
                    Continue without pattern
                </v-btn>
                <div v-if="status.patternSelection" class="mt-3">
                    <div class="d-flex align-center ga-2">
                        <v-btn size="small" variant="text" aria-label="Previous pattern"
                            :disabled="status.patternSelection.busy" @click="status.patternSelection.move(-1)">‹</v-btn>
                        <strong>{{ status.patternSelection.isOwn ? 'My own' : 'Pattern ' + (status.patternSelection.index + 1) + ' / ' + status.patternSelection.candidateCount }}</strong>
                        <v-btn size="small" variant="text" aria-label="Next pattern"
                            :disabled="status.patternSelection.busy" @click="status.patternSelection.move(1)">›</v-btn>
                    </div>
                    <div v-if="!status.patternSelection.isOwn && status.patternSelection.recommendedPattern && status.patternSelection.pattern === status.patternSelection.recommendedPattern" class="text-caption text-primary">Best existing option according to AI</div>
                    <template v-if="status.patternSelection.isOwn">
                        <div class="d-flex align-center ga-2">
                            <v-text-field :model-value="status.patternSelection.pattern"
                                label="Name pattern (capture group 1)" variant="outlined" density="compact"
                                hide-details :disabled="status.patternSelection.busy" @keydown.stop
                                @update:model-value="status.patternSelection.edit($event)" />
                            <v-btn size="small" :disabled="status.patternSelection.busy" @click="patternPickerOpen = true">Select starting pattern</v-btn>
                        </div>
                        <div class="d-flex flex-wrap ga-2 mt-2">
                            <v-btn size="small" :disabled="status.patternSelection.busy" @click="status.patternSelection.test()">Test</v-btn>
                            <v-btn size="small" :loading="status.patternSelection.busy" :disabled="status.active"
                                @click="status.patternSelection.suggest()">Let AI create pattern</v-btn>
                        </div>
                    </template>
                    <pre v-else class="text-caption" style="white-space: pre-wrap; overflow-wrap: anywhere">{{ status.patternSelection.pattern }}</pre>
                    <div v-if="status.patternSelection.error" class="text-error" role="alert">{{ status.patternSelection.error }}</div>
                    <div class="d-flex flex-wrap ga-2 mt-2">
                        <v-btn color="primary" size="small" :disabled="status.patternSelection.busy || !status.patternSelection.canSelect"
                            @click="status.patternSelection.select()">Select this pattern</v-btn>
                        <v-btn variant="text" size="small" :disabled="status.patternSelection.busy"
                            @click="status.patternSelection.skip()">Continue without pattern</v-btn>
                        <v-btn variant="text" size="small" @click="examplesOpen = true">Show message examples</v-btn>
                        <v-btn variant="text" size="small" @click="status.patternSelection.cancel()">Cancel</v-btn>
                    </div>
                </div>
                <name-pattern-picker v-model="patternPickerOpen" @select="useStartingPattern" />
                <v-dialog v-model="examplesOpen" max-width="900">
                    <v-card style="max-height: 85vh; display: flex; flex-direction: column; overflow: hidden;">
                        <v-card-title style="flex-shrink: 0;">Speaker-name message examples</v-card-title>
                        <v-card-text style="min-height: 0; overflow-y: auto;">
                            <p>Up to 10 distinct examples, prioritizing recurring five-character fragments at message edges. Random pool: {{ status.patternSelection?.examplePoolSize ?? 0 }} messages (maximum 1000).</p>
                            <p>The AI request prioritizes these examples, then includes more whole messages within your batch item and character limits.</p>
                            <div v-for="(message, index) in status.patternSelection?.examples || []" :key="index" class="mb-3">
                                <strong>m{{ index }}</strong>
                                <pre class="text-body-2" style="white-space: pre-wrap; overflow-wrap: anywhere">{{ message }}</pre>
                            </div>
                            <div v-if="!status.patternSelection?.examples?.length">No source messages available.</div>
                        </v-card-text>
                        <v-card-actions style="flex-shrink: 0; flex-wrap: wrap;">
                            <v-btn :disabled="!status.patternSelection || status.patternSelection.busy" @click="status.patternSelection.rerandomize()">Randomize examples</v-btn>
                            <v-btn :disabled="!status.patternSelection?.examples?.length" @click="copyExamples">Copy to clipboard</v-btn>
                            <v-spacer />
                            <v-btn @click="examplesOpen = false">Close</v-btn>
                        </v-card-actions>
                    </v-card>
                </v-dialog>
                <div v-if="(status.active || status.patternSelection || status.selectedPattern) && status.nameSummary" class="mt-3">
                    <div v-if="status.selectedPattern" style="overflow-wrap: anywhere">Selected pattern: <code>{{ status.selectedPattern }}</code></div>
                    <div>Names found by selected pattern: {{ status.nameSummary.patternCount ?? '—' }}</div>
                    <div>Database names: {{ status.nameSummary.databaseCount }}</div>
                    <div>Built-in MZ names: {{ status.nameSummary.nativeCount }}</div>
                    <div>Database name coverage by pattern: {{ status.nameSummary.databaseCoverage == null ? '—' : status.nameSummary.databaseCoverage.toFixed(1) + '%' }}</div>
                </div>
                <v-table v-if="(status.active || status.patternSelection || status.selectedPattern) && status.nameSummary?.patternCount != null" density="compact" class="mt-3">
                    <caption class="text-left">Detected speaker-name samples</caption>
                    <thead><tr><th scope="col">Frequency</th><th scope="col">Name</th><th scope="col">Occurrences</th></tr></thead>
                    <tbody>
                        <tr v-if="!status.nameSamples?.length"><td colspan="3">No names outside the database to preview.</td></tr>
                        <tr v-for="row in status.nameSamples" :key="row.name">
                            <td>{{ row.group }}</td><td>{{ row.name }}</td><td>{{ row.count }}</td>
                        </tr>
                    </tbody>
                </v-table>
                <v-alert v-if="status.suspicions?.total" type="warning" variant="tonal" class="mt-3"
                    :title="status.suspicions.total + ' suspicious translations'">
                    <v-table density="compact" class="my-2">
                        <thead><tr><th scope="col">Issue</th><th scope="col">Occurrences</th></tr></thead>
                        <tbody>
                            <tr v-for="issue in status.suspicions.issues" :key="issue.id">
                                <td>{{ issue.label }}</td><td>{{ issue.count }}</td>
                            </tr>
                        </tbody>
                    </v-table>
                    Open Cache Manager and set Suspicious to Only to review the flagged translations.
                    <div class="mt-2">
                        <v-btn size="small" variant="outlined" @click="$emit('open-suspicious-translations')">
                            Open Cache Manager
                        </v-btn>
                    </div>
                </v-alert>
                <div v-else-if="status.suspicions" class="mt-3">0 suspicious translations</div>
            </v-card-text>
        </v-card>
    `,

    data() {
        return {
            status: {},
            patternPickerOpen: false,
            examplesOpen: false,
            sourceLang: '',
            targetLang: '',
            languageOptions: [],
            widthPreviewShortcut: '',
            textLayouts: [],
            manualTextWidths: false,
            showDetectedValues: false,
        };
    },

    created() {
        this._runtime = ensureTranslationRuntime();
        this._unsubscribeQuickTranslation = subscribeRootWindowEvent(
            QUICK_TRANSLATION_EVENT,
            this.refresh
        );
        this._unsubscribeLanguages = onTranslateCacheRuntimeChanged(({ reason }) => {
            if (reason === 'settings-language' || reason === 'settings-text-wrapping')
                this.refresh();
        });
        this._unsubscribeTextLayouts = subscribeRootWindowEvent(
            TEXT_LAYOUT_CHANGED_EVENT,
            this.refresh
        );
        this.refresh();
    },

    activated() {
        this.refresh();
    },

    beforeUnmount() {
        this._unsubscribeQuickTranslation();
        this._unsubscribeLanguages();
        this._unsubscribeTextLayouts();
    },

    methods: {
        async copyExamples() {
            const examples = this.status.patternSelection?.examples || [];
            if (!examples.length) return;
            try {
                await copyTextToClipboard(serializeNamePatternMessages(examples), getRootWindow());
            } catch (error) {
                console.warn('[QuickTranslationPanel] Failed to copy examples', error);
                getRootWindow().Alert?.error('Could not copy examples to clipboard.');
            }
        },
        useStartingPattern(pattern) {
            getQuickTranslationState().patternSelection?.edit(pattern);
        },
        refresh() {
            this.status = { ...getQuickTranslationState() };
            this.sourceLang = this._runtime.sourceLang;
            this.targetLang = this._runtime.targetLang;
            this.languageOptions = this._runtime.languageOptions;
            this.manualTextWidths = this._runtime.manuallySetTextWidths;
            this.textLayouts = TEXT_LAYOUT_FIELDS.map(([type, label]) => {
                const layout = this._runtime.getAutomaticTextLayout(type, { preview: true });
                const detected = getTextLayoutCapacities(layout);
                const runtime = this._runtime;
                const width =
                    type === 'message_portrait'
                        ? runtime.maxLineWidthWithPortrait
                        : type === 'description' && !runtime.linkDescriptionMaxWidthToDialogue
                          ? runtime.descriptionMaxLineWidth
                          : runtime.maxLineWidth;
                return {
                    label,
                    ...(this.manualTextWidths
                        ? getManualTextLayoutCapacities(width, runtime.textWrapFontScaleMultiplier)
                        : detected),
                    detected,
                    maxRows: layout?.maxRows,
                };
            });
            if (this.status.showWidthPreview) {
                const shortcuts = getRootWindow().GLOBAL_SHORTCUT || GLOBAL_SHORTCUT;
                const key = shortcuts.getShortcut('replaceCurrentMessageWithWidthPreview');
                this.widthPreviewShortcut =
                    key && !key.isEmpty() ? key.asDisplayString() : 'Unassigned';
            }
        },

        updateLanguage(field, language) {
            if (getQuickTranslationState().active || getQuickTranslationState().patternSelection)
                return;
            this._runtime[field] = language;
            if (field === 'sourceLang') this._runtime.onChangeSourceLang();
            else this._runtime.onChangeTargetLang();
            this.refresh();
        },

        async start() {
            await quickTranslate(this._runtime);
        },
    },
};
