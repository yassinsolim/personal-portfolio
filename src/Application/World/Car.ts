import * as THREE from 'three';
import Application from '../Application';
import Resources from '../Utils/Resources';
import UIEventBus from '../UI/EventBus';
import { applyBmwM5GlassTint } from '../Utils/BmwM5GlassTint';
import { applyCarFinish } from '../Utils/CarFinish';
import { addContactShadow } from './CarContactShadow';
import { freeModel } from '../Utils/freeModel';
import { CAR_GROUND_Y, FLOOR_Y, OLD_DESK_CENTER, UNITS_PER_METRE } from './screens/layout';
import { carOptionsById, getStoredCarId } from '../carOptions';
import type { CarOption } from '../carOptions';
import { applyCarLook } from '../Racing/Garage/carLook';
import { loadLook } from '../Racing/Garage/garage';
import {
    LEGACY_LIGHT_SCALE,
    legacyColor,
    setLegacyHex,
} from '../Utils/LegacyColor';

const CAR_POSITION = new THREE.Vector3(-2400, 0, -7600);
const CAR_ROTATION = new THREE.Euler(0, -Math.PI / 2, 0);
const CAR_ENV_INTENSITY = 0.95;
const TOYOTA_CROWN_ID = 'toyota-crown-platinum';
const BMW_F90_M5_COMPETITION_ID = 'bmw-f90-m5-competition';
const BMW_M8_COMPETITION_COUPE_ID = 'bmw-m8-competition-coupe';
const MERCEDES_GT63S_EDITION_ONE_ID = 'mercedes-gt63s-edition-one';
const KEEP_EXPORT_MATERIALS = new Set([
    'amg-one',
    'amg-c43-coupe',
    MERCEDES_GT63S_EDITION_ONE_ID,
    'lamborghini-huracan',
    'lamborghini-aventador-s',
    'ferrari-laferrari',
    'mclaren-p1',
    'porsche-918-spyder',
    'bugatti-chiron-super-sport',
    'koenigsegg-jesko',
    'pagani-huayra',
    'mclaren-senna',
    'ferrari-sf90-stradale',
    'aston-martin-valkyrie',
    'toyota-supra-mk4',
]);
const BODY_BLUE = legacyColor(0x050f2f);
const BMW_M8_FROZEN_MARINA_BAY_BLUE = legacyColor(0x040924);
const BMW_F90_M5_METALLIC_MARINA_BAY_BLUE = legacyColor(0x040924);
const TOYOTA_CROWN_GRAY = legacyColor(0x8f9296);
const TOYOTA_CROWN_SCALE = 0.95;
const TOYOTA_CROWN_ROTATION_OFFSET = Math.PI / 2;
const TOYOTA_CROWN_POSITION_OFFSET = new THREE.Vector3(400, 0, 0);
const TOYOTA_CROWN_BACK_SHIFT = 1 / 6;
const TOYOTA_CROWN_FORWARD_SHIFT = -0.5;
const TOYOTA_CROWN_DESK_WIDTH_SHIFT = 0.15;
const MOBILE_MAX_WIDTH = 768;
const MOBILE_CAR_BACK_SHIFT = 0.12;
const WHEEL_SILVER = legacyColor(0xcfd3da);
// the tyres sit 11 units under the room floor (see CAR_GROUND_Y). the contact
// shadow goes about 3 mm above the floor: from the tyres it sat under it and
// only showed through the depth bias, which breaks up into streaks
const SHADOW_FLOOR_GAP = 8;

export default class Car {
    application: Application;
    scene: THREE.Scene;
    resources: Resources;
    camera: THREE.PerspectiveCamera;
    raycaster: THREE.Raycaster;
    model: THREE.Group | null;
    currentCarId: string;
    loadingPromises: Map<string, Promise<THREE.Group>>;
    private studioLights: Array<{ light: THREE.Light; base: number }> = [];

    constructor() {
        this.application = new Application();
        this.scene = this.application.scene;
        this.resources = this.application.resources;
        this.camera = this.application.camera.instance;
        this.raycaster = new THREE.Raycaster();
        this.model = null;
        this.currentCarId = getStoredCarId();
        this.loadingPromises = new Map();

        this.setModel(this.currentCarId);
        this.addLights();
        this.setupInteraction();
        this.setupCarSwitcher();
    }

    setupCarSwitcher() {
        UIEventBus.on('carChange', (carId: string) => {
            if (!carId || carId === this.currentCarId) return;
            if (!carOptionsById[carId]) return;
            this.currentCarId = carId;
            // out of sight during the race and the garage: the room gets its
            // car when it's back, not every car that was tried on the way
            if (!this.application.world?.raceManager?.active) this.setModel(carId);
        });
        // ahead of RaceTransition's handler, which dresses the car
        UIEventBus.on('raceMode:changed', (state: { active?: boolean } | undefined) => {
            if (state?.active || this.model?.userData.roomCarId === this.currentCarId) return;
            this.setModel(this.currentCarId);
        });
    }

    setModel(carId: string) {
        const car = this.getPreparedCar(carId);
        if (car) {
            this.swapCar(car);
            return;
        }

        this.loadCarModel(carId);
    }

    // the last car leaves the gpu. its file goes too, unless the race still
    // has that car ready: it lets go of it itself (RaceVehicle.trimModels)
    freeCar(last: THREE.Group, next: THREE.Group) {
        const raced = this.application.world?.raceManager?.vehicle.cachedModels;
        const keep = [next, ...(raced ? raced.values() : [])];
        freeModel(last, keep);
        const lastId = last.userData.roomCarId as string;
        if (!raced?.has(lastId)) {
            this.resources.freeGltf(carOptionsById[lastId].resourceName, keep);
        }
    }

    swapCar(car: THREE.Group) {
        const last = this.model;
        if (last && last !== car) {
            this.scene.remove(last);
            this.freeCar(last, car);
        }

        this.model = car;
        this.scene.add(car);
        // the saved paint straight away; rims, the kit and the cabin need the
        // race's prepared car (RaceTransition.dressRoomCar)
        applyCarLook(car, this.currentCarId, {
            ...loadLook(this.currentCarId),
            wheels: 'stock',
            spoiler: 'none',
            ride: 0,
            // the cut that keeps the dash stock is made with that car too
            interiorColor: null,
        });
        UIEventBus.dispatch('car:roomModelReady', this.currentCarId);
    }

    // the car on the floor, once it's the picked one
    ensureCarModel(carId: string): Promise<THREE.Group | null> {
        const loading = this.loadingPromises.get(carId);
        if (loading) {
            return loading.catch(() => null);
        }
        return Promise.resolve(
            this.model?.userData.roomCarId === carId ? this.model : null
        );
    }

    swapCarIfCurrent(carId: string, car: THREE.Group) {
        if (this.currentCarId !== carId) return;
        this.swapCar(car);
    }

    loadCarModel(carId: string) {
        const carOption = carOptionsById[carId];
        if (!carOption) return;

        const existing = this.loadingPromises.get(carId);
        if (existing) {
            existing
                .then((car) => this.swapCarIfCurrent(carId, car))
                .catch(() => {});
            return;
        }

        const loadPromise = new Promise<THREE.Group>((resolve, reject) => {
            // ktx2 when the decoder works, same as the preloaded cars
            this.resources.loadModel(
                carOption.modelPath,
                (gltf) => {
                    this.resources.items.gltfModel[carOption.resourceName] = gltf;
                    const car = gltf.scene.clone(true);
                    this.cloneMaterials(car);
                    this.prepareCarModel(car, carOption);
                    resolve(car);
                },
                reject
            );
        });

        this.loadingPromises.set(carId, loadPromise);

        loadPromise
            .then((car) => this.swapCarIfCurrent(carId, car))
            .catch(() => {})
            .finally(() => {
                this.loadingPromises.delete(carId);
            });
    }

    getPreparedCar(carId: string) {
        if (this.model?.userData.roomCarId === carId) return this.model;

        const carOption = carOptionsById[carId];
        if (!carOption) return null;

        const gltf = this.resources.items.gltfModel[carOption.resourceName];
        if (!gltf) return null;

        const car = gltf.scene.clone(true);
        this.cloneMaterials(car);
        this.prepareCarModel(car, carOption);

        return car;
    }

    prepareCarModel(car: THREE.Group, carOption: CarOption) {
        car.userData.roomCarId = carOption.id;
        const scale = this.getCarScale(car, carOption) * this.getCarScaleFactor(
            carOption
        );
        car.scale.setScalar(scale);
        car.rotation.copy(this.getCarRotation(carOption));
        this.applyEnvironment(car);
        this.applyTextureQuality(car);
        this.applyMaterialStyling(car, carOption);
        applyCarFinish(car, carOption);

        car.updateMatrixWorld(true);

        // Drop the car to the ground plane using exact vertex bounds (rotated
        // child nodes like dihedral doors inflate imprecise AABB corners by
        // 20+ cm) and tire-column contact (ignoring stray origin vertices)
        const bbox = new THREE.Box3().setFromObject(car, true);
        // Some models (e.g., Toyota) have their geometry offset from origin.
        const pivotOffset = this.getPivotOffset(bbox, carOption);
        const groundY = this.getGroundYFromScene();
        const contactBottom =
            this.getWheelGroundBottom(car, carOption) ?? bbox.min.y;
        const groundOffset = groundY - contactBottom;

        car.position.set(CAR_POSITION.x, groundOffset, CAR_POSITION.z);
        if (pivotOffset) {
            car.position.sub(pivotOffset);
        }
        car.updateMatrixWorld(true);

        const size = new THREE.Vector3();
        bbox.getSize(size);

        const forward = new THREE.Vector3();
        car.getWorldDirection(forward);
        forward.y = 0;
        if (forward.lengthSq() > 0) {
            forward.normalize();
        }
        const backward = forward.clone().multiplyScalar(-1);
        const carLength =
            Math.abs(backward.x) * size.x +
            Math.abs(backward.y) * size.y +
            Math.abs(backward.z) * size.z;
        const shiftDistance = (1 / 3) * carLength;
        const shiftDirection =
            carOption.id === TOYOTA_CROWN_ID ? forward : backward;

        car.position.addScaledVector(shiftDirection, shiftDistance);
        if (carOption.id === TOYOTA_CROWN_ID) {
            car.position.addScaledVector(
                backward,
                carLength * TOYOTA_CROWN_BACK_SHIFT
            );
            const deskCenter = this.getDeskCenter();
            const toDesk = deskCenter.sub(car.position);
            toDesk.y = 0;
            if (toDesk.lengthSq() > 0) {
                toDesk.normalize();
            }
            const left = new THREE.Vector3().crossVectors(
                toDesk,
                new THREE.Vector3(0, 1, 0)
            );
            if (left.lengthSq() > 0) {
                left.normalize();
            }
            const deskWidth =
                Math.abs(toDesk.x) * size.x +
                Math.abs(toDesk.y) * size.y +
                Math.abs(toDesk.z) * size.z;
            car.position.addScaledVector(
                toDesk,
                deskWidth * TOYOTA_CROWN_DESK_WIDTH_SHIFT
            );
            car.position.addScaledVector(
                left,
                carLength * TOYOTA_CROWN_FORWARD_SHIFT
            );
        }
        car.position.add(this.getCarPositionOffset(carOption));
        const mobileShiftFactor = this.getMobileCarBackShiftFactor();
        if (mobileShiftFactor) {
            car.position.addScaledVector(
                shiftDirection,
                carLength * mobileShiftFactor
            );
        }

        car.traverse((child) => {
            if (child instanceof THREE.Mesh) {
                child.castShadow = true;
                child.receiveShadow = true;
            }
        });
        addContactShadow(
            this.application.renderer.instance,
            car,
            groundY,
            FLOOR_Y + SHADOW_FLOOR_GAP - groundY
        );
    }

    cloneMaterials(car: THREE.Object3D) {
        car.traverse((child) => {
            if (child instanceof THREE.Mesh) {
                if (Array.isArray(child.material)) {
                    child.material = child.material.map((material) =>
                        material.clone()
                    );
                } else if (child.material) {
                    child.material = child.material.clone();
                }
            }
        });
    }

    getCarScale(car: THREE.Object3D, carOption: CarOption) {
        return (UNITS_PER_METRE * carOption.lengthMeters) / this.getModelLength(car);
    }

    getModelLength(model: THREE.Object3D) {
        const bbox = new THREE.Box3().setFromObject(model, true);
        const size = new THREE.Vector3();
        bbox.getSize(size);
        return Math.max(size.x, size.y, size.z);
    }

    // lowest vertex under each mapped wheel corner (matching RaceVehicle's
    // getGeometricContactBottom so room and race sit on the same contact
    // patches and stray body vertices below the tires cannot float the car)
    getWheelGroundBottom(car: THREE.Object3D, carOption: CarOption) {
        const map = carOption.race.wheelNodeMap;
        if (!map) return null;
        const normalize = (value: string) =>
            value.toLowerCase().replace(/[^a-z0-9]+/g, '');
        const findWheel = (hints?: string[]): THREE.Object3D | null => {
            if (!hints?.length) return null;
            const lowered = hints.map((h) => h.toLowerCase());
            const normed = lowered.map(normalize);
            let exact: THREE.Object3D | null = null;
            let partial: THREE.Object3D | null = null;
            car.traverse((child) => {
                if (exact || !child.name) return;
                const name = child.name.toLowerCase();
                const norm = normalize(name);
                for (let i = 0; i < lowered.length; i++) {
                    if (name === lowered[i] || (normed[i] && norm === normed[i])) {
                        exact = child;
                        return;
                    }
                    if (
                        !partial &&
                        (name.includes(lowered[i]) ||
                            (normed[i] && norm.includes(normed[i])))
                    ) {
                        partial = child;
                    }
                }
            });
            return exact || partial;
        };

        const wheelNodes = [
            map.frontLeft,
            map.frontRight,
            map.rearLeft,
            map.rearRight,
        ]
            .map(findWheel)
            .filter((node): node is THREE.Object3D => Boolean(node));
        if (wheelNodes.length < 2) return null;

        const columns: Array<{
            x: number;
            z: number;
            top: number;
            half: number;
            min: number;
        }> = [];
        const box = new THREE.Box3();
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        const expectedRadius =
            carOption.race.wheelRadiusMeters *
            UNITS_PER_METRE *
            this.getCarScaleFactor(carOption);

        wheelNodes.forEach((node) => {
            box.setFromObject(node, true);
            if (box.isEmpty()) return;
            box.getCenter(center);
            box.getSize(size);
            const radius = Math.max(
                Math.max(size.x, size.y, size.z) * 0.5,
                expectedRadius * 0.85
            );
            columns.push({
                x: center.x,
                z: center.z,
                top: center.y,
                half: radius * 1.25,
                min: Infinity,
            });
        });
        if (columns.length < 2) return null;

        const point = new THREE.Vector3();
        car.traverse((child) => {
            if (!(child instanceof THREE.Mesh) || !child.visible) return;
            if (/shadow/i.test(child.name)) return;
            const material = child.material;
            if (!Array.isArray(material) && material?.transparent) return;
            const position = child.geometry?.getAttribute('position');
            if (!position) return;
            box.setFromObject(child, true);
            const near = columns.filter(
                (col) =>
                    box.min.y < col.top &&
                    box.max.x >= col.x - col.half &&
                    box.min.x <= col.x + col.half &&
                    box.max.z >= col.z - col.half &&
                    box.min.z <= col.z + col.half
            );
            if (!near.length) return;
            for (let i = 0; i < position.count; i++) {
                point
                    .fromBufferAttribute(position, i)
                    .applyMatrix4(child.matrixWorld);
                near.forEach((col) => {
                    if (
                        point.y < col.min &&
                        Math.abs(point.x - col.x) <= col.half &&
                        Math.abs(point.z - col.z) <= col.half
                    ) {
                        col.min = point.y;
                    }
                });
            }
        });

        const bottoms = columns
            .map((col) => col.min)
            .filter((y) => Number.isFinite(y));
        if (bottoms.length < 2) return null;
        return Math.min(...bottoms);
    }

    getCarRotation(carOption: CarOption) {
        const rotation = CAR_ROTATION.clone();
        if (carOption.id === TOYOTA_CROWN_ID) {
            rotation.y += TOYOTA_CROWN_ROTATION_OFFSET;
        }
        return rotation;
    }

    getCarScaleFactor(carOption: CarOption) {
        if (carOption.id === TOYOTA_CROWN_ID) return TOYOTA_CROWN_SCALE;
        return 1;
    }

    getCarPositionOffset(carOption: CarOption) {
        if (carOption.id === TOYOTA_CROWN_ID) {
            return TOYOTA_CROWN_POSITION_OFFSET.clone();
        }
        return new THREE.Vector3();
    }

    getMobileCarBackShiftFactor() {
        return this.application.sizes.width < MOBILE_MAX_WIDTH
            ? MOBILE_CAR_BACK_SHIFT
            : 0;
    }

    getPivotOffset(bbox: THREE.Box3, carOption: CarOption) {
        if (carOption.id !== TOYOTA_CROWN_ID) return null;
        const center = new THREE.Vector3();
        bbox.getCenter(center);
        center.y = 0;
        return center;
    }

    // where the old computer model sat: the toyota crown is placed from it
    getDeskCenter() {
        return OLD_DESK_CENTER.clone();
    }

    applyEnvironment(car: THREE.Object3D) {
        const envMap =
            this.resources.items.cubeTexture.environmentMapTexture ||
            undefined;
        if (!envMap) return;
        envMap.colorSpace = THREE.SRGBColorSpace;
        car.traverse((child) => {
            if (
                child instanceof THREE.Mesh &&
                child.material &&
                !Array.isArray(child.material)
            ) {
                const material = child.material as THREE.MeshStandardMaterial;
                material.envMap = envMap;
                material.envMapIntensity = CAR_ENV_INTENSITY;
                material.needsUpdate = true;
            }
        });
    }

    applyTextureQuality(car: THREE.Object3D) {
        const renderer = this.application.renderer?.instance;
        const maxAnisotropy = renderer?.capabilities?.getMaxAnisotropy
            ? renderer.capabilities.getMaxAnisotropy()
            : 1;
        const anisotropy = Math.min(8, maxAnisotropy);

        car.traverse((child) => {
            if (
                !(child instanceof THREE.Mesh) ||
                !child.material ||
                Array.isArray(child.material)
            ) {
                return;
            }
            const material = child.material as THREE.MeshStandardMaterial;
            const maps = [
                material.map,
                material.normalMap,
                material.roughnessMap,
                material.metalnessMap,
                material.alphaMap,
                material.emissiveMap,
                material.aoMap,
            ];
            maps.forEach((map) => {
                if (!map) return;
                map.anisotropy = anisotropy;
                map.needsUpdate = true;
            });
        });
    }

    applyMaterialStyling(car: THREE.Object3D, carOption: CarOption) {
        // these come finished from their exports; the name rules below would
        // turn the p1's rims (a material called 'material') blue
        if (KEEP_EXPORT_MATERIALS.has(carOption.id)) {
            return;
        }

        const defaultBodyNames = new Set([
            'body_color',
            'piano_black',
            'piano_black_0',
            'piano_black_1',
            'piano_black_2',
            'black',
            'black_m_nc_black_0',
            'black_under_black_0',
            'material',
            'mizo',
        ]);
        const toyotaBodyNames = new Set(['body']);
        const bmwM5BodyNames = new Set([...defaultBodyNames, 'bmat_m5_metallic1']);
        const bmwM8BodyNames = new Set(['bbmw_m8competition_2020paint_material1']);
        const isToyotaCrown = carOption.id === TOYOTA_CROWN_ID;
        const isBmwM5 = carOption.id === BMW_F90_M5_COMPETITION_ID;
        const isBmwM8 = carOption.id === BMW_M8_COMPETITION_COUPE_ID;
        const bodyNames = isToyotaCrown
            ? toyotaBodyNames
            : isBmwM8
            ? bmwM8BodyNames
            : isBmwM5
            ? bmwM5BodyNames
            : defaultBodyNames;
        const bodyColor = isToyotaCrown
            ? TOYOTA_CROWN_GRAY
            : isBmwM8
            ? BMW_M8_FROZEN_MARINA_BAY_BLUE
            : isBmwM5
            ? BMW_F90_M5_METALLIC_MARINA_BAY_BLUE
            : BODY_BLUE;
        const bodyMetalness = isBmwM8 ? 0.85 : 1;
        const bodyRoughness = isBmwM8 ? 0.38 : isBmwM5 ? 0.12 : 0.18;
        const bodyEnvMapIntensity = isBmwM8 ? 0.85 : isBmwM5 ? 1.35 : 1.1;
        const preserveWheelMaterials = isBmwM8;

        const carbonNames = ['carbon', 'carbon_0', 'parts', 'side_wing_carbon_0'];
        const windowNames = [
            'window',
            'window_0',
            'window_1',
            'window_b',
            'light_glass_window_0',
        ];
        const wheelNames = [
            'wheel',
            'wheel_0',
            'wheel_d',
            'wheel_d_0',
            'brake_disc',
        ];
        const tireNames = ['tread', 'tread_0', 'rubber_side', 'rubber_side_0'];
        const silverTrimNames = [
            'light_line_metalic_silver_0',
            'light_block_metalic_silver_0',
            'metalic_silver',
        ];

        car.traverse((child) => {
            if (
                child instanceof THREE.Mesh &&
                child.material &&
                !Array.isArray(child.material)
            ) {
                const material = child.material as THREE.MeshStandardMaterial;
                const name = material.name.toLowerCase();

                if (bodyNames.has(name)) {
                    if (isBmwM8) {
                        material.map = null;
                    }
                    material.color.copy(bodyColor);
                    material.metalness = bodyMetalness;
                    material.roughness = bodyRoughness;
                    material.envMapIntensity = bodyEnvMapIntensity;
                } else if (carbonNames.some((n) => name.includes(n))) {
                    material.color.multiplyScalar(0.6);
                    material.metalness = 0.1;
                    material.roughness = 0.35;
                } else if (windowNames.some((n) => name.includes(n))) {
                    setLegacyHex(material.color, 0x000000);
                    material.metalness = 0.2;
                    material.roughness = 0.12;
                    material.opacity = 0.45;
                    material.transparent = true;
                    material.envMapIntensity = 0.5;
                } else if (
                    !preserveWheelMaterials &&
                    wheelNames.some((n) => name.includes(n))
                ) {
                    material.color.copy(WHEEL_SILVER);
                    material.metalness = 1;
                    material.roughness = 0.1;
                    material.envMapIntensity = 1.5;
                } else if (tireNames.some((n) => name.includes(n))) {
                    setLegacyHex(material.color, 0x111111);
                    material.metalness = 0.05;
                    material.roughness = 0.9;
                } else if (silverTrimNames.some((n) => name.includes(n))) {
                    material.color.copy(WHEEL_SILVER);
                    material.metalness = 1;
                    material.roughness = 0.12;
                    material.envMapIntensity = 1.4;
                }
                material.needsUpdate = true;
            }
        });

        if (isBmwM5) {
            applyBmwM5GlassTint(car);
        }
    }

    // a constant, not the lowest mesh in the scene: the car must not move
    // when the room does (the race handoff maps through its matrix)
    getGroundYFromScene() {
        return CAR_GROUND_Y;
    }

    addLights() {
        const hemiLight = new THREE.HemisphereLight(
            0xffffff,
            legacyColor(0x2a2a2a),
            0.55 * LEGACY_LIGHT_SCALE
        );
        hemiLight.position.set(0, 6000, 0);

        const keyLight = new THREE.DirectionalLight(
            0xffffff,
            LEGACY_LIGHT_SCALE
        );
        keyLight.position.set(8000, 11000, 5500);
        keyLight.target.position.set(0, 0, 0);

        const rimLight = new THREE.DirectionalLight(
            0xffffff,
            0.4 * LEGACY_LIGHT_SCALE
        );
        rimLight.position.set(-9000, 7000, -5000);
        rimLight.target.position.set(0, 0, -2000);

        this.scene.add(hemiLight);
        this.scene.add(keyLight);
        this.scene.add(keyLight.target);
        this.scene.add(rimLight);
        this.scene.add(rimLight.target);
        this.studioLights = [
            { light: hemiLight, base: hemiLight.intensity },
            { light: keyLight, base: keyLight.intensity },
            { light: rimLight, base: rimLight.intensity },
        ];
    }

    setLightScale(scale: number) {
        for (const entry of this.studioLights) {
            entry.light.intensity = entry.base * scale;
        }
    }

    setupInteraction() {
        const canvas = this.application.renderer.instance.domElement;
        window.addEventListener('mousedown', (event) => {
            if (event.button !== 0 || !this.model) return;
            // a click on a screen or a panel isn't a click on the car behind it
            const target = event.target as HTMLElement | null;
            if (target?.closest?.('#prevent-click, [data-prevent-click]'))
                return;
            if (this.application.camera.handledClicks.has(event)) return;
            const rect = canvas.getBoundingClientRect();
            const pointer = new THREE.Vector2(
                ((event.clientX - rect.left) / rect.width) * 2 - 1,
                -((event.clientY - rect.top) / rect.height) * 2 + 1
            );
            this.raycaster.setFromCamera(pointer, this.camera);
            const hit = this.raycaster.intersectObject(this.model, true);
            if (hit.length > 0) {
                this.application.camera.enableFreeCam();
            }
        });
    }
}
