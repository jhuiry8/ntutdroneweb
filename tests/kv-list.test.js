import test from 'node:test';
import assert from 'node:assert/strict';
import { listKvKeys } from '../src/kv-list.js';
import { listUsers } from '../src/session.js';

// A KV namespace that pages its list() results, like Cloudflare (1000 keys per call there).
function pagedKv(entries, pageSize = 2) {
    const store = new Map(entries);
    return {
        async get(key) { return store.get(key) ?? null; },
        async list({ prefix = '', cursor } = {}) {
            const names = [...store.keys()].filter(name => name.startsWith(prefix)).sort();
            const start = cursor ? Number(cursor) : 0;
            const keys = names.slice(start, start + pageSize).map(name => ({ name }));
            const done = start + pageSize >= names.length;
            return done ? { keys, list_complete: true } : { keys, list_complete: false, cursor: String(start + pageSize) };
        }
    };
}

test('listKvKeys follows the cursor past the first page', async () => {
    const kv = pagedKv([['a:1', 'x'], ['a:2', 'x'], ['a:3', 'x'], ['a:4', 'x'], ['a:5', 'x'], ['b:1', 'x']]);
    assert.deepEqual(await listKvKeys(kv, 'a:'), ['a:1', 'a:2', 'a:3', 'a:4', 'a:5']);
});

test('listUsers returns every account, not just the first page', async () => {
    const entries = Array.from({ length: 7 }, (_, i) => [`user:u${i}`, JSON.stringify({ username: `u${i}` })]);
    const users = await listUsers({ DRONE_DB: pagedKv(entries, 3) });
    assert.equal(users.length, 7);
});
