// the invite links that bring a friend into a lobby: the code keeps only
// capital letters and digits up to eight of them, the link points at the
// same page with the code on it, and the code can be read back off a link
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';
import './dom-shim.mjs';

const { sanitizeInviteCode, getInviteLobbyCode, buildInviteLink } = await import(
    '../../src/Application/Racing/Multiplayer/invite.ts'
);

const setLocation = (href, search = '') => {
    globalThis.window = { location: { href, search } };
};

const restore = () => {
    globalThis.window = globalThis;
};

test('a code keeps eight capitals and digits and nothing else', () => {
    assert.equal(sanitizeInviteCode('ab-cd9x'), 'ABCD9X');
    assert.equal(sanitizeInviteCode(' lobby seven '), 'LOBBYSEV');
    assert.equal(sanitizeInviteCode('----------'), '');
    assert.equal(sanitizeInviteCode('a!b@c#d$e%f'), 'ABCDEF');
    assert.equal(sanitizeInviteCode(''), '');
    assert.equal(sanitizeInviteCode(undefined), '', 'nothing given is an empty code');
    assert.equal(sanitizeInviteCode(0), '', 'not a string either');
    assert.equal(sanitizeInviteCode('ünïcode'), 'NCODE', 'only A-Z and 0-9 survive');
    assert.equal(sanitizeInviteCode('1234567890'), '12345678', 'cut to eight');
});

test('the link points at the page with the code and nothing left over', () => {
    setLocation('https://yassin.app/?race=1&ghost=2#watch');
    const link = buildInviteLink(' ab12cd34 ');
    assert.equal(link, 'https://yassin.app/?lobby=AB12CD34', link);
    restore();
});

test('the code can be read back off the address bar', () => {
    setLocation('https://yassin.app/?lobby=n01s3', '?lobby=n01s3');
    assert.equal(getInviteLobbyCode(), 'N01S3');
    setLocation('https://yassin.app/?lobby=', '?lobby=');
    assert.equal(getInviteLobbyCode(), '');
    setLocation('https://yassin.app/', '');
    assert.equal(getInviteLobbyCode(), '', 'no lobby on the link');
    restore();
});

test('a code that is all noise makes a link without a lobby', () => {
    setLocation('https://yassin.app/race#top');
    assert.equal(buildInviteLink('!!!***'), 'https://yassin.app/race?lobby=');
    restore();
});
