// the race touch buttons fit a 320px phone, and the Garage keeps its
// keyboard hints off touch screens
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../..'
);
const css = fs.readFileSync(
    path.join(root, 'src/Application/UI/style.css'),
    'utf8'
);

// the file's own shape: `min-width: clamp(54px, 13vw, 86px);` on one line.
// rules read one selector block at a time, so a media block that sets three
// selectors reads each of them on its own
const declaration = (block, property) =>
    block.match(new RegExp(`${property}\\s*:\\s*([^;]+);`))?.[1]?.trim();

// every `selector { ... }` rule inside a block of css
const rules = (css) =>
    [...css.matchAll(/([.#a-zA-Z][^{}]+)\{([^{}]*)\}/g)].map((m) => ({
        selector: m[1].trim(),
        body: m[2],
    }));

const ruleOf = (css, selector) =>
    rules(css).find((r) => r.selector === selector)?.body;

// every `@media (query) { ... }` block, and the rules inside it
const mediaBlocks = () =>
    [...css.matchAll(/@media\s*\(([^)]+)\)\s*\{([\s\S]*?)\n\}/g)].map(
        (m) => ({ query: m[1], body: m[2] })
    );

test('the touch buttons fit inside 320px, Gas included', () => {
    // below 374px the floors drop: the old ones (54 + 2*48 + 58 + 3*10 gaps +
    // 16 between the clusters + 28 of padding) need 330px, ten over 320
    const small = mediaBlocks().filter((m) => m.query.includes('max-width: 374px'));
    assert.ok(small.length >= 2, 'a max-width: 374px block for the row and one for the buttons');

    const row = small.find((m) => m.body.includes('.race-touch-controls'));
    assert.ok(row, 'the 320px block tightens the controls container');
    assert.equal(declaration(row.body, 'gap'), '16px');
    assert.equal(declaration(row.body, 'padding'), '0 10px');

    // the buttons: the new floors, checked verbatim so a stray space or a
    // dropped floor fails the test
    const smallRules = small[1].body;
    assert.equal(declaration(ruleOf(smallRules, '.race-touch-button'), 'min-width'), 'clamp(50px, 13vw, 86px)');
    assert.equal(declaration(ruleOf(smallRules, '.race-touch-secondary'), 'min-width'), 'clamp(46px, 11vw, 70px)');
    assert.equal(declaration(ruleOf(smallRules, '.race-touch-reset'), 'min-width'), 'clamp(54px, 12vw, 80px)');

    // the arithmetic: at 320px the vw terms are under the floors, so the
    // floors are what render. steer A, D | row gap | Reset, Brake, Gas
    const width =
        2 * 46 + // steer
        8 + // cluster gap
        16 + // row gap
        54 + 46 + 50 + // Reset, Brake, Gas
        2 * 8 + // the right cluster's gaps
        2 * 10; // the row's padding
    assert.ok(width <= 320, `the bottom row is ${width}px at 320px`);
});

test('the base touch sizes keep their old floors above 374px', () => {
    // the plain rules keep the original clamps: only the 320px block shrinks
    assert.equal(declaration(ruleOf(css, '.race-touch-button'), 'min-width'), 'clamp(54px, 13vw, 86px)');
    assert.equal(declaration(ruleOf(css, '.race-touch-button'), 'min-height'), 'clamp(48px, 12vw, 72px)');
    assert.equal(declaration(ruleOf(css, '.race-touch-secondary'), 'min-width'), 'clamp(48px, 11vw, 70px)');
});

test('the Garage keyboard hints are hidden on touch screens', () => {
    const coarse = mediaBlocks().filter((m) => m.query === 'pointer: coarse');
    const joined = coarse.map((m) => m.body).join('\n');
    for (const selector of ['.garage-nav-key', '.garage-view-key', '.garage-stage-keys']) {
        const hides = coarse.filter((m) => m.body.includes(selector));
        assert.ok(hides.length === 1, `${selector} is hidden in exactly one coarse block`);
        assert.match(
            hides[0].body,
            new RegExp(`${selector.replace('.', '\\.')}[^}]*display:\\s*none`, 's'),
            `${selector} is display: none on touch`
        );
    }
});

test('the Garage keyboard hints survive on a desktop', () => {
    // a coarse block is the only pointer-media allowed to hide them; the old
    // max-width block may still hide them in narrow desktop windows
    for (const selector of ['.garage-nav-key', '.garage-view-key', '.garage-stage-keys']) {
        const hiding = [...css.matchAll(/@media\s*\(([^)]+)\)[^{]*\{([\s\S]*?)\n\}/g)]
            .filter(
                (m) =>
                    m[1].includes('pointer') &&
                    !m[1].includes('pointer: coarse') &&
                    m[2].match(new RegExp(`${selector.replace('.', '\\.')}[^}]*display:\\s*none`, 's'))
            )
            .map((m) => `@media (${m[1]})`);
        assert.deepEqual(hiding, [], `${selector} hidden under a pointer media other than coarse`);
    }
});
