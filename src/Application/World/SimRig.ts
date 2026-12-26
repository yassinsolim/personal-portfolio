import * as THREE from 'three';
import Application from '../Application';
import type Resources from '../Utils/Resources';
import { addContactShadow } from './CarContactShadow';
import { freezeStatic } from '../Utils/freezeStatic';
import type { Seat } from './RaceTransition';
import { FLOOR_Y, UNITS_PER_METRE } from './screens/layout';
import {
    QUEST3_EYE_OFFSET,
    QUEST3_REST_LOCAL,
    QUEST3_REST_YAW,
    RIG_EYE,
    RIG_FOV,
    RIG_LOOK,
    RIG_POSITION,
} from './simRigLayout';

// the sim rig on the floor by the pc. a click sits down in it, lifts the Meta
// Quest 3 onto the driver's face and materializes the Nordschleife cockpit
// around them (RaceTransition.startFromRig).
// model: scripts/blender/build-sim-rig.py + build-quest3.py, lit like the car,
// shading baked into vertex colors. SimWheelRim is the hub, turns about its x
const ENV_INTENSITY = 0.95;
// about 3 mm, over the floor's own depth
const SHADOW_FLOOR_GAP = 8;
// the driver's hands take the wheel as they sit down
const WHEEL_TWITCH = 0.12;
// the led strips' glow, brighter under the pointer
const GLOW = 1;
const GLOW_HOVER = 2.6;

// what a click can miss between the thin parts, in rig metres: the seat, the
// pedal deck and the wheel/vr gantry, as min and max corners
const HIT_BOXES = [
    [-0.72, 0.1, -0.29, -0.2, 1.2, 0.29],
    [-0.2, 0, -0.29, 0.7, 0.36, 0.29],
    [-0.05, 0.36, -0.24, 0.5, 0.98, 0.32],
];
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const FLIP_Y = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, Math.PI);

const smoothstep = (edge0: number, edge1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
};

export default class SimRig {
    application: Application;
    resources: Resources;
    model: THREE.Group;
    wheel: THREE.Object3D | null;
    // movable Meta Quest 3 group resting on the front gantry tray
    quest3: THREE.Group | null = null;
    // the seat's hit box, for the tag to ride
    seatBox: THREE.Object3D;
    private rest = new THREE.Quaternion();
    private turn = new THREE.Quaternion();
    private questRestPos = QUEST3_REST_LOCAL.clone();
    private questRestQuat = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, QUEST3_REST_YAW);
    private glow: THREE.MeshStandardMaterial | null = null;
    private scratchModelQuat = new THREE.Quaternion();
    private scratchCamQuat = new THREE.Quaternion();
    private scratchWearQuat = new THREE.Quaternion();
    private scratchMidQuat = new THREE.Quaternion();
    private scratchCamLocal = new THREE.Vector3();
    private scratchForwardLocal = new THREE.Vector3();
    private scratchUpLocal = new THREE.Vector3();
    private scratchTargetPos = new THREE.Vector3();
    private scratchEyeOffset = new THREE.Vector3();
    private scratchTilt = new THREE.Quaternion();

    constructor() {
        this.application = new Application();
        this.resources = this.application.resources;
        this.model = this.resources.items.gltfModel.simRigModel.scene;
        this.wheel = this.model.getObjectByName('SimWheelRim') ?? null;
        if (this.wheel) this.rest.copy(this.wheel.quaternion);
        this.setModel();
        this.mountQuest3();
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
        freezeStatic(model);
        if (this.wheel) this.wheel.matrixAutoUpdate = true;
        addContactShadow(
            this.application.renderer.instance,
            model,
            FLOOR_Y,
            SHADOW_FLOOR_GAP
        );
    }

    // mount the Meta Quest 3 on the gantry tray as an independent movable group
    // so the VR race-entry transition can smoothly lift it onto the user's face
    mountQuest3() {
        const questGltf = this.resources.items.gltfModel.quest3Model;
        if (!questGltf) return;
        const group = new THREE.Group();
        group.name = 'sim-rig-quest3';
        const scene = questGltf.scene as THREE.Group;
        const envMap = this.resources.items.cubeTexture?.environmentMapTexture;
        if (envMap) envMap.colorSpace = THREE.SRGBColorSpace;
        scene.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh) return;
            const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const mat of materials) {
                const material = mat as THREE.MeshStandardMaterial;
                material.envMap = envMap || null;
                material.envMapIntensity = ENV_INTENSITY;
            }
        });
        group.add(scene);
        this.quest3 = group;
        this.resetQuest3();
        this.model.add(group);
        freezeStatic(scene);
    }

    // restore the Meta Quest 3 cleanly to its resting pose on the wheel gantry
    resetQuest3() {
        if (!this.quest3) return;
        this.quest3.visible = true;
        this.quest3.position.copy(this.questRestPos);
        this.quest3.quaternion.copy(this.questRestQuat);
        this.quest3.scale.setScalar(1);
    }

    // animate the Meta Quest 3 smoothly from its gantry rest spot onto the
    // camera viewport (t in 0..1): organic hand-lift arc, rotating the dark
    // facial gasket and dual pancake lenses straight onto the camera lens
    setQuest3Lift(t: number, camera: THREE.Camera) {
        const quest = this.quest3;
        if (!quest) return;
        const clamped = Math.min(1, Math.max(0, t));
        if (clamped <= 0) {
            this.resetQuest3();
            return;
        }
        quest.visible = true;
        this.model.updateMatrixWorld(true);
        camera.updateMatrixWorld(true);

        // camera position & orientation in rig-local metres
        this.scratchCamLocal.copy(camera.position);
        this.model.worldToLocal(this.scratchCamLocal);
        this.model.getWorldQuaternion(this.scratchModelQuat).invert();
        camera.getWorldQuaternion(this.scratchCamQuat);
        // wearing pose: headset +Z (front visor) faces camera forward (-Z),
        // so pancake lenses (-Z) face the camera directly
        this.scratchWearQuat
            .copy(this.scratchModelQuat)
            .multiply(this.scratchCamQuat)
            .multiply(FLIP_Y);

        // camera forward (-Z) and up (+Y) in rig-local space
        this.scratchForwardLocal
            .set(0, 0, -1)
            .applyQuaternion(this.scratchCamQuat)
            .applyQuaternion(this.scratchModelQuat)
            .normalize();
        this.scratchUpLocal
            .set(0, 1, 0)
            .applyQuaternion(this.scratchCamQuat)
            .applyQuaternion(this.scratchModelQuat)
            .normalize();

        // two-beat natural hand motion:
        // 0..0.52 lift off tray and bring cleanly in front of eyes (0.35 m out)
        // 0.52..1.00 pull straight back onto face until gasket seals viewport
        const pullIn = smoothstep(0.42, 1.0, clamped);
        const distanceFromEye = THREE.MathUtils.lerp(0.35, 0.018, pullIn);

        // subtle organic hand tilt as you bring it up, levelling out cleanly as it seats
        const roll = Math.sin(clamped * Math.PI) * (1 - pullIn * 0.75) * 0.14;
        const pitch = Math.sin(clamped * Math.PI) * 0.09 - pullIn * 0.025;
        this.scratchTilt.setFromEuler(new THREE.Euler(pitch, 0, roll, 'YXZ'));

        // rotate smoothly from rest -> lens-facing wearing orientation
        const rotT = smoothstep(0.04, 0.68, clamped);
        this.scratchMidQuat
            .copy(this.questRestQuat)
            .slerp(this.scratchWearQuat, rotT)
            .multiply(this.scratchTilt);
        quest.quaternion.copy(this.scratchMidQuat);

        // compute target position so the pancake-lens eye-box lands dead-center
        // in front of the camera at `distanceFromEye`
        this.scratchEyeOffset.copy(QUEST3_EYE_OFFSET).applyQuaternion(this.scratchWearQuat);
        this.scratchTargetPos
            .copy(this.scratchCamLocal)
            .addScaledVector(this.scratchForwardLocal, distanceFromEye)
            .sub(this.scratchEyeOffset);

        // smooth lift arc from resting tray toward target position
        const posT = smoothstep(0.0, 0.62, clamped);
        const arcLift = Math.sin(Math.min(1, clamped / 0.75) * Math.PI) * 0.11;
        quest.position.lerpVectors(this.questRestPos, this.scratchTargetPos, posT);
        quest.position.addScaledVector(this.scratchUpLocal, arcLift);
        if (clamped > 0.55) {
            // lock strictly onto the eye-line during the final pull-in
            const lock = smoothstep(0.55, 0.92, clamped);
            quest.position.lerp(this.scratchTargetPos, lock);
        }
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
