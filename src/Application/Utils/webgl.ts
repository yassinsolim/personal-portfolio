import { readRenderer } from './gpuClass';

type Probe = { available: boolean; renderer: string; vendor: string };

let probed: Probe | null = null;

// one throwaway context tells everyone who asks before the renderer exists:
// each new one takes about 80 ms, all of it before the first paint
export const probeWebGL = (): Probe => {
    if (probed) return probed;
    probed = { available: false, renderer: '', vendor: '' };
    try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
        if (gl) {
            probed = { available: true, ...readRenderer(gl) };
            gl.getExtension('WEBGL_lose_context')?.loseContext();
        }
    } catch {
        // no webgl here: the site shows its own error
    }
    return probed;
};

export const isWebGLAvailable = () => probeWebGL().available;
