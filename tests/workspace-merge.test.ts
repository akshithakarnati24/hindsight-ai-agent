import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkspaceData,
  collectErrors,
  failedOutcome,
  loadEach,
  okOutcome,
  summarizeErrors,
} from '../src/lib/workspaceMerge.ts';

test('loadEach keeps order, returns rows for successes, and never rejects on a failed table', async () => {
  const tasks = [{ table: 'organizations' }, { table: 'profiles' }, { table: 'feedback' }];
  const outcomes = await loadEach(tasks, async (t) => {
    if (t.table === 'profiles') throw new Error('permission denied for table profiles');
    if (t.table === 'feedback') return [{ id: 'f1' }];
    return [{ id: 'o1' }];
  });
  assert.deepEqual(outcomes.map((o) => o.table), ['organizations', 'profiles', 'feedback']);
  assert.deepEqual(outcomes.map((o) => o.rows.length), [1, 0, 1]);
  assert.equal(outcomes[1].error, 'permission denied for table profiles');
  assert.equal(outcomes[0].error, null);
});

test('one failed table no longer blanks the others', () => {
  const outcomes = [
    okOutcome('organizations', [{ id: 'org-1', name: 'Helix' }]),
    failedOutcome('profiles', new Error('boom')),
    okOutcome('incidents', [{ id: 'i1' }, { id: 'i2' }]),
  ];
  const data = buildWorkspaceData(outcomes);
  assert.equal(data.organization?.id, 'org-1');
  assert.equal(data.incidents.length, 2);
  assert.deepEqual(data.profiles, []);
  assert.deepEqual(data.feedback, []);
  const errors = collectErrors(outcomes);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].table, 'profiles');
  assert.match(summarizeErrors(errors), /profiles/);
});

test('empty results are not errors', () => {
  const outcomes = [okOutcome('feedback', []), okOutcome('incidents', null)];
  assert.deepEqual(collectErrors(outcomes), []);
  assert.equal(summarizeErrors([]), '');
  const data = buildWorkspaceData(outcomes);
  assert.equal(data.organization, null);
  assert.deepEqual(data.feedback, []);
});

test('summarizeErrors deduplicates identical messages and counts failed tables', () => {
  const summary = summarizeErrors([
    { table: 'profiles', message: 'JWT expired' },
    { table: 'feedback', message: 'JWT expired' },
  ]);
  assert.match(summary, /^2 of the data tables/);
  assert.match(summary, /profiles, feedback/);
  assert.match(summary, /JWT expired/);
});
