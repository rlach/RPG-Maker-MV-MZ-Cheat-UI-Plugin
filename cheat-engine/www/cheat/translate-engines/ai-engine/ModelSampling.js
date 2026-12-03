import { REQUEST_SETTINGS } from './constants.js';

export const SAMPLING_FIELDS = [
    { key: 'temperature', label: 'Temperature', min: 0, max: 2, step: 0.05 },
    { key: 'top_p', label: 'Top P', min: 0, max: 1, step: 0.05 },
    { key: 'top_k', label: 'Top K', min: 0, max: 1000000, step: 1 },
    { key: 'min_p', label: 'Min P', min: 0, max: 1, step: 0.01 },
    { key: 'repetition_penalty', label: 'Repetition penalty', min: 0, max: 10, step: 0.05 },
    { key: 'presence_penalty', label: 'Presence penalty', min: -2, max: 2, step: 0.1 },
    { key: 'frequency_penalty', label: 'Frequency penalty', min: -2, max: 2, step: 0.1 },
];

export function samplingProfileKey(engine, model = engine.selectedModel) {
    return JSON.stringify([engine.provider, engine.host.trim().replace(/\/+$/, ''), model]);
}

export function normalizeSamplingValue(key, value) {
    const field = SAMPLING_FIELDS.find((field) => field.key === key);
    if (!field) throw new Error('Unknown sampling parameter.');
    if (value === null || value === undefined || (typeof value === 'string' && !value.trim()))
        return null;
    const number =
        typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
    if (
        !Number.isFinite(number) ||
        number < field.min ||
        number > field.max ||
        (key === 'top_k' && !Number.isInteger(number))
    )
        throw new Error(
            `${field.label} must be between ${field.min} and ${field.max}${key === 'top_k' ? ' and an integer' : ''}.`
        );
    return number;
}

/** Storage is untrusted; retain only valid overrides and explicit server defaults. */
export function normalizeSamplingProfiles(value) {
    const profiles = {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) return profiles;
    for (const [key, profile] of Object.entries(value)) {
        if (!profile || typeof profile !== 'object' || Array.isArray(profile)) continue;
        const normalized = {};
        for (const field of SAMPLING_FIELDS) {
            if (!Object.prototype.hasOwnProperty.call(profile, field.key)) continue;
            try {
                normalized[field.key] = normalizeSamplingValue(field.key, profile[field.key]);
            } catch {
                /* Invalid persisted values fall back to the existing defaults. */
            }
        }
        Object.defineProperty(profiles, key, {
            value: normalized,
            enumerable: true,
            writable: true,
            configurable: true,
        });
    }
    return profiles;
}

export function getSamplingValues(engine) {
    const overrides = engine.modelSamplingSettings[samplingProfileKey(engine)] || {};
    return Object.fromEntries(
        SAMPLING_FIELDS.map(({ key }) => [
            key,
            Object.prototype.hasOwnProperty.call(overrides, key)
                ? overrides[key]
                : (REQUEST_SETTINGS[key] ?? null),
        ])
    );
}

export function applyModelSampling(payload, engine) {
    const overrides =
        engine.modelSamplingSettings[
            samplingProfileKey(engine, payload.model || engine.selectedModel)
        ];
    for (const [key, value] of Object.entries(overrides || {})) {
        if (value === null) delete payload[key];
        else payload[key] = value;
    }
}
