// the garage's one click setups, for every car: stock, track, drift and
// street. each sets the whole tune and the parts of the look that change how
// the car drives (ride height and rear wing); paint, wheels and cabin stay
import { carOptionsById } from '../../carOptions';
import { ENGINES, STOCK_ENGINE } from './engines';
import { STOCK_TUNE, wingAngleTunable, type CarLook, type CarTune } from './garage';

export type PresetId = 'stock' | 'track' | 'drift' | 'street';
export type PresetLook = Pick<CarLook, 'ride' | 'spoiler' | 'wingAngle'>;
export type Preset = {
    id: PresetId;
    name: string;
    // what it sets and why, in a line
    summary: string;
    tune: CarTune;
    look: PresetLook;
};

const STOCK_PARTS: PresetLook = { ride: 0, spoiler: 'none', wingAngle: 0 };

// rear drive cars that lap the ring quicker with a driven front axle, by 6 to
// 15 s in the driving model. the other rear drive cars gain little or lose
const TRACK_AWD = [
    'amg-c63-507',
    'ferrari-laferrari',
    'mclaren-p1',
    'koenigsegg-jesko',
    'pagani-huayra',
    'mclaren-senna',
    'aston-martin-valkyrie',
];
// saloons and coupes: a tail to put a ducktail on, and too little power to
// drag the time attack wing around at its full angle
const ROAD_CARS = [
    'bmw-e92-m3',
    'amg-c63-507',
    'amg-c63s-coupe',
    'amg-c43-coupe',
    'bmw-f82-m4',
    'bmw-f90-m5-competition',
    'bmw-m8-competition-coupe',
    'mercedes-gt63s-edition-one',
    'toyota-crown-platinum',
    'toyota-supra-mk4',
];

const LAYOUT = { RWD: 'rear-wheel drive', AWD: 'all-wheel drive', FWD: 'front-wheel drive' };
// a car that came to the game modified: its stock is how its owner has it
const TUNED: Record<string, string> = {
    'amg-c43-coupe': 'As its owner drives it, lowered and tuned',
};

export const presetsFor = (carId: string): Preset[] => {
    const car = carOptionsById[carId];
    if (!car) return [];
    const { drivetrain, physics, speedLimitKph } = car.race;
    const engine = ENGINES[STOCK_ENGINE[carId]];
    const hp = Math.round(physics.powerKw * 1.341);
    const road = ROAD_CARS.includes(carId);
    const awd = TRACK_AWD.includes(carId);
    return [
        {
            id: 'stock',
            name: 'Stock',
            summary: `${TUNED[carId] || 'As it left the factory'}: ${engine.label}, ${hp} hp, ${LAYOUT[drivetrain]}. Removes every upgrade.`,
            tune: STOCK_TUNE,
            look: STOCK_PARTS,
        },
        {
            id: 'track',
            name: 'Track / Grip Racing',
            summary: `The fastest lap: race slicks and brakes, big rear wing, ${
                STOCK_ENGINE[carId] === 'w16' ? 'bigger' : 'four'
            } turbos, 10% lighter${speedLimitKph === null ? '' : ', no speed limiter'}. ${
                awd
                    ? 'Adds all-wheel drive to put the power down.'
                    : `Keeps its ${LAYOUT[drivetrain]}.`
            }`,
            tune: {
                ...STOCK_TUNE,
                power: 1.15,
                tires: 'slick',
                springsFront: 0.3,
                springsRear: 0.4,
                damping: 0.4,
                diff: 0.2,
                brakeBias: 0.62,
                brakes: 'race',
                speedLimiter: false,
                induction: 'quad',
                exhaust: 'straight',
                weight: 'race',
                drivetrain: awd ? 'awd' : 'stock',
            },
            look: {
                ride: -0.5,
                // the crown is the one car too slow for the bigger wing
                spoiler: carId === 'toyota-crown-platinum' ? 'wing' : 'attack',
                wingAngle: road ? 0 : 1,
            },
        },
        {
            id: 'drift',
            name: 'Drift',
            summary: `Long, easy slides: slippery tires, locked rear axle, front wheels that turn further. ${
                drivetrain === 'RWD'
                    ? 'Already rear-wheel drive, just right.'
                    : 'Swaps to rear-wheel drive so the tail steps out.'
            }`,
            tune: {
                ...STOCK_TUNE,
                tires: 'drift',
                springsFront: 0.2,
                springsRear: 0.6,
                diff: 1,
                gearing: 0.4,
                angleKit: true,
                exhaust: 'sport',
                drivetrain: drivetrain === 'RWD' ? 'stock' : 'rwd',
            },
            look: { ride: -0.3, spoiler: 'none', wingAngle: 0 },
        },
        {
            id: 'street',
            name: 'Street / Canyon',
            summary: `Fun on winding roads: grippier tires, stronger brakes, a bit lower, firmer and lighter. Keeps its ${LAYOUT[drivetrain]}.`,
            tune: {
                ...STOCK_TUNE,
                power: 1.05,
                tires: 'semi',
                springsFront: 0.2,
                springsRear: 0.2,
                damping: 0.2,
                brakes: 'sport',
                exhaust: 'sport',
                weight: 'sport',
            },
            look: {
                ride: -0.3,
                // the supra keeps its own hoop wing
                spoiler: road && carId !== 'toyota-supra-mk4' ? 'ducktail' : 'none',
                wingAngle: 0,
            },
        },
    ];
};

// the preset a setup is, or null once anything on it was changed
export const presetOf = (carId: string, tune: CarTune, look: PresetLook): PresetId | null => {
    const angle = wingAngleTunable(look.spoiler) ? look.wingAngle : 0;
    const match = presetsFor(carId).find(
        (preset) =>
            preset.look.ride === look.ride &&
            preset.look.spoiler === look.spoiler &&
            preset.look.wingAngle === angle &&
            (Object.keys(STOCK_TUNE) as Array<keyof CarTune>).every(
                (key) => preset.tune[key] === tune[key]
            )
    );
    return match?.id ?? null;
};
