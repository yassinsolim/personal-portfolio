// what the drift hud and the pause menu write, and what the room's terminal
// opens
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-shim.mjs';
import './ts-hooks.mjs';

globalThis.document.addEventListener ??= () => undefined;

const { createElement } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server.js');
const ui = '../../src/Application/UI/components';
const { default: DriftHud } = await import(`${ui}/DriftHud.tsx`);
const { default: PauseMenu } = await import(`${ui}/PauseMenu.tsx`);
const { resolveOpen } = await import('../../src/Application/World/screens/displayKit.ts');

const drift = {
    total: 0,
    chain: 0,
    multiplier: 1,
    angle: 0,
    drifting: false,
    event: null,
    lastRun: { score: 1000, lapTimeMs: 119970 },
};

test('a drift run just under two minutes is not 1:60', () => {
    const html = renderToStaticMarkup(createElement(DriftHud, { drift, best: 0 }));
    assert.match(html, /1:59\.9/);
    assert.doesNotMatch(html, /:60/);
});

test('the pause menu says which options are on', () => {
    const html = renderToStaticMarkup(
        createElement(PauseMenu, {
            track: 'drift',
            tab: 'race',
            building: false,
            carId: '',
            bestLapMs: 0,
            driftBoard: [],
            multiplayer: { lobbyCode: '', status: 'idle', players: [] },
            race: null,
            inLobbyRace: false,
            volume: 1,
            muted: false,
            qualityMode: 'auto',
            renderScale: null,
            assists: { preset: 'sport', autoGears: true },
            ghostMode: 'off',
            ghostPick: null,
            boardKind: 'stock',
            dimmed: false,
            myId: null,
            profileDraft: {},
            profileStatus: null,
            lineMode: 'off',
            steering: 1,
            playerName: '',
        })
    );
    const pressed = (label) => html.match(new RegExp(`<button[^>]*aria-pressed="(true|false)"[^>]*>(?:<[^>]*>)*${label}`))?.[1];
    assert.equal(pressed('Drift park'), 'true');
    assert.equal(pressed('Nordschleife'), 'false');
    assert.equal(pressed('Sport \\(drift\\)'), 'true');
    assert.equal(pressed('Standard'), 'false');
});

test("open doesn't find what every object has", () => {
    for (const name of ['constructor', 'toString', '__proto__', 'valueOf']) assert.equal(resolveOpen(name), null, name);
});
