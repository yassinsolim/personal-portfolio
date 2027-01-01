// the tyre that turns wheel rpm into road speed: the diameter reads off the
// size on the wall of the tyre, the rolling radius prefers the revolutions
// per mile the maker published, and a size that can't be read is not a tyre
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { tyreDiameter, rollingRadius } = await import('../../src/Application/Racing/Vehicle/tyres.ts');

test('the diameter reads off the wall of the tyre, in any case', () => {
    // 265/40 ZR18: 18 inches of rim plus twice the 40% of 265 mm sidewall
    assert.ok(Math.abs(tyreDiameter('265/40 ZR18') - 0.6692) < 1e-9);
    assert.equal(tyreDiameter('265/40 ZR18'), tyreDiameter('265/40ZR18'), 'the space is optional');
    assert.equal(tyreDiameter('265/40 zr18'), tyreDiameter('265/40 ZR18'), 'the case is not');
    // a wide sidewall: 305/30 on a 19
    assert.ok(Math.abs(tyreDiameter('305/30R19') - 0.6656) < 1e-9);
    assert.ok(Math.abs(tyreDiameter('245/35 R20') - 0.6795) < 1e-9, 'the R with a space too');
});

test('the rolling radius prefers the published revolutions per mile', () => {
    const published = rollingRadius('265/40 ZR18', 820);
    // 1609.344 m over 820 turns over 2π: the radius that measures the rpm
    assert.ok(Math.abs(published - 1609.344 / 820 / (2 * Math.PI)) < 1e-12);
    assert.ok(published < rollingRadius('265/40 ZR18'), 'under load it is the smaller of the two');
    const nominal = rollingRadius('265/40 ZR18');
    assert.ok(Math.abs(nominal - 0.97 * 0.6692 / 2) < 1e-9, 'otherwise 97% of the nominal circumference');
    // the published revolutions per mile decide the size: more revs per
    // mile is a smaller tyre
    assert.ok(rollingRadius('265/40 ZR18', 800) > rollingRadius('265/40 ZR18', 900));
});

test('a size that cannot be read is not a tyre at all', () => {
    assert.ok(Number.isNaN(tyreDiameter('TFFFFFF')));
    assert.ok(Number.isNaN(tyreDiameter('')));
    assert.ok(Number.isNaN(tyreDiameter('265-40-18')));
    assert.ok(Number.isNaN(tyreDiameter('265/40 ZR1')));
    // and then the nominal radius is NaN too, the caller's guard
    assert.ok(Number.isNaN(rollingRadius('not a tyre')));
    // the published number overrides even the broken size
    assert.ok(Math.abs(rollingRadius('not a tyre', 800) - 1609.344 / 800 / (2 * Math.PI)) < 1e-12);
    // zero or a negative measurement is no measurement: the size does the
    // talking (a negative one reads as unset too)
    assert.ok(Math.abs(rollingRadius('265/40 ZR18', 0) - 0.97 * 0.6692 / 2) < 1e-9);
    assert.ok(Math.abs(rollingRadius('265/40 ZR18', -5) - 0.97 * 0.6692 / 2) < 1e-9);
});
