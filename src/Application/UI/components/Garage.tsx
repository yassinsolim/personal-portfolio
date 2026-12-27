import React, { useEffect, useRef, useState } from 'react';
import eventBus from '../EventBus';
import { carOptions, type CarOption } from '../../carOptions';
import { carThumb } from './CarPicker';
import {
    LIMITS,
    STOCK_BRAKE_BIAS,
    STOCK_LOOK,
    STOCK_TUNE,
    brakePressureTunable,
    decodeTune,
    isStockSetup,
    wingAngleTunable,
} from '../../Racing/Garage/garage';
import type {
    BrakeKit,
    CarLook,
    CarTune,
    Drivetrain,
    Exhaust,
    Induction,
    PaintFinish,
    Spoiler,
    TireCompound,
    WeightReduction,
} from '../../Racing/Garage/garage';
import {
    GARAGE_TABS,
    INITIAL_GARAGE_NAV,
    cameraFocusForTab,
    canEditExteriorPaint,
    cycleGarageTab,
    selectGarageTab,
    selectGarageView,
    type GarageNavState,
} from '../../Racing/Garage/garageUi';
import { ENGINE_IDS, ENGINES, STOCK_ENGINE } from '../../Racing/Garage/engines';
import { presetOf, presetsFor } from '../../Racing/Garage/presets';
import { formatTime } from './RaceHudGauges';

// the fastest tuned laps with the car on the stand, one per tune
export type GarageTunes = {
    carId: string;
    entries: Array<{ id: string; name: string; lapTimeMs: number; tune?: string }>;
};

export type GarageState = {
    carId: string;
    look: CarLook;
    tune: CarTune;
    calipers: boolean;
    // the factory speed limiter in km/h, null when the car has none
    speedLimiter: number | null;
    // the drivetrain it comes with
    drive: 'RWD' | 'AWD' | 'FWD';
    tuned: boolean;
    stats: {
        powerKw: number;
        torqueNm: number;
        massKg: number;
        grip: number;
        topKph: number;
        topLimitedBy: 'limiter' | 'drag' | 'revs';
        downforce: number;
        brakeFront: number;
        // stopping distances in m, flat out on the brake with abs
        stop100: number;
        stop200: number;
        rpmAt100: number;
        // the performance index from an ideal ring lap, null until worked out
        rating: {
            pi: number;
            class: string;
            bars: Record<(typeof BARS)[number][0], number>;
        } | null;
    };
};

const BARS = [
    ['speed', 'Speed'],
    ['handling', 'Handling'],
    ['acceleration', 'Accel'],
    ['launch', 'Launch'],
    ['braking', 'Braking'],
] as const;

export const TOP_LIMIT: Record<GarageState['stats']['topLimitedBy'], string> = {
    limiter: 'limited',
    drag: 'drag',
    revs: 'redline',
};

type Props = {
    state: GarageState | null;
    tunes: GarageTunes['entries'];
    track: 'ring' | 'drift';
    onClose: () => void;
    onDriveTrack: (track: 'ring' | 'drift') => void;
    // back out of race mode to the room, the car dressed as it is now
    onHome: () => void;
    onPickCar: () => void;
    onSelectCar: (carId: string) => void;
};

type TuneSubTab = 'power' | 'chassis';

const CAR_CLASSES = [
    { id: 'hyper', label: 'Hypercars', one: 'Hypercar', min: 380 },
    { id: 'super', label: 'Supercars', one: 'Supercar', min: 260 },
    { id: 'performance', label: 'Performance', one: 'Performance', min: 170 },
    { id: 'road', label: 'Road', one: 'Road', min: 0 },
];
const classOf = (car: CarOption) =>
    CAR_CLASSES.find((entry) => (car.race.physics.powerKw * 1000) / car.race.massKg >= entry.min) ||
    CAR_CLASSES[CAR_CLASSES.length - 1];
const CARS_BY_PACE = [...carOptions].sort(
    (a, b) =>
        a.race.zeroToHundredSec - b.race.zeroToHundredSec ||
        b.race.physics.powerKw - a.race.physics.powerKw
);
const CAR_FILTERS = [
    { id: 'all', label: 'All' },
    ...CAR_CLASSES.filter((entry) => CARS_BY_PACE.some((car) => classOf(car).id === entry.id)),
];

const PAINTS = [
    '#f4f4f2',
    '#a9adb3',
    '#4a4e55',
    '#111214',
    '#c8102e',
    '#ff5a1f',
    '#ffc20e',
    '#2e8b3d',
    '#0b7d8c',
    '#1f4fa8',
    '#23305f',
    '#6b2d8f',
];
const RIMS = [
    '#e6e8ea',
    '#8a8f96',
    '#2f3236',
    '#0e0f10',
    '#b08d57',
    '#c8102e',
    '#1f4fa8',
];
const CALIPERS = [
    '#c8102e',
    '#ffc20e',
    '#1f4fa8',
    '#2e8b3d',
    '#e6e8ea',
    '#111214',
    '#ff5a1f',
];
const INTERIORS: Record<string, string> = {
    '#141518': 'Obsidian',
    '#9e5b31': 'Saddle Tan',
    '#b86b35': 'Cognac',
    '#7a1622': 'Oxblood Red',
    '#a61c28': 'Crimson',
    '#dfd6c7': 'Ivory Cream',
    '#3b404a': 'Alcantara Slate',
    '#1a2b4c': 'Midnight Navy',
    '#1b3b2b': 'British Green',
    '#4b1d6e': 'Royal Purple',
};
export const FINISHES: Array<[PaintFinish, string]> = [
    ['stock', 'Factory'],
    ['gloss', 'Gloss'],
    ['metallic', 'Metallic'],
    ['pearl', 'Pearl'],
    ['matte', 'Matte'],
    ['chrome', 'Chrome'],
];
export const SPOILERS: Array<[Spoiler, string, string]> = [
    ['none', 'Factory', 'The bodywork the car left the factory with'],
    ['ducktail', 'Carbon Ducktail', 'A low lip along the tail. A little more rear grip, almost no drag'],
    ['oem', 'Sport Wing', 'A one-piece carbon wing close to the body. Steadier in fast corners'],
    ['wing', 'GT3 Swan-Neck Wing', 'Held from above like a GT3 race car. High rear grip, lower top speed'],
    ['attack', 'Time Attack Wing', 'A tall double wing on chassis plates. The most rear grip and the most drag'],
];
export const TIRES: Array<[TireCompound, string, string]> = [
    ['street', 'Street', 'Everyday tires: less grip, so the car slides sooner'],
    ['sport', 'Sport (stock)', 'What the car comes with: good grip everywhere'],
    ['semi', 'Semi slick', 'Road tires made for track days: more grip in every corner'],
    ['slick', 'Race slick', 'Pure race tires: the most grip for turning and stopping'],
    ['drift', 'Drift', 'Makes the rear tires break loose easier for long sideways slides'],
];
export const BRAKES: Array<[BrakeKit, string, string]> = [
    ['stock', 'Stock', 'The brakes the car comes with'],
    ['street', 'Street', 'Better pads: 15% more stopping force'],
    ['sport', 'Sport', 'Bigger discs: 30% more force, and you can set the pressure'],
    ['race', 'Race', 'Race car brakes: 50% more force, best with sticky tires'],
];
// rims that come from the other cars
const WHEELS = [
    'amg-one',
    'bmw-f90-m5-competition',
    'bmw-m8-competition-coupe',
    'mercedes-gt63s-edition-one',
    'amg-c63s-coupe',
    'amg-c43-coupe',
    'bmw-e92-m3',
    'toyota-crown-platinum',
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
];
const carName = (id: string) =>
    carOptions.find((car) => car.id === id)?.label || id;

export const INDUCTIONS: Array<[Induction, string, string]> = [
    ['stock', 'Factory', 'As the engine left the factory'],
    ['na', 'Naturally aspirated', 'No turbos: less power, but it answers your foot right away'],
    ['twin', 'Twin turbo', 'Two turbos: a strong shove once they spin up'],
    ['quad', 'Quad turbo', 'Four turbos: the most power, strongest at high revs'],
    ['super', 'Supercharger', 'A belt-driven blower: extra pull from low speed, with a whine'],
];
export const EXHAUSTS: Array<[Exhaust, string, string]> = [
    ['stock', 'Factory', 'The quietest'],
    ['sport', 'Sport', 'Louder and deeper, with a little more power'],
    ['straight', 'Straight pipe', 'No mufflers: the loudest, and the most power'],
];
export const WEIGHTS: Array<[WeightReduction, string, string]> = [
    ['stock', 'Stock', 'Everything the factory put in'],
    ['sport', 'Sport (-5%)', 'Lighter panels, glass and seats'],
    ['race', 'Race (-10%)', 'Cabin stripped bare, with a roll cage'],
];
const LAYOUT: Record<GarageState['drive'], string> = {
    RWD: 'rear wheel drive',
    AWD: 'all wheel drive',
    FWD: 'front wheel drive',
};
export const SWAPS: Array<[Exclude<Drivetrain, 'stock'>, string, string]> = [
    ['awd', 'AWD swap', 'All four wheels pull: hard launches and steady exits, a little heavier'],
    ['rwd', 'RWD swap', 'Only the rear wheels push: lighter and much easier to slide'],
];

const Swatches = ({
    colors,
    names,
    value,
    onPick,
    factory = 'Factory',
    disabled = false,
}: {
    colors: string[];
    names?: Record<string, string>;
    value: string | null;
    onPick: (hex: string | null) => void;
    factory?: string;
    disabled?: boolean;
}) => (
    <div className={`garage-swatches ${disabled ? 'disabled' : ''}`}>
        <button
            type="button"
            className={`garage-factory ${value === null ? 'on' : ''}`}
            aria-pressed={value === null}
            onClick={() => onPick(null)}
            disabled={disabled}
        >
            {factory}
        </button>
        {colors.map((hex) => (
            <button
                type="button"
                key={hex}
                className={`garage-swatch ${value === hex ? 'on' : ''}`}
                style={{ background: hex }}
                aria-label={names?.[hex] ?? hex}
                aria-pressed={value === hex}
                title={names?.[hex]}
                onClick={() => onPick(hex)}
                disabled={disabled}
            />
        ))}
        <label className="garage-custom" title="Custom color">
            <input
                type="color"
                value={value || '#888888'}
                onChange={(e) => onPick(e.target.value)}
                disabled={disabled}
            />
            <span>Custom</span>
        </label>
    </div>
);

const Slider = ({
    label,
    value,
    min,
    max,
    step,
    left,
    right,
    format,
    onChange,
    stock,
    hint,
}: {
    label: string;
    value: number;
    min: number;
    max: number;
    step: number;
    left?: string;
    right?: string;
    format: (value: number) => string;
    onChange: (value: number) => void;
    stock: number;
    hint?: string;
}) => (
    <div className="garage-slider">
        <div className="garage-slider-head">
            <span>{label}</span>
            <strong className={Math.abs(value - stock) > 1e-6 ? 'changed' : ''}>
                {format(value)}
            </strong>
        </div>
        <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={value}
            onChange={(e) => onChange(Number(e.target.value))}
        />
        {(left || right) && (
            <div className="garage-slider-ends">
                <span>{left}</span>
                <span>{right}</span>
            </div>
        )}
        {hint && <p className="garage-hint">{hint}</p>}
    </div>
);

export const signed = (value: number) =>
    `${value > 0 ? '+' : ''}${Math.round(value * 100)}`;

// the car picker opens over the garage, and its keys are its own
const picking = () => Boolean(document.querySelector('.car-picker'));

// sliders take no letters, so the keys keep working after one was dragged
const isTyping = () =>
    Boolean(
        document.activeElement?.matches('input:not([type="range"]), select, textarea')
    );

const Garage = ({
    state,
    tunes,
    track,
    onClose,
    onDriveTrack,
    onHome,
    onPickCar,
    onSelectCar,
}: Props) => {
    const [nav, setNav] = useState<GarageNavState>(INITIAL_GARAGE_NAV);
    const [carFilter, setCarFilter] = useState('all');
    const [tuneSub, setTuneSub] = useState<TuneSubTab>('power');
    const [look, setLook] = useState<CarLook>(state?.look || STOCK_LOOK);
    const [tune, setTune] = useState<CarTune>(state?.tune || STOCK_TUNE);
    const carId = state?.carId || '';
    const drag = useRef<{ x: number; y: number } | null>(null);
    const stage = useRef<HTMLDivElement>(null);

    const { tab, inside } = nav;

    // frame the car in the open stage left free by the top bar, side drawer and footer
    useEffect(() => {
        const element = stage.current;
        if (!element) return undefined;
        const send = () => {
            const rect = element.getBoundingClientRect();
            eventBus.dispatch('race:garageFrame', {
                x: rect.left,
                y: rect.top,
                width: rect.width,
                height: rect.height,
            });
        };
        send();
        const observer = new ResizeObserver(send);
        observer.observe(element);
        window.addEventListener('resize', send);
        return () => {
            observer.disconnect();
            window.removeEventListener('resize', send);
            eventBus.dispatch('race:garageFrame', null);
        };
    }, []);

    // strictly synchronize camera mode & angle focus with the active Garage state
    useEffect(() => {
        eventBus.dispatch('race:garageInterior', { on: inside });
        const focus = cameraFocusForTab(tab);
        if (focus !== 'interior') {
            eventBus.dispatch('race:garageCameraFocus', { focus });
        }
    }, [inside, tab]);

    useEffect(
        () => () => eventBus.dispatch('race:garageInterior', { on: false }),
        []
    );

    const stepCar = (direction: number) => {
        const index = carOptions.findIndex((car) => car.id === carId);
        const count = carOptions.length;
        onSelectCar(carOptions[(index + direction + count) % count].id);
    };

    // a car switch loads that car's own setup
    useEffect(() => {
        if (!state) return;
        setLook(state.look);
        setTune(state.tune);
    }, [state?.carId]);

    const apply = (nextLook: CarLook, nextTune: CarTune) => {
        setLook(nextLook);
        setTune(nextTune);
        eventBus.dispatch('race:garageApply', {
            look: nextLook,
            tune: nextTune,
            save: true,
        });
    };
    const setL = (patch: Partial<CarLook>) => {
        // guard: never mutate exterior paint/finish while locked in Interior mode
        if (inside && ('paint' in patch || 'finish' in patch || 'spoiler' in patch)) return;
        apply({ ...look, ...patch }, tune);
    };
    const setT = (patch: Partial<CarTune>) =>
        apply(look, { ...tune, ...patch });

    // Forza/GT7 keyboard ergonomics: Q/E cycle tabs, V toggles Exterior/Interior, Esc drives
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (picking()) return;
            if (event.code === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                onClose();
                return;
            }
            if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || isTyping()) return;
            if (event.code === 'KeyQ') {
                event.preventDefault();
                setNav((current) => cycleGarageTab(current, -1));
            } else if (event.code === 'KeyE') {
                event.preventDefault();
                setNav((current) => cycleGarageTab(current, 1));
            } else if (event.code === 'KeyV') {
                event.preventDefault();
                setNav((current) => selectGarageView(current, !current.inside));
            }
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [onClose]);

    // hold W (or up) or the rev button to rev the engine on the stand
    const [revving, setRevving] = useState(false);
    const rev = (on: boolean) => {
        setRevving(on);
        eventBus.dispatch('race:garageRev', { on });
    };
    useEffect(() => {
        const keys = ['KeyW', 'ArrowUp'];
        const down = (event: KeyboardEvent) => {
            if (!keys.includes(event.code) || event.repeat || isTyping() || picking()) return;
            // on a slider the arrows move it
            if (event.code === 'ArrowUp' && document.activeElement?.tagName === 'INPUT') return;
            rev(true);
        };
        const up = (event: KeyboardEvent) => {
            if (keys.includes(event.code)) rev(false);
        };
        const off = () => rev(false);
        window.addEventListener('keydown', down);
        window.addEventListener('keyup', up);
        window.addEventListener('blur', off);
        return () => {
            window.removeEventListener('keydown', down);
            window.removeEventListener('keyup', up);
            window.removeEventListener('blur', off);
            eventBus.dispatch('race:garageRev', { on: false });
        };
    }, []);

    const stockEngine = STOCK_ENGINE[carId] || '';
    const engineId = tune.engine === 'stock' ? stockEngine : tune.engine;
    const turbocharged = Boolean(ENGINES[engineId]?.turbo);
    const tuned = !isStockSetup(tune, look);
    const presets = presetsFor(carId);
    const presetId = presetOf(carId, tune, look);
    const preset = presets.find((entry) => entry.id === presetId);
    const stats = state?.stats;
    const filteredCars = CARS_BY_PACE.filter(
        (car) => carFilter === 'all' || classOf(car).id === carFilter
    );

    return (
        <div className={`garage ${inside ? 'garage-inside' : ''}`} data-prevent-click>
            {/* Top Forza / GT7 Category Header */}
            <header className="garage-topbar">
                <div className="garage-brand">
                    <h2>Garage</h2>
                    <div className="garage-car">
                        <button
                            type="button"
                            className="garage-car-step"
                            aria-label="Previous car"
                            onClick={() => stepCar(-1)}
                        >
                            ‹
                        </button>
                        <button
                            type="button"
                            className="garage-car-pick"
                            title="Switch car"
                            onClick={() => setNav((current) => selectGarageTab(current, 'cars'))}
                        >
                            {carId && <img src={carThumb(carId)} alt="" width={52} height={30} />}
                            <span>{carName(carId)}</span>
                        </button>
                        <button
                            type="button"
                            className="garage-car-step"
                            aria-label="Next car"
                            onClick={() => stepCar(1)}
                        >
                            ›
                        </button>
                    </div>
                </div>

                <nav className="garage-tabs-wrap" aria-label="Garage categories">
                    <kbd className="garage-nav-key" title="Previous tab (Q)">Q</kbd>
                    <div className="garage-tabs" role="tablist">
                        {GARAGE_TABS.map((item) => {
                            const active = tab === item.id;
                            return (
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={active}
                                    key={item.id}
                                    className={active ? 'on' : ''}
                                    onClick={() =>
                                        setNav((current) => selectGarageTab(current, item.id))
                                    }
                                >
                                    <span className="garage-tab-full">{item.label}</span>
                                    <span className="garage-tab-short">{item.shortLabel}</span>
                                </button>
                            );
                        })}
                    </div>
                    <kbd className="garage-nav-key" title="Next tab (E)">E</kbd>
                </nav>

                <div className="garage-top-right">
                    <div
                        className="garage-view"
                        role="group"
                        aria-label="Camera view"
                    >
                        {(['Exterior', 'Interior'] as const).map((name) => {
                            const isInterior = name === 'Interior';
                            const on = inside === isInterior;
                            return (
                                <button
                                    type="button"
                                    key={name}
                                    className={on ? 'on' : ''}
                                    aria-pressed={on}
                                    onClick={() =>
                                        setNav((current) => selectGarageView(current, isInterior))
                                    }
                                >
                                    {name}
                                </button>
                            );
                        })}
                        <kbd className="garage-view-key" title="Toggle Exterior / Interior (V)">V</kbd>
                    </div>
                    <button
                        type="button"
                        className="garage-top-btn"
                        title="Back to main room"
                        onClick={onHome}
                    >
                        Room
                    </button>
                </div>
            </header>

            {/* Unobstructed 3D Car Showcase + Compact Floating Side Drawer */}
            <div className="garage-main">
                <div
                    className="garage-stage"
                    ref={stage}
                    onPointerDown={(e) => {
                        drag.current = { x: e.clientX, y: e.clientY };
                        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
                    }}
                    onPointerMove={(e) => {
                        if (!drag.current) return;
                        eventBus.dispatch('race:garageOrbit', {
                            dx: e.clientX - drag.current.x,
                            dy: e.clientY - drag.current.y,
                        });
                        drag.current = { x: e.clientX, y: e.clientY };
                    }}
                    onPointerUp={() => {
                        drag.current = null;
                    }}
                >
                    <div className="garage-stage-hint">
                        <span>
                            {inside
                                ? 'Cabin View · Drag to look around · Hold W to rev cluster'
                                : 'Drag to orbit · Q/E tabs · V cabin · Hold W to rev'}
                        </span>
                    </div>
                </div>

                <aside className="garage-panel" aria-label="Customization">
                    <div className="garage-body">
                        {tab === 'cars' && (
                            <>
                                <div className="garage-panel-head">
                                    <h4>Select Car</h4>
                                    <button
                                        type="button"
                                        className="garage-link-btn"
                                        onClick={onPickCar}
                                    >
                                        Full Grid
                                    </button>
                                </div>
                                <div className="garage-subtabs" role="group" aria-label="Car class">
                                    {CAR_FILTERS.map((entry) => (
                                        <button
                                            type="button"
                                            key={entry.id}
                                            className={carFilter === entry.id ? 'on' : ''}
                                            onClick={() => setCarFilter(entry.id)}
                                        >
                                            {entry.label}
                                        </button>
                                    ))}
                                </div>
                                <div className="garage-car-list">
                                    {filteredCars.map((car) => {
                                        const selected = car.id === carId;
                                        return (
                                            <button
                                                type="button"
                                                key={car.id}
                                                className={`garage-car-item ${selected ? 'on' : ''}`}
                                                aria-pressed={selected}
                                                onClick={() => onSelectCar(car.id)}
                                            >
                                                <img
                                                    src={carThumb(car.id)}
                                                    alt=""
                                                    loading="lazy"
                                                    width={96}
                                                    height={54}
                                                />
                                                <div className="garage-car-meta">
                                                    <strong>{car.label}</strong>
                                                    <span>
                                                        {classOf(car).one} · {Math.round(car.race.physics.powerKw * 1.341)} hp · {car.race.drivetrain}
                                                    </span>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </>
                        )}

                        {canEditExteriorPaint(nav) && (
                            <>
                                <h4>Body Paint</h4>
                                <Swatches
                                    colors={PAINTS}
                                    value={look.paint}
                                    onPick={(paint) => setL({ paint })}
                                    factory="Factory"
                                />
                                <h4>Paint Finish</h4>
                                <div className="garage-options">
                                    {FINISHES.map(([finish, label]) => (
                                        <button
                                            type="button"
                                            key={finish}
                                            className={look.finish === finish ? 'on' : ''}
                                            onClick={() => setL({ finish })}
                                        >
                                            {label}
                                        </button>
                                    ))}
                                </div>
                                <h4>Rear Aero</h4>
                                <div className="garage-options column">
                                    {SPOILERS.map(([spoiler, label, hint]) => (
                                        <button
                                            type="button"
                                            key={spoiler}
                                            className={look.spoiler === spoiler ? 'on' : ''}
                                            onClick={() => setL({ spoiler })}
                                        >
                                            <strong>{label}</strong>
                                            <small>{hint}</small>
                                        </button>
                                    ))}
                                </div>
                                {wingAngleTunable(look.spoiler) && (
                                    <Slider
                                        label="Wing angle"
                                        hint="Steeper pushes the back into the road at high speed, trading a bit of top speed for cornering grip."
                                        value={look.wingAngle}
                                        min={LIMITS.wingAngle[0]}
                                        max={LIMITS.wingAngle[1]}
                                        step={0.5}
                                        left="Low drag"
                                        right="Downforce"
                                        stock={0}
                                        format={(v) => `${Math.round(8 + 6 * v)}°`}
                                        onChange={(wingAngle) => setL({ wingAngle })}
                                    />
                                )}
                            </>
                        )}

                        {tab === 'interior' && (
                            <>
                                <div className="garage-lock-banner" role="status">
                                    <div>
                                        <strong>Interior Mode Active</strong>
                                        <small>
                                            Exterior paint is locked while inside the cabin.
                                        </small>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setNav((current) => selectGarageView(current, false))
                                        }
                                    >
                                        Exterior
                                    </button>
                                </div>
                                <h4>
                                    Cabin Upholstery
                                    <span className="garage-h4-note">
                                        {look.interiorColor
                                            ? INTERIORS[look.interiorColor] || look.interiorColor
                                            : 'Stock'}
                                    </span>
                                </h4>
                                <Swatches
                                    colors={Object.keys(INTERIORS)}
                                    names={INTERIORS}
                                    value={look.interiorColor ?? null}
                                    onPick={(interiorColor) => setL({ interiorColor })}
                                    factory="Stock"
                                />
                                <p className="garage-note">
                                    Recolors seats, door cards and armrests while preserving the
                                    steering wheel, dash trim and live digital instrument cluster.
                                </p>
                                <button
                                    type="button"
                                    className={`garage-rev ${revving ? 'on' : ''}`}
                                    onPointerDown={(e) => {
                                        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
                                        rev(true);
                                    }}
                                    onPointerUp={() => rev(false)}
                                    onPointerCancel={() => rev(false)}
                                    onContextMenu={(e) => e.preventDefault()}
                                >
                                    Hold to Rev Cluster (W)
                                </button>
                            </>
                        )}

                        {tab === 'wheels' && (
                            <>
                                <h4>Rim Style</h4>
                                <div className="garage-wheels">
                                    {[carId, ...WHEELS.filter((id) => id !== carId)].map((id) => {
                                        const factory = id === carId;
                                        const on =
                                            look.wheels === id ||
                                            (factory && look.wheels === 'stock');
                                        return (
                                            <button
                                                type="button"
                                                key={id}
                                                className={on ? 'on' : ''}
                                                aria-pressed={on}
                                                onClick={() =>
                                                    setL({ wheels: factory ? 'stock' : id })
                                                }
                                            >
                                                <img
                                                    src={`images/wheels/${id}.webp`}
                                                    alt=""
                                                    loading="lazy"
                                                    width={192}
                                                    height={192}
                                                />
                                                <span>{factory ? 'Factory' : carName(id)}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                                <h4>Rim Finish</h4>
                                <Swatches
                                    colors={RIMS}
                                    value={look.rims}
                                    onPick={(rims) => setL({ rims })}
                                />
                                <h4>Brake Calipers</h4>
                                <Swatches
                                    colors={CALIPERS}
                                    value={look.calipers}
                                    onPick={(calipers) => setL({ calipers })}
                                    disabled={!state?.calipers}
                                />
                                {!state?.calipers && (
                                    <p className="garage-note">
                                        This car's calipers are baked into its wheel texture.
                                    </p>
                                )}
                                <h4>Stance & Steering</h4>
                                <Slider
                                    label="Ride height"
                                    hint="Lower keeps the car flatter and steadier in corners. Only the body moves; the wheels stay on the road."
                                    value={look.ride}
                                    min={LIMITS.ride[0]}
                                    max={LIMITS.ride[1]}
                                    step={0.1}
                                    left="Slammed"
                                    right="Raised"
                                    stock={0}
                                    format={(v) => `${v > 0 ? '+' : ''}${(v * 3).toFixed(1)} cm`}
                                    onChange={(ride) => setL({ ride })}
                                />
                                <div className="garage-options column">
                                    <button
                                        type="button"
                                        className={tune.angleKit ? '' : 'on'}
                                        onClick={() => setT({ angleKit: false })}
                                    >
                                        <strong>Factory steering</strong>
                                        <small>The front wheels turn as far as the car allows</small>
                                    </button>
                                    <button
                                        type="button"
                                        className={tune.angleKit ? 'on' : ''}
                                        onClick={() => setT({ angleKit: true })}
                                    >
                                        <strong>Drift Angle Kit</strong>
                                        <small>
                                            The front wheels turn much further, so you can hold a
                                            big slide without spinning
                                        </small>
                                    </button>
                                </div>
                            </>
                        )}

                        {tab === 'tune' && (
                            <>
                                <h4>
                                    Premade Configs
                                    <span
                                        className={`garage-preset-badge ${preset ? '' : 'custom'}`}
                                    >
                                        {preset ? preset.name : 'Custom'}
                                    </span>
                                </h4>
                                <p className="garage-note">
                                    One click sets everything on this tab, plus ride height and rear
                                    wing. Change anything afterwards and it becomes Custom.
                                </p>
                                <div className="garage-options column garage-presets">
                                    {presets.map((entry) => (
                                        <button
                                            type="button"
                                            key={entry.id}
                                            className={entry === preset ? 'on' : ''}
                                            aria-pressed={entry === preset}
                                            onClick={() =>
                                                apply({ ...look, ...entry.look }, entry.tune)
                                            }
                                        >
                                            <strong>{entry.name}</strong>
                                            <small>{entry.summary}</small>
                                        </button>
                                    ))}
                                </div>
                                <div className="garage-subtabs" role="group" aria-label="Tune section">
                                    <button
                                        type="button"
                                        className={tuneSub === 'power' ? 'on' : ''}
                                        onClick={() => setTuneSub('power')}
                                    >
                                        Builds & Power
                                    </button>
                                    <button
                                        type="button"
                                        className={tuneSub === 'chassis' ? 'on' : ''}
                                        onClick={() => setTuneSub('chassis')}
                                    >
                                        Chassis & Brakes
                                    </button>
                                </div>

                                {tuneSub === 'power' && (
                                    <>
                                        {tunes.length > 0 && (
                                            <>
                                                <h4>Leaderboard Tunes</h4>
                                                <div className="garage-options column">
                                                    {tunes.map((entry) => {
                                                        const shared = decodeTune(entry.tune || '');
                                                        if (!shared) return null;
                                                        const on =
                                                            JSON.stringify(shared.tune) ===
                                                                JSON.stringify(tune) &&
                                                            shared.ride === look.ride &&
                                                            shared.spoiler === look.spoiler &&
                                                            shared.wingAngle ===
                                                                (wingAngleTunable(look.spoiler)
                                                                    ? look.wingAngle
                                                                    : 0);
                                                        return (
                                                            <button
                                                                type="button"
                                                                key={entry.id}
                                                                className={on ? 'on' : ''}
                                                                onClick={() =>
                                                                    apply(
                                                                        {
                                                                            ...look,
                                                                            ride: shared.ride,
                                                                            spoiler: shared.spoiler,
                                                                            wingAngle:
                                                                                shared.wingAngle,
                                                                        },
                                                                        shared.tune
                                                                    )
                                                                }
                                                            >
                                                                <strong>
                                                                    {entry.name}:{' '}
                                                                    {formatTime(entry.lapTimeMs)}
                                                                </strong>
                                                                <small>
                                                                    {on
                                                                        ? 'Loaded (paint & wheels kept)'
                                                                        : 'Load setup (keeps your look)'}
                                                                </small>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </>
                                        )}

                                        <h4>Engine Swap</h4>
                                        <p className="garage-note">
                                            Fits another car's engine: its power, its weight and
                                            its sound.
                                        </p>
                                        <div className="garage-options column">
                                            {[
                                                stockEngine,
                                                ...ENGINE_IDS.filter((id) => id !== stockEngine),
                                            ]
                                                .filter((id) => ENGINES[id])
                                                .map((id) => {
                                                    const factory = id === stockEngine;
                                                    const on = factory
                                                        ? tune.engine === 'stock' ||
                                                          tune.engine === id
                                                        : tune.engine === id;
                                                    return (
                                                        <button
                                                            type="button"
                                                            key={id}
                                                            className={on ? 'on' : ''}
                                                            onClick={() =>
                                                                setT({
                                                                    engine: factory ? 'stock' : id,
                                                                })
                                                            }
                                                        >
                                                            <strong>
                                                                {factory ? 'Factory: ' : ''}
                                                                {ENGINES[id].label}
                                                            </strong>
                                                            <small>{ENGINES[id].detail}</small>
                                                        </button>
                                                    );
                                                })}
                                        </div>

                                        <h4>Induction</h4>
                                        <p className="garage-note">
                                            Forces extra air into the engine so it can burn more
                                            fuel and make more power.
                                        </p>
                                        <div className="garage-options column">
                                            {INDUCTIONS.map(([induction, label, hint]) => {
                                                const same =
                                                    (induction === 'na' && !turbocharged) ||
                                                    (induction === 'twin' && turbocharged);
                                                return (
                                                    <button
                                                        type="button"
                                                        key={induction}
                                                        className={
                                                            tune.induction === induction ? 'on' : ''
                                                        }
                                                        disabled={same}
                                                        onClick={() => setT({ induction })}
                                                    >
                                                        <strong>{label}</strong>
                                                        <small>
                                                            {same
                                                                ? 'Already factory on this engine'
                                                                : hint}
                                                        </small>
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        <h4>Exhaust</h4>
                                        <div className="garage-options column">
                                            {EXHAUSTS.map(([exhaust, label, hint]) => (
                                                <button
                                                    type="button"
                                                    key={exhaust}
                                                    className={tune.exhaust === exhaust ? 'on' : ''}
                                                    onClick={() => setT({ exhaust })}
                                                >
                                                    <strong>{label}</strong>
                                                    <small>{hint}</small>
                                                </button>
                                            ))}
                                        </div>

                                        {state && (
                                            <>
                                                <h4>Drivetrain</h4>
                                                <p className="garage-note">
                                                    Which wheels the engine turns.
                                                </p>
                                                <div className="garage-options column">
                                                    <button
                                                        type="button"
                                                        className={
                                                            tune.drivetrain === 'stock' ? 'on' : ''
                                                        }
                                                        onClick={() =>
                                                            setT({ drivetrain: 'stock' })
                                                        }
                                                    >
                                                        <strong>
                                                            Factory: {LAYOUT[state.drive]}
                                                        </strong>
                                                        <small>
                                                            The way the factory built it
                                                        </small>
                                                    </button>
                                                    {SWAPS.filter(
                                                        ([swap]) =>
                                                            swap.toUpperCase() !== state.drive
                                                    ).map(([swap, label, hint]) => (
                                                        <button
                                                            type="button"
                                                            key={swap}
                                                            className={
                                                                tune.drivetrain === swap ? 'on' : ''
                                                            }
                                                            onClick={() =>
                                                                setT({ drivetrain: swap })
                                                            }
                                                        >
                                                            <strong>{label}</strong>
                                                            <small>{hint}</small>
                                                        </button>
                                                    ))}
                                                </div>
                                            </>
                                        )}

                                        <h4>
                                            Weight Reduction
                                            {stats ? (
                                                <span className="garage-h4-note">
                                                    {stats.massKg.toLocaleString('en-US')} kg
                                                </span>
                                            ) : null}
                                        </h4>
                                        <p className="garage-note">
                                            A lighter car speeds up, stops and turns more easily.
                                        </p>
                                        <div className="garage-options column">
                                            {WEIGHTS.map(([weight, label, hint]) => (
                                                <button
                                                    type="button"
                                                    key={weight}
                                                    className={tune.weight === weight ? 'on' : ''}
                                                    onClick={() => setT({ weight })}
                                                >
                                                    <strong>{label}</strong>
                                                    <small>{hint}</small>
                                                </button>
                                            ))}
                                        </div>
                                    </>
                                )}

                                {tuneSub === 'chassis' && (
                                    <>
                                        <Slider
                                            label="Engine map"
                                            hint="How much power the engine computer lets out. More is faster on the straights; less is easier to control."
                                            value={tune.power}
                                            min={LIMITS.power[0]}
                                            max={LIMITS.power[1]}
                                            step={0.01}
                                            stock={1}
                                            format={(v) => `${Math.round(v * 100)}%`}
                                            onChange={(power) => setT({ power })}
                                        />
                                        <h4>Tire Compound</h4>
                                        <div className="garage-options column">
                                            {TIRES.map(([tires, label, hint]) => (
                                                <button
                                                    type="button"
                                                    key={tires}
                                                    className={tune.tires === tires ? 'on' : ''}
                                                    onClick={() => setT({ tires })}
                                                >
                                                    <strong>{label}</strong>
                                                    <small>{hint}</small>
                                                </button>
                                            ))}
                                        </div>
                                        <h4>Suspension & Diff</h4>
                                        <Slider
                                            label="Front springs"
                                            hint="Stiffer makes the car answer the wheel sooner; too stiff makes the front push wide instead of turning."
                                            value={tune.springsFront}
                                            min={-1}
                                            max={1}
                                            step={0.1}
                                            left="Soft"
                                            right="Stiff"
                                            stock={0}
                                            format={signed}
                                            onChange={(springsFront) => setT({ springsFront })}
                                        />
                                        <Slider
                                            label="Rear springs"
                                            hint="Stiffer lets the back of the car swing around more easily; softer keeps it planted and safe."
                                            value={tune.springsRear}
                                            min={-1}
                                            max={1}
                                            step={0.1}
                                            left="Soft"
                                            right="Stiff"
                                            stock={0}
                                            format={signed}
                                            onChange={(springsRear) => setT({ springsRear })}
                                        />
                                        <Slider
                                            label="Dampers"
                                            hint="Controls how fast the body leans and settles. Firm reacts quicker to the wheel; soft feels calmer."
                                            value={tune.damping}
                                            min={-1}
                                            max={1}
                                            step={0.1}
                                            left="Soft"
                                            right="Firm"
                                            stock={0}
                                            format={signed}
                                            onChange={(damping) => setT({ damping })}
                                        />
                                        <Slider
                                            label="Differential"
                                            hint="Ties the two driven wheels together. Locked makes both spin at once for long sideways slides; open turns more freely."
                                            value={tune.diff}
                                            min={-1}
                                            max={1}
                                            step={0.1}
                                            left="Open"
                                            right="Locked"
                                            stock={0}
                                            format={signed}
                                            onChange={(diff) => setT({ diff })}
                                        />
                                        <Slider
                                            label="Final drive"
                                            hint="Shorter gears pull harder out of corners but run out of speed sooner. Longer gears reach a higher top speed."
                                            value={tune.gearing}
                                            min={-1}
                                            max={1}
                                            step={0.1}
                                            left="Long"
                                            right="Short"
                                            stock={0}
                                            format={signed}
                                            onChange={(gearing) => setT({ gearing })}
                                        />
                                        <h4>Brakes</h4>
                                        <div className="garage-options column">
                                            {BRAKES.map(([brakes, label, hint]) => (
                                                <button
                                                    type="button"
                                                    key={brakes}
                                                    className={tune.brakes === brakes ? 'on' : ''}
                                                    onClick={() =>
                                                        setT({
                                                            brakes,
                                                            brakePressure: brakePressureTunable(
                                                                brakes
                                                            )
                                                                ? tune.brakePressure
                                                                : 1,
                                                        })
                                                    }
                                                >
                                                    <strong>{label}</strong>
                                                    <small>{hint}</small>
                                                </button>
                                            ))}
                                        </div>
                                        {brakePressureTunable(tune.brakes) && (
                                            <Slider
                                                label="Brake pressure"
                                                hint="How hard the brakes grab for the same push of the pedal. Higher stops harder but locks the wheels sooner."
                                                value={tune.brakePressure}
                                                min={LIMITS.brakePressure[0]}
                                                max={LIMITS.brakePressure[1]}
                                                step={0.1}
                                                left="Gentler"
                                                right="Harder"
                                                stock={1}
                                                format={(v) => `${Math.round(v * 100)}%`}
                                                onChange={(brakePressure) =>
                                                    setT({ brakePressure })
                                                }
                                            />
                                        )}
                                        <Slider
                                            label="Brake bias"
                                            hint="Which end does more of the braking. More front stops straight and safe; more rear helps the car turn while braking, but too much spins it."
                                            value={tune.brakeBias}
                                            min={LIMITS.brakeBias[0]}
                                            max={LIMITS.brakeBias[1]}
                                            step={0.01}
                                            left="Rear"
                                            right="Front"
                                            stock={STOCK_BRAKE_BIAS}
                                            format={(v) => `${Math.round(v * 100)}% front`}
                                            onChange={(brakeBias) => setT({ brakeBias })}
                                        />
                                        {state?.speedLimiter ? (
                                            <>
                                                <h4>Speed Limiter</h4>
                                                <div className="garage-options column">
                                                    <button
                                                        type="button"
                                                        className={tune.speedLimiter ? 'on' : ''}
                                                        onClick={() =>
                                                            setT({ speedLimiter: true })
                                                        }
                                                    >
                                                        <strong>
                                                            {state.speedLimiter} km/h limit
                                                        </strong>
                                                        <small>
                                                            The factory's electronic top speed cap
                                                        </small>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={tune.speedLimiter ? '' : 'on'}
                                                        onClick={() =>
                                                            setT({ speedLimiter: false })
                                                        }
                                                    >
                                                        <strong>Removed</strong>
                                                        <small>
                                                            The car runs as fast as its engine can
                                                            push it
                                                        </small>
                                                    </button>
                                                </div>
                                            </>
                                        ) : null}
                                    </>
                                )}

                                <button
                                    type="button"
                                    className={`garage-rev ${revving ? 'on' : ''}`}
                                    onPointerDown={(e) => {
                                        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
                                        rev(true);
                                    }}
                                    onPointerUp={() => rev(false)}
                                    onPointerCancel={() => rev(false)}
                                    onContextMenu={(e) => e.preventDefault()}
                                >
                                    Hold to Rev (W)
                                </button>
                            </>
                        )}
                    </div>
                </aside>
            </div>

            {/* Bottom Forza / GT7 Telemetry Strip + 1-Click Dual-Track Launch Bar */}
            <footer className="garage-footer">
                <div className="garage-footer-stats">
                    {stats?.rating ? (
                        <div
                            className={`garage-pi pi-${stats.rating.class.toLowerCase()}`}
                            title="Performance index from an ideal lap of the ring"
                        >
                            <strong>{stats.rating.class}</strong>
                            <span>{stats.rating.pi}</span>
                        </div>
                    ) : null}
                    {stats?.rating && (
                        <div className="garage-bars-inline">
                            {BARS.map(([key, label]) => (
                                <div key={key} className="garage-bar-chip">
                                    <span>{label}</span>
                                    <i>
                                        <b style={{ width: `${stats.rating!.bars[key] * 10}%` }} />
                                    </i>
                                    <em>{stats.rating!.bars[key].toFixed(1)}</em>
                                </div>
                            ))}
                        </div>
                    )}
                    {stats && (
                        <div className="garage-spec-pills">
                            <span><b>{stats.powerKw}</b> kW</span>
                            <span><b>{stats.torqueNm}</b> Nm</span>
                            <span><b>{stats.massKg.toLocaleString('en-US')}</b> kg</span>
                            <span><b>{stats.topKph}</b> km/h</span>
                            <span><b>{stats.grip.toFixed(2)}</b> g</span>
                            <em className={`garage-board-pill ${tuned ? 'tuned' : ''}`}>
                                {tuned ? 'Tuned' : 'Stock'}
                            </em>
                        </div>
                    )}
                </div>

                <div className="garage-actions">
                    <button
                        type="button"
                        className="garage-reset-btn"
                        onClick={() => apply(STOCK_LOOK, STOCK_TUNE)}
                    >
                        Reset
                    </button>
                    <button
                        type="button"
                        className={`garage-drive-btn ${track === 'ring' ? 'primary' : ''}`}
                        onClick={() => onDriveTrack('ring')}
                    >
                        Drive Nordschleife
                    </button>
                    <button
                        type="button"
                        className={`garage-drive-btn drift ${track === 'drift' ? 'primary' : ''}`}
                        onClick={() => onDriveTrack('drift')}
                    >
                        Drive Drift Park
                    </button>
                </div>
            </footer>
        </div>
    );
};

export default Garage;

