// the garage's interior color: what a saved or shared look may hold, which
// materials of every shipped car it recolours, and that stock comes back
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import './ts-hooks.mjs';

const { applyCarLook } = await import('../../src/Application/Racing/Garage/carLook.ts');
const { matte, upholsteryOf } = await import('../../src/Application/Racing/Garage/interior.ts');
const { TRIMS, cutUpholstery } = await import('../../src/Application/Racing/Garage/upholsteryCut.ts');
const { toCheapCarMaterial } = await import('../../src/Application/Racing/Visuals/cheapMaterials.ts');
const { STOCK_LOOK, sanitizeLook, encodeLook, decodeLook } = await import(
    '../../src/Application/Racing/Garage/garage.ts'
);
const { carOptions } = await import('../../src/Application/carOptions.ts');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('a look keeps a valid interior color and drops anything else', () => {
    assert.equal(sanitizeLook({ interiorColor: '#9E5B31' }).interiorColor, '#9e5b31');
    // looks saved before the interior color existed
    assert.equal(sanitizeLook({ paint: '#112233' }).interiorColor, null);
    for (const junk of [
        null,
        undefined,
        '',
        'red',
        '#fff',
        '#12345g',
        '#1234567',
        '9e5b31',
        '__proto__',
        'constructor',
        0x9e5b31,
        {},
        ['#9e5b31'],
    ]) {
        assert.equal(sanitizeLook({ interiorColor: junk }).interiorColor, null, String(junk));
    }
    sanitizeLook(JSON.parse('{"__proto__": {"interiorColor": "#ff0000"}}'));
    assert.equal({}.interiorColor, undefined);
    assert.equal(
        sanitizeLook(JSON.parse('{"__proto__": {"interiorColor": "#ff0000"}}')).interiorColor,
        null
    );
});

test('a shared look code carries the interior color', () => {
    const plain = { ...STOCK_LOOK, paint: '#4b1d6e', ride: -0.5 };
    for (const look of [
        { ...plain, interiorColor: '#dfd6c7' },
        { ...plain, interiorColor: '#dfd6c7', spoiler: 'wing', wingAngle: 0.5 },
        plain,
    ]) {
        assert.deepEqual(decodeLook(encodeLook(look)), sanitizeLook(look));
    }
    // a code from a client without interior colors
    assert.equal(decodeLook('4b1d6e.0....0.-5').interiorColor, null);
    assert.equal(decodeLook('4b1d6e.0....0.-5..nothex').interiorColor, null);
});

// the mesh and material names GLTFLoader gives a model, off the file's json
const partsOf = (file) => {
    const fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(20);
    fs.readSync(fd, head, 0, 20, 0);
    const json = Buffer.alloc(head.readUInt32LE(12));
    fs.readSync(fd, json, 0, json.length, 20);
    fs.closeSync(fd);
    const gltf = JSON.parse(json.toString('utf8'));
    return gltf.nodes
        .filter((node) => node.mesh !== undefined)
        .flatMap((node) => {
            const mesh = gltf.meshes[node.mesh];
            return mesh.primitives.map((primitive) => ({
                // parts of a split mesh keep the mesh's name, not the node's
                mesh: THREE.PropertyBinding.sanitizeNodeName(
                    (mesh.primitives.length === 1 && node.name) || mesh.name || ''
                ),
                material: gltf.materials?.[primitive.material]?.name || '',
            }));
        });
};

const NEVER =
    /display|dashscreen|screen|lcd|glass|win_int|window|decal|symbol|badge|hazard|affalterbach|plate|carpaint|body_?paint|tire|tyre|brake|caliper|light|chrome|mirror|emissive/i;

for (const car of carOptions) {
    test(`${car.id}: the cabin takes a color, its screens, glass and body don't`, () => {
        const full = path.join(root, 'static', car.modelPath);
        const files = ['.glb', '.lite.glb', '.close.glb', '.ktx2.glb', '.lite.ktx2.glb', '.close.ktx2.glb']
            .map((end) => full.replace(/\.glb$/, end))
            .filter((file) => fs.existsSync(file));
        assert.ok(files.length > 0, `no model at ${full}`);
        for (const file of files) {
            const tinted = partsOf(file).filter((part) =>
                upholsteryOf(car.id, part.material, part.mesh)
            );
            assert.ok(tinted.length > 0, `${path.basename(file)} has no upholstery`);
            for (const { material } of tinted) assert.doesNotMatch(material, NEVER);
        }
    });
}

test('every car says where its upholstery is', () => {
    for (const { id } of carOptions) assert.ok(TRIMS[id], id);
});

const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const middleOf = (mesh) => {
    // the halves share their vertices, so only the listed ones count
    const { index, attributes } = mesh.geometry;
    const bounds = new THREE.Box3();
    for (let i = 0; i < index.count; i++)
        bounds.expandByPoint(new THREE.Vector3().fromBufferAttribute(attributes.position, index.getX(i)));
    return bounds.getCenter(new THREE.Vector3());
};

test('one leather for the whole cabin colors the seat, not the dash or the wheel', () => {
    const leather = new THREE.MeshPhongMaterial({ name: 'Leather Black', color: '#202020' });
    const seat = box(0.4, 0.1, 0.3, 0.35, 0.3, -0.1);
    const dash = box(1.2, 0.2, 0.3, 0, 0.75, 0.6);
    const cabin = new THREE.Mesh(mergeGeometries([seat, dash]), leather);
    const airbag = new THREE.Mesh(box(0.1, 0.1, 0.05, 0.35, 0.5, 0), leather);
    const steering = new THREE.Group().add(airbag);
    steering.name = 'race-steering';
    const model = new THREE.Group().add(cabin, steering);
    const drawn = () => {
        let count = 0;
        model.traverse((child) => (count += child.geometry?.index.count ?? 0));
        return count;
    };
    const whole = drawn();
    cutUpholstery(model, CAR);
    cutUpholstery(model, CAR);
    assert.equal(drawn(), whole);
    const trims = model.children.filter((child) => child.name.endsWith('-trim'));
    assert.equal(trims.length, 1);
    assert.ok(middleOf(cabin).distanceTo(new THREE.Vector3(0.35, 0.3, -0.1)) < 1e-6);
    assert.ok(middleOf(trims[0]).distanceTo(new THREE.Vector3(0, 0.75, 0.6)) < 1e-6);

    applyCarLook(model, CAR, { ...STOCK_LOOK, interiorColor: '#a61c28' });
    assert.equal(cabin.material.color.getHexString(), 'a61c28');
    assert.equal(trims[0].material.color.getHexString(), '202020');
    assert.equal(airbag.material.color.getHexString(), '202020');
});

test('a panel across the line is cut there', () => {
    const leather = new THREE.MeshPhongMaterial({ name: 'Leather Black' });
    // a door card and the pillar over it in one flat piece
    const card = new THREE.Mesh(box(0.02, 0.6, 0.4, 0.75, 0.68, -0.1), leather);
    const model = new THREE.Group().add(card);
    cutUpholstery(model, CAR);
    const height = (mesh, most) => {
        const { index, attributes } = mesh.geometry;
        const ys = Array.from(index.array, (i) => attributes.position.getY(i));
        return most(...ys);
    };
    const { sill } = TRIMS[CAR];
    assert.ok(Math.abs(height(card, Math.max) - sill) < 1e-6);
    assert.ok(Math.abs(height(model.children[1], Math.min) - sill) < 1e-6);
});

test('leather is matte on a weak gpu', () => {
    const leather = toCheapCarMaterial(new THREE.MeshStandardMaterial({ roughness: 0.1, metalness: 1 }), null);
    matte(leather);
    assert.ok(leather.reflectivity <= 0.04);
    assert.ok(leather.shininess <= 10);
    assert.ok(leather.specular.r <= 0.1);
});

test('a picked color is no shinier than leather', () => {
    const seat = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ name: 'Leather Black', roughness: 0.2, metalness: 0.9 })
    );
    applyCarLook(new THREE.Group().add(seat), CAR, { ...STOCK_LOOK, interiorColor: '#dfd6c7' });
    assert.ok(seat.material.roughness >= 0.72);
    assert.ok(seat.material.metalness <= 0.08);
});

test('an unlisted car only recolours what is named after upholstery', () => {
    for (const id of ['some-new-car', '__proto__', 'constructor']) {
        assert.ok(upholsteryOf(id, 'Seat_Leather', 'seat'));
        assert.equal(upholsteryOf(id, 'CarPaint', 'body'), null);
        assert.equal(upholsteryOf(id, 'Leather_Badge', 'seat'), null);
        assert.equal(upholsteryOf(id, 'black', 'body'), null);
        assert.equal(upholsteryOf(id, '', ''), null);
    }
});

// two cars off one gltf share their materials
const cabin = () => {
    const map = new THREE.DataTexture(new Uint8Array([30, 30, 30, 255]), 1, 1);
    const leather = new THREE.MeshStandardMaterial({
        name: 'Leather Black',
        color: '#c0c0c0',
        metalness: 0.7,
        map,
    });
    const alcantara = new THREE.MeshStandardMaterial({
        name: 'Alcantara Black',
        color: '#0a0a0a',
        metalness: 0.6,
    });
    const display = new THREE.MeshStandardMaterial({ name: 'Display', map });
    const materials = { leather, alcantara, display };
    const build = () => {
        const model = new THREE.Group();
        const meshes = {};
        for (const [key, material] of Object.entries(materials)) {
            meshes[key] = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
            meshes[key].name = key;
            model.add(meshes[key]);
        }
        return { model, meshes };
    };
    return { materials, build };
};
const state = (material) => ({
    color: material.color.getHexString(),
    metalness: material.metalness,
    roughness: material.roughness,
    map: material.map,
    program: material.customProgramCacheKey(),
});
const CAR = 'mercedes-gt63s-edition-one';

test('a color goes on one car only, changes, and comes off without a trace', () => {
    const { materials, build } = cabin();
    const before = Object.fromEntries(
        Object.entries(materials).map(([key, material]) => [key, state(material)])
    );
    const { model, meshes } = build();
    const other = build();
    const look = (interiorColor) => applyCarLook(model, CAR, { ...STOCK_LOOK, interiorColor });

    look(null);
    assert.equal(meshes.leather.material, materials.leather);

    look('#7a1622');
    const tinted = meshes.leather.material;
    assert.equal(tinted.color.getHexString(), '7a1622');
    assert.equal(tinted.map, materials.leather.map);
    assert.equal(meshes.alcantara.material.color.getHexString(), '7a1622');
    assert.ok(meshes.alcantara.material.metalness < 0.6);
    assert.equal(meshes.display.material, materials.display);
    const oxblood = tinted.customProgramCacheKey();
    assert.notEqual(oxblood, before.leather.program);

    // a second pick reuses the compiled program
    look('#dfd6c7');
    assert.equal(meshes.leather.material.color.getHexString(), 'dfd6c7');
    assert.equal(meshes.leather.material.customProgramCacheKey(), oxblood);

    look(null);
    for (const key of Object.keys(materials)) {
        assert.deepEqual(state(meshes[key].material), before[key], key);
        assert.deepEqual(state(materials[key]), before[key], `shared ${key}`);
        assert.equal(other.meshes[key].material, materials[key]);
    }
});

test('a weak gpu keeps the color under its sky reflection, and gets it back at stock', () => {
    const leather = new THREE.MeshPhongMaterial({ name: 'Leather Black', reflectivity: 0.5 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), leather);
    const model = new THREE.Group().add(seat);
    applyCarLook(model, CAR, { ...STOCK_LOOK, interiorColor: '#a61c28' });
    assert.equal(seat.material.color.getHexString(), 'a61c28');
    assert.ok(seat.material.reflectivity < 0.1);
    applyCarLook(model, CAR, { ...STOCK_LOOK, interiorColor: null });
    assert.equal(seat.material.reflectivity, 0.5);
    assert.equal(leather.reflectivity, 0.5);
});

test("the recolour finds its places in three's shaders", () => {
    const { build } = cabin();
    const { model, meshes } = build();
    applyCarLook(model, CAR, { ...STOCK_LOOK, interiorColor: '#7a1622' });
    // the full cars' shader, and the plain one weak gpus get
    for (const [name, chunks] of [
        ['physical', ['map_fragment', 'color_fragment', 'metalnessmap_fragment']],
        ['phong', ['map_fragment', 'color_fragment']],
    ]) {
        const { fragmentShader } = THREE.ShaderLib[name];
        const shader = { fragmentShader };
        meshes.leather.material.onBeforeCompile(shader);
        for (const chunk of chunks) {
            assert.ok(fragmentShader.includes(`#include <${chunk}>`), `${name} ${chunk}`);
        }
        assert.ok(!shader.fragmentShader.includes('#include <map_fragment>'), name);
        assert.ok(!shader.fragmentShader.includes('#include <color_fragment>'), name);
    }
});
