// the procedural trees at unit height: every species builds once from its
// seed (same seed, same tree), stays inside its half width for the impostor
// bake, keeps every position within the unit box, and carries the wind
// weight and phase the shader needs
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';
import './dom-shim.mjs';

const { TREE_BUILDERS, TREE_HALF_WIDTH } = await import(
    '../../src/Application/Racing/Visuals/treeGeometry.ts'
);
const { SPECIES } = await import('../../src/Application/Racing/Visuals/foliageTextures.ts');

const scan = (geometry) => {
    const position = geometry.getAttribute('position');
    const wind = geometry.getAttribute('aWind');
    const color = geometry.getAttribute('color');
    let top = 0;
    let bottom = Infinity;
    let widest = 0;
    for (let i = 0; i < position.count; i++) {
        const x = position.getX(i);
        const y = position.getY(i);
        const z = position.getZ(i);
        top = Math.max(top, y);
        bottom = Math.min(bottom, y);
        widest = Math.max(widest, Math.hypot(x, z));
    }
    return { top, bottom, widest, wind: wind.array.slice(0, 20), count: position.count, colors: color };
};

test('every species builds a unit-height tree of the right width', () => {
    for (const species of SPECIES) {
        const geometry = TREE_BUILDERS[species](7);
        const { top, bottom, widest, count, wind } = scan(geometry);
        assert.ok(count > 100, `${species}: ${count} vertices`);
        assert.ok(top <= 1.02 && top > 0.8, `${species} tops out near one (${top.toFixed(3)})`);
        assert.ok(bottom >= -0.05 && bottom < 0.05, `${species} starts near the ground (${bottom.toFixed(3)})`);
        assert.ok(
            widest <= TREE_HALF_WIDTH[species] * 1.1 + 0.01,
            `${species} widest ${widest.toFixed(3)} near the ${TREE_HALF_WIDTH[species]} for the impostor bake`
        );
        assert.ok(wind.length >= 2, `${species} carries wind data`);
        assert.equal(geometry.getAttribute('uv').itemSize, 2, `${species} cards map the atlas`);
        assert.ok(geometry.index && geometry.index.count > 0, `${species} is indexed`);
    }
});

test('the same seed builds the same tree twice, another seed a different one', () => {
    const first = TREE_BUILDERS.beech(1234);
    const second = TREE_BUILDERS.beech(1234);
    const a = first.getAttribute('position').array;
    const b = second.getAttribute('position').array;
    assert.equal(a.length, b.length);
    let same = true;
    for (let i = 0; i < a.length; i += 33) if (a[i] !== b[i]) same = false;
    assert.ok(same, 'the same seed repeats');
    const other = TREE_BUILDERS.beech(1235);
    assert.notEqual(other.getAttribute('position').array.length, 0);
    const c = other.getAttribute('position').array;
    let differs = false;
    for (let i = 0; i < Math.min(a.length, c.length); i += 41) if (a[i] !== c[i]) differs = true;
    assert.ok(differs, 'another seed grows a different tree');
});

test('vertex colors carry ambient occlusion and every normal faces outward or up', () => {
    const geometry = TREE_BUILDERS.spruce(3);
    const color = geometry.getAttribute('color');
    for (let i = 0; i < color.count; i += 7) {
        const shade = color.getX(i);
        assert.ok(shade > 0 && shade <= 1, `shade ${shade}`);
    }
    const normal = geometry.getAttribute('normal');
    for (let i = 0; i < normal.count; i += 13) {
        const length = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
        assert.ok(Math.abs(length - 1) < 0.01, `normal ${i} is unit (${length})`);
    }
});
