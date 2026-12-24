import * as THREE from 'three';
import { FLOOR_Y, UNITS_PER_METRE, roomPoint } from './screens/layout';

// where the sim rig stands and where its driver's eyes are. the model
// (scripts/blender/build-sim-rig.py) is in metres, faces +x and has its origin
// on the floor. the back of the seat is 17 cm off the end of the desk, clear
// of the pc on it, and the car is well over a metre behind
export const RIG_POSITION = roomPoint(1.8, 0, -0.05);

// rig metres (x forward, y up, z to the driver's right) to scene units
export const rigPoint = (x: number, y: number, z: number) =>
    new THREE.Vector3(
        RIG_POSITION.x + x * UNITS_PER_METRE,
        FLOOR_Y + y * UNITS_PER_METRE,
        RIG_POSITION.z + z * UNITS_PER_METRE
    );

// a seated driver's eyes, looking over the top of the wheel's rim
export const RIG_EYE = rigPoint(-0.33, 1.08, 0);
export const RIG_LOOK = rigPoint(0.6, 0.88, 0);
export const RIG_FOV = 60;
