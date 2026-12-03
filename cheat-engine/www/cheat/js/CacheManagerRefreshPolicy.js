/** Background UI observations must not reorder the cache table under the user. */
export function shouldDeferSeenRefresh(detail) {
    return (
        detail?.reason === 'seen-updated' &&
        !['message', 'message_portrait'].includes(detail.key?.split(':')[0])
    );
}

/** Count newly observed keys, never repeated timestamps of the same key. */
export function addNewSeenKey(knownKeys, key) {
    if (!key || knownKeys.has(key)) return false;
    knownKeys.add(key);
    return true;
}
