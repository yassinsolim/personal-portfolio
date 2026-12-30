import { classifyGpu, machineHints } from './gpuClass';
import { isLowPowerDevice, isMobileDevice } from './Device';
import { probeWebGL } from './webgl';

export type RoomTier = 'high' | 'low';

let cached: RoomTier | null = null;

// which room assets and how much live screen work this machine gets. the
// same classifier as the race's auto tier, read from a throwaway context
// because the room's sources are picked before the renderer exists.
// ?raceTier=low|high forces it, like the race
export const roomTier = (): RoomTier => {
    if (cached) return cached;
    const forced = new URLSearchParams(window.location.search).get('raceTier');
    if (forced === 'low' || forced === 'high') return (cached = forced);
    if (isLowPowerDevice()) return (cached = 'low');
    const { available, renderer, vendor } = probeWebGL();
    // no webgl here: the site shows its own error, the tier doesn't matter
    if (!available) return (cached = 'high');
    return (cached = classifyGpu({
        renderer,
        vendor,
        ...machineHints(),
        mobile: isMobileDevice(),
    }).tier);
};
