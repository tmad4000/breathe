import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSequence, phaseAt, levelAt } from '../sequence.js';

test('one round preserves the measured ramp, pulse count and release', () => {
  const plan = makeSequence();
  const blocks = plan.phases.filter((p, i, list) => list[i - 1]?.name !== p.name);
  assert.deepEqual(blocks.map(p => p.start), [0, 2000, 10000, 19000, 29000, 39880, 52880, 55880, 67880]);
  assert.deepEqual(blocks.map(p => p.total), [1, 2, 3, 5, 8, 26, 1, 1, 1]);
  assert.equal(plan.duration, 74880);
  assert.equal(plan.phases.length, 92);
  assert.equal(plan.breaths, 45);
  assert.equal(phaseAt(plan, plan.duration), undefined);
  for (const [i, phase] of plan.phases.entries()) {
    assert.equal(phaseAt(plan, phase.start), phase);
    assert.equal(phaseAt(plan, phase.end - .01), phase);
    if (i) assert.equal(plan.phases[i - 1].end, phase.start);
    assert.equal(levelAt(plan, phase.start), phase.from);
    assert.equal(levelAt(plan, phase.end), phase.to);
  }
  assert.equal(levelAt(plan, 40130), .4);
  assert.equal(levelAt(plan, -5000), 0);
  assert.equal(levelAt(plan, 77000), 0);
});

test('omitting the hold keeps one uninterrupted final breath', () => {
  const plan = makeSequence(false);
  assert.equal(plan.duration, 62880);
  assert.equal(phaseAt(plan, 55879).cue, 'Inhale');
  assert.equal(phaseAt(plan, 55880).cue, 'Release');
  assert.equal(levelAt(plan, 55880), 1);
  assert.equal(phaseAt(plan, 62880), undefined);
});
