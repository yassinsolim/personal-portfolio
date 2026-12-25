import * as THREE from 'three';
import { roomPoint } from './screens/layout';

// where the ayn thor stands: right of the mouse pad, in front of the mug,
// turned toward the chair (model: scripts/blender/build-ayn-thor.py)
export const THOR_POSITION = roomPoint(0.68, 0.765, 0.29);
export const THOR_YAW = -18 * THREE.MathUtils.DEG2RAD;
