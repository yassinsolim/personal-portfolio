// yassin.app/ports: the live player counts of the ports' online relay (mw3.yassin.app/stats).
// Counts only: the relay publishes no names, ids or addresses. Asked once a minute while the page is visible.
(function (root) {
    'use strict';

    const STATS = 'https://mw3.yassin.app/stats';
    const EVERY = 60 * 1000;
    const PATIENCE = 8 * 1000;

    // What the page shows for one answer of the relay, or null when it is not one.
    function view(stats) {
        if (!stats || stats.v !== 1 || !Array.isArray(stats.games) || !stats.total) return null;
        const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
        const games = {};
        for (const game of stats.games) {
            if (game && typeof game.game === 'string') {
                games[game.game] = {
                    players: count(game.players),
                    lobbies: count(game.lobbies),
                    peak: count(game.peakToday),
                };
            }
        }
        return { games, total: count(stats.total.players), peak: count(stats.total.peakToday) };
    }

    function plural(number, one, many) {
        return `${number} ${number === 1 ? one : many}`;
    }

    root.portsLive = { view, plural };
    if (typeof document === 'undefined') return;

    const section = document.getElementById('live-players');
    if (!section) return;
    const status = section.querySelector('.live-status');
    // One tile for each card of "Pick your game", in its order: a title with no card yet (not released) has no tile.
    const grid = section.querySelector('.live-grid');
    for (const card of document.querySelectorAll('.cards .card[id]')) {
        const tile = document.createElement('div');
        tile.className = 'live-tile';
        tile.dataset.game = card.id;
        tile.style.setProperty('--a', card.style.getPropertyValue('--a'));
        for (const [name, text] of [['live-name', card.querySelector('h3').textContent], ['live-count', '\u2013'], ['live-meta', '\u00a0']]) {
            const part = document.createElement('span');
            part.className = name;
            part.textContent = text;
            tile.appendChild(part);
        }
        grid.appendChild(tile);
    }
    const tiles = grid.querySelectorAll('[data-game]');
    let timer = 0;
    let asked = 0;

    let online = null;

    function show(shown, when) {
        // announced when the relay comes or goes, not every minute for a new time
        status.setAttribute('aria-live', online === Boolean(shown) ? 'off' : 'polite');
        online = Boolean(shown);
        section.classList.toggle('offline', !shown);
        for (const tile of tiles) {
            const game = shown && shown.games[tile.dataset.game];
            tile.querySelector('.live-count').textContent = game ? String(game.players) : '\u2013';
            tile.querySelector('.live-meta').textContent = game
                ? `${plural(game.lobbies, 'lobby', 'lobbies')}\npeak today ${game.peak}`
                : '\u00a0';
        }
        if (shown) {
            const time = when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            status.textContent = `Relay online: ${plural(shown.total, 'player', 'players')} now, peak today ${shown.peak}. Updated ${time}.`;
        } else {
            status.textContent = 'Live counts unavailable right now. Trying again in a minute.';
        }
    }

    async function ask() {
        clearTimeout(timer);
        asked = Date.now();
        const stop = new AbortController();
        const late = setTimeout(() => stop.abort(), PATIENCE);
        let shown = null;
        try {
            const answer = await fetch(STATS, { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
            if (answer.ok) shown = view(await answer.json());
        } catch (error) {
            shown = null;
        } finally {
            clearTimeout(late);
        }
        show(shown, new Date());
        if (document.visibilityState === 'visible') timer = setTimeout(ask, EVERY);
    }

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') {
            clearTimeout(timer);
        } else if (Date.now() - asked >= EVERY) {
            ask();
        } else {
            clearTimeout(timer);
            timer = setTimeout(ask, EVERY - (Date.now() - asked));
        }
    });
    status.textContent = 'Checking the relay\u2026';
    ask();
})(this);
