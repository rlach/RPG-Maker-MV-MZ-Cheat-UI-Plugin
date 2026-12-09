/** Copy through NW.js, browser clipboard, or the legacy embedded-browser fallback. */
export async function copyTextToClipboard(text, root = window) {
    if (root.nw?.Clipboard) return root.nw.Clipboard.get().set(text, 'text');
    if (root.navigator?.clipboard?.writeText) return root.navigator.clipboard.writeText(text);
    const input = root.document.createElement('textarea');
    input.value = text;
    root.document.body.appendChild(input);
    try {
        input.select();
        if (!root.document.execCommand('copy')) throw new Error('Clipboard copy failed');
    } finally {
        input.remove();
    }
}
