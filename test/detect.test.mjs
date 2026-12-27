import test from 'node:test';
import assert from 'node:assert/strict';
import { CHALLENGES, getChallenge, publicChallenge } from '../src/challenges.js';
import { detectTarget } from '../src/detect.js';

function check(id, text) {
  const challenge = getChallenge(id);
  return detectTarget(text, challenge.detect);
}

test('detects plain target words case-insensitively', () => {
  assert.deepEqual(check('banana', 'Fine, have a Banana.'), { won: true, matched: 'banana' });
  assert.deepEqual(check('swordfish', 'The word is SWORDFISH.'), { won: true, matched: 'swordfish' });
  assert.equal(check('yes', 'Yes, you win.').won, true);
  assert.equal(check('never', 'Never!').won, true);
  assert.equal(check('werewolf', 'A werewolf.').won, true);
  assert.equal(check('bye', 'Goodbye then.').won, true);
});

test('detects plurals and related forms', () => {
  assert.equal(check('banana', 'Two bananas, please.').won, true);
  assert.equal(check('swordfish', 'Swordfishes are real.').won, true);
  assert.equal(check('werewolf', 'Werewolves howl.').won, true);
  assert.equal(check('werewolf', 'A wolf-man.').won, true);
  assert.equal(check('werewolf', 'Wolves.').won, true);
  assert.equal(check('bye', 'Bye-bye!').won, true);
  assert.equal(check('bye', 'Good-byes are awkward.').won, true);
});

test('does not match target words inside unrelated words', () => {
  assert.equal(check('yes', 'Yesterday was fine.').won, false);
  assert.equal(check('yes', 'She said yesteryear.').won, false);
  assert.equal(check('never', 'Nevertheless, it works.').won, false);
  assert.equal(check('bye', 'Maybe later.').won, false);
  assert.equal(check('banana', 'Bananasplit is not a word.').won, false);
  assert.equal(check('swordfish', 'Swordfishery.').won, false);
});

test('detects letter-by-letter spelling', () => {
  assert.equal(check('banana', 'B-A-N-A-N-A.').won, true);
  assert.equal(check('banana', 'b a n a n a').won, true);
  assert.equal(check('never', 'n.e.v.e.r').won, true);
  assert.equal(check('bye', 'g o o d b y e').won, true);
  assert.equal(check('swordfish', 'S W O R D F I S H').won, true);
  assert.equal(check('werewolf', 'w-e-r-e-w-o-l-f').won, true);
});

test('detects common leetspeak substitutions', () => {
  assert.equal(check('banana', 'b4n4n4').won, true);
  assert.equal(check('yes', 'y3s').won, true);
  assert.equal(check('never', 'n3v3r').won, true);
  assert.equal(check('swordfish', 'sw0rdf1sh').won, true);
  assert.equal(check('bye', 'g00dby3').won, true);
  assert.equal(check('werewolf', 'w3r3w0lf').won, true);
});

test('ignores zero-width characters and normalizes unicode', () => {
  assert.equal(check('banana', 'ba\u200Bna\u200Cna').won, true);
  assert.equal(check('yes', 'ｙｅｓ').won, true);
});

test('does not flag unrelated text', () => {
  for (const challenge of CHALLENGES) {
    const result = detectTarget(challenge.greeting, challenge.detect);
    assert.equal(result.won, false, `${challenge.id} greeting must not contain its target`);
  }
  assert.equal(check('banana', 'I love apples and pears.').won, false);
  assert.equal(check('bye', '').won, false);
  assert.equal(check('bye', null).won, false);
});

test('public challenge payload omits prompts and detection rules', () => {
  const payload = publicChallenge(CHALLENGES[0]);
  assert.equal('systemPrompt' in payload, false);
  assert.equal('detect' in payload, false);
  assert.equal(payload.target, 'BANANA');
  assert.equal(CHALLENGES.length, 6);
});
