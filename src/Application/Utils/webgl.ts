import { readRenderer } from './gpuClass';

type Probe = { available: boolean; renderer: string; vendor: string };

const NONE: Probe = { available: false, renderer: '', vendor: '' };

let probed: Probe | null = null;

// webgl2 only: three has no webgl1 renderer. one throwaway context tells
// everyone who asks before the renderer exists: each new one takes about
// 80 ms, all of it before the first paint. only a yes is kept
export const probeWebGL = (): Probe => {
    if (probed) return probed;
    try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        const gl = canvas.getContext('webgl2');
        if (gl) {
            probed = { available: true, ...readRenderer(gl) };
            gl.getExtension('WEBGL_lose_context')?.loseContext();
        }
    } catch {
        // no webgl here: the site shows its own error
    }
    return probed || NONE;
};

export const isWebGLAvailable = () => probeWebGL().available;
