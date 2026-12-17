const COLOR_TAG = /\\c\[\d+\]/gi;

export function stripSpeakerNameColors(text) {
    return text.replace(COLOR_TAG, '');
}

export function replaceSpeakerNameText(captured, visible, translated) {
    const start = visible.length - visible.trimStart().length;
    const end = visible.trimEnd().length;
    const text = visible.slice(0, start) + translated + visible.slice(end);
    let offset = 0;
    let replacement = '';
    let previousIndex = 0;
    let cursor = 0;
    for (const tag of captured.matchAll(COLOR_TAG)) {
        offset += tag.index - previousIndex;
        const index =
            offset < start
                ? offset
                : offset >= end
                  ? start + translated.length + offset - end
                  : start + Math.min(offset - start, translated.length);
        replacement += text.slice(cursor, index) + tag[0];
        cursor = index;
        previousIndex = tag.index + tag[0].length;
    }
    return replacement + text.slice(cursor);
}
