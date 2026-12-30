// Garage strict View <-> Customization coupling and Quick Graphics presets
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const {
    GARAGE_TABS,
    INITIAL_GARAGE_NAV,
    cameraFocusForTab,
    canEditExteriorPaint,
    canEditInteriorColor,
    cycleGarageTab,
    selectGarageTab,
    selectGarageView,
} = await import('../../src/Application/Racing/Garage/garageUi.ts');

const {
    QUICK_QUALITY_PRESETS,
    clampResolutionScale,
    inferQuickQuality,
} = await import('../../src/Application/Racing/Visuals/graphicsPresets.ts');

test('selecting Interior view auto-switches to Interior tab and locks exterior paint', () => {
    const start = INITIAL_GARAGE_NAV;
    assert.equal(start.tab, 'exterior');
    assert.equal(start.inside, false);
    assert.equal(canEditExteriorPaint(start), true);
    assert.equal(canEditInteriorColor(start), false);

    // clicking the Interior camera toggle jumps straight to Interior coloring & locks exterior paint
    const inside = selectGarageView(start, true);
    assert.equal(inside.inside, true);
    assert.equal(inside.tab, 'interior');
    assert.equal(canEditExteriorPaint(inside), false);
    assert.equal(canEditInteriorColor(inside), true);

    // returning to Exterior restores the exterior tab and unlocks exterior paint
    const back = selectGarageView(inside, false);
    assert.equal(back.inside, false);
    assert.equal(back.tab, 'exterior');
    assert.equal(canEditExteriorPaint(back), true);
});

test('selecting Exterior tabs from Interior view smoothly returns camera outside and remembers last exterior tab', () => {
    const wheels = selectGarageTab(INITIAL_GARAGE_NAV, 'wheels');
    assert.equal(wheels.tab, 'wheels');
    assert.equal(wheels.inside, false);
    assert.equal(cameraFocusForTab(wheels.tab), 'wheels');

    // enter Interior via camera toggle -> remembers 'wheels'
    const inside = selectGarageView(wheels, true);
    assert.equal(inside.tab, 'interior');
    assert.equal(inside.inside, true);
    assert.equal(canEditExteriorPaint(inside), false);

    // return to Exterior via camera toggle -> goes back to 'wheels'
    const backToWheels = selectGarageView(inside, false);
    assert.equal(backToWheels.tab, 'wheels');
    assert.equal(backToWheels.inside, false);

    // clicking the Interior tab directly auto-enters the cabin
    const viaTab = selectGarageTab(backToWheels, 'interior');
    assert.equal(viaTab.inside, true);
    assert.equal(viaTab.tab, 'interior');
    assert.equal(cameraFocusForTab(viaTab.tab), 'interior');

    // clicking Exterior tab directly exits the cabin and enables exterior paint
    const viaExteriorTab = selectGarageTab(viaTab, 'exterior');
    assert.equal(viaExteriorTab.inside, false);
    assert.equal(viaExteriorTab.tab, 'exterior');
    assert.equal(canEditExteriorPaint(viaExteriorTab), true);
});

test('Q/E tab cycling traverses every Garage category with automatic view coupling', () => {
    let nav = INITIAL_GARAGE_NAV;
    const seen = [nav.tab];
    for (let i = 0; i < GARAGE_TABS.length; i++) {
        nav = cycleGarageTab(nav, 1);
        seen.push(nav.tab);
        assert.equal(nav.inside, nav.tab === 'interior');
        if (nav.inside) assert.equal(canEditExteriorPaint(nav), false);
    }
    assert.equal(seen[0], seen[seen.length - 1]);
    assert.equal(new Set(seen).size, GARAGE_TABS.length);

    // cycling backwards from 'cars' wraps cleanly to 'tune'
    const wrapped = cycleGarageTab(selectGarageTab(INITIAL_GARAGE_NAV, 'cars'), -1);
    assert.equal(wrapped.tab, 'tune');
    assert.equal(wrapped.inside, false);
});

test('quick graphics presets map Low / Medium / High / Ultra / Auto cleanly and clamp resolution scale', () => {
    assert.equal(QUICK_QUALITY_PRESETS.low.renderMode, 'performance');
    assert.ok(QUICK_QUALITY_PRESETS.low.off.includes('shadows'));
    assert.ok(QUICK_QUALITY_PRESETS.low.off.includes('post'));

    assert.equal(QUICK_QUALITY_PRESETS.medium.renderMode, 'auto');
    assert.ok(QUICK_QUALITY_PRESETS.medium.off.includes('bloom'));
    assert.ok(!QUICK_QUALITY_PRESETS.medium.off.includes('shadows'));

    assert.equal(QUICK_QUALITY_PRESETS.ultra.renderMode, 'quality');
    assert.equal(QUICK_QUALITY_PRESETS.ultra.off.length, 0);

    assert.equal(inferQuickQuality('performance', []), 'low');
    assert.equal(inferQuickQuality('quality', []), 'ultra');
    assert.equal(inferQuickQuality('auto', QUICK_QUALITY_PRESETS.medium.off), 'medium');
    assert.equal(inferQuickQuality('auto', []), 'auto');

    assert.equal(clampResolutionScale(0.2), 0.5);
    assert.equal(clampResolutionScale(2.5), 1.5);
    assert.equal(clampResolutionScale(0.83), 0.85);
});
