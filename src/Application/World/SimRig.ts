import * as THREE from 'three';
import Application from '../Application';
import type Resources from '../Utils/Resources';
import { addContactShadow } from './CarContactShadow';
import type { Seat } from './RaceTransition';
import { FLOOR_Y, UNITS_PER_METRE } from './screens/layout';
import { RIG_EYE, RIG_FOV, RIG_LOOK, RIG_POSITION } from './simRigLayout';

// the sim rig on the floor by the pc. a click sits down in it and the race
// starts from its seat, in the cockpit view (RaceTransition.startFromRig).
// model: scripts/blender/build-sim-rig.py, lit like the car, its shading baked
// into the vertex colors. SimWheelRim is the hub, it turns about its own x
const ENV_INTENSITY = 0.95;
// about 3 mm, over the floor's own depth
const SHADOW_FLOOR_GAP = 8;
// the driver's hands take the wheel as they sit down
const WHEEL_TWITCH = 0.12;
// the led strips' glow, brighter under the pointer
const GLOW = 1;
const GLOW_HOVER = 2.6;

// what a click can miss between the thin parts, in rig metres: the seat, the
// pedal deck and the wheel, as min and max corners
const HIT_BOXES = [
    [-0.72, 0.1, -0.29, -0.2, 1.2, 0.29],
    [-0.2, 0, -0.29, 0.7, 0.36, 0.29],
    [-0.05, 0.36, -0.19, 0.5, 0.98, 0.19],
];
const X_AXIS = new THREE.Vector3(1, 0, 0);

export default class SimRig {
    application: Application;
    resources: Resources;
    model: THREE.Group;
    wheel: THREE.Object3D | null;
    // the seat's hit box, for the tag to ride
    seatBox: THREE.Object3D;
    private rest = new THREE.Quaternion();
    private turn = new THREE.Quaternion();
    private glow: THREE.MeshStandardMaterial | null = null;

    constructor() {
        this.application = new Application();
        this.resources = this.application.resources;
        this.model = this.resources.items.gltfModel.simRigModel.scene;
        this.wheel = this.model.getObjectByName('SimWheelRim') ?? null;
        if (this.wheel) this.rest.copy(this.wheel.quaternion);
        this.setModel();
        this.setHitBoxes();
    }

    setModel() {
        const model = this.model;
        model.name = 'sim-rig-root';
        model.scale.setScalar(UNITS_PER_METRE);
        model.position.copy(RIG_POSITION);
        const envMap = this.resources.items.cubeTexture.environmentMapTexture;
        if (envMap) envMap.colorSpace = THREE.SRGBColorSpace;
        model.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh) return;
            const material = mesh.material as THREE.MeshStandardMaterial;
            material.envMap = envMap || null;
            material.envMapIntensity = ENV_INTENSITY;
            if (material.name === 'rig-blue') this.glow = material;
        });
        this.application.scene.add(model);
        addContactShadow(
            this.application.renderer.instance,
            model,
            FLOOR_Y,
            SHADOW_FLOOR_GAP
        );
    }

    // raycasts hit a mesh whose material isn't drawn. they go on after the
    // shadow, which draws everything in the model
    setHitBoxes() {
        const material = new THREE.MeshBasicMaterial({ visible: false });
        const boxes = HIT_BOXES.map(([x0, y0, z0, x1, y1, z1]) => {
            const box = new THREE.Mesh(
                new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0),
                material
            );
            box.name = 'sim-rig-hit';
            box.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
            this.model.add(box);
            return box;
        });
        this.seatBox = boxes[0];
    }

    // where RaceTransition sits the camera down
    seat(): Seat {
        return {
            position: RIG_EYE,
            look: RIG_LOOK,
            fov: RIG_FOV,
            progress: (t) => this.twitch(t),
        };
    }

    // a small turn one way and back, still again at t = 1
    private twitch(t: number) {
        if (!this.wheel) return;
        this.turn.setFromAxisAngle(
            X_AXIS,
            Math.sin(t * Math.PI * 2) * (1 - t) * WHEEL_TWITCH
        );
        this.wheel.quaternion.copy(this.rest).multiply(this.turn);
    }

    update() {
        if (!this.glow) return;
        const hover = this.application.world.raceTransition?.hoverTarget === 'rig';
        const target = hover ? GLOW_HOVER : GLOW;
        this.glow.emissiveIntensity += (target - this.glow.emissiveIntensity) * 0.15;
    }
}
