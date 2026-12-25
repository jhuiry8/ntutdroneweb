import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { readRecords, updateRecords, RecordStoreBusyError } from '../src/record-store.js';
import { createRecordStore } from './helpers/org-store.js';
import { withSiteStore } from './helpers/site-store.js';

function mockKv(initial = {}) {
    const store = new Map(Object.entries(initial));
    return {
        async get(key) { return store.get(key) ?? null; },
        async put(key, value) { store.set(key, typeof value === 'string' ? value : JSON.stringify(value)); },
        async delete(key) { store.delete(key); },
        async list({ prefix }) { return { keys: [...store.keys()].filter(name => name.startsWith(prefix)).map(name => ({ name })) }; },
        store
    };
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test('the first read copies the old KV list into the record store', async () => {
    const db = mockKv({ 'members:list': JSON.stringify([{ id: 'm1', name: '王小明' }, 3, null]) });
    const env = { DRONE_DB: db, RECORD_STORE: createRecordStore() };
    assert.deepEqual(await readRecords(env, 'members'), [{ id: 'm1', name: '王小明' }]);
    // From now on the record store is the source: a stray KV change no longer shows up.
    db.store.set('members:list', JSON.stringify([]));
    assert.deepEqual(await readRecords(env, 'members'), [{ id: 'm1', name: '王小明' }]);
    assert.deepEqual(await readRecords(env, 'transactions'), []);
});

test('two changes saved at the same moment both survive', async () => {
    const db = mockKv({ 'finance:transactions': JSON.stringify([{ id: 't0' }]) });
    const env = { DRONE_DB: db, RECORD_STORE: createRecordStore() };
    let runs = 0;
    // Both read the same version before either writes, which used to lose one of them.
    const add = id => updateRecords(env, 'transactions', async list => {
        runs++;
        await tick();
        return { list: [...list, { id }], value: id };
    });
    assert.deepEqual(await Promise.all([add('a'), add('b')]), ['a', 'b']);
    const ids = (await readRecords(env, 'transactions')).map(item => item.id).sort();
    assert.deepEqual(ids, ['a', 'b', 't0']);
    assert.ok(runs >= 3, 'the losing change was redone on the newer list');
    // The old KV key is kept in step for backups and rollback.
    assert.deepEqual(JSON.parse(db.store.get('finance:transactions')).map(item => item.id).sort(), ['a', 'b', 't0']);
});

test('a change that saves nothing leaves the list and its version alone', async () => {
    const env = { DRONE_DB: mockKv(), RECORD_STORE: createRecordStore() };
    assert.equal(await updateRecords(env, 'members', () => ({ value: 'not found' })), 'not found');
    assert.deepEqual(await readRecords(env, 'members'), []);
});

test('long lists are stored in pieces and shrink cleanly', async () => {
    const records = createRecordStore();
    const env = { DRONE_DB: mockKv(), RECORD_STORE: records };
    const many = Array.from({ length: 450 }, (_, index) => ({ id: `m${index}`, name: `社員${index}` }));
    await updateRecords(env, 'members', () => ({ list: many }));
    assert.deepEqual(await readRecords(env, 'members'), many);
    assert.equal([...records.values.keys()].filter(key => key.startsWith('records:members:chunk:')).length, 5);
    await updateRecords(env, 'members', list => ({ list: list.slice(0, 10) }));
    assert.deepEqual(await readRecords(env, 'members'), many.slice(0, 10));
    assert.equal([...records.values.keys()].filter(key => key.startsWith('records:members:chunk:')).length, 1);
});

test('when others keep saving first, the change gives up with a retry message', async () => {
    const env = { DRONE_DB: mockKv(), RECORD_STORE: createRecordStore() };
    await assert.rejects(updateRecords(env, 'members', async list => {
        // Someone else saves after every read, so this write is always based on an old version.
        await updateRecords(env, 'members', other => ({ list: [...other, { id: crypto.randomUUID() }] }));
        return { list: [...list, { id: 'mine' }] };
    }), RecordStoreBusyError);
});

test('a failed KV mirror does not fail the save', async () => {
    const db = mockKv();
    db.put = async () => { throw new Error('KV down'); };
    const env = { DRONE_DB: db, RECORD_STORE: createRecordStore() };
    assert.equal(await updateRecords(env, 'members', list => ({ list: [...list, { id: 'm1' }], value: 'ok' })), 'ok');
    assert.deepEqual(await readRecords(env, 'members'), [{ id: 'm1' }]);
});

test('the store rejects unknown lists and malformed writes', async () => {
    const records = createRecordStore();
    const stub = records.get(records.idFromName('club-records'));
    const post = (path, body) => stub.fetch(`https://record-store${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await post('/read', { name: 'users' })).status, 400);
    assert.equal((await post('/initialize', { name: 'members', list: [] })).status, 200);
    assert.equal((await post('/write', { name: 'members', list: 'nope', version: 0 })).status, 400);
    assert.equal((await post('/write', { name: 'members', list: [{ id: 'a' }], version: 5 })).status, 409);
    assert.equal((await post('/write', { name: 'members', list: [{ id: 'a' }], version: 0 })).status, 200);
});

test('two officers editing different members at the same moment keep both edits', async () => {
    const db = mockKv({
        'members:list': JSON.stringify([
            { id: 'm1', name: '王小明', studentId: 'B1', level: 'member', feeStatus: 'unpaid' },
            { id: 'm2', name: '李小華', studentId: 'B2', level: 'member', feeStatus: 'unpaid' }
        ])
    });
    for (const username of ['president', 'finance']) {
        db.store.set(`user:${username}`, JSON.stringify({ username, role: username, active: true, version: 'v1' }));
        db.store.set(`session:${username}`, JSON.stringify({ username, version: 'v1' }));
    }
    const env = withSiteStore({ DRONE_DB: db });
    const patch = (who, id, body) => worker.fetch(new Request(`https://example.com/api/members/${id}`, {
        method: 'PATCH', headers: { Cookie: `session=${who}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }), env);
    const [first, second] = await Promise.all([patch('president', 'm1', { note: '會長改的' }), patch('finance', 'm2', { phone: '0912000000' })]);
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    const saved = await readRecords(env, 'members');
    assert.equal(saved.find(item => item.id === 'm1').note, '會長改的');
    assert.equal(saved.find(item => item.id === 'm2').phone, '0912000000');
});

function officerEnv(initial = {}) {
    const db = mockKv(initial);
    for (const username of ['president', 'finance']) {
        db.store.set(`user:${username}`, JSON.stringify({ username, role: username, active: true, version: 'v1' }));
        db.store.set(`session:${username}`, JSON.stringify({ username, version: 'v1' }));
    }
    const env = withSiteStore({ DRONE_DB: db });
    const send = (path, method, body, who = 'president') => worker.fetch(new Request(`https://example.com${path}`, {
        method, headers: { Cookie: `session=${who}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }), env);
    return { db, env, send };
}

// Makes every RecordStore write report "someone saved first".
function alwaysConflict(env) {
    const records = env.RECORD_STORE;
    env.RECORD_STORE = {
        idFromName: records.idFromName,
        get: id => {
            const stub = records.get(id);
            return { fetch: (input, init) => (String(input).endsWith('/write') ? Promise.resolve(Response.json({ error: 'conflict' }, { status: 409 })) : stub.fetch(input, init)) };
        }
    };
}

test('a save that keeps losing to others answers 503 with a retry message', async () => {
    const { env, send } = officerEnv();
    alwaysConflict(env);
    const response = await send('/api/members', 'POST', { name: '測試社員', studentId: 'T001' });
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /稍後再試/);
});

test('a fee receipt updates the member in the record store, and is not kept when that update fails', async () => {
    const roster = [{ id: 'm1', name: '王小明', studentId: 'B1', level: 'member', feeStatus: 'unpaid' }];
    const { env, db, send } = officerEnv({ 'members:list': JSON.stringify(roster) });
    const body = { memberId: 'm1', amount: 500, receiver: '總務', date: '2026-12-01' };
    const saved = await send('/api/member-fee-receipts', 'POST', body);
    assert.equal(saved.status, 201);
    assert.notEqual((await readRecords(env, 'members'))[0].feeStatus, 'unpaid');
    assert.equal(JSON.parse(db.store.get('members:fee-receipts')).length, 1);

    const second = officerEnv({ 'members:list': JSON.stringify(roster) });
    alwaysConflict(second.env);
    const failed = await second.send('/api/member-fee-receipts', 'POST', body);
    assert.equal(failed.status, 503);
    assert.equal(second.db.store.get('members:fee-receipts') ?? null, null, 'no receipt is left behind to be duplicated by a retry');
});
