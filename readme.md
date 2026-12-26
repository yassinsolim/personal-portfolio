# yassin.app

Interactive 3D personal portfolio (outer layer) for https://yassin.app.

This project is built as a Three.js experience with a scene authored in Blender, deployed via containers on my homelab.

## Preview

![yassin.app preview](static/images/og-image.jpg)

## Play the Nordschleife

After the room loads, one click starts a solo lap: **Play Solo** on the room panel, the **Play Solo** tag on the car, or **Play Solo** on the monitor. That lap does not stop on the multiplayer card. Create Lobby and Join are separate buttons. Car meshes stay third-party and are credited on the page. This repository does not relicense them.

## Credits / Inspiration

- Outer site baseline: Henry Heffernan's portfolio foundation  
  https://github.com/henryjeff/portfolio-website  
  (Henry: https://twitter.com/henryheffernan)  
  MIT, Copyright 2024 Henry Heffernan. The root `LICENSE` keeps that notice and adds one for the newer work.  
  Still from that repo, resized and saved as WebP: the environment map in `static/textures/environmentMap/`. The studio backdrop mesh comes from his `environment.glb`, re-baked inside the room v2 models. The desk, monitors, and PC in room v2 are new. Detail is in `CREDITS.md`.

- The inner OS (yassinOS) is based on Dustin Brett's daedalOS  
  https://github.com/DustinBrett/daedalOS  
  MIT. It is a separate repository, embedded on the main monitor.

## Related Project

- **yassinOS (inner OS / web-OS):** https://github.com/yassinsolim/yassinOS

## Tech Overview

- **Frontend:** Three.js / WebGL experience (React-based stack depending on your setup)
- **Scene authoring:** Blender → exported to GLB/GLTF

## Deployment

Every push to `main` is built and published automatically to the self-hosted web server. Response headers (including the CSP), rewrites and URL rules live in `site.json`.

## Local Development

Install dependencies:

```bash
npm install
```

Run the dev server:

```bash
npm run dev
```

Development and production both generate the Basis texture worker before starting.
The dev server uses the same worker-specific CSP rules as `site.json`; the main
document keeps its strict script policy. Any separate hosting proxy must preserve
those per-path policies too, rather than apply the document CSP to every response.
Worker JavaScript asset versions include that CSP as well as file content, so changing
a worker's response policy invalidates its immutable browser cache without changing
unrelated assets. Update the origin policy before publishing the new asset URLs.

## Racing Leaderboard (Optional Supabase)

Online leaderboard setup is documented in `docs/RACING_SUPABASE.md`.
If Supabase config is not provided, leaderboard automatically falls back to localStorage.
Set `NORDSCHLEIFE_SUPABASE_URL` and `NORDSCHLEIFE_SUPABASE_PUBLISHABLE_KEY` (the racing game's own Supabase project) in the build environment before deploying; the schema is `supabase/racing.sql`.

## Exporting the Scene (GLB/GLTF)

Auto-export the scene to GLB (Windows):

```bash
npm run export:glb
```

If your dev server is running, you can export via URL:

```text
http://localhost:PORT/?export=1&save=1
```

Exported file location:

```text
exports/exported-scene.glb
```

## Notes

Controller navigation starts on a fresh button press or a deliberate stick movement.
Mouse, keyboard and touch input return control to the page; a held controller input
must be released before it can take over again. Centre a stick after connecting it.
Non-standard controllers use the left stick and buttons only, since their other axes
may be triggers rather than a right stick. Keyboard focus indicators remain available.

Run controller unit regressions with `node --test scripts/test/gamepad.test.mjs`.
With the site running, `node scripts/gamepad-check.mjs http://127.0.0.1:8081/`
checks desktop and touch handoff, drift, raw axes, keyboard focus and disconnection.
Pass the actual server URL; the browser check blocks Supabase traffic.

If you find bugs or have feature ideas, feel free to open an issue or message me.
