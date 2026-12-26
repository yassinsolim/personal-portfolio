import * as THREE from 'three';
import { afterFrame } from '../Racing/slicing';

const PROGRAMS_PER_FRAME = 6;

// three's types leave isReady out
type Program = THREE.WebGLProgram & { isReady(): boolean };

const read = new WeakSet<Program>();

// the first time three draws with a program it reads back its info log and
// uniform locations, which stalls, and forty at once made one long frame. a
// few a frame instead, and none still linking: reading those waits for them
export const readPrograms = async (renderer: THREE.WebGLRenderer) => {
    const all = (renderer.info.programs || []) as Program[];
    const programs = all.filter((program) => !read.has(program) && program.isReady());
    for (let i = 0; i < programs.length; i += PROGRAMS_PER_FRAME) {
        programs.slice(i, i + PROGRAMS_PER_FRAME).forEach((program) => {
            program.getUniforms();
            program.getAttributes();
            read.add(program);
        });
        await afterFrame();
    }
};
