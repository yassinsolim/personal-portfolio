// the time of day the race runs at: the clock going round by itself, or held
// at one of three times
export type TimeMode = 'auto' | 'day' | 'sunset' | 'night';

export const TIME_MODES: TimeMode[] = ['auto', 'day', 'sunset', 'night'];

const STORAGE_KEY = 'yassinverse:race:timeOfDay:v1';

export const readTimeMode = (): TimeMode => {
    try {
        const stored = window.localStorage.getItem(STORAGE_KEY) as TimeMode;
        if (TIME_MODES.includes(stored)) return stored;
    } catch {
        // storage blocked, the default stands
    }
    return 'auto';
};

export const writeTimeMode = (mode: TimeMode) => {
    try {
        window.localStorage.setItem(STORAGE_KEY, mode);
    } catch {
        // storage blocked, the choice lasts until a reload
    }
};

// what the hud shows of the clock
export type ClockState = { minutes: number; day: boolean; lamps: boolean };

export const clockText = (minutes: number) =>
    `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
