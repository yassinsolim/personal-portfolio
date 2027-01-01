# Supabase Multiplayer + Leaderboard Setup

This project uses an optional runtime config file for:

- Global leaderboard persistence (Postgres table)
- Multiplayer lobbies (Supabase Realtime presence + broadcast)

If `static/config/racing.config.json` is missing or invalid, the app keeps working in solo mode and falls back to localStorage leaderboard.

## 1) Runtime config

Copy:

`static/config/racing.config.example.json` -> `static/config/racing.config.json`

Fill:

- `supabaseUrl`
- `supabaseAnonKey`
- `leaderboardTable` (default: `nordschleife_leaderboard`)
- `ghostReplayTable` (default: `nordschleife_ghost_replays`)
- `lobbyChannelPrefix` (default: `nordschleife_lobby_v1`)

Important security note:

- Use only the **anon public key** in this client config.
- Never put a service-role key in frontend files.

### The racing project

The racing game has its own free Supabase organization and project, **Nordschleife**
(ref `qdepbyxxzbdknkfgpwyl`, AWS `us-west-2`), so its Realtime messages count against
its own 2M a month and can't use up the quota of the shared project that WebStrafe runs
on (and the other way around). The old shared project (`axrljzcrlmliscstmctb`) keeps the
pre-season laps as history.

### Build environment

Set these in the build environment and redeploy:

- `NORDSCHLEIFE_SUPABASE_URL` = `https://qdepbyxxzbdknkfgpwyl.supabase.co`
- `NORDSCHLEIFE_SUPABASE_PUBLISHABLE_KEY` = the project's publishable key (Project Settings -> API Keys)
- `RACING_LEADERBOARD_TABLE` (optional, defaults to `nordschleife_leaderboard`)
- `RACING_GHOST_REPLAY_TABLE` (optional, defaults to `nordschleife_ghost_replays`)
- `RACING_LOBBY_CHANNEL_PREFIX` (optional, defaults to `nordschleife_lobby_v2`)

The old `RACING_SUPABASE_URL` / `RACING_SUPABASE_ANON_KEY` pointed at the shared project. The
build no longer reads them.

`npm run build` runs `scripts/write-racing-config.js` first. If the Supabase URL/key are set, it writes `static/config/racing.config.json`, then Webpack copies that file into `build/config/racing.config.json`.

The CSP `connect-src` in `site.json` and `bundler/webpack.dev.js` lists this project's https
and wss origins, and only those.

## 2) Tables, RLS and grants

Run `supabase/racing.sql` in the project's SQL editor. It is safe to run again, and sets up:

- `nordschleife_leaderboard`: public read, public insert through RLS checks: name 1 to 16
  chars with no control characters, lap 3 minutes to 2 hours (the client's own floor), and a
  `car_id` that is one of the game's cars plus the season tag and an optional garage tune code
  (`nordschleife_valid_car_id`; add a car there when `carOptions.ts` gets one).
- A trigger caps inserts at 30 laps per 10 minutes per client, and 300 per 10 minutes overall
  as a backstop. The client is the address Supabase's edge sets in `sb-forwarded-for`, else
  `cf-connecting-ip`, with IPv6 grouped by /64. Not `x-forwarded-for`: Supabase keeps whatever
  the client sent as its first entry. `sb-forwarded-for` is overwritten with the real address,
  and Cloudflare refuses a request that sets `cf-connecting-ip` itself (checked on the live
  project in September 2026).
- `nordschleife_ghost_replays`: public read, insert and update (the client upserts), but only
  for a real lap with the same car and lap time, 8 to 5001 samples, every sample an object and
  at most 2 MB (a real 10 minute lap is about 1 MB). A ghost can only be replaced in the 15 minutes after it's written.
- Verified laps: a lap row's `verified` starts false (the api can't insert it true) and a
  trigger on the ghost sets it once the ghost drove the whole ring forward from the line (200
  checkpoints in order, `nordschleife_replay_drives_lap`). The game's boards only read
  verified laps. The checkpoints are written from the track data by
  `node scripts/track/checkpoints.mjs`; rerun it and this file when the ring changes.
- `nordschleife_removed_laps`: laps taken off the board and why, public read only. Remove a
  lap from the SQL editor (the api can't) with
  `select public.nordschleife_remove_lap('<lap id>', '<why, shown to the player>');`, which
  lists it there and deletes it with its ghost. The player's device tells them the next time
  they race.
- `nordschleife_rate_events`: private, no access for the browser roles. Rows have a `kind`
  (`lap` for laps and drift runs, `player` for profile saves), each counted on its own by
  `racing_rate_limit`.
- `racing_players`: driver profiles (name, badge, color, race number, bio, the car shown off,
  and a `garage` of each set up car's look and tune codes). Public to read except `key_hash`
  and `password_hash` (column grants, so the api has to name the columns it reads). The
  browser can't write the table: `racing_save_player(id, key, profile)` makes a profile, or
  changes one with a key that opens it (only keys' sha256 are stored), checking every field and
  capping saves at 60 per 10 minutes per client. `racing_delete_player(id, key)` takes one off;
  its laps stay with `player_id` cleared.
- One player to a name, in any case (a unique index on `lower(btrim(name))`).
  `racing_name_free(name, id)` tells the game before it saves, a save with another's name is
  23505, and players that shared a name before keep it for the first one and get the next free
  one ("yass 2") otherwise.
- Signing in on other devices: `racing_set_password(id, key, password)` keeps a bcrypt hash
  (pgcrypto, 8 to 72 characters). `racing_sign_in(name, password, key, from id, from key)`
  adds the device's own key to `racing_player_keys` (private) and, given the device's player
  before with its key, moves that one's laps and runs over and deletes it. A wrong name or
  password returns `signed_in` false rather than raising, so the try stays counted: 30 per
  client, and 10 per client and 20 in all on one player, per 10 minutes. `racing_sign_out(id,
  key)` stops that device's key opening the player, and `racing_account(id, key)` says whether
  it has a password. There's no email, so a forgotten password is changed from a device that's
  still signed in.
- `player_id` on laps and drift runs: a trigger sets it from the `x-player-id` and
  `x-player-key` request headers when the key opens the player (a device that hasn't saved its
  profile yet gets one with the lap's name, or the next free one), and clears whatever the row
  said otherwise. A lap without a player can't carry a player's name (23505). The SQL editor
  sends no headers and keeps what it's given. Old laps have no player.
- The boards are each driver's best: `nordschleife_board(season, tuned, car)` returns the
  fastest verified lap per driver (stock or tuned, every car or one) for the api to order and
  page, and `drift_park_board(season)` the best run per driver. A driver is their profile's
  name, or the lap's for laps without a profile, in any case (`racing_driver`).
  `nordschleife_lap_standing(lap id)` says how a lap just sent stands: verified or not, the
  driver's best on its board before it, and where their best is now of how many drivers. All
  three run as the caller, so they only see what anon can read.
- Grants: anon/authenticated get select + insert on laps and select + insert + update on
  ghosts, select on removed laps, select on the players' public columns, execute on the two
  player functions and the board functions, nothing else (no delete, truncate or update on
  laps). A ghost goes with its lap's player: only a request with that player's key adds or
  replaces it (`racing_may_write_ghost`), and a lap without a player keeps its first ghost.
- The leaderboard table in the `supabase_realtime` publication, so boards refresh when laps
  are added, verified or removed.

Test it locally first (docker, nothing touches the real project): `./scripts/test-racing-sql.sh`.
The Supabase CLI can also run it on the live project:
`supabase db query --linked --project-ref qdepbyxxzbdknkfgpwyl -f supabase/racing.sql`.

## 4) Realtime for multiplayer lobbies

The app uses Realtime channels with presence + broadcast:

- Create Lobby
- Join Lobby by code
- Play Solo

No additional table is required for lobby transport. Lobby codes are random and sanitized client-side.

## 5) Verification checklist

1. Open two browsers/windows with the same build.
2. In one client: `Create Lobby`.
3. In the other: `Join` with the code.
4. Confirm both players appear in the lobby panel and progress updates while driving.
5. Complete a valid lap and submit a name in one client.
6. Confirm:
   - Lobby lap list updates for both clients.
   - Global leaderboard updates for both clients.
