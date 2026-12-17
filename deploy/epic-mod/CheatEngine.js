(() => {
    if (
        document.querySelector('script[data-cheat-engine-bootstrap]') ||
        document.getElementById('app')
    )
        return;

    window.chromiumFetch ??= window.fetch.bind(window);
    const script = document.createElement('script');
    script.dataset.cheatEngineBootstrap = '';
    script.src = 'cheat/init/import.js';
    script.addEventListener(
        'error',
        () => console.error('[Cheat] Could not load cheat/init/import.js'),
        { once: true }
    );
    document.body.appendChild(script);
})();
