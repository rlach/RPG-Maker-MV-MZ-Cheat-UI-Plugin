import { blockTranslationForServerError } from '../js/translation-runtime/TranslationServerStatus.js';
import { shouldDeferSeenRefresh, addNewSeenKey } from '../js/CacheManagerRefreshPolicy.js';
import { KeyValueStorage } from '../js/KeyValueStorage.js';
import { getRowsPerPage, setRowsPerPage } from '../js/TableSettings.js';
import { createTranslationBatchManager } from '../translate-engines/batch-manager/TranslationBatchManagerFactory.js';
import {
    ensureTranslateCacheRuntime,
    onTranslateCacheRuntimeChanged,
    parseCacheKeyForLangPair,
} from '../js/TranslateCacheRuntime.js';
import { computeLangPairCompletionByKeyLength } from '../js/TranslationCompletionMetrics.js';
import { ConfirmDialog } from '../js/DialogHelper.js';
import { ensureTranslationRuntime } from '../js/translation-runtime/TranslationRuntime.js';
import { BOXING_SERVICE } from '../components/BoxingModal.js';

let cacheManagerSnapshot = null;
const tableCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const cacheManagerTableStateMemory = {
    sortBy: 'seenSort',
    sortDesc: true,
    page: 1,
    searchInput: '',
    selectedTypeFilter: '',
    searchIn: 'both',
    onlyEmpty: false,
    suspicionFilter: 'any',
};

export default {
    name: 'TranslateCacheManagerPanel',
    props: { suspicionRequest: Object },

    template: `
<v-card flat class="ma-0 pa-0 fill-height panel-with-sticky-table">
    <v-card-title class="text-subtitle-1 font-weight-bold pb-1">
        Translation Cache Manager
    </v-card-title>

    <v-card-text class="pt-0 pb-1">
        <div class="d-flex align-center justify-space-between">
            <cheat-tooltip location="bottom">
                <template v-slot:activator="{ props: activatorProps }">
                    <div
                        class="text-caption text-grey-lighten-1"
                        v-bind="activatorProps"
                        >
                        {{ activeLanguagePairLabel }}
                    </div>
                </template>
                <span>{{ activeLanguagePairTooltip }}</span>
            </cheat-tooltip>
            <div class="d-flex align-center" style="gap: 4px;">
                <span v-if="pendingSeenCount" class="text-caption">{{ pendingSeenCount }} new seens</span>
                <v-btn icon size="small" variant="text" aria-label="Refresh cache entries" title="Refresh cache entries" @click="refreshEntries">
                    <v-icon>mdi-refresh</v-icon>
                </v-btn>
                <v-btn size="small" variant="text"
                    color="primary"
                    :loading="isTranslatingEmptyStrings"
                    :disabled="isTranslatingEmptyStrings"
                    @click="translateEmptyStrings">
                    Translate empty
                </v-btn>
                <v-btn size="small" variant="text"
                    color="secondary"
                    @click="openBoxingModal">
                    Boxing...
                </v-btn>
            </div>
        </div>
    </v-card-text>

    <v-data-table-server return-object item-value="key" :items-length="sortedEntries.length" :loading="isLoadingEntries" loading-text="Preparing translation cache…"
      class="mt-1 table-with-sticky-footer"
        :headers="uiTableHeaders(tableHeaders)"
        :items="pageEntries"
        v-model:page="page"
        :sort-by="uiTableSort(sortBy, sortDesc)" @update:sort-by="updateUiTableSort($event, 'sortBy', 'sortDesc')"

        v-model:items-per-page="rowsPerPage">
                <template v-slot:top>
                    <div>
                        <div class="d-flex align-center" style="gap: 8px;">
                            <v-text-field
                                v-model="searchInput"
                                :label="searchFieldLabel" variant="solo" single-line density="compact"
                                hide-details
                                bg-color="grey-darken-3"
                                @keydown.stop>
                            </v-text-field>
                            <v-select
                                v-model="selectedTypeFilter"
                                :items="typeFilterOptions"
                                label="Type"
                                item-title="text"
                                item-value="value" variant="solo" single-line density="compact"
                                clearable
                                hide-details
                                bg-color="grey-darken-3"
                                style="max-width: 220px;"
                                @keydown.stop>
                            </v-select>
                            <cheat-tooltip location="bottom">
                                <template v-slot:activator="{ props: activatorProps }">
                                    <v-btn variant="text" icon size="small" v-bind="activatorProps"  @click="searchExpanded = !searchExpanded">
                                        <v-icon size="small">{{ searchExpanded ? 'mdi-chevron-up' : 'mdi-chevron-down' }}</v-icon>
                                    </v-btn>
                                </template>
                                <span>{{ searchExpanded ? 'Hide options' : 'More options' }}</span>
                            </cheat-tooltip>
                        </div>
                        <div v-if="searchExpanded" class="d-flex align-center mt-1" style="gap: 8px;">
                            <v-text-field
                                v-model="replaceInput"
                                label="Replace" variant="solo" single-line density="compact"
                                hide-details
                                bg-color="grey-darken-3"
                                @keydown.stop>
                            </v-text-field>
                            <v-btn size="small"
                                color="primary"
                                :disabled="replaceButtonDisabled"
                                @click="performReplace">
                                Replace
                            </v-btn>
                            <span class="text-caption text-grey-lighten-1" style="white-space: nowrap;">Search in:</span>
                            <v-select
                                v-model="searchIn"
                                :items="searchInOptions"
                                item-title="text"
                                item-value="value" variant="solo" single-line density="compact"
                                hide-details
                                bg-color="grey-darken-3"
                                style="max-width: 180px;"
                                @keydown.stop>
                            </v-select>
                            <v-btn variant="text"
                                icon size="small"
                                color="error"
                                :disabled="matchingFilterEntryCount <= 0"
                                @click="confirmClearTranslationsMatchingFilter">
                                <v-icon size="small">mdi-delete</v-icon>
                            </v-btn>
                        </div>
                        <div v-if="searchExpanded" class="d-flex align-center mt-1" style="gap: 8px;">
                            <v-switch
                                v-model="onlyEmpty"
                                label="Only empty"
                                inset density="compact"
                                hide-details
                                class="mt-0 pt-0"
                                @keydown.stop>
                            </v-switch>
                            <span class="text-caption" style="white-space: nowrap;">Suspicious</span>
                            <v-select v-model="suspicionFilter" :items="suspicionFilterOptions"
                                item-title="text" item-value="value" aria-label="Suspicious"
                                variant="outlined" single-line density="compact" hide-details style="max-width: 300px;" @keydown.stop />
                            <v-btn variant="text" icon size="small" color="success"
                                title="Accept all matching suspicions" :disabled="suspicionFilter === 'any' || matchingFilterEntryCount < 1"
                                @click="confirmAcceptMatchingSuspicions">
                                <v-icon>mdi-check-all</v-icon>
                            </v-btn>
                        </div>
                    </div>
                </template>

        <template v-slot:item.seenSort="{ item }">
            <span class="text-caption">{{item.seenDisplay}}</span>
        </template>

        <template v-slot:item.type="{ item }">
            <span class="text-caption">{{item.type}}</span>
        </template>

        <template v-slot:item.original="{ item }">
            <div
                class="text-caption text-white"
                style="white-space: pre-wrap; word-break: break-word;"
                v-html="highlightText(item.original, searchHighlightTerm, 'original')">
            </div>
        </template>

        <template v-slot:item.translation="{ item }">
            <v-textarea
                v-if="editingKey === item.key"
                :model-value="getDraftValue(item)"
                :rows="getRowLineCount(item, getDraftValue(item))"
                auto-grow
                no-resize variant="outlined" density="compact"
                hide-details
                class="mt-0 pt-0"
                @update:model-value="onTranslationInput(item, $event)"
                @keydown.stop>
            </v-textarea>
            <div
                v-else
                class="text-caption text-white"
                style="white-space: pre-wrap; word-break: break-word;"
                v-html="highlightText(getDraftValue(item), searchHighlightTerm, 'translation')">
            </div>
        </template>

        <template v-slot:item.actionsSort="{ item }">
            <div class="d-flex align-center justify-center" style="gap: 2px;">
                <template v-if="editingKey === item.key">
                    <v-btn variant="text" icon size="x-small" color="success" @click="saveEdit">
                        <v-icon size="small">mdi-check</v-icon>
                    </v-btn>
                    <v-btn variant="text" icon size="x-small" color="grey" @click="cancelEdit">
                        <v-icon size="small">mdi-close</v-icon>
                    </v-btn>
                </template>
                <template v-else>
                    <v-btn v-if="item.suspicions?.length" variant="text" icon size="x-small" color="warning"
                        title="Review translation suspicions" @click="reviewSuspicion(item)">
                        <v-icon size="small">mdi-alert</v-icon>
                    </v-btn>
                    <cheat-tooltip location="bottom">
                        <span>Edit translation</span>
                        <template v-slot:activator="{ props: activatorProps }">
                            <v-btn variant="text"
                                icon size="x-small"
                                color="primary"
                                v-bind="activatorProps"

                                @click="startEdit(item)">
                                <v-icon size="small">mdi-pencil</v-icon>
                            </v-btn>
                        </template>
                    </cheat-tooltip>
                    <cheat-tooltip location="bottom">
                        <span>Copy original text</span>
                        <template v-slot:activator="{ props: activatorProps }">
                            <v-btn variant="text"
                                icon size="x-small"
                                color="primary"
                                v-bind="activatorProps"

                                @click="copyOriginal(item)">
                                <v-icon size="small">mdi-content-copy</v-icon>
                            </v-btn>
                        </template>
                    </cheat-tooltip>
                    <cheat-tooltip location="bottom">
                        <span>Remove translation</span>
                        <template v-slot:activator="{ props: activatorProps }">
                            <v-btn variant="text"
                                icon size="x-small"
                                color="error"
                                v-bind="activatorProps"

                                @click="clearTranslation(item)">
                                <v-icon size="small">mdi-close</v-icon>
                            </v-btn>
                        </template>
                    </cheat-tooltip>
                </template>
            </div>
        </template>
    </v-data-table-server>
</v-card>
    `,

    data() {
        return {
            searchInput: '',
            search: '',
            page: 1,
            rowsPerPage: getRowsPerPage(),
            sortBy: 'seenSort',
            sortDesc: true,
            selectedTypeFilter: '',
            searchExpanded: false,
            replaceInput: '',
            searchIn: 'both',
            onlyEmpty: false,
            suspicionFilter: 'any',
            editingKey: null,
            sourceLang: 'ja',
            targetLang: 'en',
            entries: Object.freeze([]),
            isLoadingEntries: false,
            draftByKey: {},
            refreshTimer: null,
            pendingSeenCount: 0,
            searchDebounceTimer: null,
            isTranslatingEmptyStrings: false,
            tableHeaders: [
                {
                    text: 'Seen',
                    value: 'seenSort',
                    width: 88,
                },
                {
                    text: 'Type',
                    value: 'type',
                    width: 100,
                },
                {
                    text: 'Original',
                    value: 'original',
                    width: '40%',
                },
                {
                    text: 'Translation',
                    value: 'translation',
                    width: '40%',
                },
                {
                    text: 'Actions',
                    value: 'actionsSort',
                    width: 100,
                },
            ],
        };
    },

    created() {
        this._cacheManagerActive = true;
        this.settingsStorage = new KeyValueStorage(
            './www/cheat-settings/translate-on-the-fly.json'
        );
        this.cacheStorage = new KeyValueStorage('./www/cheat-settings/translate-cache.json');

        const runtime = ensureTranslateCacheRuntime();
        this.translationCache = runtime.cache;
        this.lastSeenByCacheKey = runtime.lastSeenByCacheKey;
        this._knownSeenKeys = new Set(this.lastSeenByCacheKey.keys());

        this.unsubscribeRuntime = onTranslateCacheRuntimeChanged((detail) => {
            if (detail?.reason === 'image-cache-cleared') {
                for (const key of Object.keys(this.draftByKey)) {
                    if (key.startsWith('images:')) delete this.draftByKey[key];
                }
                if (this.editingKey?.startsWith('images:')) this.editingKey = null;
            }
            if (!this._cacheManagerActive) return;
            if (shouldDeferSeenRefresh(detail)) {
                if (addNewSeenKey(this._knownSeenKeys, detail.key)) this.pendingSeenCount++;
                return;
            }
            if (detail?.reason === 'suspicions-updated') {
                const keys = new Set(detail.keys || []);
                for (const entry of this.entries) {
                    if (keys.has(entry.key)) entry.suspicions = [];
                }
                this.entries = Object.freeze([...this.entries]);
                cacheManagerSnapshot = null;
                return;
            }
            if (detail?.reason === 'cache-manager-remove-translation' && detail.key) {
                this.updateEntryTranslation(detail.key);
                return;
            }
            this.scheduleRefresh();
        });

        this.loadTableState();
        if (this.suspicionRequest) this.showSuspiciousTranslations();
        this.refreshEntries();
    },

    activated() {
        this._cacheManagerActive = true;
        this.refreshEntries();
    },

    deactivated() {
        this._cacheManagerActive = false;
        this._refreshGeneration = (this._refreshGeneration || 0) + 1;
        this._refreshJob = null;
        this.isLoadingEntries = false;
        if (this.refreshTimer) clearTimeout(this.refreshTimer);
        this.flushPendingCacheEdits('panel-deactivated');
    },

    beforeUnmount() {
        this.flushPendingCacheEdits('panel-before-destroy');
        this._refreshGeneration = (this._refreshGeneration || 0) + 1;

        if (this.unsubscribeRuntime) {
            this.unsubscribeRuntime();
            this.unsubscribeRuntime = null;
        }

        if (this.refreshTimer) {
            clearTimeout(this.refreshTimer);
            this.refreshTimer = null;
        }

        if (this.searchDebounceTimer) {
            clearTimeout(this.searchDebounceTimer);
            this.searchDebounceTimer = null;
        }
    },

    watch: {
        suspicionRequest(request) {
            if (request) this.showSuspiciousTranslations();
        },
        rowsPerPage(val) {
            const parsed = Number(val);
            if (!Number.isFinite(parsed) || parsed <= 0) {
                return;
            }

            if (parsed !== val) {
                this.rowsPerPage = parsed;
                return;
            }

            setRowsPerPage(parsed);
            this.saveTableState();
            this.flushPendingCacheEdits('rows-per-page');
        },

        page() {
            this.saveTableState();
            this.flushPendingCacheEdits('page');
        },

        sortBy() {
            this.saveTableState();
            this.flushPendingCacheEdits('sort');
        },

        sortDesc() {
            this.saveTableState();
            this.flushPendingCacheEdits('sort');
        },

        searchInput(value) {
            this.scheduleSearchDebounce(value);
        },

        search() {
            this.page = 1;
            this.saveTableState();
        },

        selectedTypeFilter() {
            this.page = 1;
            this.saveTableState();
        },

        searchIn() {
            this.page = 1;
            this.saveTableState();
        },

        suspicionFilter() {
            this.page = 1;
            this.saveTableState();
        },
        suspicionFilterOptions(options) {
            if (!options.some((option) => option.value === this.suspicionFilter)) {
                this.suspicionFilter = 'only';
            }
        },

        onlyEmpty() {
            this.page = 1;
            this.saveTableState();
        },
    },

    computed: {
        suspicionFilterOptions() {
            const reasons = new Map();
            for (const entry of this.entries) {
                for (const reason of entry.suspicions || []) reasons.set(reason.id, reason.label);
            }
            return [
                { text: 'Any', value: 'any' },
                { text: 'Only', value: 'only' },
                ...Array.from(reasons, ([value, text]) => ({ value, text })).sort((a, b) =>
                    a.text.localeCompare(b.text)
                ),
            ];
        },
        completionStats() {
            void this.entries;
            return computeLangPairCompletionByKeyLength({
                translationCache: this.translationCache,
                sourceLang: this.sourceLang,
                targetLang: this.targetLang,
            });
        },
        activeLanguagePairLabel() {
            const completion = this.completionStats.completionPercent.toFixed(1);

            return `Active language pair: ${this.sourceLang} -> ${this.targetLang} (${completion}% complete)`;
        },

        activeLanguagePairTooltip() {
            const { translatedKeyLength, totalKeyLength } = this.completionStats;
            const translated = translatedKeyLength;
            const total = totalKeyLength;
            return `${translated} out of ${total} characters`;
        },

        matchingFilterEntryCount() {
            return this.getEntriesMatchingFilter(this.searchInput, this.selectedTypeFilter).length;
        },

        filteredEntries() {
            return this.getEntriesMatchingFilter(this.search, this.selectedTypeFilter);
        },

        sortedEntries() {
            const key = this.sortBy;
            const direction = this.sortDesc ? -1 : 1;
            return Object.freeze(
                [...this.filteredEntries].sort((a, b) => {
                    const left = a[key] ?? '',
                        right = b[key] ?? '';
                    const comparison =
                        typeof left === 'number' && typeof right === 'number'
                            ? left - right
                            : tableCollator.compare(String(left), String(right));
                    return comparison * direction;
                })
            );
        },
        pageEntries() {
            const pageSize = Math.max(1, this.rowsPerPage);
            const lastPage = Math.max(1, Math.ceil(this.sortedEntries.length / pageSize));
            const start = (Math.min(Math.max(1, this.page), lastPage) - 1) * pageSize;
            return this.sortedEntries.slice(start, start + pageSize);
        },
        typeFilterOptions() {
            const typeSet = new Set();
            for (const entry of this.entries || []) {
                const type = this.normalizeCacheValue(entry && entry.type).trim();
                if (type) {
                    typeSet.add(type);
                }
            }

            const sortedTypes = Array.from(typeSet).sort((a, b) => a.localeCompare(b));
            return [{ text: '', value: '' }].concat(
                sortedTypes.map((type) => ({ text: type, value: type }))
            );
        },

        searchFieldLabel() {
            if (this.searchIn === 'original') {
                return 'Search original';
            }
            if (this.searchIn === 'translation') {
                return 'Search translation';
            }
            return 'Search original / translation';
        },

        searchInOptions() {
            return [
                { text: 'Both', value: 'both' },
                { text: 'Original', value: 'original' },
                { text: 'Translation', value: 'translation' },
            ];
        },

        replaceButtonDisabled() {
            return !this.searchInput.trim();
        },

        searchHighlightTerm() {
            return this.search;
        },
    },

    methods: {
        showSuspiciousTranslations() {
            this.searchExpanded = true;
            this.suspicionFilter = 'only';
            this.page = 1;
            this.saveTableState();
        },
        acceptSuspicions(keys) {
            ensureTranslationRuntime().acceptTranslationSuspicions(keys);
            const accepted = new Set(keys);
            for (const entry of this.entries) {
                if (accepted.has(entry.key)) entry.suspicions = [];
            }
            this.entries = Object.freeze([...this.entries]);
            cacheManagerSnapshot = null;
        },

        reviewSuspicion(item) {
            ConfirmDialog.show({
                title: 'Suspicious translation',
                width: 600,
                message: item.suspicions.map((reason) => reason.message).join('\n\n'),
                actions: [
                    { label: 'Close', action: ConfirmDialog.close },
                    {
                        label: 'Accept translation',
                        color: 'green',
                        icon: 'mdi-check',
                        action: () => {
                            this.acceptSuspicions([item.key]);
                            ConfirmDialog.close();
                        },
                    },
                ],
            });
        },

        confirmAcceptMatchingSuspicions() {
            if (this.suspicionFilter === 'any') return;
            const keys = this.getEntriesMatchingFilter(
                this.searchInput,
                this.selectedTypeFilter
            ).map((entry) => entry.key);
            if (keys.length < 1) return;
            ConfirmDialog.show({
                width: 500,
                message: `Accept all suspicions for ${keys.length} translations matching all current filters?`,
                actions: [
                    { label: 'Cancel', action: ConfirmDialog.close },
                    {
                        label: 'Accept',
                        color: 'green',
                        icon: 'mdi-check-all',
                        action: () => {
                            this.acceptSuspicions(keys);
                            ConfirmDialog.close();
                        },
                    },
                ],
            });
        },
        scheduleSearchDebounce(value) {
            if (this.searchDebounceTimer) {
                clearTimeout(this.searchDebounceTimer);
            }

            this.searchDebounceTimer = setTimeout(() => {
                this.searchDebounceTimer = null;
                this.search = this.normalizeCacheValue(value);
            }, 220);
        },

        scheduleRefresh() {
            if (this.refreshTimer) {
                clearTimeout(this.refreshTimer);
            }

            this.refreshTimer = setTimeout(() => {
                this.refreshTimer = null;
                this.refreshEntries();
            }, 80);
        },

        getActiveLanguagePair() {
            const runtime = ensureTranslationRuntime();
            if (runtime && runtime.sourceLang && runtime.targetLang) {
                return {
                    sourceLang: runtime.sourceLang,
                    targetLang: runtime.targetLang,
                };
            }

            try {
                const raw = this.settingsStorage.getAll();
                if (!raw || typeof raw !== 'object') {
                    return {
                        sourceLang: 'ja',
                        targetLang: 'en',
                    };
                }

                const data =
                    typeof raw.data === 'string'
                        ? JSON.parse(raw.data)
                        : raw && typeof raw.data === 'object'
                          ? raw.data
                          : raw;
                return {
                    sourceLang: data.sourceLang || 'ja',
                    targetLang: data.targetLang || 'en',
                };
            } catch (error) {
                return {
                    sourceLang: 'ja',
                    targetLang: 'en',
                };
            }
        },

        normalizeCacheValue(value) {
            if (typeof value === 'string') {
                return value;
            }

            if (value === null || value === undefined) {
                return '';
            }

            return String(value);
        },

        normalizeTypeFilterValue(value) {
            const normalized = this.normalizeCacheValue(value).trim();
            if (!normalized) {
                return '';
            }

            // Defend against stale/broken persisted state where label text was stored.
            if (normalized.toLowerCase() === 'type') {
                return '';
            }

            return normalized;
        },

        ensureSelectedTypeFilterIsValid() {
            const selected = this.normalizeTypeFilterValue(this.selectedTypeFilter);
            if (!selected) {
                if (this.selectedTypeFilter !== '') {
                    this.selectedTypeFilter = '';
                }
                return;
            }

            const available = new Set(
                (this.entries || [])
                    .map((entry) => this.normalizeCacheValue(entry && entry.type).trim())
                    .filter((type) => !!type)
            );

            if (!available.has(selected)) {
                this.selectedTypeFilter = '';
            } else if (this.selectedTypeFilter !== selected) {
                this.selectedTypeFilter = selected;
            }
        },

        formatSeenTimestamp(timestamp) {
            if (!Number.isFinite(timestamp) || timestamp <= 0) {
                return '';
            }

            const date = new Date(timestamp);
            const hh = String(date.getHours()).padStart(2, '0');
            const mm = String(date.getMinutes()).padStart(2, '0');
            const ss = String(date.getSeconds()).padStart(2, '0');
            return `${hh}:${mm}:${ss}`;
        },

        countVisualLines(text) {
            const value = this.normalizeCacheValue(text);
            if (!value) {
                return 1;
            }

            const hardLines = value.split(/\r?\n/);
            let total = 0;
            for (const line of hardLines) {
                const normalizedLineLength = line.length || 1;
                total += Math.max(1, Math.ceil(normalizedLineLength / 64));
            }

            return Math.max(1, total);
        },

        getRowLineCount(item, draftValue = null) {
            const originalLines = this.countVisualLines(item.original);
            const translationLines = this.countVisualLines(
                draftValue === null ? item.translation : draftValue
            );
            return Math.max(2, originalLines, translationLines);
        },

        getDraftValue(item) {
            if (!item || !item.key) {
                return '';
            }

            if (Object.prototype.hasOwnProperty.call(this.draftByKey, item.key)) {
                return this.normalizeCacheValue(this.draftByKey[item.key]);
            }

            return this.normalizeCacheValue(item.translation);
        },

        loadTableState() {
            const state = cacheManagerTableStateMemory;
            if (typeof state.sortBy === 'string' && state.sortBy.trim() !== '') {
                this.sortBy = state.sortBy;
            }
            if (typeof state.sortDesc === 'boolean') {
                this.sortDesc = state.sortDesc;
            }
            if (Number.isFinite(Number(state.page)) && Number(state.page) > 0) {
                this.page = Number(state.page);
            }
            if (typeof state.searchInput === 'string') {
                this.searchInput = state.searchInput;
                this.search = state.searchInput;
            }
            if (typeof state.selectedTypeFilter === 'string') {
                this.selectedTypeFilter = this.normalizeTypeFilterValue(state.selectedTypeFilter);
            }
            if (
                typeof state.searchIn === 'string' &&
                ['both', 'original', 'translation'].includes(state.searchIn)
            ) {
                this.searchIn = state.searchIn;
            }
            this.suspicionFilter = state.suspicionFilter || 'any';
            if (typeof state.onlyEmpty === 'boolean') {
                this.onlyEmpty = state.onlyEmpty;
            }
        },

        saveTableState() {
            cacheManagerTableStateMemory.sortBy = this.sortBy;
            cacheManagerTableStateMemory.sortDesc = !!this.sortDesc;
            cacheManagerTableStateMemory.page = this.page;
            cacheManagerTableStateMemory.searchInput = this.searchInput;
            cacheManagerTableStateMemory.selectedTypeFilter = this.selectedTypeFilter;
            cacheManagerTableStateMemory.searchIn = this.searchIn;
            cacheManagerTableStateMemory.onlyEmpty = !!this.onlyEmpty;
            cacheManagerTableStateMemory.suspicionFilter = this.suspicionFilter;
        },

        flushPendingCacheEdits(reason = 'unknown') {
            this.editingKey = null;

            const draftEntries = Object.entries(this.draftByKey || {});
            if (!draftEntries.length) {
                return;
            }

            const changedKeys = [];
            for (const [cacheKey, draftValue] of draftEntries) {
                const normalizedDraft = this.normalizeCacheValue(draftValue);
                const currentValue = this.normalizeCacheValue(this.translationCache.get(cacheKey));

                if (normalizedDraft === currentValue) {
                    delete this.draftByKey[cacheKey];
                    continue;
                }

                this.translationCache.set(cacheKey, normalizedDraft);
                changedKeys.push(cacheKey);
                delete this.draftByKey[cacheKey];
            }

            if (!changedKeys.length) {
                return;
            }

            const runtime = ensureTranslationRuntime();
            runtime.acceptTranslationSuspicions(changedKeys);
            runtime.persistCache(changedKeys);
            runtime.notifyCacheRuntime(reason);

            this.refreshEntries();
        },

        async refreshEntries() {
            this.pendingSeenCount = 0;
            this._knownSeenKeys = new Set(this.lastSeenByCacheKey.keys());
            const pair = this.getActiveLanguagePair();
            this.sourceLang = pair.sourceLang;
            this.targetLang = pair.targetLang;

            const state = ensureTranslateCacheRuntime();
            if (this._refreshJob && this._refreshVersion === state.version) return this._refreshJob;
            if (
                cacheManagerSnapshot?.cache === state.cache &&
                cacheManagerSnapshot.version === state.version &&
                cacheManagerSnapshot.sourceLang === this.sourceLang &&
                cacheManagerSnapshot.targetLang === this.targetLang
            ) {
                this.entries = cacheManagerSnapshot.items;
                return;
            }
            const generation = (this._refreshGeneration = (this._refreshGeneration || 0) + 1);
            this._refreshVersion = state.version;
            this.isLoadingEntries = true;
            const runtime = ensureTranslationRuntime();
            const sourceLang = this.sourceLang,
                targetLang = this.targetLang;
            const job = (async () => {
                // Let the loader paint, then yield between bounded chunks.
                await new Promise((resolve) => setTimeout(resolve, 0));
                const items = [];
                let chunkStart = performance.now();
                for (const [cacheKey, value] of this.translationCache.entries()) {
                    if (generation !== this._refreshGeneration) return;
                    const parsed = parseCacheKeyForLangPair(cacheKey, sourceLang, targetLang);
                    if (parsed) {
                        const seenTs = this.lastSeenByCacheKey.get(cacheKey) || null;
                        items.push({
                            key: cacheKey,
                            seenSort: Number.isFinite(seenTs) ? seenTs : 0,
                            seenDisplay: this.formatSeenTimestamp(seenTs),
                            type: parsed.type,
                            original: parsed.original,
                            translation: this.normalizeCacheValue(value),
                            actionsSort: parsed.original,
                            suspicions: runtime.getTranslationSuspicions(cacheKey),
                        });
                    }
                    if (performance.now() - chunkStart >= 8) {
                        await new Promise((resolve) => setTimeout(resolve, 0));
                        chunkStart = performance.now();
                    }
                }
                if (generation !== this._refreshGeneration) return;
                this.entries = Object.freeze(items);
                cacheManagerSnapshot = {
                    cache: state.cache,
                    version: state.version,
                    sourceLang,
                    targetLang,
                    items: this.entries,
                };
                this.ensureSelectedTypeFilterIsValid();
            })();
            this._refreshJob = job;
            try {
                await job;
            } finally {
                if (generation === this._refreshGeneration) {
                    this.isLoadingEntries = false;
                    this._refreshJob = null;
                }
            }
            return;
        },

        matchesTypeFilter(item, selectedType = '') {
            const normalizedSelectedType = this.normalizeCacheValue(selectedType)
                .trim()
                .toLowerCase();
            if (!normalizedSelectedType) {
                return true;
            }

            const itemType = this.normalizeCacheValue(item && item.type)
                .trim()
                .toLowerCase();
            return itemType === normalizedSelectedType;
        },

        onTranslationInput(item, value) {
            const normalized = this.normalizeCacheValue(value);
            this.draftByKey[item.key] = normalized;
        },

        clearTranslation(item) {
            if (!item || !item.key) {
                return;
            }

            delete this.draftByKey[item.key];
            this.translationCache.set(item.key, '');
            this.updateEntryTranslation(item.key);
            const runtime = ensureTranslationRuntime();
            runtime.acceptTranslationSuspicions([item.key]);
            runtime.persistCache([item.key]);
            runtime.notifyCacheRuntime('cache-manager-remove-translation', item.key);
        },

        updateEntryTranslation(cacheKey) {
            const index = this.entries.findIndex((entry) => entry.key === cacheKey);
            if (index < 0) return;
            const translation = this.normalizeCacheValue(this.translationCache.get(cacheKey));
            if (this.entries[index].translation === translation) return;
            const items = [...this.entries];
            items[index] = { ...items[index], translation };
            this.entries = Object.freeze(items);
            cacheManagerSnapshot = null;
        },

        isEmptyTranslationEntry(entry) {
            return this.normalizeCacheValue(entry?.translation).trim() === '';
        },

        matchesSearchTermByScope(entry, term, searchIn) {
            if (!term) {
                return true;
            }

            const matchesOriginal = this.normalizeCacheValue(entry && entry.original)
                .toLowerCase()
                .includes(term);
            const matchesTranslation = this.normalizeCacheValue(entry && entry.translation)
                .toLowerCase()
                .includes(term);

            if (searchIn === 'original') {
                return matchesOriginal;
            }
            if (searchIn === 'translation') {
                return matchesTranslation;
            }

            return matchesOriginal || matchesTranslation;
        },

        getEntriesMatchingFilter(searchValue, selectedType = '') {
            const search = this.normalizeCacheValue(searchValue);
            const term = search === null ? '' : String(search).trim().toLowerCase();
            const searchIn = this.searchIn;
            return (this.entries || []).filter((entry) => {
                if (!this.matchesTypeFilter(entry, selectedType)) {
                    return false;
                }

                if (!this.matchesSearchTermByScope(entry, term, searchIn)) {
                    return false;
                }

                const suspicions = entry.suspicions || [];
                if (this.suspicionFilter === 'only' && !suspicions.length) return false;
                if (
                    this.suspicionFilter &&
                    !['any', 'only'].includes(this.suspicionFilter) &&
                    !suspicions.some((reason) => reason.id === this.suspicionFilter)
                )
                    return false;
                if (!this.onlyEmpty) {
                    return true;
                }

                return this.isEmptyTranslationEntry(entry);
            });
        },

        confirmClearTranslationsMatchingFilter() {
            const matchingEntries = this.getEntriesMatchingFilter(
                this.searchInput,
                this.selectedTypeFilter
            );
            if (!matchingEntries.length) {
                return;
            }

            ConfirmDialog.show({
                width: 420,
                message:
                    'Are you sure? This cannot be undone and will clear translations for all entries matching the current search filter.',
                actions: [
                    {
                        icon: 'mdi-close',
                        label: 'No',
                        color: 'white',
                        action: ConfirmDialog.close,
                    },
                    {
                        icon: 'mdi-check',
                        label: 'Yes',
                        color: 'green',
                        action: () => {
                            this.clearTranslationsMatchingFilter();
                            ConfirmDialog.close();
                        },
                    },
                ],
            });
        },

        clearTranslationsMatchingFilter() {
            this.flushPendingCacheEdits('cache-manager-pre-clear-filtered');

            const matchingEntries = this.getEntriesMatchingFilter(
                this.searchInput,
                this.selectedTypeFilter
            );
            let changed = 0;
            const changedKeys = [];
            for (const entry of matchingEntries) {
                if (!entry || !entry.key) {
                    continue;
                }

                const currentValue = this.normalizeCacheValue(this.translationCache.get(entry.key));
                if (currentValue === '') {
                    continue;
                }

                this.translationCache.set(entry.key, '');
                changed += 1;
                changedKeys.push(entry.key);
            }

            if (!changed) {
                this.refreshEntries();
                return;
            }

            const runtime = ensureTranslationRuntime();
            runtime.acceptTranslationSuspicions(changedKeys);
            runtime.persistCache(changedKeys);
            runtime.notifyCacheRuntime('cache-manager-clear-filtered');

            this.refreshEntries();
        },

        openBoxingModal() {
            BOXING_SERVICE.openModal();
        },

        async translateEmptyStrings() {
            if (this.isTranslatingEmptyStrings) {
                return;
            }

            const runtime = ensureTranslationRuntime();
            if (blockTranslationForServerError(runtime)) return;

            let processStarted = false;

            this.flushPendingCacheEdits('cache-manager-pre-translate-empty');

            const items = [];
            let idCounter = 0;
            for (const [cacheKey, value] of this.translationCache.entries()) {
                const parsed = parseCacheKeyForLangPair(cacheKey, this.sourceLang, this.targetLang);
                if (!parsed) {
                    continue;
                }

                if (this.normalizeCacheValue(value) !== '') {
                    continue;
                }

                const original = this.normalizeCacheValue(parsed.original);
                if (original.trim() === '') {
                    continue;
                }

                items.push({
                    type: parsed.type,
                    id: `empty_${idCounter++}`,
                    value: original,
                    cacheKey,
                });
            }

            if (!items.length) {
                if (window.Alert && typeof window.Alert.info === 'function') {
                    window.Alert.info('No empty translations for current language pair.');
                }
                return;
            }

            if (!runtime.beginNonOtfTranslationProcess('translate empty strings')) {
                return;
            }
            processStarted = true;

            const maxItems =
                Number(runtime.batchItemsLimit) > 0 ? Number(runtime.batchItemsLimit) : 20;
            const maxChars = Number(runtime.charLimit) > 0 ? Number(runtime.charLimit) : 1000;

            this.isTranslatingEmptyStrings = true;

            try {
                if (!runtime.batchManager) {
                    runtime.batchManager = createTranslationBatchManager(runtime);
                }

                await runtime.batchManager.runBatchedTranslation([
                    {
                        kind: 'emptyStrings',
                        items,
                        backgroundJob: false,
                        itemLimit: maxItems,
                        charLimit: maxChars,
                        showSummary: true,
                    },
                ]);
            } catch (error) {
                console.error('[TranslateCacheManagerPanel] Translate empty strings failed', error);
                if (window.Alert && typeof window.Alert.error === 'function') {
                    window.Alert.error(
                        'Translate empty strings failed: ' +
                            (error && error.message ? error.message : error)
                    );
                }
            } finally {
                this.isTranslatingEmptyStrings = false;
                this.refreshEntries();
                if (processStarted) {
                    runtime.endNonOtfTranslationProcess();
                }
            }
        },

        startEdit(item) {
            if (this.editingKey && this.editingKey !== item.key) {
                this.flushPendingCacheEdits('start-edit-switch');
            }
            this.editingKey = item.key;
            this.draftByKey[item.key] = this.normalizeCacheValue(this.getDraftValue(item));
        },

        saveEdit() {
            this.flushPendingCacheEdits('save-edit');
        },

        cancelEdit() {
            if (this.editingKey) {
                delete this.draftByKey[this.editingKey];
            }
            this.editingKey = null;
        },

        performReplace() {
            const searchTerm = this.normalizeCacheValue(this.searchInput).trim();
            if (!searchTerm) {
                return;
            }

            const replaceWith = this.normalizeCacheValue(this.replaceInput);
            const matching = this.getEntriesMatchingFilter(
                this.searchInput,
                this.selectedTypeFilter
            );
            const regex = new RegExp(this.escapeRegex(searchTerm), 'gi');

            const changedKeys = [];
            for (const entry of matching) {
                if (!entry || !entry.key) {
                    continue;
                }

                const currentTranslation = this.normalizeCacheValue(entry.translation);
                const newTranslation = currentTranslation.replace(regex, replaceWith);
                if (newTranslation !== currentTranslation) {
                    this.translationCache.set(entry.key, newTranslation);
                    changedKeys.push(entry.key);
                }
            }

            if (!changedKeys.length) {
                return;
            }

            const runtime = ensureTranslationRuntime();
            runtime.acceptTranslationSuspicions(changedKeys);
            runtime.persistCache(changedKeys);
            runtime.notifyCacheRuntime('cache-manager-replace');
            this.refreshEntries();
        },

        escapeHtml(text) {
            return String(text)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;');
        },

        escapeRegex(str) {
            return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        },

        highlightText(text, term, fieldType) {
            const normalized = this.normalizeCacheValue(text);
            const escapedText = this.escapeHtml(normalized);

            if (!term || !term.trim()) {
                return escapedText;
            }

            const searchIn = this.searchIn;
            if (fieldType === 'original' && searchIn === 'translation') {
                return escapedText;
            }
            if (fieldType === 'translation' && searchIn === 'original') {
                return escapedText;
            }

            const escapedTerm = this.escapeRegex(this.escapeHtml(term.trim()));
            const regex = new RegExp(`(${escapedTerm})`, 'gi');
            return escapedText.replace(
                regex,
                '<span style="background-color:#ffc107;color:#111;border-radius:2px;padding:0 2px;">$1</span>'
            );
        },

        async copyOriginal(item) {
            const text = item && item.original ? String(item.original) : '';
            if (!text) {
                return;
            }

            try {
                if (navigator && navigator.clipboard && navigator.clipboard.writeText) {
                    await navigator.clipboard.writeText(text);
                } else {
                    const textarea = document.createElement('textarea');
                    textarea.value = text;
                    textarea.style.position = 'fixed';
                    textarea.style.top = '-1000px';
                    document.body.appendChild(textarea);
                    textarea.focus();
                    textarea.select();
                    document.execCommand('copy');
                    document.body.removeChild(textarea);
                }
            } catch (error) {
                console.warn('[TranslateCacheManagerPanel] Failed to copy original text', error);
            }
        },
    },
};
