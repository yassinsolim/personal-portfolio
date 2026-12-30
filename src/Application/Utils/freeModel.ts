import * as THREE from 'three';

type Part = THREE.BufferGeometry | THREE.Texture;

const partsOf = (model: THREE.Object3D, visit: (part: Part) => void) => {
    model.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        visit(mesh.geometry);
        [mesh.material].flat().forEach((material) => {
            Object.values(material).forEach((value) => {
                if (value instanceof THREE.Texture && !value.isRenderTargetTexture) visit(value);
            });
        });
    });
};

// a model that won't show again leaves the gpu, except for what a model in
// keep still draws with (the copies of a car share geometry and textures).
// anything else that was shared is uploaded again when it next draws. its
// materials aren't disposed: that drops their programs, which the next car
// shares, and it linked them all again (over a second on direct3d)
export const freeModel = (model: THREE.Object3D, keep: THREE.Object3D[] = []) => {
    const kept = new Set<object>();
    keep.forEach((other) => partsOf(other, (part) => kept.add(part)));
    partsOf(model, (part) => {
        if (!kept.has(part)) part.dispose();
    });
};
