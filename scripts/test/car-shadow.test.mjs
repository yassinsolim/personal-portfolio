// the car body's stand in for the sun's shadow: the same triangles, only in
// the sun's pass, and a clone of the car still casts for itself
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import './ts-hooks.mjs';

const { default: CarShadow, useCarShadow } = await import(
    '../../src/Application/Racing/Vehicle/carShadow.ts'
);

const sun = new THREE.DirectionalLight();
useCarShadow(sun);
const frustumOf = (light) => {
    const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, -10, 10);
    camera.updateMatrixWorld(true);
    const matrix = new THREE.Matrix4().multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse
    );
    return light.shadow.getFrustum().setFromProjectionMatrix(matrix);
};
const sunPass = frustumOf(sun);
const garagePass = frustumOf(new THREE.SpotLight());

const cast = (name, x) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    mesh.name = name;
    mesh.castShadow = true;
    mesh.position.x = x;
    return mesh;
};
const build = () => {
    const pivot = new THREE.Group();
    const model = new THREE.Group();
    model.rotation.y = 0.5;
    model.position.set(0, 0.4, 0);
    const mirrored = cast('mirrored', -1);
    mirrored.scale.x = -1;
    const wheel = cast('wheel', 2);
    const hidden = cast('hidden', 3);
    hidden.visible = false;
    model.add(cast('body', 1), mirrored, wheel, hidden);
    const shadow = new CarShadow();
    pivot.add(model, shadow.root);
    shadow.build(model, new Set([wheel]));
    pivot.updateMatrixWorld(true);
    return { model, shadow };
};

test('each part casts once in the sun, and as itself for any other light', () => {
    const { model, shadow } = build();
    const stand = shadow.root.children[0];
    assert.equal(shadow.root.children.length, 1);
    const body = model.getObjectByName('body');
    const wheel = model.getObjectByName('wheel');
    assert.deepEqual(
        [stand, body, wheel].map((mesh) => mesh.intersectsFrustum(sunPass)),
        [true, false, true]
    );
    assert.deepEqual(
        [stand, body, wheel].map((mesh) => mesh.intersectsFrustum(garagePass)),
        [false, true, true]
    );
    assert.equal(model.clone().getObjectByName('body').intersectsFrustum(sunPass), true);
    shadow.clear();
    assert.equal(body.intersectsFrustum(sunPass), true);
});

test('the stand in faces outwards where the parts are, a mirrored one too', () => {
    const { model, shadow } = build();
    const stand = shadow.root.children[0];
    const { position } = stand.geometry.attributes;
    const { index } = stand.geometry;
    assert.equal(index.count, 72);
    const centers = ['body', 'mirrored'].map((name) =>
        model.getObjectByName(name).getWorldPosition(new THREE.Vector3())
    );
    const corner = (i) =>
        new THREE.Vector3().fromBufferAttribute(position, index.getX(i)).applyMatrix4(stand.matrixWorld);
    for (let i = 0; i < index.count; i += 3) {
        const triangle = new THREE.Triangle(corner(i), corner(i + 1), corner(i + 2));
        const out = triangle.getMidpoint(new THREE.Vector3()).sub(centers[i < 36 ? 0 : 1]);
        assert.ok(out.length() < 0.8);
        assert.ok(out.dot(triangle.getNormal(new THREE.Vector3())) > 0.4);
    }
});
