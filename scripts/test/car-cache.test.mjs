// trying cars on in the garage keeps the last few and frees the rest: the ones
// in use (on the stand, donating wheels, driven by another player, parked in
// the room) are never freed, and shared parts outlive the car that leaves
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import './dom-shim.mjs';
import './ts-hooks.mjs';

const { default: RaceVehicle } = await import(
    '../../src/Application/Racing/Vehicle/RaceVehicle.ts'
);
const { freeModel } = await import('../../src/Application/Utils/freeModel.ts');
const { carOptions } = await import('../../src/Application/carOptions.ts');

const ids = carOptions.map((option) => option.id);

const garage = ({ wheels = 'stock', inUse = [], room = null } = {}) => {
    const live = new Set();
    const freed = [];
    const vehicle = Object.create(RaceVehicle.prototype);
    Object.assign(vehicle, {
        application: { world: { car: { model: null } } },
        resources: { freeGltf: (name) => freed.push(name) },
        cachedModels: new Map(),
        carModel: null,
        closeCar: null,
        currentCarId: ids[0],
        look: { wheels },
        carsInUse: () => inUse,
    });
    const build = (id) => {
        const model = new THREE.Group();
        const geometry = new THREE.BoxGeometry();
        geometry.addEventListener('dispose', () => live.delete(id));
        live.add(id);
        model.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()));
        return model;
    };
    if (room) {
        vehicle.application.world.car.model = build(room);
        vehicle.application.world.car.model.userData.roomCarId = room;
    }
    const show = (id) => {
        if (!vehicle.cachedModels.has(id)) vehicle.cachedModels.set(id, build(id));
        vehicle.currentCarId = id;
        vehicle.carModel = vehicle.cachedModels.get(id);
        vehicle.trimModels();
    };
    return { vehicle, show, live, freed };
};

test('cycling all 21 cars twice keeps three of them on the gpu', () => {
    const { vehicle, show, live, freed } = garage();
    for (const id of [...ids, ...ids]) {
        show(id);
        assert.ok(vehicle.cachedModels.size <= 3, `${vehicle.cachedModels.size} cached`);
        assert.ok(live.size <= 3, `${live.size} live`);
        assert.ok(live.has(id), `${id} is on the stand`);
    }
    // the parsed files go too, they hold most of the heap
    assert.equal(freed.length, ids.length * 2 - 3);
});

test('a wheel donor and another player\'s car stay while others cycle', () => {
    const { show, live } = garage({ wheels: ids[1], inUse: [ids[2]] });
    [ids[1], ids[2], ...ids.slice(3)].forEach(show);
    assert.ok(live.has(ids[1]), 'wheel donor');
    assert.ok(live.has(ids[2]), 'other player');
});

test('the parsed file of the car in the room is kept', () => {
    const { show, freed } = garage({ room: ids[0] });
    ids.forEach(show);
    const name = carOptions[0].resourceName;
    assert.ok(!freed.includes(name));
    assert.ok(freed.includes(carOptions[1].resourceName));
});

test('freeing a car leaves what another one still draws with', () => {
    const disposed = [];
    const part = (name, value) => {
        value.addEventListener('dispose', () => disposed.push(name));
        return value;
    };
    const geometry = part('shared geometry', new THREE.BoxGeometry());
    const map = part('shared texture', new THREE.Texture());
    const mesh = (name) =>
        new THREE.Mesh(geometry, part(name, new THREE.MeshStandardMaterial({ map })));
    const leaving = new THREE.Group().add(mesh('own material'));
    const staying = new THREE.Group().add(mesh('other material'));
    freeModel(leaving, [staying]);
    assert.deepEqual(disposed, []);
    freeModel(staying);
    // the materials go with the model. disposing them drops the programs the
    // other cars share, and the next car links them again for over a second
    assert.deepEqual(disposed.sort(), ['shared geometry', 'shared texture']);
});
