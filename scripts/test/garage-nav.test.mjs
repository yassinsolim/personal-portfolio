// the garage's navigation: five tabs, a camera that follows the tab, the
// strict coupling that puts the interior tab in the interior view and locks
// the paint while the player is inside, and the cycle that wraps
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const {
    INITIAL_GARAGE_NAV,
    GARAGE_TABS,
    selectGarageTab,
    selectGarageView,
    cycleGarageTab,
    canEditExteriorPaint,
    canEditInteriorColor,
    cameraFocusForTab,
} = await import('../../src/Application/Racing/Garage/garageUi.ts');

test('the tabs offer the garage and the camera follows the tab', () => {
    assert.deepEqual(
        GARAGE_TABS.map((tab) => tab.id),
        ['cars', 'exterior', 'interior', 'wheels', 'tune']
    );
    assert.deepEqual([...GARAGE_TABS.map((tab) => cameraFocusForTab(tab.id))], [
        'exterior',
        'exterior',
        'interior',
        'wheels',
        'exterior',
    ], 'the camera goes to the wheels for the wheels and inside for the interior');
});

test('picking the interior tab goes inside, the others come out', () => {
    let state = INITIAL_GARAGE_NAV;
    state = selectGarageTab(state, 'interior');
    assert.deepEqual(state, { tab: 'interior', inside: true, lastExteriorTab: 'exterior' });
    state = selectGarageTab(state, 'exterior');
    assert.deepEqual(state, { tab: 'exterior', inside: false, lastExteriorTab: 'exterior' });
    // a tab that never came before is remembered as the last exterior one
    state = selectGarageTab(state, 'tune');
    assert.equal(state.lastExteriorTab, 'tune');
    state = selectGarageTab(state, 'wheels');
    assert.equal(state.lastExteriorTab, 'wheels');
});

test('the view toggle brings the matching tab and the paint is locked inside', () => {
    let state = { ...INITIAL_GARAGE_NAV, tab: 'cars' };
    state = selectGarageView(state, true);
    assert.equal(state.inside, true);
    assert.equal(state.tab, 'interior', 'the interior view needs the interior tab');
    assert.ok(!canEditExteriorPaint(state));
    assert.ok(canEditInteriorColor(state));
    state = selectGarageView(state, false);
    assert.equal(state.tab, 'cars', 'the last tab was the cars: it comes back out');
    assert.ok(!canEditExteriorPaint(state), 'the cars tab is not the paint tab');
    assert.ok(canEditExteriorPaint(selectGarageTab(state, 'exterior')));
    state = selectGarageView(state, true);
    state = selectGarageTab(state, 'wheels');
    state = selectGarageView(state, false);
    assert.equal(state.tab, 'wheels', 'the last exterior tab is kept through a visit inside');
    // going inside from a tab remembers nothing: the interior view is its own
    const fromWheels = selectGarageView({ ...INITIAL_GARAGE_NAV, tab: 'wheels' }, true);
    assert.equal(fromWheels.lastExteriorTab, 'wheels', 'the remembered tab is the one that was there');
    // a view that is already there changes nothing
    const same = selectGarageView(state, false);
    assert.deepEqual(same, state);
});

test('the tab cycle wraps and lands on the same rules as a click', () => {
    let state = INITIAL_GARAGE_NAV;
    state = cycleGarageTab(state, 1);
    assert.equal(state.tab, 'interior', 'from the exterior the next one is the interior, inside');
    assert.equal(state.inside, true, 'the interior tab went inside');
    state = cycleGarageTab(state, 1);
    assert.equal(state.tab, 'wheels', 'and forward again to the wheels, out of the interior');
    state = cycleGarageTab(state, 1);
    assert.equal(state.tab, 'tune');
    state = cycleGarageTab(state, 1);
    assert.equal(state.tab, 'cars', 'the cycle wraps to the start');
    state = cycleGarageTab(state, -1);
    assert.equal(state.tab, 'tune', 'and back again wraps to the end');
    // cycling from the interior comes out of it
    state = selectGarageTab(state, 'interior');
    const out = cycleGarageTab(state, 1);
    assert.equal(out.tab, 'wheels');
    assert.equal(out.inside, false, 'the wheels tab is an exterior view');
});

test('the paint is only editable outside, and the interior only inside', () => {
    assert.ok(canEditExteriorPaint({ ...INITIAL_GARAGE_NAV, tab: 'exterior', inside: false }));
    assert.ok(!canEditExteriorPaint({ ...INITIAL_GARAGE_NAV, tab: 'exterior', inside: true }));
    assert.ok(!canEditExteriorPaint({ ...INITIAL_GARAGE_NAV, tab: 'cars', inside: false }));
    assert.ok(!canEditInteriorColor({ ...INITIAL_GARAGE_NAV, tab: 'exterior', inside: false }));
    assert.ok(canEditInteriorColor({ ...INITIAL_GARAGE_NAV, tab: 'interior', inside: true }));
    assert.ok(!canEditInteriorColor({ ...INITIAL_GARAGE_NAV, tab: 'interior', inside: false }));
});
