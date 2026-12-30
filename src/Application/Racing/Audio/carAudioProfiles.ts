// per-car mixing for the race audio. the loops themselves live in
// static/sounds/race/<carId>.json + .webm/.m4a (built by scripts/audio), or
// in the bank a profile borrows. idleRpm is the rpm the idle loop was
// recorded or rendered at, so the engine sits on that pitch at the game's
// idle.
import type { EngineSound } from '../Garage/engines';

export type TurboProfile = {
    // whistle pitch at zero and full boost
    whistleHz: [number, number];
    whistleGain: number;
    // rpm where the turbo starts to build boost and where it is fully lit
    spool: [number, number];
    spoolTime: number;
    // lift-off release level (diverter valves are soft, the amg one's
    // wastegate is not)
    releaseGain: number;
    // air rushing in while the turbo spools up. it dies away once the boost
    // is built: a turbo at steady boost is a faint whistle, not a hiss
    whooshGain: number;
    // what lifting does with the boost: a valve lets it go, or with no valve
    // the air surges back out through the compressor (the "stu-tu-tu")
    release?: 'valve' | 'flutter';
};

// what an exhaust does to the engine's sound on its way out: bass, the rasp
// band and the top (db), how hard the pulses clip without a muffler to round
// them, and the overall level
export type ExhaustTone = {
    lowDb: number;
    midDb: number;
    midHz: number;
    highDb: number;
    drive: number;
    levelDb: number;
};

export type CarAudioProfile = {
    engine: string;
    // another car's loops, for an engine with no recording of its own
    bank?: string;
    idleRpm: number;
    limiterRpm: number;
    gain: number;
    // full-load level at idle rpm and at the limiter (db)
    onDb: [number, number];
    offDb: [number, number];
    pops: { rate: number; minRpm: number; window: number; gain: number } | null;
    // upshift crackle on dual clutch and mct boxes
    shiftCrackle: number;
    turbo: TurboProfile | null;
    // electric motor whine (hybrids), in hz per m/s of road speed
    motorWhine: { hzPerMps: number; gain: number } | null;
    // supercharger whine from the garage, hz per engine rev per second
    superWhine?: { ratio: number; gain: number } | null;
    // the exhaust's tone, from the garage. stock leaves the loops as they are
    tone?: ExhaustTone | null;
    limiterHz: number;
};

const subtleTurbo = (overrides: Partial<TurboProfile> = {}): TurboProfile => ({
    whistleHz: [1800, 5200],
    whistleGain: 0.012,
    spool: [1800, 3200],
    spoolTime: 0.35,
    releaseGain: 0.18,
    whooshGain: 0.02,
    ...overrides,
});

const MCLAREN_TURBO: TurboProfile = {
    whistleHz: [2400, 7000],
    whistleGain: 0.03,
    spool: [2200, 4000],
    spoolTime: 0.3,
    releaseGain: 0.55,
    whooshGain: 0.05,
};

export const CAR_AUDIO_PROFILES: Record<string, CarAudioProfile> = {
    'amg-one': {
        engine: '1.6 V6 turbo hybrid from the PU106B F1 engine, 11,000 rpm',
        idleRpm: 1250,
        limiterRpm: 11000,
        gain: 0.9,
        onDb: [-10, 0],
        offDb: [-23, -12],
        pops: { rate: 1.2, minRpm: 5000, window: 1.1, gain: 0.52 },
        shiftCrackle: 0.55,
        turbo: {
            whistleHz: [2200, 7800],
            whistleGain: 0.03,
            spool: [2500, 5000],
            spoolTime: 0.18,
            releaseGain: 0.45,
            whooshGain: 0.05,
        },
        motorWhine: { hzPerMps: 14, gain: 0.018 },
        limiterHz: 16,
    },
    'bmw-e92-m3': {
        engine: 'S65 4.0 na V8, 8,400 rpm, individual throttle bodies',
        idleRpm: 900,
        limiterRpm: 8400,
        gain: 1,
        onDb: [-9, 0],
        offDb: [-22, -12],
        pops: { rate: 0.7, minRpm: 4000, window: 0.9, gain: 0.45 },
        shiftCrackle: 0.3,
        turbo: null,
        motorWhine: null,
        limiterHz: 14,
    },
    'amg-c63-507': {
        engine: 'M156 6.2 na V8',
        idleRpm: 1181,
        limiterRpm: 7200,
        gain: 1,
        onDb: [-8, 0],
        offDb: [-20, -11],
        pops: { rate: 3, minRpm: 3000, window: 1.6, gain: 0.75 },
        shiftCrackle: 0.45,
        turbo: null,
        motorWhine: null,
        limiterHz: 12,
    },
    'amg-c63s-coupe': {
        engine: 'M177 4.0 twin-turbo V8',
        idleRpm: 999,
        limiterRpm: 7000,
        gain: 1,
        onDb: [-8, 0],
        offDb: [-20, -11],
        pops: { rate: 4.5, minRpm: 2800, window: 2, gain: 0.9 },
        shiftCrackle: 0.8,
        turbo: subtleTurbo({ releaseGain: 0.22 }),
        motorWhine: null,
        limiterHz: 12,
    },
    'amg-c43-coupe': {
        engine: 'M276 3.0 twin-turbo V6',
        idleRpm: 700,
        limiterRpm: 6550,
        gain: 1,
        onDb: [-9, 0],
        offDb: [-20, -11],
        // it burbles off the throttle and cracks on every upshift
        pops: { rate: 4, minRpm: 2600, window: 1.9, gain: 0.8 },
        shiftCrackle: 0.85,
        turbo: subtleTurbo({ whistleHz: [2100, 6200], whistleGain: 0.017, spool: [1600, 2700], releaseGain: 0.2 }),
        motorWhine: null,
        limiterHz: 13,
    },
    'bmw-f82-m4': {
        engine: 'S55 3.0 twin-turbo inline-6',
        idleRpm: 721,
        limiterRpm: 7600,
        gain: 1,
        onDb: [-9, 0],
        offDb: [-21, -12],
        pops: { rate: 2.2, minRpm: 3200, window: 1.3, gain: 0.68 },
        shiftCrackle: 0.6,
        turbo: subtleTurbo({ whistleHz: [2000, 6000], whistleGain: 0.016, spool: [1700, 3000] }),
        motorWhine: null,
        limiterHz: 13,
    },
    'bmw-f90-m5-competition': {
        engine: 'S63 4.4 twin-turbo V8, cross-bank manifold',
        idleRpm: 1110,
        limiterRpm: 7200,
        gain: 1,
        onDb: [-9, 0],
        offDb: [-21, -12],
        pops: { rate: 1.4, minRpm: 3200, window: 1.1, gain: 0.52 },
        shiftCrackle: 0.25,
        turbo: subtleTurbo({ spool: [1600, 2800] }),
        motorWhine: null,
        limiterHz: 12,
    },
    'bmw-m8-competition-coupe': {
        engine: 'S63 4.4 twin-turbo V8, cross-bank manifold',
        idleRpm: 1110,
        limiterRpm: 7200,
        gain: 1,
        onDb: [-9, 0],
        offDb: [-21, -12],
        pops: { rate: 1.6, minRpm: 3200, window: 1.2, gain: 0.57 },
        shiftCrackle: 0.25,
        turbo: subtleTurbo({ spool: [1600, 2800] }),
        motorWhine: null,
        limiterHz: 12,
    },
    'mercedes-gt63s-edition-one': {
        engine: 'M177 4.0 twin-turbo V8',
        idleRpm: 999,
        limiterRpm: 7000,
        gain: 1,
        onDb: [-8, 0],
        offDb: [-20, -11],
        pops: { rate: 3, minRpm: 2800, window: 1.6, gain: 0.75 },
        shiftCrackle: 0.6,
        turbo: subtleTurbo({ releaseGain: 0.2 }),
        motorWhine: null,
        limiterHz: 12,
    },
    'toyota-crown-platinum': {
        engine: 'T24A-FTS 2.4 turbo inline-4 hybrid',
        idleRpm: 850,
        limiterRpm: 6500,
        gain: 0.85,
        onDb: [-10, -1],
        offDb: [-23, -15],
        pops: null,
        shiftCrackle: 0,
        turbo: subtleTurbo({ whistleGain: 0.01, releaseGain: 0.12, spool: [1500, 2600] }),
        motorWhine: { hzPerMps: 22, gain: 0.02 },
        limiterHz: 10,
    },
    'lamborghini-huracan': {
        engine: 'Lamborghini 5.2 V10, 8,500 rpm',
        idleRpm: 801,
        limiterRpm: 8500,
        gain: 1,
        onDb: [-9, 0],
        offDb: [-21, -11],
        pops: { rate: 2.5, minRpm: 3000, window: 1.4, gain: 0.7 },
        shiftCrackle: 0.6,
        turbo: null,
        motorWhine: null,
        limiterHz: 14,
    },
    'lamborghini-aventador-s': {
        engine: 'Lamborghini L539 6.5 V12, 8,500 rpm, single clutch ISR box',
        idleRpm: 989,
        limiterRpm: 8500,
        gain: 1,
        onDb: [-9, 0],
        offDb: [-21, -11],
        pops: { rate: 2, minRpm: 3500, window: 1.2, gain: 0.75 },
        shiftCrackle: 0.9,
        turbo: null,
        motorWhine: null,
        limiterHz: 14,
    },
    'ferrari-laferrari': {
        engine: 'Ferrari F140FE 6.3 V12 with HY-KERS, 9,250 rpm',
        idleRpm: 939,
        limiterRpm: 9250,
        gain: 1,
        onDb: [-10, 0],
        offDb: [-22, -12],
        pops: { rate: 1, minRpm: 4000, window: 0.9, gain: 0.45 },
        shiftCrackle: 0.4,
        turbo: null,
        motorWhine: { hzPerMps: 18, gain: 0.016 },
        limiterHz: 16,
    },
    'mclaren-p1': {
        engine: 'McLaren M838TQ 3.8 twin-turbo flat-plane V8 with IPAS',
        idleRpm: 829,
        limiterRpm: 8500,
        gain: 1,
        onDb: [-9, 0],
        offDb: [-21, -12],
        pops: { rate: 1.5, minRpm: 3500, window: 1, gain: 0.5 },
        shiftCrackle: 0.5,
        turbo: MCLAREN_TURBO,
        motorWhine: { hzPerMps: 16, gain: 0.016 },
        limiterHz: 14,
    },
    'porsche-918-spyder': {
        engine: 'Porsche 4.6 flat-plane V8 with two motors, 9,150 rpm, top exit pipes',
        idleRpm: 1015,
        limiterRpm: 9150,
        gain: 1,
        onDb: [-9, 0],
        offDb: [-21, -11],
        pops: { rate: 1.2, minRpm: 4000, window: 1, gain: 0.5 },
        shiftCrackle: 0.45,
        turbo: null,
        motorWhine: { hzPerMps: 20, gain: 0.02 },
        limiterHz: 15,
    },
    'bugatti-chiron-super-sport': {
        engine: 'Bugatti 8.0 W16 with four turbos, 7,100 rpm',
        idleRpm: 900,
        limiterRpm: 7100,
        gain: 1,
        onDb: [-10, 0],
        offDb: [-23, -13],
        pops: null,
        shiftCrackle: 0.15,
        // the second pair of turbos comes in at 3,800
        turbo: {
            whistleHz: [1600, 5200],
            whistleGain: 0.035,
            spool: [2200, 3800],
            spoolTime: 0.45,
            releaseGain: 0.7,
            whooshGain: 0.06,
        },
        motorWhine: null,
        limiterHz: 12,
    },
    'koenigsegg-jesko': {
        engine: 'Koenigsegg 5.0 twin-turbo flat-plane V8, 8,500 rpm',
        idleRpm: 950,
        limiterRpm: 8500,
        gain: 1,
        onDb: [-9, 0],
        offDb: [-21, -11],
        pops: { rate: 2, minRpm: 3500, window: 1.2, gain: 0.6 },
        shiftCrackle: 0.7,
        turbo: {
            whistleHz: [2400, 7200],
            whistleGain: 0.035,
            spool: [2700, 4500],
            spoolTime: 0.3,
            releaseGain: 0.65,
            whooshGain: 0.06,
        },
        motorWhine: null,
        limiterHz: 14,
    },
    'pagani-huayra': {
        engine: 'Mercedes-AMG M158 6.0 twin-turbo V12',
        idleRpm: 850,
        limiterRpm: 6500,
        gain: 1,
        onDb: [-9, 0],
        offDb: [-21, -12],
        pops: { rate: 1.5, minRpm: 3000, window: 1.2, gain: 0.55 },
        shiftCrackle: 0.6,
        // the wastegates chatter on every lift
        turbo: subtleTurbo({ whistleGain: 0.03, spool: [1800, 2800], releaseGain: 0.75, whooshGain: 0.05 }),
        motorWhine: null,
        limiterHz: 12,
    },
    // no recording or synth of its own: the p1's loops, from the 570s's
    // m838te, the m840tr's family
    'mclaren-senna': {
        engine: 'McLaren M840TR 4.0 twin-turbo flat-plane V8',
        bank: 'mclaren-p1',
        idleRpm: 829,
        limiterRpm: 8500,
        gain: 1,
        onDb: [-9, 0],
        offDb: [-21, -12],
        pops: { rate: 1.8, minRpm: 3500, window: 1, gain: 0.55 },
        shiftCrackle: 0.6,
        turbo: MCLAREN_TURBO,
        motorWhine: null,
        limiterHz: 14,
    },
    // the 918's loops, a ferrari 458 flat-plane v8 recording, with turbos
    // and the motors on top
    'ferrari-sf90-stradale': {
        engine: 'Ferrari F154 4.0 twin-turbo flat-plane V8 with three motors',
        bank: 'porsche-918-spyder',
        idleRpm: 1015,
        limiterRpm: 8000,
        gain: 0.95,
        onDb: [-10, 0],
        offDb: [-22, -12],
        pops: { rate: 1, minRpm: 3500, window: 1, gain: 0.45 },
        shiftCrackle: 0.4,
        turbo: subtleTurbo({ whistleHz: [2200, 6800], whistleGain: 0.025, spool: [2000, 3500], releaseGain: 0.4, whooshGain: 0.04 }),
        motorWhine: { hzPerMps: 18, gain: 0.02 },
        limiterHz: 15,
    },
    'aston-martin-valkyrie': {
        engine: 'Cosworth 6.5 na V12 with a motor, 11,100 rpm',
        idleRpm: 1200,
        limiterRpm: 11100,
        gain: 1,
        onDb: [-10, 0],
        offDb: [-22, -11],
        pops: { rate: 1, minRpm: 5000, window: 0.9, gain: 0.45 },
        shiftCrackle: 0.5,
        turbo: null,
        motorWhine: { hzPerMps: 16, gain: 0.016 },
        limiterHz: 18,
    },
    // it drives like the factory car, but sounds like the way most of them
    // ended up: one big turbo and nothing to vent it, so it whistles as it
    // comes on boost late and chatters the boost back out through the
    // compressor on every lift
    'toyota-supra-mk4': {
        engine: 'Toyota 2JZ-GTE 3.0 twin turbo inline-6, 6,800 rpm',
        idleRpm: 700,
        limiterRpm: 6800,
        gain: 1,
        onDb: [-9, 0],
        offDb: [-21, -12],
        pops: { rate: 1.8, minRpm: 3200, window: 1.1, gain: 0.55 },
        shiftCrackle: 0.35,
        turbo: {
            whistleHz: [1900, 6200],
            whistleGain: 0.045,
            spool: [2900, 4300],
            spoolTime: 0.5,
            releaseGain: 0.85,
            whooshGain: 0.06,
            release: 'flutter',
        },
        motorWhine: null,
        limiterHz: 12,
    },
};

export const DEFAULT_CAR_AUDIO_PROFILE = CAR_AUDIO_PROFILES['bmw-e92-m3'];

export const getCarAudioProfile = (carId: string) =>
    CAR_AUDIO_PROFILES[carId] || DEFAULT_CAR_AUDIO_PROFILE;

// the sprite in static/sounds/race a car's engine plays
export const bankOf = (carId: string) => CAR_AUDIO_PROFILES[carId]?.bank || carId;

const DEFAULT_POPS = { rate: 1.8, minRpm: 3000, window: 1.2, gain: 0.55 };
const louder = (pair: [number, number], db: [number, number]): [number, number] => [pair[0] + db[0], pair[1] + db[1]];

// a valved sport system: more bass with the valves open, a bit more bark
const SPORT_TONE: ExhaustTone = { lowDb: 2.5, midDb: 3, midHz: 1700, highDb: 1.5, drive: 0.3, levelDb: 2 };
// no mufflers or resonators: the blowdown pulses come out sharp, so the rasp
// band and the top end jump, the pulses clip, and there's boom underneath
const STRAIGHT_TONE: ExhaustTone = { lowDb: 3, midDb: 7, midHz: 2300, highDb: 4, drive: 0.75, levelDb: 3.5 };

// a bank's mix with the garage's induction and exhaust on top
export const engineProfile = (sound: EngineSound): CarAudioProfile => {
    const base = getCarAudioProfile(sound.sound);
    const redline = sound.redlineRpm;
    const profile: CarAudioProfile = { ...base, limiterRpm: redline };
    if (sound.turbo === 'none') profile.turbo = null;
    if (sound.turbo === 'twin') {
        profile.turbo =
            base.turbo ||
            subtleTurbo({ whistleGain: 0.022, whooshGain: 0.035, releaseGain: 0.35, spool: [0.3 * redline, 0.5 * redline] });
    }
    if (sound.turbo === 'quad') {
        const t = base.turbo || subtleTurbo();
        profile.turbo = {
            ...t,
            whistleGain: t.whistleGain * 2.2 + 0.01,
            whooshGain: t.whooshGain * 2,
            releaseGain: Math.max(0.6, t.releaseGain),
            spool: [0.4 * redline, 0.62 * redline],
            spoolTime: 0.6,
        };
    }
    if (sound.supercharger) profile.superWhine = { ratio: 9, gain: 0.018 };
    const pops = base.pops || DEFAULT_POPS;
    if (sound.exhaust === 'sport') {
        profile.tone = SPORT_TONE;
        profile.onDb = louder(base.onDb, [1.5, 1.5]);
        profile.offDb = louder(base.offDb, [1, 2]);
        profile.pops = { ...pops, rate: pops.rate * 1.8, window: pops.window * 1.2, gain: Math.min(1, pops.gain * 1.3) };
        profile.shiftCrackle = base.shiftCrackle + 0.25;
    } else if (sound.exhaust === 'straight') {
        profile.tone = STRAIGHT_TONE;
        // overrun and idle come up the most: nothing left to quiet them
        profile.onDb = louder(base.onDb, [3, 2]);
        profile.offDb = louder(base.offDb, [4, 5]);
        profile.pops = {
            ...pops,
            rate: pops.rate * 3.2,
            minRpm: pops.minRpm * 0.8,
            window: pops.window * 1.8,
            gain: Math.min(1, pops.gain * 1.7),
        };
        profile.shiftCrackle = base.shiftCrackle + 0.6;
    }
    return profile;
};
