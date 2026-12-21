import { TYPE_TO_TAG } from './constants.js';

const BASE_TAGS = {
    item: 'i',
    skill: 's',
    armor: 'a',
    weapon: 'w',
    class: 'c',
    enemy: 'e',
    actor: 'r',
    map: 'mp',
    state: 'st',
};

const FIELD_TAGS = {
    name: 'n',
    description: 'd',
    note: 't',
    nickname: 'nn',
    profile: 'p',
    message1: 'm1',
    message2: 'm2',
};

export function compactJsonKeyParts(type) {
    if (TYPE_TO_TAG[type]) return null;
    const match = /^([a-z0-9]+)_(.+)$/.exec(type);
    if (!match) return null;
    const [, baseType, field] = match;
    return {
        baseType,
        field,
        shortBase: BASE_TAGS[baseType] || baseType.slice(0, 1),
        shortField: FIELD_TAGS[field] || field.slice(0, 2),
    };
}

const sequentialTags = [...new Set([...Object.values(TYPE_TO_TAG), 'm'])].join('|');
const objectBases = [...new Set(Object.values(BASE_TAGS))].join('|');
const objectFields = [...new Set(Object.values(FIELD_TAGS))].join('|');
// Plugin and custom cache types use the first base character and up to two field characters.
export const COMPACT_JSON_KEY_PATTERN = `(?:(?:${sequentialTags})\\d+|(?:${objectBases}|[a-z0-9])\\d+(?:${objectFields}|[a-z0-9_]{1,2}))`;
