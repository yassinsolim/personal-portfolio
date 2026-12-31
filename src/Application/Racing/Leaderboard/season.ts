// the season tag on car_id. bumped whenever lap times stop being comparable
// (last: walls and grass costing much less, before that them costing real
// time). the board reads the current tag, and the season before stays
// viewable as last season. older rows stay too
export const SEASON_TAG = '@v8';
export const LAST_SEASON_TAG = '@v7';
// this device's own laps and best lap ghost, kept per season (the room's
// screens read them too)
export const LOCAL_LAPS_KEY = 'yassinverse:nordschleife:leaderboard:v8';
export const LOCAL_GHOST_KEY = 'yassinverse:nordschleife:ghost:v8';

export type Season = 'current' | 'last';

export const seasonTag = (season: Season = 'current') => (season === 'last' ? LAST_SEASON_TAG : SEASON_TAG);
