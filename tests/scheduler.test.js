// The scheduler: one call at a time, status and pending first, a generation per queue, reports
// published one by one and cached per project with the time of their last success.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createScheduler } from '../src/js/scheduler.js';
import { STATUS, PENDING, REPORT, clone } from './helpers.js';

const tick = () => new Promise((r) => setImmediate(r));
async function settle(n = 30) {
  for (let k = 0; k < n; k++) await tick();
}

/** A backend whose answers the test releases by hand; it records every call and any overlap. */
function backend() {
  /** @type {{ sub: string, path: string, resolve: (v: any) => void }[]} */
  const waiting = [];
  const calls = [];
  let inFlight = 0,
    overlap = false;
  const read = (/** @type {string} */ sub, /** @type {string} */ path) =>
    new Promise((resolve) => {
      calls.push(sub + ' ' + path);
      if (++inFlight > 1) overlap = true;
      waiting.push({
        sub,
        path,
        resolve: (v) => {
          inFlight--;
          resolve(v);
        },
      });
    });
  const answer = async (/** @type {(sub: string, path: string) => any} */ f) => {
    await settle();
    const w = waiting.shift();
    assert.ok(w, 'a call was due');
    w.resolve(f(w.sub, w.path));
    await settle();
    return w.sub + ' ' + w.path;
  };
  return { read, calls, answer, waiting, overlap: () => overlap };
}

const twoProjects = () => {
  const s = clone(STATUS);
  s.projects = [
    { ...clone(STATUS.projects[0]), name: 'a', path: '/a' },
    { ...clone(STATUS.projects[0]), name: 'b', path: '/b' },
  ];
  return s;
};
const ok = (/** @type {any} */ doc) => ({ kind: 'ok', ms: 1, doc });
const docs = (/** @type {any} */ status) => (/** @type {string} */ sub) => ok(sub === 'status' ? status : sub === 'pending' ? PENDING : REPORT);

test('status then pending, then each report published as it arrives, never two calls at once', async () => {
  const b = backend();
  let t = 1000;
  const seen = [];
  const s = createScheduler({ read: b.read, now: () => t, onChange: (st) => seen.push(st.reports.size) });
  s.setQueue('/q.toml');
  s.wantReports(true);
  const f = docs(twoProjects());
  assert.equal(await b.answer(f), 'status /q.toml');
  assert.equal(s.reportView('all').list, null, 'no report yet: screens show "reading"');
  assert.equal(await b.answer(f), 'pending /q.toml');
  assert.equal(await b.answer(f), 'report /a');
  assert.deepEqual(
    s.reportView('all').list?.map((r) => r.project),
    ['a'],
    'a is shown before b arrives',
  );
  assert.equal(await b.answer(f), 'report /b');
  assert.deepEqual(
    s.reportView('all').list?.map((r) => r.project),
    ['a', 'b'],
  );
  assert.equal(s.state.reports.get('/a')?.at, 1000);
  assert.ok(!b.overlap());
  assert.ok(!s.state.busy);
});

test('a due queue read cuts in between reports', async () => {
  const b = backend();
  const s = createScheduler({ read: b.read, now: () => 0 });
  s.setQueue('/q.toml');
  s.wantReports(true);
  const f = docs(twoProjects());
  await b.answer(f);
  await b.answer(f);
  assert.equal(b.waiting[0]?.sub, 'report');
  s.refresh();
  await b.answer(f); // report /a
  assert.equal(await b.answer(f), 'status /q.toml');
  assert.equal(await b.answer(f), 'pending /q.toml');
  assert.equal(await b.answer(f), 'report /b');
});

test('a new queue drops what the old one was reading and reads the new one at once', async () => {
  const b = backend();
  const s = createScheduler({ read: b.read, now: () => 0 });
  s.setQueue('/old.toml');
  await settle();
  s.setQueue('/new.toml');
  await b.answer(docs(STATUS)); // the old status comes back late
  assert.equal(s.state.status, null, 'the old answer is dropped');
  assert.equal(await b.answer(docs(STATUS)), 'status /new.toml');
  assert.equal(s.state.status, STATUS);
});

test('a refused status is kept as the error; the last good document stays', async () => {
  const b = backend();
  let t = 1;
  const s = createScheduler({ read: b.read, now: () => t });
  s.setQueue('/q.toml');
  await b.answer(docs(STATUS));
  await b.answer(docs(STATUS));
  t = 2;
  s.refresh();
  await b.answer(() => ({ kind: 'refused', refusal: { what: 'x' }, text: '' }));
  assert.equal(s.state.err.status?.kind, 'refused');
  assert.equal(s.state.status, STATUS);
  assert.equal(s.state.at.status, 1);
});

test('a document outside the contract becomes bad_json', async () => {
  const b = backend();
  const s = createScheduler({ read: b.read, now: () => 0 });
  s.setQueue('/q.toml');
  await b.answer(() => ok({ schema: 'orq-status', version: 1, entries: 'x', limits: {} }));
  assert.equal(s.state.err.status?.kind, 'bad_json');
  assert.match(String(s.state.err.status?.detail), /entries is not an array/);
  assert.equal(s.state.status, null);
});

test('busy: the loop stops and the queue stays due for the next refresh', async () => {
  const b = backend();
  const s = createScheduler({ read: b.read, now: () => 0 });
  s.setQueue('/q.toml');
  await b.answer(() => ({ kind: 'busy' }));
  assert.equal(b.waiting.length, 0);
  assert.ok(!s.state.busy);
  assert.equal(s.state.err.status, null, 'busy is not shown as an error');
  s.refresh();
  assert.equal(await b.answer(docs(STATUS)), 'status /q.toml');
});

test('reports are read again only after reportMs, or all at once when forced', async () => {
  const b = backend();
  let t = 0;
  const s = createScheduler({ read: b.read, now: () => t, reportMs: 100 });
  s.setQueue('/q.toml');
  s.wantReports(true);
  const f = docs(twoProjects());
  for (let k = 0; k < 4; k++) await b.answer(f);
  t = 50;
  s.refresh();
  await b.answer(f);
  await b.answer(f);
  await settle();
  assert.equal(b.waiting.length, 0, 'reports are fresh: not read again');
  s.wantReports(true, true);
  assert.equal(await b.answer(f), 'report /a');
  assert.equal(await b.answer(f), 'report /b');
  await settle();
  assert.equal(b.waiting.length, 0, 'the forced reload ends');
  t = 200;
  s.refresh();
  await b.answer(f);
  await b.answer(f);
  assert.equal(await b.answer(f), 'report /a');
});

test('a project gone from the status takes its report with it; a failed report keeps the last good one', async () => {
  const b = backend();
  let t = 0;
  const s = createScheduler({ read: b.read, now: () => t, reportMs: 10 });
  s.setQueue('/q.toml');
  s.wantReports(true);
  const two = twoProjects();
  for (let k = 0; k < 4; k++) await b.answer(docs(two));
  t = 20;
  const one = clone(two);
  one.projects = [one.projects[0]];
  s.refresh();
  await b.answer(docs(one));
  await b.answer(docs(one));
  assert.deepEqual([...s.state.reports.keys()], ['/a']);
  await b.answer(() => ({ kind: 'failed', exit: 3, stderr: 'boom' }));
  assert.equal(s.reportView('all').list?.length, 1, 'the last good report of a stays');
  assert.equal(s.reportErrors()[0].err.kind, 'failed');
});

test('a read that throws is a spawn_failed outcome, not a crash', async () => {
  const s = createScheduler({ read: () => Promise.reject(new Error('ipc down')), now: () => 0 });
  await s.setQueue('/q.toml');
  assert.equal(s.state.err.status?.kind, 'spawn_failed');
  assert.match(String(s.state.err.status?.detail), /ipc down/);
});

test('readiness is per project and per scope: partial says so, a scope still reading is null', async () => {
  const b = backend();
  const s = createScheduler({ read: b.read, now: () => 0 });
  s.setQueue('/q.toml');
  s.wantReports(true);
  const f = docs(twoProjects());
  await b.answer(f);
  await b.answer(f);
  await settle();
  assert.deepEqual(s.reportView('all').state, { a: 'reading', b: 'queued' });
  await b.answer(f); // a arrives
  const all = s.reportView('all');
  assert.deepEqual(
    all.list?.map((r) => r.project),
    ['a'],
  );
  assert.deepEqual(all.waiting, ['b'], 'the view of all says b is still to come');
  assert.equal(s.reportView('b').list, null, 'b alone is still reading: never an empty screen');
  assert.deepEqual(
    s.reportView('a').list?.map((r) => r.project),
    ['a'],
  );
  await b.answer(() => ({ kind: 'failed', exit: 1, stderr: 'x' }));
  assert.deepEqual(s.reportView('b').list, [], 'a failed project is done reading: its error shows, not "reading"');
  assert.deepEqual(s.reportView('all').state, { a: 'ok', b: 'failed' });
});

test('a queue with no project to report on is ready and empty, not "reading" forever', async () => {
  const b = backend();
  const s = createScheduler({ read: b.read, now: () => 0 });
  s.setQueue('/q.toml');
  s.wantReports(true);
  const none = clone(STATUS);
  none.projects = [];
  await b.answer(docs(none));
  await b.answer(docs(none));
  await settle();
  assert.deepEqual(s.reportView('all'), { list: [], waiting: [], state: {}, noRuns: [] });
  assert.equal(b.waiting.length, 0);
});

test('with no queue, refresh and reports read nothing', async () => {
  const b = backend();
  const s = createScheduler({ read: b.read, now: () => 0 });
  await s.refresh();
  await s.wantReports(true, true);
  await settle();
  assert.equal(b.waiting.length, 0);
  assert.equal(s.state.busy, false);
});

test('a refresh while a loop runs waits for that loop, which reads the queue again', async () => {
  const b = backend();
  const s = createScheduler({ read: b.read, now: () => 0 });
  const first = s.setQueue('/q.toml');
  let done = false;
  const second = s.refresh().then(() => (done = true));
  await b.answer(docs(clone(STATUS)));
  await b.answer(docs(clone(STATUS)));
  await settle();
  assert.equal(done, false, 'the refresh asked for one more read of the queue');
  await b.answer(docs(clone(STATUS)));
  await b.answer(docs(clone(STATUS)));
  await Promise.all([first, second]);
  assert.equal(done, true);
});

test('a document the contract refuses is reported to onBadDoc', async () => {
  const b = backend();
  const seen = /** @type {string[]} */ ([]);
  const s = createScheduler({ read: b.read, now: () => 0, onBadDoc: (sub, path, p) => seen.push(sub + ' ' + path + ' ' + p) });
  s.setQueue('/q.toml');
  const bad = clone(STATUS);
  bad.limits = 'x';
  await b.answer(() => ({ kind: 'ok', doc: bad }));
  await settle();
  assert.equal(seen.length, 1);
  assert.match(seen[0], /^status \/q\.toml limits is not an object/);
});

test('a project with no runs yet (journal_missing) reads as an empty report, not a failure', async () => {
  const b = backend();
  const s = createScheduler({ read: b.read, now: () => 0 });
  s.setQueue('/q.toml');
  s.wantReports(true);
  const f = docs(twoProjects());
  await b.answer(f);
  await b.answer(f);
  await b.answer(f); // a: a report
  await b.answer(() => ({ kind: 'refused', text: '', refusal: { code: 'journal_missing', what: 'no journal', by: 'orq', args: { journal: '/j' } } }));
  await settle();
  const v = s.reportView('all');
  assert.deepEqual(v.state, { a: 'ok', b: 'ok' });
  assert.deepEqual(v.noRuns, ['b']);
  assert.deepEqual(s.reportErrors('all'), []);
  assert.deepEqual(v.list?.find((r) => r.project === 'b')?.doc.items, []);
});

test("today's orq (before 082) refusing a missing journal also reads as no runs; a later failure keeps it", async () => {
  const b = backend();
  let t = 0;
  const s = createScheduler({ read: b.read, now: () => t, reportMs: 10 });
  s.setQueue('/q.toml');
  s.wantReports(true);
  const one = clone(STATUS);
  one.projects = [{ ...clone(STATUS.projects[0]), name: 'a', path: '/a' }];
  const f = docs(one);
  await b.answer(f);
  await b.answer(f);
  const before082 = {
    kind: 'refused',
    text: '',
    refusal: { code: 'refused', by: 'orq', what: 'no attempt journal at /a/.git/orq/journal.jsonl', why: 'w', next: 'n', args: {} },
  };
  await b.answer(() => before082);
  await settle();
  assert.deepEqual(s.reportView('all').noRuns, ['a']);
  t = 100;
  const done = s.wantReports(true, true);
  await b.answer(() => ({ kind: 'timeout', after_ms: 1 }));
  await done;
  assert.deepEqual(s.reportView('all').noRuns, ['a'], 'a failed read keeps the empty report and its note');
});

test('the same refusal printed by shipmaster (orq item 123) also reads as no runs', async () => {
  const b = backend();
  let t = 0;
  const s = createScheduler({ read: b.read, now: () => t, reportMs: 10 });
  s.setQueue('/q.toml');
  s.wantReports(true);
  const one = clone(STATUS);
  one.projects = [{ ...clone(STATUS.projects[0]), name: 'a', path: '/a' }];
  const f = docs(one);
  await b.answer(f);
  await b.answer(f);
  const before082 = {
    kind: 'refused',
    text: '',
    refusal: { code: 'refused', by: 'shipmaster', what: 'no attempt journal at /a/.git/orq/journal.jsonl', why: 'w', next: 'n', args: {} },
  };
  await b.answer(() => before082);
  await settle();
  assert.deepEqual(s.reportView('all').noRuns, ['a']);
  t = 100;
  const done = s.wantReports(true, true);
  await b.answer(() => ({ kind: 'timeout', after_ms: 1 }));
  await done;
  assert.deepEqual(s.reportView('all').noRuns, ['a'], 'a failed read keeps the empty report and its note');
});

test('a refresh asked after the last check of the loop (from its final onChange) is not lost', async () => {
  const b = backend();
  let asked = false;
  /** @type {Promise<void> | null} */
  let late = null;
  const s = createScheduler({
    read: b.read,
    now: () => 0,
    // The loop's last onChange comes when it is done (busy false) but its promise has not
    // settled: the moment a refresh used to be swallowed.
    onChange: (st) => {
      if (!st.busy && st.status && !asked) {
        asked = true;
        late = s.refresh();
      }
    },
  });
  const first = s.setQueue('/q.toml');
  const f = docs(clone(STATUS));
  await b.answer(f);
  await b.answer(f);
  await settle();
  assert.ok(asked);
  await b.answer(f);
  await b.answer(f);
  await Promise.all([first, late]);
  assert.equal(b.calls.filter((c) => c.startsWith('status')).length, 2, 'the late refresh read the queue again');
});
