export type CarOption = {
    id: string;
    label: string;
    resourceName: string;
    modelPath: string;
    // too heavy for a weak gpu even up close, which gets <model>.close.glb
    // there instead (scripts/optimize-models.mjs --close)
    closeModel?: boolean;
    lengthMeters: number;
    race: CarRaceConfig;
    windowTint?: CarWindowTint;
    paint?: CarPaint;
    raceFinish?: CarRaceFinish;
    preload?: boolean;
};

// opacity works like tint darkness: 0.8 is roughly a 20% film, 0.5 is 50%
export type CarWindowTint = {
    materials: string[];
    opacity: number;
    windshieldOpacity: number;
    color?: number;
};

export type CarPaint = {
    materials: string[];
    color: number;
    metalness: number;
    roughness: number;
    clearcoatRoughness?: number;
};

// what the race and the garage would otherwise soften (RaceVehicle.ts)
export type CarRaceFinish = {
    // how sharp the clearcoats may stay. dark paint takes a sharp one: it has
    // no white blowout in the sun to soften, and a soft one turns black grey
    coatRoughness: number;
    // lights that stay brighter than the usual cap, by material name
    glow?: Record<string, number>;
    // how much of the surroundings a material mirrors, by name. black gloss
    // turns grey under a ceiling of lamps with all of it
    reflect?: Record<string, number>;
    // cabin parts a weak gpu shouldn't shine: ones whose metal is only in
    // their picture, which it can't read, and ones the cabin lamp washes grey
    matte?: string[];
    // bare metal, by name: it mirrors a studio's lamps, not the place it's in
    metal?: string[];
};

export type DrivetrainType = 'RWD' | 'AWD' | 'FWD';

export type CarPerformanceReference = {
    label: string;
    url: string;
};

// power and torque are the published peaks. torqueCurve is the full load
// curve, [rpm, Nm], through the gearbox (hybrid motors on the same shaft
// included): the published plateau and peak power points plus estimated ends,
// see docs/cars-drivetrain.md. the rest are tuning values
export type CarPhysicsConfig = {
    powerKw: number;
    powerRpm: number;
    torqueNm: number;
    torqueRpm: number;
    torqueCurve: [number, number][];
    weightFront: number;
    cgHeight: number;
    tireGrip: number;
    cdA: number;
    clA?: number;
    frontTorqueShare?: number;
};

export type TransmissionType = 'manual' | 'dct' | 'mct' | 'amt' | 'automatic';

export type CarTransmission = {
    type: TransmissionType;
    name: string;
    // how long a gear change takes at full throttle, and the share of drive
    // torque that still gets through meanwhile: a dual clutch hands over
    // between its clutches, a manual or single clutch box cuts it
    shiftTime: number;
    shiftTorque: number;
    // revs the launch clutch or converter holds from rest at full throttle
    launchRpm: number;
    // torque multiplication of a torque converter at stall
    converterRatio?: number;
};

// the driven axle's tyre sets the rolling radius (tyres.ts). revsPerMile is
// the tyre maker's measured figure for the size when there is one
export type CarTyres = {
    front: string;
    rear: string;
    revsPerMile?: number;
};

export type CarRaceConfig = {
    visualForwardAxis?: 'positiveZ' | 'negativeZ';
    visualYawOffsetDeg?: number;
    groundOffsetMeters?: number;
    cameraFollowDistanceOffsetMeters?: number;
    startForwardOffsetMeters?: number;
    allowRwdDrift?: boolean;
    wheelNodeMap?: {
        frontLeft?: string[];
        frontRight?: string[];
        rearLeft?: string[];
        rearRight?: string[];
        candidates?: string[];
    };
    drivetrain: DrivetrainType;
    // published top speed and 0-100
    topSpeedKph: number;
    zeroToHundredSec: number;
    // electronic top speed limiter, null when the car has none
    speedLimitKph: number | null;
    massKg: number;
    // size of the model's wheels, for placing them. the drivetrain uses the
    // tyres' rolling radius
    wheelRadiusMeters: number;
    tyres: CarTyres;
    transmission: CarTransmission;
    idleRpm: number;
    // published redline, where the rev limiter cuts
    redlineRpm: number;
    // full scale of the hud tach
    tachMaxRpm: number;
    // automatic upshift at full throttle, and the downshift point
    shiftUpRpm: number;
    shiftDownRpm: number;
    finalDrive: number;
    gearRatios: number[];
    reverseRatio: number;
    steerRateLow: number;
    steerRateHigh: number;
    maxSteerAngleDeg: number;
    brakeDecel: number;
    physics: CarPhysicsConfig;
    references: CarPerformanceReference[];
};

export const carOptions: CarOption[] = [
    // the owner's own car: a 2019 C43 with a stage 2 style tune, 5 split spoke
    // wheels, a lip, skirts, a high kick spoiler and quad tips. gearing and
    // limiter are mercedes', the engine figures are an estimate
    {
        id: 'amg-c43-coupe',
        label: 'Mercedes-AMG C43 Coupe',
        resourceName: 'carModelAmgC43Coupe',
        modelPath:
            'models/Cars/2019_mercedes-amg_c43_coupe/source/2019_mercedes-amg_c43_coupe.glb',
        // the lip and the spoiler add 3 cm to the C63's body it's built on
        lengthMeters: 4.787,
        windowTint: {
            materials: ['c43mat_glass1'],
            opacity: 0.93,
            windshieldOpacity: 0.4,
            color: 0x010102,
        },
        raceFinish: {
            coatRoughness: 0.05,
            // the lamps' own light sources are named for what switches them:
            // Headlight_DRL and _Beam, Taillight_Tail, _Stop and _Reverse
            glow: {
                c43MAT_Ambient: 1.6,
                c43MAT_Lights1: 1,
                c43MAT_Headlight_DRL: 1,
                c43MAT_Taillight_Tail: 0.8,
            },
            reflect: {
                c43MAT_Spoiler_Black: 0.4,
                c43MAT_Gloss_Black: 0.5,
                c43MAT_Piano_Black: 0.28,
                c43MAT_Glass1: 0.42,
                c43MAT_Lamp_Lens_Clear: 3,
                c43MAT_Taillight_Lens: 1.2,
            },
            matte: ['c43MAT_Trim', 'c43MAT_Details_MAT1', 'c43MAT_Details_INT1', 'c43MAT_Piano_Black', 'c43MAT_Ambient'],
            metal: [
                'c43MAT_Rim_Silver',
                'c43MAT_Rim_Lip',
                'c43MAT_Badge_Chrome',
                'c43MAT_Headlight_Chrome',
            ],
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['3DWheel_Front_L', 'polySurface1_whee'],
                frontRight: ['3DWheel_Front_R', 'polySurface237_whee'],
                rearLeft: ['3DWheel_Rear_L', 'polySurface473_whee'],
                rearRight: ['3DWheel_Rear_R', 'polySurface671_whee'],
            },
            drivetrain: 'AWD',
            topSpeedKph: 250,
            // no test of the tuned car: what the game's physics gives
            zeroToHundredSec: 3.6,
            speedLimitKph: 250,
            massKg: 1800,
            wheelRadiusMeters: 0.345,
            // the optional factory 19s
            tyres: { front: '225/40 R19', rear: '255/35 R19' },
            transmission: {
                type: 'automatic',
                name: 'AMG SPEEDSHIFT TCT 9G, torque converter',
                shiftTime: 0.15,
                shiftTorque: 0.4,
                launchRpm: 2800,
                converterRatio: 1.8,
            },
            idleRpm: 700,
            redlineRpm: 6550,
            tachMaxRpm: 8000,
            shiftUpRpm: 6400,
            shiftDownRpm: 2300,
            finalDrive: 3.07,
            gearRatios: [5.35, 3.24, 2.25, 1.64, 1.21, 1.0, 0.86, 0.72, 0.6],
            reverseRatio: 4.8,
            steerRateLow: 0.74,
            steerRateHigh: 1.56,
            maxSteerAngleDeg: 33,
            brakeDecel: 42,
            physics: {
                powerKw: 350,
                powerRpm: 6000,
                torqueNm: 640,
                torqueRpm: 2500,
                // between the published stage 1 (450 hp, 600 Nm) and stage 2
                // (480 hp, 650 Nm) tunes, on the stock engine's shape
                torqueCurve: [
                    [700, 260],
                    [1000, 330],
                    [1500, 440],
                    [2000, 560],
                    [2500, 640],
                    [5000, 640],
                    [5500, 603],
                    [6000, 557],
                    [6250, 530],
                    [6550, 490],
                ],
                weightFront: 0.55,
                cgHeight: 0.49,
                tireGrip: 1.15,
                // fitted with the stock curve to Car and Driver's times
                cdA: 0.8,
                frontTorqueShare: 0.31,
            },
            references: [
                {
                    label: 'Mercedes-Benz USA 2018 C43 Coupe specifications',
                    url: 'https://media.mbusa.com/news/specs-2018-mercedes-amg-c43-coupe',
                },
                {
                    label: 'Mercedes-AMG C43 Coupe facelift press data',
                    url: 'https://emercedesbenz.com/autos/mercedes-benz/c-class/mercedes_amg_c43_coupe_cabriolet',
                },
                {
                    label: 'M276 stage 1 and 2 figures',
                    url: 'https://d-syncworks.com/tune/m276/amg-c-43',
                },
            ],
        },
        preload: true,
    },
    {
        id: 'amg-one',
        label: 'Mercedes-AMG One',
        resourceName: 'carModelAmgOne',
        modelPath:
            'models/Cars/mercedes_amg_project_one/source/mercedes_amg_project_one.glb',
        lengthMeters: 4.75,
        windowTint: {
            materials: ['amgmat_glass_021'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        // the deep metallic blue it always wore here, over the export's
        // white livery
        paint: {
            materials: [
                'amgmat_carpaint_metallic_white_074',
                'amgmat_amg_one_carpaint2_014',
            ],
            color: 0x050f2f,
            metalness: 1,
            roughness: 0.18,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['wheel_fl'],
                frontRight: ['wheel_fr'],
                rearLeft: ['wheel_rl'],
                rearRight: ['wheel_rr'],
            },
            drivetrain: 'AWD',
            topSpeedKph: 352,
            zeroToHundredSec: 2.9,
            speedLimitKph: 352,
            massKg: 1695,
            wheelRadiusMeters: 0.34,
            tyres: { front: '285/35 ZR19', rear: '335/30 ZR20' },
            transmission: {
                type: 'amt',
                name: '7-speed automated manual, single carbon clutch',
                shiftTime: 0.1,
                // the front motors keep pulling while the clutch is open
                shiftTorque: 0.3,
                launchRpm: 5500,
            },
            idleRpm: 1280,
            redlineRpm: 11000,
            tachMaxRpm: 12000,
            shiftUpRpm: 10800,
            shiftDownRpm: 4200,
            // mercedes publishes the overall ratios (gear times final drive)
            finalDrive: 1,
            gearRatios: [12.803, 9.267, 7.058, 5.581, 4.562, 3.878, 3.435],
            reverseRatio: 14.599,
            steerRateLow: 0.78,
            steerRateHigh: 1.65,
            maxSteerAngleDeg: 34,
            brakeDecel: 44,
            physics: {
                powerKw: 782,
                powerRpm: 9000,
                torqueNm: 830,
                torqueRpm: 9000,
                // system output: the v6 (422 kW at 9,000) with the crank and
                // front axle motors. only the 782 kW peak is published; the
                // peaky shape and the drag are fitted to 0-100, 0-200, 0-300
                torqueCurve: [
                    [1280, 300],
                    [3000, 380],
                    [4500, 450],
                    [6000, 560],
                    [7000, 650],
                    [8000, 750],
                    [9000, 829.7],
                    [10000, 736.7],
                    [11000, 660.6],
                ],
                weightFront: 0.42,
                cgHeight: 0.42,
                tireGrip: 1.32,
                cdA: 1.15,
                clA: 1.2,
                frontTorqueShare: 0.3,
            },
            references: [
                {
                    label: 'Mercedes-AMG ONE Technical Data',
                    url: 'https://www.mercedes-amg.com/en/home/vehicles/amg-one/hypercar.html',
                },
                {
                    label: 'AMG ONE press data (gear ratios, tyres)',
                    url: 'https://www.amginyears.com/amg-overview/amg-project-one/',
                },
            ],
        },
    },
    {
        id: 'bmw-e92-m3',
        label: 'BMW E92 M3',
        resourceName: 'carModelBmwE92',
        modelPath:
            'models/Cars/bmw_m3_e92_stance/source/bmw_m3_e92_stance.glb',
        lengthMeters: 4.615,
        windowTint: {
            materials: ['e92_glass', 'e92_glass_int'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        // polar white: solid (non-metallic) white under a glossy clearcoat
        paint: {
            materials: ['e92_paint'],
            color: 0xd8d9d6,
            metalness: 0,
            roughness: 0.28,
            clearcoatRoughness: 0.03,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['e92_wheel_05a_19x9.002'],
                frontRight: ['e92_wheel_05a_19x9'],
                rearLeft: ['e92_wheel_05a_19x9.003'],
                rearRight: ['e92_wheel_05a_19x9.001'],
            },
            drivetrain: 'RWD',
            topSpeedKph: 250,
            zeroToHundredSec: 4.8,
            speedLimitKph: 250,
            massKg: 1655,
            wheelRadiusMeters: 0.335,
            tyres: {
                front: '245/40 ZR18',
                rear: '265/40 ZR18',
                revsPerMile: 790,
            },
            transmission: {
                type: 'manual',
                name: '6-speed manual (Getrag), twin plate clutch',
                // a quick driver's full throttle shift, clutch in and out
                shiftTime: 0.3,
                shiftTorque: 0,
                launchRpm: 4200,
            },
            idleRpm: 700,
            redlineRpm: 8400,
            tachMaxRpm: 9000,
            shiftUpRpm: 8250,
            shiftDownRpm: 3200,
            finalDrive: 3.846,
            gearRatios: [4.055, 2.369, 1.582, 1.192, 1.0, 0.872],
            reverseRatio: 3.678,
            steerRateLow: 0.72,
            steerRateHigh: 1.58,
            maxSteerAngleDeg: 35,
            brakeDecel: 40,
            physics: {
                powerKw: 309,
                powerRpm: 8300,
                torqueNm: 400,
                torqueRpm: 3900,
                // 400 Nm at 3,900 and 309 kW at 8,300 are bmw's; 85% of the
                // peak holds over a 6,500 rpm span. the rest is shape
                torqueCurve: [
                    [700, 250],
                    [1000, 290],
                    [1800, 340],
                    [2500, 360],
                    [3000, 375],
                    [3900, 400],
                    [5000, 395],
                    [6000, 390],
                    [7000, 380],
                    [8300, 355.5],
                    [8400, 350],
                ],
                weightFront: 0.52,
                cgHeight: 0.48,
                tireGrip: 1.15,
                cdA: 0.684,
            },
            references: [
                {
                    label: 'BMW Group M3 Coupe Press Data',
                    url: 'https://www.press.bmwgroup.com/middle-east/article/detail/T0048125EN/the-new-bmw-m3-coupe-turning-powerful-passion-into-supreme-performance?language=en',
                },
                {
                    label: 'BMW M3 press kit technical data (2007)',
                    url: 'https://www.e46fanatics.com/d1/pdf/the_new_bmw_m3.pdf',
                },
            ],
        },
    },
    {
        id: 'amg-c63-507',
        label: 'Mercedes-AMG C63 507',
        resourceName: 'carModelAmgC63507',
        modelPath:
            'models/Cars/2014_mercedes-benz_c63_amg_edition_507/source/2014_mercedes-benz_c63_amg_edition_507.glb',
        lengthMeters: 4.72,
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['polySurface1_whee'],
                frontRight: ['polySurface237_whee'],
                rearLeft: ['polySurface473_whee'],
                rearRight: ['polySurface671_whee'],
            },
            drivetrain: 'RWD',
            topSpeedKph: 280,
            zeroToHundredSec: 4.2,
            speedLimitKph: 280,
            massKg: 1798,
            wheelRadiusMeters: 0.34,
            tyres: { front: '235/35 R19', rear: '255/30 R19' },
            transmission: {
                type: 'mct',
                name: 'AMG SPEEDSHIFT MCT 7-speed, wet start clutch',
                shiftTime: 0.1,
                shiftTorque: 0.3,
                launchRpm: 3500,
            },
            idleRpm: 700,
            redlineRpm: 7200,
            tachMaxRpm: 8000,
            shiftUpRpm: 7050,
            shiftDownRpm: 2600,
            finalDrive: 2.82,
            gearRatios: [4.38, 2.86, 1.92, 1.37, 1.0, 0.82, 0.73],
            reverseRatio: 3.42,
            steerRateLow: 0.7,
            steerRateHigh: 1.5,
            maxSteerAngleDeg: 34,
            brakeDecel: 42,
            physics: {
                powerKw: 373,
                powerRpm: 6800,
                torqueNm: 610,
                torqueRpm: 5200,
                // 610 Nm at 5,200 and 373 kW at 6,800 are mercedes'; the rest
                // is the usual shape of the big na v8
                torqueCurve: [
                    [700, 380],
                    [1500, 450],
                    [2000, 500],
                    [3000, 555],
                    [4000, 590],
                    [5200, 610],
                    [6000, 580],
                    [6800, 523.8],
                    [7200, 480],
                ],
                weightFront: 0.54,
                cgHeight: 0.5,
                tireGrip: 1.12,
                // not published, fitted to car and driver's high speed times
                cdA: 0.85,
            },
            references: [
                {
                    label: 'Car and Driver C63 AMG 507 Test',
                    url: 'https://www.caranddriver.com/reviews/a15111205/2014-mercedes-benz-c63-amg-edition-507-test-review/',
                },
                {
                    label: 'Mercedes-Benz archive, C 63 AMG Edition 507 data',
                    url: 'https://mercedes-benz-publicarchive.com/marsClassic/en/instance/ko/C-63-AMG-Edition-507-2013---2014.xhtml?oid=189266535',
                },
            ],
        },
    },
    {
        id: 'amg-c63s-coupe',
        label: 'Mercedes-AMG C63s Coupe',
        resourceName: 'carModelAmgC63sCoupe',
        modelPath:
            'models/Cars/2019_mercedes-benz_c63_s_amg_coupe/source/2019_mercedes-benz_c63_s_amg_coupe.glb',
        lengthMeters: 4.75,
        windowTint: {
            materials: ['c63mat_glass1'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['3DWheel_Front_L', 'polySurface1_whee'],
                frontRight: ['3DWheel_Front_R', 'polySurface237_whee'],
                rearLeft: ['3DWheel_Rear_L', 'polySurface473_whee'],
                rearRight: ['3DWheel_Rear_R', 'polySurface671_whee'],
            },
            drivetrain: 'RWD',
            topSpeedKph: 290,
            zeroToHundredSec: 3.9,
            speedLimitKph: 290,
            massKg: 1815,
            wheelRadiusMeters: 0.345,
            tyres: {
                front: '255/35 ZR19',
                rear: '285/30 ZR19',
                revsPerMile: 805,
            },
            transmission: {
                type: 'mct',
                name: 'AMG SPEEDSHIFT MCT 9G, wet start clutch',
                shiftTime: 0.1,
                shiftTorque: 0.3,
                launchRpm: 3000,
            },
            idleRpm: 700,
            redlineRpm: 7000,
            tachMaxRpm: 8000,
            shiftUpRpm: 6850,
            shiftDownRpm: 2500,
            finalDrive: 2.82,
            gearRatios: [5.35, 3.24, 2.25, 1.64, 1.21, 1.0, 0.86, 0.72, 0.6],
            reverseRatio: 4.8,
            steerRateLow: 0.74,
            steerRateHigh: 1.56,
            maxSteerAngleDeg: 33,
            brakeDecel: 43,
            physics: {
                powerKw: 375,
                powerRpm: 6250,
                torqueNm: 700,
                torqueRpm: 2000,
                // 700 Nm from 2,000 to 4,500 and 375 kW from 5,500 to 6,250
                // are mercedes'; below the plateau and past it are estimates
                torqueCurve: [
                    [700, 380],
                    [1000, 450],
                    [1500, 600],
                    [2000, 700],
                    [4500, 700],
                    [5500, 651.1],
                    [5750, 622.8],
                    [6000, 596.8],
                    [6250, 573],
                    [7000, 477.5],
                ],
                weightFront: 0.54,
                cgHeight: 0.5,
                tireGrip: 1.18,
                cdA: 0.72,
            },
            references: [
                {
                    label: 'Car and Driver 2019 AMG C63 Specs',
                    url: 'https://www.caranddriver.com/mercedes-amg/c63-2019',
                },
                {
                    label: 'Car and Driver 2019 AMG C63 S test',
                    url: 'https://www.caranddriver.com/reviews/a22174935/2019-mercedes-amg-c63-first-drive-review/',
                },
            ],
        },
    },
    {
        id: 'bmw-f82-m4',
        label: 'BMW F82 M4',
        resourceName: 'carModelBmwF82M4',
        modelPath: 'models/Cars/bmw_m4_f82/source/bmw_m4_f82.glb',
        lengthMeters: 4.67,
        windowTint: {
            materials: ['arm4_glass', 'arm4_glass_tinted'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['arm4_vt_wheel.002'],
                frontRight: ['arm4_vt_wheel'],
                rearLeft: ['arm4_vt_wheel.003'],
                rearRight: ['arm4_vt_wheel.001'],
            },
            drivetrain: 'RWD',
            topSpeedKph: 250,
            zeroToHundredSec: 4.1,
            speedLimitKph: 250,
            massKg: 1625,
            wheelRadiusMeters: 0.34,
            tyres: { front: '255/40 ZR18', rear: '275/40 ZR18' },
            transmission: {
                type: 'dct',
                name: '7-speed M DCT (Getrag 7DCT)',
                shiftTime: 0.1,
                shiftTorque: 0.7,
                launchRpm: 2500,
            },
            idleRpm: 720,
            redlineRpm: 7600,
            tachMaxRpm: 8000,
            shiftUpRpm: 7450,
            shiftDownRpm: 2400,
            finalDrive: 3.462,
            gearRatios: [4.806, 2.593, 1.701, 1.277, 1.0, 0.844, 0.671],
            reverseRatio: 4.172,
            steerRateLow: 0.75,
            steerRateHigh: 1.62,
            maxSteerAngleDeg: 34,
            brakeDecel: 41,
            physics: {
                powerKw: 317,
                powerRpm: 7300,
                torqueNm: 550,
                torqueRpm: 1850,
                // 550 Nm from 1,850 to 5,500 and 317 kW from 5,500 to 7,300
                // are bmw's; below 1,850 and past 7,300 are estimates
                torqueCurve: [
                    [720, 300],
                    [1000, 380],
                    [1500, 480],
                    [1850, 550],
                    [5500, 550],
                    [6000, 504.5],
                    [6500, 465.7],
                    [7000, 432.4],
                    [7300, 414.7],
                    [7600, 383.2],
                ],
                weightFront: 0.52,
                cgHeight: 0.48,
                tireGrip: 1.2,
                cdA: 0.758,
            },
            references: [
                {
                    label: 'BMW USA M4 Coupe media information',
                    url: 'https://www.press.bmwgroup.com/usa/article/attachment/T0160684EN_US/391903',
                },
                {
                    label: 'Car and Driver 2015 BMW M4 DCT test',
                    url: 'https://www.caranddriver.com/reviews/a15110053/2015-bmw-m4-dct-automatic-test-review/',
                },
            ],
        },
    },
    {
        id: 'bmw-f90-m5-competition',
        label: 'BMW F90 M5 Competition',
        resourceName: 'carModelBmwF90M5Competition',
        modelPath:
            'models/Cars/bmw_f90_m5_competition/source/2021_bmw_m5_competition.glb',
        lengthMeters: 4.983,
        race: {
            visualForwardAxis: 'positiveZ',
            allowRwdDrift: true,
            wheelNodeMap: {
                frontLeft: ['polySurface213'],
                frontRight: ['polySurface455'],
                rearLeft: ['polySurface697'],
                rearRight: ['polySurface939'],
                candidates: [
                    'polySurface213',
                    'polySurface455',
                    'polySurface697',
                    'polySurface939',
                ],
            },
            drivetrain: 'AWD',
            topSpeedKph: 305,
            zeroToHundredSec: 3.3,
            // with the M Driver's Package, 250 without
            speedLimitKph: 305,
            massKg: 1935,
            wheelRadiusMeters: 0.35,
            tyres: {
                front: '275/35 ZR20',
                rear: '285/35 ZR20',
                revsPerMile: 746,
            },
            transmission: {
                type: 'automatic',
                name: '8-speed M Steptronic (ZF 8HP), torque converter',
                shiftTime: 0.15,
                shiftTorque: 0.4,
                launchRpm: 3000,
                converterRatio: 1.8,
            },
            idleRpm: 650,
            redlineRpm: 7200,
            tachMaxRpm: 8000,
            shiftUpRpm: 7000,
            shiftDownRpm: 2200,
            finalDrive: 3.15,
            gearRatios: [5, 3.2, 2.143, 1.72, 1.313, 1, 0.823, 0.64],
            reverseRatio: 3.478,
            steerRateLow: 0.72,
            steerRateHigh: 1.55,
            maxSteerAngleDeg: 34,
            brakeDecel: 43,
            physics: {
                powerKw: 460,
                powerRpm: 6000,
                torqueNm: 750,
                torqueRpm: 1800,
                // 750 Nm from 1,800 to 5,860 and 460 kW at 6,000 are bmw's;
                // below the plateau and the fall to the limiter are estimates
                torqueCurve: [
                    [650, 330],
                    [1000, 420],
                    [1500, 620],
                    [1800, 750],
                    [5860, 750],
                    [6000, 732.1],
                    [6500, 653.8],
                    [7000, 586.6],
                    [7200, 557],
                ],
                weightFront: 0.54,
                cgHeight: 0.52,
                tireGrip: 1.15,
                cdA: 0.758,
                frontTorqueShare: 0.35,
            },
            references: [
                {
                    label: 'BMW M5 Competition Technical Data',
                    url: 'https://www.bmw-m.com/en/topics/magazine-article-pool/bmw-m5-competition-f90-technical-data.html',
                },
                {
                    label: 'BMW M5 Competition specifications (2018)',
                    url: 'https://www.press.bmwgroup.com/global/article/attachment/T0280678EN/412670',
                },
            ],
        },
    },
    {
        id: 'bmw-m8-competition-coupe',
        label: 'BMW M8 Competition Coupe',
        resourceName: 'carModelBmwM8CompetitionCoupe',
        modelPath:
            'models/Cars/bmw_m8_competition_coupe/source/2020_bmw_m8_competition_coupe.glb',
        lengthMeters: 4.867,
        race: {
            visualForwardAxis: 'positiveZ',
            allowRwdDrift: true,
            wheelNodeMap: {
                frontLeft: ['3DWheel Front L'],
                frontRight: ['3DWheel Front R'],
                rearLeft: ['3DWheel Rear L'],
                rearRight: ['3DWheel Rear R'],
                candidates: [
                    '3DWheel Front L',
                    '3DWheel Front R',
                    '3DWheel Rear L',
                    '3DWheel Rear R',
                ],
            },
            drivetrain: 'AWD',
            topSpeedKph: 305,
            zeroToHundredSec: 3.2,
            // with the M Driver's Package, 250 without
            speedLimitKph: 305,
            massKg: 1960,
            wheelRadiusMeters: 0.35,
            tyres: {
                front: '275/35 ZR20',
                rear: '285/35 ZR20',
                revsPerMile: 746,
            },
            transmission: {
                type: 'automatic',
                name: '8-speed M Steptronic (ZF 8HP), torque converter',
                shiftTime: 0.15,
                shiftTorque: 0.4,
                launchRpm: 3000,
                converterRatio: 1.8,
            },
            idleRpm: 650,
            redlineRpm: 7200,
            tachMaxRpm: 8000,
            shiftUpRpm: 7000,
            shiftDownRpm: 2200,
            finalDrive: 3.154,
            gearRatios: [5, 3.2, 2.143, 1.72, 1.313, 1, 0.823, 0.64],
            reverseRatio: 3.478,
            steerRateLow: 0.72,
            steerRateHigh: 1.55,
            maxSteerAngleDeg: 34,
            brakeDecel: 43,
            physics: {
                powerKw: 460,
                powerRpm: 6000,
                torqueNm: 750,
                torqueRpm: 1800,
                // same S63 as the M5 Competition: 750 Nm from 1,800 to 5,860
                // and 460 kW at 6,000 are bmw's, the ends are estimates
                torqueCurve: [
                    [650, 330],
                    [1000, 420],
                    [1500, 620],
                    [1800, 750],
                    [5860, 750],
                    [6000, 732.1],
                    [6500, 653.8],
                    [7000, 586.6],
                    [7200, 557],
                ],
                weightFront: 0.53,
                cgHeight: 0.5,
                tireGrip: 1.2,
                cdA: 0.7425,
                frontTorqueShare: 0.35,
            },
            references: [
                {
                    label: 'BMW M8 Competition Coupe Technical Data',
                    url: 'https://www.bmw-m.com/en/topics/magazine-article-pool/bmw-m8-competition-coupe-f92-technical-data.html',
                },
                {
                    label: 'BMW M8 Coupe and M8 Competition specifications',
                    url: 'https://www.press.bmwgroup.com/global/article/attachment/T0330570EN/477179',
                },
            ],
        },
    },
    {
        id: 'mercedes-gt63s-edition-one',
        label: 'Mercedes-AMG GT63s Edition One',
        resourceName: 'carModelMercedesGt63sEditionOne',
        modelPath:
            'models/Cars/mercedes_benz_gt63s_edition_one/source/gt63s_edition1.glb',
        closeModel: true,
        lengthMeters: 5.054,
        windowTint: {
            materials: ['window tint 20', 'glass'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            allowRwdDrift: true,
            wheelNodeMap: {
                frontLeft: ['Mesh038', 'Mesh.038'],
                frontRight: ['Mesh020', 'Mesh.020'],
                rearLeft: ['Mesh023', 'Mesh.023'],
                rearRight: ['Mesh010', 'Mesh.010'],
                candidates: [
                    'Mesh038',
                    'Mesh020',
                    'Mesh023',
                    'Mesh010',
                    'Mesh.038',
                    'Mesh.020',
                    'Mesh.023',
                    'Mesh.010',
                ],
            },
            drivetrain: 'AWD',
            topSpeedKph: 315,
            zeroToHundredSec: 3.2,
            speedLimitKph: 315,
            massKg: 2120,
            wheelRadiusMeters: 0.355,
            tyres: { front: '275/35 R21', rear: '315/30 R21' },
            transmission: {
                type: 'mct',
                name: 'AMG SPEEDSHIFT MCT 9G, wet start clutch',
                shiftTime: 0.1,
                shiftTorque: 0.3,
                launchRpm: 3000,
            },
            idleRpm: 700,
            redlineRpm: 7000,
            tachMaxRpm: 8000,
            shiftUpRpm: 6850,
            shiftDownRpm: 2200,
            finalDrive: 3.27,
            gearRatios: [5.35, 3.24, 2.25, 1.64, 1.21, 1, 0.86, 0.72, 0.6],
            reverseRatio: 4.8,
            steerRateLow: 0.69,
            steerRateHigh: 1.46,
            maxSteerAngleDeg: 32,
            brakeDecel: 44,
            physics: {
                powerKw: 470,
                powerRpm: 6500,
                torqueNm: 900,
                torqueRpm: 2500,
                // 900 Nm from 2,500 to 4,500 and 470 kW from 5,500 to 6,500
                // are mercedes'; below the plateau and past it are estimates
                torqueCurve: [
                    [700, 450],
                    [1000, 520],
                    [1500, 650],
                    [2000, 800],
                    [2500, 900],
                    [4500, 900],
                    [5500, 816],
                    [6000, 748],
                    [6500, 690.5],
                    [7000, 613.9],
                ],
                weightFront: 0.55,
                cgHeight: 0.53,
                tireGrip: 1.15,
                cdA: 0.78,
                frontTorqueShare: 0.4,
            },
            references: [
                {
                    label: 'Car and Driver 2020 AMG GT63 S Specs',
                    url: 'https://www.caranddriver.com/mercedes-amg/gt63',
                },
                {
                    label: 'Mercedes-AMG GT 63 S 4MATIC+ Edition 1 press data',
                    url: 'https://www.caricos.com/cars/m/mercedes-benz/2019_mercedes-amg_gt63_s_edition_1/',
                },
            ],
        },
    },
    {
        id: 'toyota-crown-platinum',
        label: 'Toyota Crown Platinum',
        resourceName: 'carModelToyotaCrownPlatinum',
        modelPath:
            'models/Cars/toyota_crown_2025/source/toyota_crown_2025.glb',
        closeModel: true,
        lengthMeters: 4.98,
        race: {
            visualForwardAxis: 'negativeZ',
            visualYawOffsetDeg: 0,
            groundOffsetMeters: 0,
            startForwardOffsetMeters: 0,
            drivetrain: 'AWD',
            wheelNodeMap: {
                frontLeft: ['316_black_0'],
                frontRight: ['356_black_0'],
                rearLeft: ['340_black_0'],
                rearRight: ['348_black_0'],
                candidates: ['340_black_0', '316_black_0', '348_black_0', '356_black_0'],
            },
            topSpeedKph: 208,
            zeroToHundredSec: 5.6,
            speedLimitKph: 208,
            massKg: 1968,
            wheelRadiusMeters: 0.35,
            tyres: { front: '225/45 R21', rear: '225/45 R21' },
            transmission: {
                type: 'automatic',
                name: 'Direct Shift-6AT, wet start clutch instead of a converter',
                shiftTime: 0.3,
                shiftTorque: 0.4,
                launchRpm: 2400,
            },
            idleRpm: 800,
            redlineRpm: 6500,
            tachMaxRpm: 7000,
            shiftUpRpm: 6200,
            shiftDownRpm: 1900,
            // toyota doesn't publish these; they're lexus' figures for the
            // same hybrid max transaxle in the RX 500h
            finalDrive: 3.737,
            gearRatios: [4.475, 2.517, 1.561, 1.143, 0.851, 0.672],
            reverseRatio: 3.196,
            steerRateLow: 0.66,
            steerRateHigh: 1.46,
            maxSteerAngleDeg: 33,
            brakeDecel: 39,
            physics: {
                powerKw: 254,
                powerRpm: 6000,
                torqueNm: 542,
                torqueRpm: 2000,
                // hybrid max output through the gearbox: 400 lb-ft (542 Nm)
                // is toyota's system torque. the 340 hp system peak needs the
                // small battery, so past the plateau the curve is fitted to
                // car and driver's full throttle run (about 217 kW sustained)
                torqueCurve: [
                    [800, 380],
                    [1500, 480],
                    [2000, 542],
                    [3000, 542],
                    [4000, 470],
                    [5000, 400],
                    [6000, 345],
                    [6500, 310],
                ],
                weightFront: 0.58,
                cgHeight: 0.58,
                tireGrip: 1.0,
                cdA: 0.75,
                frontTorqueShare: 0.45,
            },
            references: [
                {
                    label: 'Car and Driver 2023 Toyota Crown Tested',
                    url: 'https://www.caranddriver.com/reviews/a41711747/2023-toyota-crown-drive/',
                },
                {
                    label: 'Toyota Canada 2025 Crown product information',
                    url: 'https://toyotacanada.scene7.com/is/content/toyotacanada/2025%20Crown%20Product%20Informationpdf',
                },
                {
                    label: 'Lexus UK RX technical specifications (Hybrid MAX ratios)',
                    url: 'https://media.lexus.co.uk/wp-content/uploads/sites/3/pdf/230217M-RX-Tech-Spec.pdf',
                },
            ],
        },
    },
    {
        id: 'lamborghini-huracan',
        label: 'Lamborghini Huracán LP 610-4',
        resourceName: 'carModelLamborghiniHuracan',
        modelPath:
            'models/Cars/lamborghini_huracan/source/lamborghini_huracan.glb',
        lengthMeters: 4.459,
        windowTint: {
            materials: ['window_material'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['wheel_fl'],
                frontRight: ['wheel_fr'],
                rearLeft: ['wheel_rl'],
                rearRight: ['wheel_rr'],
            },
            drivetrain: 'AWD',
            topSpeedKph: 325,
            zeroToHundredSec: 3.2,
            // it tops out on the rev limiter in 7th
            speedLimitKph: null,
            massKg: 1553,
            wheelRadiusMeters: 0.34,
            tyres: { front: '245/30 R20', rear: '305/30 R20' },
            transmission: {
                type: 'dct',
                name: '7-speed LDF dual clutch',
                shiftTime: 0.1,
                shiftTorque: 0.7,
                launchRpm: 4200,
            },
            idleRpm: 1000,
            redlineRpm: 8500,
            tachMaxRpm: 9000,
            shiftUpRpm: 8400,
            shiftDownRpm: 3500,
            // overall ratios: the box has two output shafts with their own
            // final drives (4.89 for 1st, 4th, 5th; 3.938 for the rest)
            finalDrive: 1,
            gearRatios: [15.32, 10.19, 7.711, 6.083, 4.787, 3.843, 3.312],
            reverseRatio: 12.94,
            steerRateLow: 0.78,
            steerRateHigh: 1.65,
            maxSteerAngleDeg: 34,
            brakeDecel: 42,
            physics: {
                powerKw: 449,
                powerRpm: 8250,
                torqueNm: 560,
                torqueRpm: 6500,
                // 449 kW at 8,250 and 560 Nm at 6,500 are lamborghini's,
                // the shape between and below is estimated
                torqueCurve: [
                    [1000, 330],
                    [2000, 400],
                    [3000, 450],
                    [4000, 490],
                    [5000, 520],
                    [6500, 560],
                    [7500, 545],
                    [8250, 520],
                    [8500, 505],
                ],
                weightFront: 0.42,
                cgHeight: 0.45,
                tireGrip: 1.25,
                cdA: 0.74,
                clA: 0.3,
                frontTorqueShare: 0.3,
            },
            references: [
                {
                    label: 'Car and Driver 2015 Huracán LP610-4 test',
                    url: 'https://www.caranddriver.com/reviews/a15108747/2015-lamborghini-huracan-lp610-4-tested-review/',
                },
                {
                    label: 'Huracán owner\'s handbook gear ratios (STO, same LDF box)',
                    url: 'https://www.manualslib.com/manual/3723878/Lamborghini-Huracan-Sto-2021.html?page=392',
                },
            ],
        },
    },
    {
        id: 'lamborghini-aventador-s',
        label: 'Lamborghini Aventador S',
        resourceName: 'carModelLamborghiniAventadorS',
        modelPath:
            'models/Cars/lamborghini_aventador_s/source/lamborghini_aventador_s.glb',
        lengthMeters: 4.797,
        windowTint: {
            materials: ['lambom_glass_windowfront_low1'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['wheel_fl'],
                frontRight: ['wheel_fr'],
                rearLeft: ['wheel_rl'],
                rearRight: ['wheel_rr'],
            },
            drivetrain: 'AWD',
            topSpeedKph: 350,
            zeroToHundredSec: 2.9,
            speedLimitKph: null,
            massKg: 1740,
            wheelRadiusMeters: 0.345,
            tyres: { front: '255/30 R20', rear: '355/25 R21' },
            transmission: {
                type: 'amt',
                name: '7-speed ISR automated manual, single clutch',
                shiftTime: 0.1,
                shiftTorque: 0,
                launchRpm: 5500,
            },
            idleRpm: 1000,
            redlineRpm: 8500,
            tachMaxRpm: 9000,
            shiftUpRpm: 8400,
            shiftDownRpm: 3500,
            finalDrive: 2.867,
            gearRatios: [3.909, 2.438, 1.81, 1.458, 1.185, 0.967, 0.844],
            reverseRatio: 2.929,
            steerRateLow: 0.74,
            steerRateHigh: 1.6,
            maxSteerAngleDeg: 33,
            brakeDecel: 42,
            physics: {
                powerKw: 544,
                powerRpm: 8400,
                torqueNm: 690,
                torqueRpm: 5500,
                // 544 kW at 8,400 and 690 Nm at 5,500 are lamborghini's,
                // the shape between and below is estimated
                torqueCurve: [
                    [1000, 400],
                    [2000, 480],
                    [3000, 560],
                    [4000, 630],
                    [5500, 690],
                    [6500, 680],
                    [7500, 650],
                    [8400, 618],
                    [8500, 610],
                ],
                weightFront: 0.43,
                cgHeight: 0.46,
                tireGrip: 1.35,
                cdA: 0.77,
                clA: 0.4,
                frontTorqueShare: 0.3,
            },
            references: [
                {
                    label: 'Lamborghini Aventador S technical data',
                    url: 'https://autointernational.com.my/WebNews/News/Year%202017/Lamborghini%20Avantador%20S%20-%202%20Mar%2017/Aventador%20S%20technical%20specs.pdf',
                },
                {
                    label: 'Car and Driver 2017 Aventador S first drive',
                    url: 'https://www.caranddriver.com/reviews/a15098260/2017-lamborghini-aventador-s-first-drive-review/',
                },
            ],
        },
    },
    {
        id: 'ferrari-laferrari',
        label: 'Ferrari LaFerrari',
        resourceName: 'carModelFerrariLaFerrari',
        modelPath:
            'models/Cars/ferrari_laferrari/source/ferrari_laferrari.glb',
        lengthMeters: 4.702,
        windowTint: {
            materials: ['mat_glass'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['wheel_fl'],
                frontRight: ['wheel_fr'],
                rearLeft: ['wheel_rl'],
                rearRight: ['wheel_rr'],
            },
            drivetrain: 'RWD',
            allowRwdDrift: true,
            topSpeedKph: 350,
            zeroToHundredSec: 3.0,
            // ferrari says over 350 without saying it's governed; the sim
            // holds it there
            speedLimitKph: 350,
            massKg: 1585,
            wheelRadiusMeters: 0.34,
            tyres: { front: '265/30 ZR19', rear: '345/30 ZR20' },
            transmission: {
                type: 'dct',
                name: '7-speed dual clutch',
                shiftTime: 0.1,
                // the hy-kers motor fills the gap
                shiftTorque: 0.8,
                launchRpm: 3500,
            },
            idleRpm: 1000,
            redlineRpm: 9250,
            tachMaxRpm: 10000,
            shiftUpRpm: 9100,
            shiftDownRpm: 4000,
            // the f12berlinetta's box and axle: motor trend measured the same
            // 4.38 final drive and 3.02 overall top gear on the laferrari
            finalDrive: 4.375,
            gearRatios: [3.077, 2.185, 1.626, 1.286, 1.028, 0.839, 0.693],
            reverseRatio: 2.791,
            steerRateLow: 0.78,
            steerRateHigh: 1.65,
            maxSteerAngleDeg: 34,
            brakeDecel: 44,
            physics: {
                powerKw: 708,
                powerRpm: 9000,
                torqueNm: 900,
                torqueRpm: 6750,
                // v12 and hy-kers together: 963 cv (708 kw) and over 900 Nm
                // are ferrari's; the v12 alone makes 700 Nm at 6,750. the
                // low end, where the motor fills in, is estimated
                torqueCurve: [
                    [1000, 600],
                    [2000, 760],
                    [3000, 820],
                    [4000, 860],
                    [5000, 880],
                    [6750, 900],
                    [8000, 830],
                    [9000, 751],
                    [9250, 720],
                ],
                weightFront: 0.41,
                cgHeight: 0.4,
                tireGrip: 1.3,
                cdA: 0.75,
                clA: 0.6,
            },
            references: [
                {
                    label: 'Ferrari LaFerrari technical specifications',
                    url: 'https://web.archive.org/web/20150110075807/http://www.laferrari.com/en/techicalspecifications/',
                },
                {
                    label: 'Motor Trend LaFerrari first test',
                    url: 'https://www.motortrend.com/reviews/ferrari-laferrari-first-test/',
                },
                {
                    label: 'Ferrari F12berlinetta owner\'s manual (gear ratios)',
                    url: 'https://www.manualslib.com/manual/1110293/Ferrari-2012-F12-Berlinetta.html?page=28',
                },
            ],
        },
    },
    {
        id: 'mclaren-p1',
        label: 'McLaren P1',
        resourceName: 'carModelMclarenP1',
        modelPath: 'models/Cars/mclaren_p1/source/mclaren_p1.glb',
        lengthMeters: 4.588,
        windowTint: {
            materials: ['windows_alpha', 'clear_glass'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['wheel_fl'],
                frontRight: ['wheel_fr'],
                rearLeft: ['wheel_rl'],
                rearRight: ['wheel_rr'],
            },
            drivetrain: 'RWD',
            allowRwdDrift: true,
            topSpeedKph: 350,
            zeroToHundredSec: 2.8,
            speedLimitKph: 350,
            massKg: 1492,
            wheelRadiusMeters: 0.335,
            tyres: { front: '245/35 R19', rear: '315/30 R20' },
            transmission: {
                type: 'dct',
                name: '7-speed SSG dual clutch',
                shiftTime: 0.1,
                // the ipas motor fills the gap
                shiftTorque: 0.8,
                launchRpm: 3500,
            },
            idleRpm: 850,
            redlineRpm: 8500,
            tachMaxRpm: 9000,
            shiftUpRpm: 8350,
            shiftDownRpm: 3500,
            finalDrive: 3.308,
            gearRatios: [3.981, 2.613, 1.905, 1.479, 1.161, 0.906, 0.686],
            reverseRatio: 3.981,
            steerRateLow: 0.78,
            steerRateHigh: 1.65,
            maxSteerAngleDeg: 34,
            brakeDecel: 45,
            physics: {
                powerKw: 674,
                powerRpm: 7500,
                torqueNm: 900,
                torqueRpm: 4000,
                // engine and ipas together: 916 ps (674 kW) and 900 Nm are
                // mclaren's; the engine alone makes 720 Nm from 4,000 to 7,000
                torqueCurve: [
                    [850, 560],
                    [2000, 800],
                    [3000, 880],
                    [4000, 900],
                    [5000, 900],
                    [6000, 880],
                    [7000, 860],
                    [7500, 858],
                    [8500, 690],
                ],
                weightFront: 0.42,
                cgHeight: 0.4,
                tireGrip: 1.3,
                cdA: 0.8,
                clA: 0.8,
            },
            references: [
                {
                    label: 'McLaren P1 owner\'s handbook (ratios, tyres, weights)',
                    url: 'https://www.manualslib.com/manual/1643049/Mclaren-P1.html?page=224',
                },
                {
                    label: 'Motor Trend McLaren P1 test',
                    url: 'https://www.motortrend.com/reviews/mclaren-p1-how-i-set-the-motor-trend-production-car-record/',
                },
            ],
        },
    },
    {
        id: 'porsche-918-spyder',
        label: 'Porsche 918 Spyder',
        resourceName: 'carModelPorsche918Spyder',
        modelPath:
            'models/Cars/porsche_918_spyder/source/porsche_918_spyder.glb',
        lengthMeters: 4.643,
        windowTint: {
            materials: ['window_material1'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['wheel_fl'],
                frontRight: ['wheel_fr'],
                rearLeft: ['wheel_rl'],
                rearRight: ['wheel_rr'],
            },
            drivetrain: 'AWD',
            topSpeedKph: 345,
            zeroToHundredSec: 2.6,
            speedLimitKph: null,
            massKg: 1674,
            wheelRadiusMeters: 0.36,
            tyres: { front: '265/35 ZR20', rear: '325/30 ZR21' },
            transmission: {
                type: 'dct',
                name: '7-speed PDK',
                shiftTime: 0.1,
                // the motors keep pulling through the change
                shiftTorque: 0.8,
                launchRpm: 3000,
            },
            idleRpm: 950,
            redlineRpm: 9150,
            tachMaxRpm: 10000,
            shiftUpRpm: 9000,
            shiftDownRpm: 3500,
            finalDrive: 3.09,
            gearRatios: [3.91, 2.29, 1.58, 1.19, 0.97, 0.83, 0.67],
            reverseRatio: 3.55,
            steerRateLow: 0.78,
            steerRateHigh: 1.65,
            maxSteerAngleDeg: 34,
            brakeDecel: 44,
            physics: {
                powerKw: 652,
                powerRpm: 8700,
                torqueNm: 1280,
                torqueRpm: 2000,
                // system output with both motors: 652 kW and 1,280 Nm are
                // porsche's (the v8 alone: 447 kW at 8,700, 540 Nm at
                // 6,700). the motors carry the low end, the shape is estimated
                torqueCurve: [
                    [950, 1100],
                    [2000, 1280],
                    [3000, 1250],
                    [4000, 1150],
                    [5000, 960],
                    [6000, 830],
                    [7000, 760],
                    [8700, 716],
                    [9150, 680],
                ],
                weightFront: 0.43,
                cgHeight: 0.4,
                tireGrip: 1.2,
                cdA: 1.0,
                clA: 0.5,
                frontTorqueShare: 0.25,
            },
            references: [
                {
                    label: 'Porsche 918 Spyder press kit (2013)',
                    url: 'https://web.archive.org/web/20190721105445/https://presse.porsche.de/presskits_until_2015/products/2013/spyder/text/presskit/918_Spyder_Fahrvorstellung_EN6_hp.pdf',
                },
                {
                    label: 'Car and Driver 918 Spyder test',
                    url: 'https://www.caranddriver.com/features/a15111035/the-2015-porsche-918-spyder-is-the-quickest-road-car-in-the-world-feature/',
                },
            ],
        },
    },
    {
        id: 'bugatti-chiron-super-sport',
        label: 'Bugatti Chiron Super Sport',
        resourceName: 'carModelBugattiChironSuperSport',
        modelPath:
            'models/Cars/bugatti_chiron_super_sport/source/bugatti_chiron_super_sport.glb',
        lengthMeters: 4.794,
        windowTint: {
            materials: ['csBugatti_ChironSuperSport_2022Window_Material1'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['wheel_fl'],
                frontRight: ['wheel_fr'],
                rearLeft: ['wheel_rl'],
                rearRight: ['wheel_rr'],
            },
            drivetrain: 'AWD',
            topSpeedKph: 440,
            zeroToHundredSec: 2.4,
            // with the top speed key, 380 without
            speedLimitKph: 440,
            // fitted: bugatti's 1,995 kg DIN plus a driver and test kit. it
            // also slows the 300 to 400 stretch to bugatti's time, which more
            // drag can't do without losing the 440
            massKg: 2110,
            wheelRadiusMeters: 0.355,
            tyres: { front: '285/30 R20', rear: '355/25 R21' },
            transmission: {
                type: 'dct',
                name: '7-speed DSG dual clutch (Ricardo)',
                shiftTime: 0.1,
                shiftTorque: 0.7,
                launchRpm: 3500,
            },
            idleRpm: 900,
            redlineRpm: 7100,
            tachMaxRpm: 8000,
            shiftUpRpm: 7000,
            shiftDownRpm: 3000,
            // overall ratios from bugatti's speed in each gear at the limiter;
            // 7th from the 300+'s 490 km/h, the same longer gear
            finalDrive: 1,
            gearRatios: [9.229, 5.768, 4.395, 3.296, 2.714, 2.224, 1.882],
            reverseRatio: 9.229,
            steerRateLow: 0.72,
            steerRateHigh: 1.55,
            maxSteerAngleDeg: 33,
            brakeDecel: 44,
            physics: {
                powerKw: 1177,
                powerRpm: 7050,
                torqueNm: 1600,
                torqueRpm: 2250,
                // 1,600 Nm from 2,250 to 7,000 and 1,177 kW at 7,050 are
                // bugatti's; below 2,250, where the second pair of turbos
                // is still waiting, is estimated
                torqueCurve: [
                    [900, 700],
                    [1500, 1000],
                    [2000, 1400],
                    [2250, 1600],
                    [7000, 1600],
                    [7050, 1594.3],
                    [7100, 1560],
                ],
                weightFront: 0.43,
                cgHeight: 0.45,
                tireGrip: 1.5,
                cdA: 0.855,
                clA: 0.5,
                frontTorqueShare: 0.3,
            },
            references: [
                {
                    label: 'Bugatti Chiron Super Sport technical data',
                    url: 'https://bugatti-newsroom.imgix.net/6673edce31d99cf64fc74087/211122_BU_Chiron%20Super%20Sport_ENG.pdf',
                },
                {
                    label: 'Bugatti Chiron Super Sport press release',
                    url: 'https://newsroom.bugatti.com/press-releases/the-bugatti-chiron-super-sport-the-quintessence-of-luxury-and-speed',
                },
            ],
        },
    },
    {
        id: 'koenigsegg-jesko',
        label: 'Koenigsegg Jesko Attack',
        resourceName: 'carModelKoenigseggJesko',
        modelPath: 'models/Cars/koenigsegg_jesko/source/koenigsegg_jesko.glb',
        lengthMeters: 4.61,
        windowTint: {
            materials: ['jeskoVehicle_Exterior_mm_windows1'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['wheel_fl'],
                frontRight: ['wheel_fr'],
                rearLeft: ['wheel_rl'],
                rearRight: ['wheel_rr'],
            },
            drivetrain: 'RWD',
            allowRwdDrift: true,
            // koenigsegg publishes neither for the attack: the sim's figures
            topSpeedKph: 413,
            zeroToHundredSec: 2.5,
            speedLimitKph: null,
            massKg: 1420,
            wheelRadiusMeters: 0.36,
            tyres: { front: '265/35 R20', rear: '325/30 R21' },
            transmission: {
                type: 'mct',
                name: '9-speed Light Speed Transmission, seven wet clutches',
                shiftTime: 0.05,
                shiftTorque: 0.8,
                launchRpm: 4000,
            },
            idleRpm: 950,
            redlineRpm: 8500,
            tachMaxRpm: 9000,
            shiftUpRpm: 8350,
            shiftDownRpm: 3500,
            // only 9th (0.66) is published. the final drive puts the
            // absolut's 531 km/h at 8,500 rpm in 9th on the tyre's nominal
            // size, the rest is an even spread
            finalDrive: 3.33,
            gearRatios: [4.62, 3.62, 2.84, 2.23, 1.75, 1.37, 1.07, 0.84, 0.66],
            reverseRatio: 4.62,
            steerRateLow: 0.78,
            steerRateHigh: 1.65,
            maxSteerAngleDeg: 34,
            brakeDecel: 46,
            physics: {
                powerKw: 1195,
                powerRpm: 7800,
                torqueNm: 1500,
                torqueRpm: 5100,
                // on e85: 1,195 kW at 7,800 and 1,500 Nm at 5,100 are
                // koenigsegg's, as is over 1,000 Nm from 2,700. the rest is
                // estimated
                torqueCurve: [
                    [950, 600],
                    [2000, 900],
                    [2700, 1050],
                    [4000, 1350],
                    [5100, 1500],
                    [6170, 1480],
                    [7000, 1470],
                    [7800, 1463],
                    [8500, 1290],
                ],
                weightFront: 0.42,
                cgHeight: 0.4,
                tireGrip: 1.5,
                cdA: 1.0,
                clA: 2.0,
            },
            references: [
                {
                    label: 'Koenigsegg Jesko Attack technical specifications',
                    url: 'https://www.koenigsegg.com/technical-specifications-jesko-attack',
                },
                {
                    label: 'Car and Driver on the Light Speed Transmission',
                    url: 'https://www.caranddriver.com/features/a28927301/koenigsegg-new-transmission-promises-ultraquick-shifts/',
                },
            ],
        },
    },
    {
        id: 'pagani-huayra',
        label: 'Pagani Huayra',
        resourceName: 'carModelPaganiHuayra',
        modelPath: 'models/Cars/pagani_huayra/source/pagani_huayra.glb',
        lengthMeters: 4.605,
        windowTint: {
            materials: ['pag_glass', 'PAG_HUAYRA_WINDOWS_2'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['wheel_fl'],
                frontRight: ['wheel_fr'],
                rearLeft: ['wheel_rl'],
                rearRight: ['wheel_rr'],
            },
            drivetrain: 'RWD',
            allowRwdDrift: true,
            topSpeedKph: 370,
            zeroToHundredSec: 3.3,
            speedLimitKph: null,
            massKg: 1440,
            wheelRadiusMeters: 0.35,
            tyres: { front: '255/35 ZR19', rear: '335/30 ZR20' },
            transmission: {
                type: 'amt',
                name: '7-speed Xtrac sequential, single clutch',
                shiftTime: 0.15,
                shiftTorque: 0,
                launchRpm: 3500,
            },
            idleRpm: 850,
            redlineRpm: 6500,
            tachMaxRpm: 8000,
            shiftUpRpm: 6350,
            shiftDownRpm: 2500,
            // pagani publishes no ratios: overall ratios estimated from the
            // top speed and a usual spread
            finalDrive: 1,
            gearRatios: [8.87, 6.019, 4.555, 3.586, 2.957, 2.515, 2.161],
            reverseRatio: 8.87,
            steerRateLow: 0.76,
            steerRateHigh: 1.6,
            maxSteerAngleDeg: 34,
            brakeDecel: 43,
            physics: {
                powerKw: 537,
                powerRpm: 5800,
                torqueNm: 1000,
                torqueRpm: 2250,
                // 730 cv and 1,000 Nm are pagani's; the 2,250 to 4,500
                // plateau, the 5,800 peak and the ends are estimates
                torqueCurve: [
                    [850, 450],
                    [1500, 700],
                    [2250, 1000],
                    [4500, 1000],
                    [5000, 960],
                    [5800, 884.1],
                    [6500, 760],
                ],
                weightFront: 0.44,
                cgHeight: 0.43,
                tireGrip: 1.2,
                cdA: 0.7,
                clA: 0.4,
            },
            references: [
                {
                    label: 'Pagani Huayra (pagani.com, archived)',
                    url: 'https://web.archive.org/web/20140118005046/http://www.pagani.com/huayra/default.aspx',
                },
                {
                    label: 'Top Gear Pagani Huayra review',
                    url: 'https://www.topgear.com/car-reviews/pagani/huayra',
                },
            ],
        },
    },
    {
        id: 'mclaren-senna',
        label: 'McLaren Senna',
        resourceName: 'carModelMclarenSenna',
        modelPath: 'models/Cars/mclaren_senna/source/mclaren_senna.glb',
        lengthMeters: 4.744,
        windowTint: {
            materials: ['mMcLaren_SennaLE_2018Window_Material1'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['wheel_fl'],
                frontRight: ['wheel_fr'],
                rearLeft: ['wheel_rl'],
                rearRight: ['wheel_rr'],
            },
            drivetrain: 'RWD',
            allowRwdDrift: true,
            topSpeedKph: 335,
            zeroToHundredSec: 2.8,
            speedLimitKph: null,
            massKg: 1309,
            wheelRadiusMeters: 0.34,
            tyres: { front: '245/35 R19', rear: '315/30 R20' },
            transmission: {
                type: 'dct',
                name: '7-speed SSG dual clutch',
                shiftTime: 0.1,
                shiftTorque: 0.7,
                launchRpm: 3500,
            },
            idleRpm: 850,
            redlineRpm: 8500,
            tachMaxRpm: 9000,
            shiftUpRpm: 8350,
            shiftDownRpm: 3500,
            // not published: the p1's ratios, from the same ssg family
            finalDrive: 3.308,
            gearRatios: [3.981, 2.613, 1.905, 1.479, 1.161, 0.906, 0.686],
            reverseRatio: 3.981,
            steerRateLow: 0.8,
            steerRateHigh: 1.7,
            maxSteerAngleDeg: 34,
            brakeDecel: 47,
            physics: {
                powerKw: 588,
                powerRpm: 7250,
                torqueNm: 800,
                torqueRpm: 5500,
                // 800 Nm from 5,500 to 6,700 and 588 kW at 7,250 are
                // mclaren's; below and past them are estimates
                torqueCurve: [
                    [850, 380],
                    [2000, 500],
                    [3000, 610],
                    [4000, 700],
                    [5500, 800],
                    [6700, 800],
                    [7250, 774.5],
                    [8500, 640],
                ],
                weightFront: 0.41,
                cgHeight: 0.38,
                tireGrip: 1.35,
                cdA: 1.0,
                clA: 1.1,
            },
            references: [
                {
                    label: 'McLaren Senna technical specification',
                    url: 'https://cms-assets-production.mclaren.com/1628/McLaren-Senna-Technical-Specification.pdf',
                },
                {
                    label: 'Car and Driver McLaren Senna test',
                    url: 'https://www.caranddriver.com/reviews/a25293693/2019-mclaren-senna-supercar-drive/',
                },
            ],
        },
    },
    {
        id: 'ferrari-sf90-stradale',
        label: 'Ferrari SF90 Stradale',
        resourceName: 'carModelFerrariSf90Stradale',
        modelPath:
            'models/Cars/ferrari_sf90_stradale/source/ferrari_sf90_stradale.glb',
        lengthMeters: 4.71,
        windowTint: {
            materials: ['Ferrari_SF90Stradale_2020Window_Material'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['wheel_fl'],
                frontRight: ['wheel_fr'],
                rearLeft: ['wheel_rl'],
                rearRight: ['wheel_rr'],
            },
            drivetrain: 'AWD',
            topSpeedKph: 340,
            zeroToHundredSec: 2.5,
            speedLimitKph: null,
            massKg: 1740,
            wheelRadiusMeters: 0.355,
            tyres: { front: '255/35 ZR20', rear: '315/30 ZR20' },
            transmission: {
                type: 'dct',
                name: '8-speed dual clutch, no reverse gear',
                shiftTime: 0.08,
                // the motors keep pulling through the change
                shiftTorque: 0.8,
                launchRpm: 3000,
            },
            idleRpm: 1000,
            redlineRpm: 8000,
            tachMaxRpm: 9000,
            shiftUpRpm: 7900,
            shiftDownRpm: 3500,
            // ferrari publishes no ratios: overall ratios estimated, top
            // speed in 7th and a long 8th. the front motors back it up, the
            // reverse here stands in for them
            finalDrive: 1,
            gearRatios: [11.328, 7.842, 5.927, 4.742, 3.921, 3.289, 2.832, 2.427],
            reverseRatio: 11.328,
            steerRateLow: 0.78,
            steerRateHigh: 1.65,
            maxSteerAngleDeg: 34,
            brakeDecel: 45,
            physics: {
                powerKw: 735,
                powerRpm: 7500,
                torqueNm: 800,
                torqueRpm: 6000,
                // system output: 1,000 cv (735 kW) at 7,500 is ferrari's, as
                // is the v8's own 800 Nm at 6,000. what the three motors add
                // across the range is estimated
                torqueCurve: [
                    [1000, 600],
                    [2000, 820],
                    [3000, 900],
                    [4000, 940],
                    [5000, 960],
                    [6000, 1000],
                    [7000, 960],
                    [7500, 935.8],
                    [8000, 860],
                ],
                weightFront: 0.45,
                cgHeight: 0.42,
                tireGrip: 1.2,
                cdA: 1.22,
                clA: 0.5,
                frontTorqueShare: 0.25,
            },
            references: [
                {
                    label: 'Ferrari SF90 Stradale press release',
                    url: 'https://cdn.ferrari.com/cms/network/media/pdf/pr_ferrari_sf90_stradale_gbr.pdf',
                },
                {
                    label: 'Car and Driver SF90 Stradale test',
                    url: 'https://www.caranddriver.com/news/a37066187/2021-ferrari-sf90-stradale-60-mph-acceleration/',
                },
            ],
        },
    },
    {
        id: 'aston-martin-valkyrie',
        label: 'Aston Martin Valkyrie',
        resourceName: 'carModelAstonMartinValkyrie',
        modelPath:
            'models/Cars/aston_martin_valkyrie/source/aston_martin_valkyrie.glb',
        lengthMeters: 4.506,
        windowTint: {
            materials: ['glass'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['wheel_fl'],
                frontRight: ['wheel_fr'],
                rearLeft: ['wheel_rl'],
                rearRight: ['wheel_rr'],
            },
            drivetrain: 'RWD',
            allowRwdDrift: true,
            topSpeedKph: 354,
            zeroToHundredSec: 2.7,
            // aston quotes 220 mph without saying what holds it; the sim
            // holds it there
            speedLimitKph: 354,
            massKg: 1355,
            wheelRadiusMeters: 0.36,
            tyres: { front: '265/35 ZR20', rear: '325/30 ZR21' },
            transmission: {
                type: 'amt',
                name: '7-speed Ricardo sequential, single clutch',
                shiftTime: 0.08,
                // the motor between engine and box fills part of the gap
                shiftTorque: 0.3,
                launchRpm: 6000,
            },
            idleRpm: 1200,
            redlineRpm: 11100,
            tachMaxRpm: 12000,
            shiftUpRpm: 10900,
            shiftDownRpm: 5000,
            // aston publishes no ratios: overall ratios estimated from the
            // top speed and a usual spread. the motor backs it up
            finalDrive: 1,
            gearRatios: [14.783, 10.195, 7.781, 6.291, 5.28, 4.549, 3.995],
            reverseRatio: 14.783,
            steerRateLow: 0.8,
            steerRateHigh: 1.7,
            maxSteerAngleDeg: 33,
            brakeDecel: 47,
            physics: {
                powerKw: 865,
                powerRpm: 10500,
                torqueNm: 900,
                torqueRpm: 6000,
                // v12 and motor together: 1,160 bhp at 10,500 and 900 Nm at
                // 6,000 are aston's 2019 figures (the v12 alone: 1,000 bhp at
                // 10,500). the shape between is estimated
                torqueCurve: [
                    [1200, 450],
                    [2500, 560],
                    [4000, 700],
                    [5000, 820],
                    [6000, 900],
                    [7000, 880],
                    [8000, 850],
                    [9000, 820],
                    [10000, 795],
                    [10500, 786.7],
                    [11100, 720],
                ],
                weightFront: 0.42,
                cgHeight: 0.36,
                tireGrip: 1.4,
                cdA: 1.1,
                clA: 1.3,
            },
            references: [
                {
                    label: 'Aston Martin Valkyrie specification',
                    url: 'https://www.astonmartin.com/en/models/valkyrie',
                },
                {
                    label: 'Aston Martin Valkyrie hybrid powertrain (2019)',
                    url: 'https://media.astonmartin.com/aston-martin-valkyrie-the-ultimate-hybrid-powertrain-for-the-ultimate-hypercar/',
                },
            ],
        },
    },
    {
        id: 'toyota-supra-mk4',
        label: 'Toyota Supra MK4',
        resourceName: 'carModelToyotaSupraMk4',
        modelPath: 'models/Cars/toyota_supra_mk4/source/toyota_supra_mk4.glb',
        lengthMeters: 4.52,
        windowTint: {
            materials: ['glassmtl'],
            opacity: 0.8,
            windshieldOpacity: 0.5,
        },
        // super red iv: solid red under a glossy clearcoat. the hex is read
        // as linear (LegacyColor), this is srgb #aa1018
        paint: {
            materials: ['paint'],
            color: 0x660102,
            metalness: 0,
            roughness: 0.3,
            clearcoatRoughness: 0.04,
        },
        race: {
            visualForwardAxis: 'positiveZ',
            wheelNodeMap: {
                frontLeft: ['wheel_fl'],
                frontRight: ['wheel_fr'],
                rearLeft: ['wheel_rl'],
                rearRight: ['wheel_rr'],
            },
            drivetrain: 'RWD',
            allowRwdDrift: true,
            // car and driver's car hit its governor at 160 mph; japanese
            // cars are held at 180 km/h
            topSpeedKph: 257,
            zeroToHundredSec: 5.1,
            speedLimitKph: 257,
            massKg: 1565,
            wheelRadiusMeters: 0.33,
            tyres: { front: '235/45 ZR17', rear: '255/40 ZR17' },
            transmission: {
                type: 'manual',
                name: 'Getrag V160 6-speed manual',
                shiftTime: 0.3,
                shiftTorque: 0,
                launchRpm: 4000,
            },
            idleRpm: 700,
            redlineRpm: 6800,
            tachMaxRpm: 9000,
            shiftUpRpm: 6700,
            shiftDownRpm: 2600,
            // the export twin turbo's torsen diff (japanese cars: 3.266)
            finalDrive: 3.133,
            gearRatios: [3.827, 2.36, 1.685, 1.312, 1.0, 0.793],
            reverseRatio: 3.28,
            steerRateLow: 0.72,
            steerRateHigh: 1.55,
            maxSteerAngleDeg: 35,
            brakeDecel: 40,
            physics: {
                powerKw: 239,
                powerRpm: 5600,
                torqueNm: 427,
                torqueRpm: 4000,
                // export 2jz-gte: 239 kW at 5,600 and 427 Nm at 4,000 are
                // toyota's. the sequential turbos give 407 Nm from 1,800 on
                // the first turbo alone, the second joins at 4,000
                torqueCurve: [
                    [700, 230],
                    [1300, 300],
                    [1800, 407],
                    [3000, 410],
                    [3500, 400],
                    [4000, 427],
                    [4800, 422],
                    [5600, 407.6],
                    [6200, 372],
                    [6800, 330],
                ],
                weightFront: 0.53,
                cgHeight: 0.47,
                tireGrip: 1.05,
                // cd 0.32 on about 1.9 m2 would be 0.61; fitted to car and
                // driver's 130 and 150 mph times like the 507's
                cdA: 0.76,
            },
            references: [
                {
                    label: 'Toyota Supra (A80) specifications, export and Japanese',
                    url: 'http://mkiv.supras.org.nz/specs.htm',
                },
                {
                    label: 'Car and Driver 1993 Supra Turbo test (via Wikipedia)',
                    url: 'https://en.wikipedia.org/wiki/Toyota_Supra#Fourth_generation_(A80;_1993)',
                },
            ],
        },
    },
];

export const defaultCarId = 'amg-c43-coupe';

// no prototype: ids also come from other players, and "constructor" isn't a car
export const carOptionsById = carOptions.reduce((acc, option) => {
    acc[option.id] = option;
    return acc;
}, Object.create(null) as Record<string, CarOption>);

const CAR_STORAGE_KEY = 'yassinverse:selectedCar';

export const getStoredCarId = () => {
    if (typeof window === 'undefined') return defaultCarId;
    try {
        const stored = window.localStorage.getItem(CAR_STORAGE_KEY);
        if (stored && carOptionsById[stored]) {
            return stored;
        }
    } catch (error) {
        return defaultCarId;
    }
    return defaultCarId;
};

export const storeCarId = (carId: string) => {
    if (typeof window === 'undefined') return;
    if (!carOptionsById[carId]) return;
    try {
        window.localStorage.setItem(CAR_STORAGE_KEY, carId);
    } catch (error) {
        return;
    }
};
