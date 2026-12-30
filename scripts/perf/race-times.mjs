// what load-trace.mjs --race reads off window.__perf after the car click. a
// solo launch goes straight to the lap, so race:lobbyChoice never comes: the
// transition's done mark is when the car can drive

// runs in the page: how the launch since then ended, or false while it runs.
// the marks in __perf come in late (an observer), so this asks for them itself
export const raceOutcome = (since) => {
    if (performance.getEntriesByName('race-transition:done').some((m) => m.startTime >= since)) return 'driving';
    // a race that didn't load lets go of the page without the mark
    const letGo = window.__perf?.events.some(
        (e) => e.name === 'race:transitionLock' && e.t >= since && e.detail?.locked === false
    );
    return letGo ? 'failed' : false;
};

// milliseconds from the click, null for what didn't happen after since
export const raceTimes = (perf, clickAt, since) => {
    const after = (t) => (t === undefined || t === null ? null : Math.round(t - clickAt));
    const marks = perf.marks.filter((m) => m.t >= since);
    const mark = (name) => marks.find((m) => m.name === `race-transition:${name}`)?.t;
    const active = perf.events.find((e) => e.name === 'raceMode:changed' && e.t >= since && e.detail?.active === true);
    return {
        clickToActive: after(active?.t),
        clickToReveal: after(mark('reveal')),
        clickToDrive: after(mark('done')),
        phases: Object.fromEntries(marks.map((m) => [m.name, after(m.t)])),
    };
};
