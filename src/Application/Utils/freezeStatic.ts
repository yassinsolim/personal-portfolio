import * as THREE from 'three';

// nothing under here moves again: three stops composing its matrices every
// frame. set matrixAutoUpdate back on a part that does move
export const freezeStatic = (root: THREE.Object3D) => {
    root.traverse((object) => {
        if (object.name === 'nordschleife-collider-ray-debug') return;
        object.updateMatrix();
        object.matrixAutoUpdate = false;
    });
    root.updateMatrixWorld(true);
};
