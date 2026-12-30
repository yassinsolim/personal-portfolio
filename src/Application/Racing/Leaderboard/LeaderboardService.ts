import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import LocalLeaderboard, { LeaderboardEntry } from './LocalLeaderboard';
import LocalDriftBoard, { type DriftEntry } from './LocalDriftBoard';
import { mockRealtimeEnabled } from '../Multiplayer/mockRealtime';
import { carOptionsById, defaultCarId } from '../../carOptions';
import type { GhostLapReplay } from '../Ghost/GhostReplay';
import { LAST_SEASON_TAG, SEASON_TAG, seasonTag, type Season } from './season';
import type { RemovedLap } from './removedLaps';
import { isPlayerId, readIdentity, sanitizeBadge } from '../Profile/profile';

type SupabaseConfig = {
    supabaseUrl: string;
    supabaseAnonKey: string;
    leaderboardTable?: string;
    ghostReplayTable?: string;
    driftTable?: string;
};

const DEFAULT_TABLE = 'nordschleife_leaderboard';
const DEFAULT_GHOST_REPLAY_TABLE = 'nordschleife_ghost_replays';
const DEFAULT_DRIFT_TABLE = 'drift_park_scores';
// the drift park's own season tag, bumped when scores stop being comparable
const DRIFT_TAG = '@d1';
// a run's score can't beat this many points a second (DriftScore's ceiling
// is about 1230)
const DRIFT_MAX_RATE = 1.3;
const CONFIG_URL = '/config/racing.config.json';
const GHOST_FALLBACK_STORAGE_KEY = 'yassinverse:nordschleife:leaderboard-ghosts:v3';
const CONFIG_FETCH_TIMEOUT_MS = 10000;
const TUNE_TAG = '~t';
const MAX_UPLOAD_SAMPLES = 5000;
// this device's laps (LocalLeaderboard ids): only their ghosts are kept in
// storage, a lap on the board can be fetched again (and is about 1 MB)
const LOCAL_LAP_PREFIX = 'local-';
// laps taken off the board, and why (supabase/racing.sql)
const REMOVED_LAPS_TABLE = 'nordschleife_removed_laps';
// a row and its driver's badge, through player_id. typed as plain strings so
// supabase's types don't try to parse the embed
const BADGE = 'player:racing_players(id,name,avatar,color,number)';
const LAP_COLUMNS: string = `id,name,lap_time_ms,car_id,created_at,player_id,${BADGE}`;
const DRIFT_COLUMNS: string = `id,name,score,lap_time_ms,car_id,created_at,player_id,${BADGE}`;

export type Board = 'stock' | 'tuned';

// how a lap just sent stands (supabase/racing.sql nordschleife_lap_standing):
// its driver's best on its board before it (0 for their first there), where
// their best is now and of how many drivers
export type LapStanding = {
    verified: boolean;
    previousMs: number;
    rank: number;
    drivers: number;
};

// one row per driver, as the database's boards are: their profile's name or
// the lap's, in any case. the entries come best first
export const bestPerDriver = <T extends { name: string; player?: { name: string } | null }>(entries: T[]) => {
    const seen = new Set<string>();
    return entries.filter((entry) => {
        const driver = (entry.player?.name || entry.name).trim().toLowerCase();
        if (seen.has(driver)) return false;
        seen.add(driver);
        return true;
    });
};

// writes go out with this device's player (the database's
// racing_attribute_player makes the lap theirs), read at the time of each
// request so a reset profile takes effect at once. reads don't need it
const withPlayer: typeof fetch = (input, init) => {
    const identity = readIdentity();
    const method = (init?.method || 'GET').toUpperCase();
    if (!identity || method === 'GET' || method === 'HEAD') return fetch(input, init);
    const headers = new Headers(init?.headers);
    headers.set('x-player-id', identity.id);
    headers.set('x-player-key', identity.key);
    return fetch(input, { ...init, headers });
};

type RemoteLeaderboardRow = {
    id: string;
    name: string;
    lap_time_ms: number;
    car_id: string;
    created_at: string;
    player_id?: string | null;
    player?: unknown;
};

type RemoteStandingRow = {
    verified: boolean;
    previous_ms: number | null;
    rank: number | null;
    drivers: number;
};

type RemoteGhostReplayRow = {
    lap_id: string;
    lap_time_ms: number;
    car_id: string;
    samples: unknown;
    created_at?: string;
};

type RemoteRemovedRow = {
    lap_id: string;
    name: string;
    lap_time_ms: number;
    car_id: string;
    reason: string;
    removed_at: string;
};

type RemoteDriftRow = {
    id: string;
    name: string;
    score: number;
    lap_time_ms: number;
    car_id: string;
    created_at: string;
    player_id?: string | null;
    player?: unknown;
};

export default class LeaderboardService {
    local: LocalLeaderboard;
    drifts: LocalDriftBoard;
    supabase: SupabaseClient | null;
    tableName: string;
    ghostReplayTableName: string;
    driftTableName: string;
    initialized: boolean;
    initPromise: Promise<void> | null;
    missingConfigLogged: boolean;
    listeners: Set<() => void>;
    tableChangesChannel: RealtimeChannel | null;
    ghostReplayCache: Map<string, GhostLapReplay>;
    ghostReplayRemoteDisabled: boolean;

    constructor(local: LocalLeaderboard) {
        this.local = local;
        this.drifts = new LocalDriftBoard();
        this.supabase = null;
        this.tableName = DEFAULT_TABLE;
        this.ghostReplayTableName = DEFAULT_GHOST_REPLAY_TABLE;
        this.driftTableName = DEFAULT_DRIFT_TABLE;
        this.initialized = false;
        this.initPromise = null;
        this.missingConfigLogged = false;
        this.listeners = new Set();
        this.tableChangesChannel = null;
        this.ghostReplayCache = new Map();
        this.ghostReplayRemoteDisabled = false;
        this.loadGhostFallbackCache();
    }

    async initialize() {
        if (this.initialized) return;
        if (this.initPromise) {
            await this.initPromise;
            return;
        }

        this.initPromise = this.loadSupabaseConfig();
        await this.initPromise;
        this.initialized = true;
    }

    async loadSupabaseConfig() {
        // multiplayer tests run offline, laps stay local
        if (mockRealtimeEnabled()) return;
        const controller = new AbortController();
        const timeout = setTimeout(
            () => controller.abort(),
            CONFIG_FETCH_TIMEOUT_MS
        );

        try {
            const response = await fetch(CONFIG_URL, {
                cache: 'no-store',
                signal: controller.signal,
            });

            if (!response.ok) {
                this.logConfigFallback();
                return;
            }

            const config = (await response.json()) as Partial<SupabaseConfig>;

            if (!config.supabaseUrl || !config.supabaseAnonKey) {
                this.logConfigFallback();
                return;
            }

            this.tableName = config.leaderboardTable || DEFAULT_TABLE;
            this.ghostReplayTableName =
                config.ghostReplayTable || DEFAULT_GHOST_REPLAY_TABLE;
            this.driftTableName = config.driftTable || DEFAULT_DRIFT_TABLE;
            const { createClient } = await import('@supabase/supabase-js');
            this.supabase = createClient(
                config.supabaseUrl,
                config.supabaseAnonKey,
                {
                    auth: {
                        persistSession: false,
                        autoRefreshToken: false,
                    },
                    global: { fetch: withPlayer },
                }
            );
            this.subscribeToTableChanges();
        } catch {
            this.logConfigFallback();
        } finally {
            clearTimeout(timeout);
        }
    }

    logConfigFallback() {
        if (this.missingConfigLogged) return;
        this.missingConfigLogged = true;
        console.info(
            `[Leaderboard] Using local fallback. Missing or invalid ${CONFIG_URL}.`
        );
    }

    // the database once its config is in, null when the board is local only
    async client() {
        await this.initialize();
        return this.supabase;
    }

    // the car_id filter of a board: stock laps end in the season tag, tuned
    // ones carry ~t<tune code> after it, and a car narrows it to that car's
    boardFilter(board: Board, carId?: string | null, season: Season = 'current'): ['like' | 'eq', string] {
        const car = carId && carOptionsById[carId] ? carId : '';
        const tag = seasonTag(season);
        if (!car) return ['like', board === 'tuned' ? `%${tag}${TUNE_TAG}%` : `%${tag}`];
        return board === 'tuned' ? ['like', `${car}${tag}${TUNE_TAG}%`] : ['eq', `${car}${tag}`];
    }

    // each driver's best verified lap on a board (supabase/racing.sql
    // nordschleife_board), to order and page. head counts them instead
    boardLaps(board: Board, carId?: string | null, head = false, season: Season = 'current') {
        const car = carId && carOptionsById[carId] ? carId : null;
        return this.supabase!.rpc(
            'nordschleife_board',
            { p_season: seasonTag(season), p_tuned: board === 'tuned', ...(car ? { p_car: car } : {}) },
            head ? { get: true, head: true, count: 'exact' } : { get: true }
        );
    }

    // a board: each driver's best lap, the fastest first. a lap shows once the
    // database has checked its ghost drove the whole ring. offline it's this
    // device's laps (this season's)
    async getLeaderboard(limit = 10, board: Board = 'stock', carId?: string | null, season: Season = 'current') {
        const localEntries =
            season === 'current'
                ? bestPerDriver(
                      this.local.getTop(64, board).filter((entry) => !carId || entry.carId === carId)
                  ).slice(0, limit)
                : [];
        await this.initialize();

        if (!this.supabase) {
            return localEntries;
        }

        try {
            const { data, error } = await this.boardLaps(board, carId, false, season)
                .select(LAP_COLUMNS)
                .order('lap_time_ms', { ascending: true })
                .limit(limit);

            if (error || !data) {
                return localEntries;
            }

            return (data as unknown as RemoteLeaderboardRow[]).map((entry) => this.fromLapRow(entry));
        } catch (error) {
            return localEntries;
        }
    }

    // where a time would be on a board: one more than the drivers whose best
    // is faster. 0 when that can't be told
    async getRankOf(lapTimeMs: number, board: Board, carId?: string | null, season: Season = 'current') {
        await this.initialize();
        if (!this.supabase) return 0;
        try {
            const { count, error } = await this.boardLaps(board, carId, true, season).lt(
                'lap_time_ms',
                Math.floor(lapTimeMs)
            );
            return error || count === null ? 0 : count + 1;
        } catch {
            return 0;
        }
    }

    // how a lap just sent stands on its board, null when that can't be told
    // (offline, or a lap the board doesn't have)
    async getLapStanding(lapId: string): Promise<LapStanding | null> {
        await this.initialize();
        if (!this.supabase || !lapId || lapId.startsWith(LOCAL_LAP_PREFIX)) return null;
        try {
            const { data, error } = await this.supabase.rpc(
                'nordschleife_lap_standing',
                { p_lap_id: lapId },
                { get: true }
            );
            const row = (data as unknown as RemoteStandingRow[] | null)?.[0];
            if (error || !row) return null;
            const count = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));
            return {
                verified: row.verified === true,
                previousMs: row.previous_ms ? this.sanitizeLapTime(row.previous_ms) : 0,
                rank: count(row.rank),
                drivers: count(row.drivers),
            };
        } catch {
            return null;
        }
    }

    // a player's best lap on a board
    async getPlayerBest(playerId: string, board: Board, carId?: string | null, season: Season = 'current') {
        await this.initialize();
        if (!this.supabase) return null;
        try {
            const { data, error } = await this.supabase
                .from(this.tableName)
                .select(LAP_COLUMNS)
                .filter('car_id', ...this.boardFilter(board, carId, season))
                .eq('verified', true)
                .eq('player_id', playerId)
                .order('lap_time_ms', { ascending: true })
                .limit(1);
            if (error || !data?.length) return null;
            return this.fromLapRow((data as unknown as RemoteLeaderboardRow[])[0]);
        } catch {
            return null;
        }
    }

    // a player's fastest laps this season, both boards
    async getPlayerLaps(playerId: string, limit = 12) {
        await this.initialize();
        if (!this.supabase) return [];
        try {
            const { data, error } = await this.supabase
                .from(this.tableName)
                .select(LAP_COLUMNS)
                .eq('player_id', playerId)
                .eq('verified', true)
                .like('car_id', `%${SEASON_TAG}%`)
                .order('lap_time_ms', { ascending: true })
                .limit(limit);
            if (error || !data) return [];
            return (data as unknown as RemoteLeaderboardRow[]).map((row) => this.fromLapRow(row));
        } catch {
            return [];
        }
    }

    async getPlayerDriftBest(playerId: string) {
        await this.initialize();
        if (!this.supabase) return null;
        try {
            const { data, error } = await this.supabase
                .from(this.driftTableName)
                .select(DRIFT_COLUMNS)
                .eq('player_id', playerId)
                .like('car_id', `%${DRIFT_TAG}%`)
                .order('score', { ascending: false })
                .limit(1);
            if (error || !data?.length) return null;
            return this.fromDriftRow((data as unknown as RemoteDriftRow[])[0]);
        } catch {
            return null;
        }
    }

    // the drivers on a board just faster than a time, the nearest first
    async getLapsFasterThan(
        lapTimeMs: number,
        board: 'stock' | 'tuned' = 'stock',
        limit = 5
    ) {
        const localEntries = bestPerDriver(this.local.getTop(64, board))
            .filter((entry) => entry.lapTimeMs < lapTimeMs)
            .reverse()
            .slice(0, limit);
        await this.initialize();
        if (!this.supabase) return localEntries;
        try {
            const { data, error } = await this.boardLaps(board)
                .select(LAP_COLUMNS)
                .lt('lap_time_ms', Math.floor(lapTimeMs))
                .order('lap_time_ms', { ascending: false })
                .limit(limit);
            if (error || !data) return localEntries;
            return (data as unknown as RemoteLeaderboardRow[]).map((row) => this.fromLapRow(row));
        } catch {
            return localEntries;
        }
    }

    // the fastest tuned laps with a car, one per tune, to load in the garage.
    // last season's setups still drive, so they count too
    async getTunesForCar(carId: string, limit = 5) {
        const localEntries = this.local
            .getTop(64, 'tuned')
            .filter((entry) => entry.carId === carId);
        let remoteEntries: LeaderboardEntry[] = [];
        await this.initialize();
        if (this.supabase && carOptionsById[carId]) {
            try {
                const { data, error } = await this.supabase
                    .from(this.tableName)
                    .select(LAP_COLUMNS)
                    .or(
                        [SEASON_TAG, LAST_SEASON_TAG]
                            .map((tag) => `car_id.like.${carId}${tag}${TUNE_TAG}*`)
                            .join(',')
                    )
                    .eq('verified', true)
                    .order('lap_time_ms', { ascending: true })
                    .limit(limit * 4);
                if (!error && data) {
                    remoteEntries = (data as unknown as RemoteLeaderboardRow[]).map((row) =>
                        this.fromLapRow(row)
                    );
                }
            } catch {
                // this device's tunes only
            }
        }
        const seen = new Set<string>();
        return this.mergeEntries(remoteEntries, localEntries)
            .filter((entry) => {
                if (!entry.tune || seen.has(entry.tune)) return false;
                seen.add(entry.tune);
                return true;
            })
            .slice(0, limit);
    }

    fromLapRow(row: RemoteLeaderboardRow): LeaderboardEntry {
        const player = sanitizeBadge(row.player);
        const lastSeason = /@v\d+/.exec(String(row.car_id || ''))?.[0] === LAST_SEASON_TAG;
        return {
            id: String(row.id || '').slice(0, 80),
            name: this.sanitizeName(row.name),
            lapTimeMs: this.sanitizeLapTime(row.lap_time_ms),
            carId: this.sanitizeCarId(row.car_id),
            createdAt: row.created_at || new Date().toISOString(),
            source: 'remote',
            tune: this.readTune(row.car_id),
            playerId: player?.id || (isPlayerId(row.player_id) ? row.player_id : null),
            player,
            ...(lastSeason ? { lastSeason } : {}),
        };
    }

    async submitLap(
        name: string,
        lapTimeMs: number,
        carId: string,
        ghostReplay?: GhostLapReplay | null,
        tune?: string
    ) {
        const safeTune = tune && /^[0-9a-z]{1,16}$/.test(tune) ? tune : undefined;
        const tag = `${SEASON_TAG}${safeTune ? TUNE_TAG + safeTune : ''}`;
        const safeName = this.sanitizeName(name);
        const safeLapTimeMs = this.sanitizeLapTime(lapTimeMs);
        const safeCarId = this.sanitizeCarId(carId);
        const safeReplay = this.sanitizeGhostReplay(
            ghostReplay,
            safeCarId,
            safeLapTimeMs
        );

        const localEntry = this.local.add({
            name: safeName,
            lapTimeMs: safeLapTimeMs,
            carId: safeCarId,
            ...(safeTune ? { tune: safeTune } : {}),
        });
        if (safeReplay) {
            this.cacheGhostReplay(localEntry.id, safeReplay);
        }

        await this.initialize();
        if (!this.supabase) {
            return localEntry;
        }

        try {
            const { data, error } = await this.supabase
                .from(this.tableName)
                .insert({
                    name: safeName,
                    lap_time_ms: safeLapTimeMs,
                    car_id: `${safeCarId}${tag}`,
                })
                .select('id,name,lap_time_ms,car_id,created_at,player_id')
                .single();

            if (error || !data) {
                return localEntry;
            }

            const row = data as unknown as RemoteLeaderboardRow;
            const entry = {
                id: String(row.id || '').slice(0, 80),
                name: this.sanitizeName(row.name),
                lapTimeMs: this.sanitizeLapTime(row.lap_time_ms),
                carId: this.sanitizeCarId(row.car_id || safeCarId),
                createdAt: row.created_at || new Date().toISOString(),
                source: 'remote' as const,
                tune: safeTune,
                playerId: isPlayerId(row.player_id) ? row.player_id : null,
            };
            if (safeReplay) {
                await this.submitGhostReplay(entry.id, safeReplay, tag);
            }
            return entry;
        } catch (error) {
            return localEntry;
        }
    }

    async getGhostReplayForLap(
        lapId: string,
        fallbackCarId?: string,
        fallbackLapTimeMs?: number
    ) {
        const safeLapId = String(lapId || '').trim();
        if (!safeLapId) return null;

        const cached = this.ghostReplayCache.get(safeLapId);
        if (cached) {
            return this.cloneGhostReplay(cached);
        }

        await this.initialize();
        if (!this.supabase || this.ghostReplayRemoteDisabled) {
            return null;
        }

        try {
            const { data, error } = await this.supabase
                .from(this.ghostReplayTableName)
                .select('lap_id,lap_time_ms,car_id,samples,created_at')
                .eq('lap_id', safeLapId)
                .limit(1)
                .maybeSingle();

            if (error || !data) {
                if (this.isMissingRelationError(error)) {
                    this.ghostReplayRemoteDisabled = true;
                }
                return null;
            }

            const row = data as RemoteGhostReplayRow;
            const sanitized = this.sanitizeGhostReplay(
                {
                    lapTimeMs:
                        Number.isFinite(row.lap_time_ms) && row.lap_time_ms > 0
                            ? row.lap_time_ms
                            : fallbackLapTimeMs || 0,
                    carId:
                        typeof row.car_id === 'string' && row.car_id.trim()
                            ? row.car_id
                            : fallbackCarId || defaultCarId,
                    samples: Array.isArray(row.samples) ? row.samples : [],
                },
                fallbackCarId || defaultCarId,
                fallbackLapTimeMs || 60_000
            );
            if (!sanitized) return null;

            this.cacheGhostReplay(safeLapId, sanitized);
            return this.cloneGhostReplay(sanitized);
        } catch {
            return null;
        }
    }

    onLeaderboardChanged(listener: () => void) {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    // laps taken off the board, and why
    async getRemovedLaps(): Promise<RemovedLap[]> {
        await this.initialize();
        if (!this.supabase) return [];
        try {
            const { data, error } = await this.supabase
                .from(REMOVED_LAPS_TABLE)
                .select('lap_id,name,lap_time_ms,car_id,reason,removed_at')
                .order('removed_at', { ascending: false })
                .limit(200);
            if (error || !data) return [];
            return (data as RemoteRemovedRow[]).map((row) => ({
                lapId: String(row.lap_id || '').slice(0, 80),
                name: this.sanitizeName(row.name),
                lapTimeMs: this.sanitizeLapTime(row.lap_time_ms),
                carId: this.sanitizeCarId(row.car_id),
                tuned: Boolean(this.readTune(row.car_id)),
                reason: String(row.reason || '').slice(0, 600),
                removedAt: row.removed_at || '',
            }));
        } catch {
            return [];
        }
    }

    // the removed laps this device set (its local board has them to the ms):
    // its copies and their ghosts go, and those laps are returned
    forgetRemovedLaps(removed: RemovedLap[]) {
        const mine = removed.filter((lap) => {
            const gone = this.local.removeWhere(
                (entry) =>
                    entry.lapTimeMs === lap.lapTimeMs &&
                    entry.carId === lap.carId &&
                    Boolean(entry.tune) === lap.tuned
            );
            gone.forEach((entry) => this.ghostReplayCache.delete(entry.id));
            return gone.length > 0;
        });
        if (mine.length) this.persistGhostFallbackCache();
        return mine;
    }

    notifyLeaderboardChanged() {
        this.listeners.forEach((listener) => {
            try {
                listener();
            } catch {
                // no-op
            }
        });
    }

    subscribeToTableChanges() {
        if (!this.supabase || this.tableChangesChannel) return;

        const channel = this.supabase.channel(
            `leaderboard-changes:${this.tableName}`
        );

        // a lap going on the board, checked, or taken off
        channel.on(
            'postgres_changes',
            {
                event: '*',
                schema: 'public',
                table: this.tableName,
            },
            () => {
                // Supabase rejoins this same channel after a transient error,
                // by which point tableChangesChannel has been cleared. Only a
                // channel that has actually been replaced should be ignored.
                if (this.tableChangesChannel && this.tableChangesChannel !== channel) {
                    return;
                }
                this.notifyLeaderboardChanged();
            }
        );

        channel.subscribe((status) => {
            if (
                (this.tableChangesChannel &&
                    this.tableChangesChannel !== channel) ||
                (status !== 'CHANNEL_ERROR' && status !== 'TIMED_OUT')
            ) {
                return;
            }
            this.tableChangesChannel = null;
        });

        this.tableChangesChannel = channel;
    }


    sanitizeName(name: string) {
        const normalized = Array.from(String(name || ''))
            .filter((character) => !/[\u0000-\u001F\u007F-\u009F]/.test(character))
            .slice(0, 16)
            .join('')
            .trim();
        return normalized || 'Driver';
    }

    sanitizeLapTime(value: number) {
        const numeric = Math.floor(Number(value));
        if (!Number.isFinite(numeric)) return 60000;
        return Math.min(7_200_000, Math.max(1_000, numeric));
    }

    readTune(carId: string) {
        const match = String(carId || '').match(/~t([0-9a-z]{1,16})$/);
        return match ? match[1] : undefined;
    }

    sanitizeCarId(carId: string) {
        const base = String(carId || '').split('@')[0];
        return carOptionsById[base] ? base : defaultCarId;
    }

    sanitizeGhostReplay(
        replay: GhostLapReplay | null | undefined,
        fallbackCarId: string,
        fallbackLapTimeMs: number
    ) {
        if (!replay || !Array.isArray(replay.samples)) return null;

        const safeCarId = this.sanitizeCarId(replay.carId || fallbackCarId);
        const safeLapTimeMs = this.sanitizeLapTime(
            replay.lapTimeMs || fallbackLapTimeMs
        );

        // a real ring lap runs 7 to 10 minutes, so thin it to the upload cap
        // instead of cutting the end off
        const step = Math.max(1, Math.ceil(replay.samples.length / MAX_UPLOAD_SAMPLES));
        const safeSamples = replay.samples
            .filter((_, index) => index % step === 0 || index === replay.samples.length - 1)
            .map((sample) => {
                const qx = this.clampNumber(sample?.qx, -1, 1);
                const qy = this.clampNumber(sample?.qy, -1, 1);
                const qz = this.clampNumber(sample?.qz, -1, 1);
                const qw = this.clampNumber(sample?.qw, -1, 1);
                const qLen = Math.hypot(qx, qy, qz, qw);
                const invLen = qLen > 1e-6 ? 1 / qLen : 1;
                return {
                    t: this.clampNumber(sample?.t, 0, 7_200_000),
                    x: this.clampNumber(sample?.x, -500_000, 500_000),
                    y: this.clampNumber(sample?.y, -500_000, 500_000),
                    z: this.clampNumber(sample?.z, -500_000, 500_000),
                    qx: qLen > 1e-6 ? qx * invLen : 0,
                    qy: qLen > 1e-6 ? qy * invLen : 0,
                    qz: qLen > 1e-6 ? qz * invLen : 0,
                    qw: qLen > 1e-6 ? qw * invLen : 1,
                };
            })
            .filter((sample) => Number.isFinite(sample.t));

        if (safeSamples.length < 8) return null;
        safeSamples.sort((a, b) => a.t - b.t);
        safeSamples[0].t = 0;

        return {
            lapTimeMs: safeLapTimeMs,
            carId: safeCarId,
            samples: safeSamples,
        } as GhostLapReplay;
    }

    clampNumber(value: unknown, min: number, max: number) {
        const numeric = Number(value);
        if (!Number.isFinite(numeric)) return min;
        return Math.min(max, Math.max(min, numeric));
    }

    cloneGhostReplay(replay: GhostLapReplay) {
        return {
            lapTimeMs: replay.lapTimeMs,
            carId: replay.carId,
            samples: replay.samples.map((sample) => ({ ...sample })),
        } as GhostLapReplay;
    }

    // the ghost's car_id has to match its lap row exactly (the insert policy
    // checks it), tune code included
    async submitGhostReplay(lapId: string, replay: GhostLapReplay, tag = SEASON_TAG) {
        const safeLapId = String(lapId || '').trim();
        if (!safeLapId) return;

        const safeReplay = this.sanitizeGhostReplay(
            replay,
            replay.carId || defaultCarId,
            replay.lapTimeMs
        );
        if (!safeReplay) return;

        this.cacheGhostReplay(safeLapId, safeReplay);
        if (!this.supabase || this.ghostReplayRemoteDisabled) {
            return;
        }

        try {
            const { error } = await this.supabase
                .from(this.ghostReplayTableName)
                .upsert(
                    {
                        lap_id: safeLapId,
                        lap_time_ms: safeReplay.lapTimeMs,
                        car_id: `${safeReplay.carId}${tag}`,
                        samples: safeReplay.samples,
                    },
                    { onConflict: 'lap_id' }
                );
            if (error && this.isMissingRelationError(error)) {
                this.ghostReplayRemoteDisabled = true;
            }
        } catch {
            return;
        }
    }

    isMissingRelationError(error: unknown) {
        if (!error || typeof error !== 'object') return false;
        const code = String((error as { code?: unknown }).code || '');
        const message = String((error as { message?: unknown }).message || '');
        return (
            code === '42P01' ||
            message.toLowerCase().includes('relation') ||
            message.toLowerCase().includes('does not exist')
        );
    }

    cacheGhostReplay(lapId: string, replay: GhostLapReplay) {
        this.ghostReplayCache.set(lapId, this.cloneGhostReplay(replay));
        while (this.ghostReplayCache.size > 96) {
            const oldestKey = this.ghostReplayCache.keys().next().value;
            if (!oldestKey) break;
            this.ghostReplayCache.delete(oldestKey);
        }
        if (lapId.startsWith(LOCAL_LAP_PREFIX)) this.persistGhostFallbackCache();
    }

    loadGhostFallbackCache() {
        if (typeof window === 'undefined') return;
        try {
            const raw = window.localStorage.getItem(GHOST_FALLBACK_STORAGE_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw) as Record<string, GhostLapReplay>;
            if (!parsed || typeof parsed !== 'object') return;
            Object.entries(parsed).forEach(([lapId, replay]) => {
                const safeReplay = this.sanitizeGhostReplay(
                    replay,
                    replay?.carId || defaultCarId,
                    replay?.lapTimeMs || 60_000
                );
                if (!safeReplay) return;
                this.ghostReplayCache.set(lapId, safeReplay);
            });
        } catch {
            return;
        }
    }

    // a lap's replay is about a megabyte, so a few fill the storage: the
    // oldest go until the rest fit
    persistGhostFallbackCache() {
        if (typeof window === 'undefined') return;
        let storage: Storage;
        try {
            storage = window.localStorage;
        } catch {
            return;
        }
        const entries: string[] = [];
        this.ghostReplayCache.forEach((replay, lapId) => {
            if (lapId.startsWith(LOCAL_LAP_PREFIX)) {
                entries.push(`${JSON.stringify(lapId)}:${JSON.stringify(replay)}`);
            }
        });
        for (;;) {
            try {
                storage.setItem(GHOST_FALLBACK_STORAGE_KEY, `{${entries.join(',')}}`);
                return;
            } catch {
                if (!entries.length) return;
                entries.shift();
            }
        }
    }

    // this device's copy of a board lap is the same lap even when the board
    // renamed it (a friend's lap set on your computer)
    mergeEntries(remote: LeaderboardEntry[], local: LeaderboardEntry[]) {
        const merged = [...remote];
        const keyOf = (entry: LeaderboardEntry) => `${entry.lapTimeMs}:${entry.carId}:${entry.tune || ''}`;
        const existingKeys = new Set(merged.map(keyOf));

        for (const localEntry of local) {
            if (!existingKeys.has(keyOf(localEntry))) {
                merged.push(localEntry);
            }
        }

        merged.sort((a, b) => a.lapTimeMs - b.lapTimeMs);
        return merged;
    }

    sanitizeDrift(score: number, lapTimeMs: number) {
        const time = this.sanitizeLapTime(lapTimeMs);
        const points = Math.floor(Number(score));
        const ceiling = Math.floor(time * DRIFT_MAX_RATE);
        return {
            score: Number.isFinite(points) ? Math.min(ceiling, Math.max(0, points)) : 0,
            lapTimeMs: time,
        };
    }

    fromDriftRow(row: RemoteDriftRow): DriftEntry {
        const safe = this.sanitizeDrift(row.score, row.lap_time_ms);
        const player = sanitizeBadge(row.player);
        return {
            id: String(row.id || '').slice(0, 80),
            name: this.sanitizeName(row.name),
            score: safe.score,
            lapTimeMs: safe.lapTimeMs,
            carId: this.sanitizeCarId(row.car_id),
            createdAt: row.created_at || new Date().toISOString(),
            source: 'remote',
            playerId: player?.id || (isPlayerId(row.player_id) ? row.player_id : null),
            player,
        };
    }

    // the drift park's board: each driver's best run (supabase/racing.sql
    // drift_park_board), the best first. offline it's this device's runs
    async getDriftBoard(limit = 10) {
        const localEntries = bestPerDriver(this.drifts.getTop(64)).slice(0, limit);
        await this.initialize();
        if (!this.supabase) return localEntries;
        try {
            const { data, error } = await this.supabase
                .rpc('drift_park_board', { p_season: DRIFT_TAG }, { get: true })
                .select(DRIFT_COLUMNS)
                .order('score', { ascending: false })
                .order('lap_time_ms', { ascending: true })
                .limit(limit);
            if (error || !data) return localEntries;
            return (data as unknown as RemoteDriftRow[]).map((row) => this.fromDriftRow(row));
        } catch {
            return localEntries;
        }
    }

    async submitDrift(name: string, score: number, lapTimeMs: number, carId: string, tune?: string) {
        const safeTune = tune && /^[0-9a-z]{1,16}$/.test(tune) ? tune : undefined;
        const safeName = this.sanitizeName(name);
        const safeCarId = this.sanitizeCarId(carId);
        const safe = this.sanitizeDrift(score, lapTimeMs);
        const localEntry = this.drifts.add({
            name: safeName,
            score: safe.score,
            lapTimeMs: safe.lapTimeMs,
            carId: safeCarId,
        });
        await this.initialize();
        if (!this.supabase) return localEntry;
        try {
            const { data, error } = await this.supabase
                .from(this.driftTableName)
                .insert({
                    name: safeName,
                    score: safe.score,
                    lap_time_ms: safe.lapTimeMs,
                    car_id: `${safeCarId}${DRIFT_TAG}${safeTune ? TUNE_TAG + safeTune : ''}`,
                })
                .select('id,name,score,lap_time_ms,car_id,created_at,player_id')
                .single();
            if (error || !data) return localEntry;
            return this.fromDriftRow(data as unknown as RemoteDriftRow);
        } catch {
            return localEntry;
        }
    }
}
