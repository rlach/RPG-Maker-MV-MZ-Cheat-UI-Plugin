import { KEY_VALUE_STORAGE } from './KeyValueStorage.js';

const ROWS_PER_PAGE_KEY = 'cheat.rowsPerPage';
const DEFAULT_ROWS_PER_PAGE = 5;

function normalize(value) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        return null;
    }
    return parsed;
}

export function getRowsPerPage() {
    const stored = KEY_VALUE_STORAGE.getItem(ROWS_PER_PAGE_KEY);
    const normalized = normalize(stored);
    return normalized || DEFAULT_ROWS_PER_PAGE;
}

export function setRowsPerPage(value) {
    const normalized = normalize(value);
    if (normalized === null) {
        return;
    }
    KEY_VALUE_STORAGE.setItem(ROWS_PER_PAGE_KEY, String(normalized));
}

export function createTableStateWatchers({
    setRows = setRowsPerPage,
    syncNonNumericRowsPerPage = false,
    includeSort = true,
    includeSearch = true,
    includeSearchDebounce = false,
} = {}) {
    const watchers = {
        rowsPerPage(val) {
            const parsed = Number(val);
            if (!Number.isFinite(parsed) || parsed <= 0) {
                return;
            }
            if (parsed !== val) {
                if (syncNonNumericRowsPerPage) {
                    this.rowsPerPage = parsed;
                }
                return;
            }
            setRows(parsed);
            this.saveTableState?.();
        },
        page() {
            this.saveTableState?.();
        },
    };

    if (includeSort) {
        watchers.sortBy = function () {
            this.saveTableState?.();
        };
        watchers.sortDesc = function () {
            this.saveTableState?.();
        };
    }

    if (includeSearchDebounce) {
        watchers.searchInput = function (value) {
            this.scheduleSearchDebounce?.(value);
        };
    }

    if (includeSearch) {
        watchers.search = function () {
            this.saveTableState?.();
        };
    }

    return watchers;
}
