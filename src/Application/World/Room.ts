import * as THREE from 'three';
import Application from '../Application';
import { freezeStatic } from '../Utils/freezeStatic';
import { DEFAULT_ANCHORS, FLOOR_Y, UNITS_PER_METRE, type AnchorName } from './screens/layout';
import type { FocusTarget } from './screens/Screens';

// room v2: yassin's real setup (scripts/room, static/models/Room). lighting
// and colour are baked into three atlases and drawn unlit, like henry's
// room was. the furniture groups become top level scene objects, because the
// race transition's fly path takes each one's box as an obstacle and race
// mode hides the room by hiding top level objects

const LED_COLOR = new THREE.Color(0xbcd4ec);
const LED_HOVER = new THREE.Color(0xffffff);
const PC_LED_EMISSIVE = new THREE.Color(0xd0e8ff);
const PC_LED_BASE = 2.25;
const PC_LED_HOVER = 3.6;
const PC_ENV_INTENSITY = 0.95;
const CHAIR_X = 0.22;
const CHAIR_Z = 1.28;
const CHAIR_YAW = THREE.MathUtils.degToRad(-32);
const CHAIR_ENV_INTENSITY = 0.95;
const U = UNITS_PER_METRE;

export default class Room {
    application: Application;
    scene: THREE.Scene;
    groups: THREE.Object3D[] = [];
    anchors = new Map<string, THREE.Vector3>();
    ledMaterial: THREE.MeshBasicMaterial;
    ledAccent: THREE.Color | null = null;
    private hoveredTarget: FocusTarget | null = null;
    private bakedMaterials: THREE.MeshBasicMaterial[] = [];
    pcLedMaterial: THREE.MeshStandardMaterial | null = null;
    pc: THREE.Object3D | null = null;

    constructor() {
        this.application = new Application();
        this.scene = this.application.scene;
        this.ledMaterial = new THREE.MeshBasicMaterial({ color: LED_COLOR.clone() });
        this.setModel();
    }

    setModel() {
        const gltf = this.application.resources.items.gltfModel.roomModel;
        const root = gltf.scene as THREE.Group;
        root.updateMatrixWorld(true);
        root.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) this.setMaterial(child as THREE.Mesh);
            else if (child.name in DEFAULT_ANCHORS || /^anchor_|_spot$/.test(child.name)) {
                this.anchors.set(child.name, child.getWorldPosition(new THREE.Vector3()));
            }
        });
        // the greybox has no room_ groups: it goes in whole
        const groups = root.children.filter((child) => /^room_/.test(child.name));
        if (groups.length) {
            groups.forEach((group) => this.scene.attach(group));
            // screens, leds, glass and empties that sit outside the groups
            const rest = root.children.slice();
            if (rest.length) {
                const loose = new THREE.Group();
                loose.name = 'room_loose';
                rest.forEach((child) => loose.attach(child));
                this.scene.add(loose);
                groups.push(loose);
            }
            this.groups = groups;
        } else {
            this.scene.add(root);
            this.groups = [root];
        }
        this.mountPcTower();
        this.mountOfficeChair();
    }

    // replace the baked low-poly room_chair with the detailed PBR ergonomic mesh
    // chair GLB (scripts/blender/build-office-chair.py) at the exact floor pose
    mountOfficeChair() {
        const oldChair = this.scene.getObjectByName('room_chair') || null;
        const chairGltf = this.application.resources.items.gltfModel.officeChairModel;
        if (!chairGltf) return;
        if (oldChair) {
            oldChair.visible = false;
            oldChair.parent?.remove(oldChair);
            this.groups = this.groups.filter((group) => group !== oldChair);
        }
        const chairGroup = new THREE.Group();
        chairGroup.name = 'room_chair';
        chairGroup.position.set(CHAIR_X * U, FLOOR_Y, CHAIR_Z * U);
        chairGroup.rotation.y = CHAIR_YAW;
        chairGroup.scale.setScalar(U);

        const model = chairGltf.scene as THREE.Group;
        const envMap = this.application.resources.items.cubeTexture?.environmentMapTexture;
        if (envMap) envMap.colorSpace = THREE.SRGBColorSpace;
        const maxAnisotropy = Math.min(
            8,
            this.application.renderer?.instance?.capabilities?.getMaxAnisotropy?.() || 4
        );
        model.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh) return;
            const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const mat of materials) {
                const material = mat as THREE.MeshStandardMaterial;
                material.envMap = envMap || null;
                material.envMapIntensity = CHAIR_ENV_INTENSITY;
                if (material.map) {
                    material.map.anisotropy = maxAnisotropy;
                    material.map.needsUpdate = true;
                }
                if (material.normalMap) {
                    material.normalMap.anisotropy = maxAnisotropy;
                    material.normalMap.needsUpdate = true;
                }
                if (material.name === 'chair-back-mesh') {
                    material.transparent = true;
                    material.side = THREE.DoubleSide;
                    material.depthWrite = false;
                    material.alphaTest = 0;
                    mesh.renderOrder = 1;
                }
            }
        });
        chairGroup.add(model);

        this.scene.add(chairGroup);
        this.groups.push(chairGroup);
        freezeStatic(chairGroup);
    }

    // replace the baked low-poly room_pc with the detailed PBR Phanteks NV5 GLB
    // (scripts/blender/build-pc-nv5.py), aligned to room_pc's exact footprint
    mountPcTower() {
        const oldPc = this.scene.getObjectByName('room_pc') || null;
        const pcGltf = this.application.resources.items.gltfModel.pcTowerModel;
        if (!pcGltf) {
            this.pc = oldPc;
            return;
        }
        if (oldPc) {
            oldPc.visible = false;
            oldPc.parent?.remove(oldPc);
            this.groups = this.groups.filter((group) => group !== oldPc);
        }
        const pcGroup = new THREE.Group();
        pcGroup.name = 'room_pc';
        const anchor = this.anchor('anchor_pc');
        pcGroup.position.set(anchor.x, FLOOR_Y, anchor.z);
        pcGroup.scale.setScalar(U);

        const model = pcGltf.scene as THREE.Group;
        const envMap = this.application.resources.items.cubeTexture?.environmentMapTexture;
        if (envMap) envMap.colorSpace = THREE.SRGBColorSpace;
        model.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh) return;
            const material = mesh.material as THREE.MeshStandardMaterial;
            if (material.name === 'pc-glass') {
                mesh.material = new THREE.MeshPhysicalMaterial({
                    name: 'pc-glass',
                    color: 0xe6f0fa,
                    roughness: 0.06,
                    metalness: 0.05,
                    transparent: true,
                    opacity: 0.09,
                    depthWrite: false,
                    envMap: envMap || null,
                    envMapIntensity: 1.35,
                });
                mesh.renderOrder = 2;
                return;
            }
            if (material.name === 'pc-glass-edge') {
                material.transparent = true;
                material.opacity = 0.34;
                material.depthWrite = false;
                material.envMap = envMap || null;
                material.envMapIntensity = 1.2;
                mesh.renderOrder = 2;
                return;
            }
            material.envMap = envMap || null;
            material.envMapIntensity = PC_ENV_INTENSITY;
            if (material.name === 'pc-led') {
                material.emissive.copy(PC_LED_EMISSIVE);
                material.emissiveIntensity = PC_LED_BASE;
                this.pcLedMaterial = material;
            }
        });
        pcGroup.add(model);

        // soft cool-white interior case fill strictly confined to the PC cavity
        const interiorLight = new THREE.PointLight(0xd8ecff, 0.22 * Math.PI, 0.46 * U, 0);
        interiorLight.position.set(-0.04, 0.32, 0.06);
        pcGroup.add(interiorLight);

        this.scene.add(pcGroup);
        this.groups.push(pcGroup);
        freezeStatic(pcGroup);
        this.pc = pcGroup;
    }

    setMaterial(mesh: THREE.Mesh) {
        const material = mesh.material as THREE.MeshStandardMaterial;
        const name = material?.name || '';
        // the css screens (World/screens) sit exactly on these quads, their
        // gl holes replace them
        if (/^m[123]_screen$/.test(mesh.name)) {
            mesh.visible = false;
            return;
        }
        if (name.startsWith('bake_')) {
            const mat = new THREE.MeshBasicMaterial({ map: material.map, name });
            mesh.material = mat;
            this.bakedMaterials.push(mat);
        } else if (name === 'glass') {
            mesh.material = new THREE.MeshBasicMaterial({
                name,
                color: 0xdfe8f2,
                transparent: true,
                opacity: 0.08,
                depthWrite: false,
            });
            mesh.renderOrder = 2;
        } else if (name === 'led') {
            mesh.material = this.ledMaterial;
        } else if (name === 'screen') {
            // the css screen shows through a hole in front of it
            mesh.material = new THREE.MeshBasicMaterial({ name, color: 0x000000 });
        }
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
    }

    anchor(name: AnchorName) {
        return (this.anchors.get(name) || DEFAULT_ANCHORS[name]).clone();
    }

    // what can block the pointer (the shell can't, it's behind everything)
    occluders() {
        return this.groups.filter((group) => group.name !== 'room_shell');
    }

    meshes() {
        const list: THREE.Mesh[] = [];
        this.groups.forEach((group) =>
            group.traverse((child) => {
                if ((child as THREE.Mesh).isMesh) list.push(child as THREE.Mesh);
            })
        );
        return list;
    }

    setHover(target: FocusTarget | null) {
        this.hoveredTarget = target;
        const on = target === 'pc';
        if (this.pcLedMaterial) {
            this.pcLedMaterial.emissive.copy(on ? LED_HOVER : PC_LED_EMISSIVE);
            this.pcLedMaterial.emissiveIntensity = on ? PC_LED_HOVER : PC_LED_BASE;
        }
        this.syncLedColor();
    }

    setLedAccent(hex: number | null) {
        this.ledAccent = hex === null ? null : new THREE.Color(hex);
        this.syncLedColor();
    }

    // tints the unlit baked studio atlases so night-garage mode dims the whole room
    setLightScale(scale: number) {
        const clamped = THREE.MathUtils.clamp(scale, 0.2, 1);
        const r = clamped * 0.94 + 0.06 * clamped;
        const g = clamped * 0.96 + 0.04 * clamped;
        const b = Math.min(1, clamped * 1.08);
        for (const mat of this.bakedMaterials) {
            mat.color.setRGB(r, g, b);
        }
    }

    private syncLedColor() {
        if (this.hoveredTarget === 'pc') {
            this.ledMaterial.color.copy(LED_HOVER);
        } else if (this.ledAccent) {
            this.ledMaterial.color.copy(this.ledAccent);
        } else {
            this.ledMaterial.color.copy(LED_COLOR);
        }
    }

    // the pc's panoramic corner, close and clear of the chair and desk
    pcPose() {
        const center = this.anchor('anchor_pc');
        return {
            position: center.clone().add(new THREE.Vector3(-0.64 * U, 0.16 * U, 0.84 * U)),
            focal: center.clone().add(new THREE.Vector3(0.02 * U, 0.005 * U, 0.01 * U)),
        };
    }
}
