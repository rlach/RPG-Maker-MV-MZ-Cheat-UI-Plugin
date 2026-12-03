/** MV's legacy browser URL handling can resolve the save directory at drive root. */
export function isDriveRootSaveDirectory(directory) {
    return (
        typeof directory === 'string' &&
        /^(?:[a-z]:)?\/save\/?$/i.test(directory.replace(/\\/g, '/'))
    );
}

export function getUnsafeMvSavePath(root) {
    const storage = root.StorageManager;
    if (
        root.Utils?.RPGMAKER_NAME !== 'MV' ||
        typeof storage?.localFileDirectoryPath !== 'function' ||
        (typeof storage.isLocalMode === 'function' && !storage.isLocalMode())
    )
        return null;
    try {
        const directory = storage.localFileDirectoryPath();
        return isDriveRootSaveDirectory(directory) ? directory : null;
    } catch (error) {
        console.warn('[HacksRuntime] Cannot inspect the local save path', error);
        return null;
    }
}
