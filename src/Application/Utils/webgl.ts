let available = false;

// webgl2 only: three has no webgl1 renderer. asked a few times while loading,
// so a yes is kept and the probe's context is let go
const isWebGLAvailable = (): boolean => {
    if (available) return true;
    if (typeof window === 'undefined') return false;

    try {
        const context = document.createElement('canvas').getContext('webgl2');
        available = Boolean(context);
        context?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch (error) {
        return false;
    }
    return available;
};

export { isWebGLAvailable };
