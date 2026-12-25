// The member roster (社員名冊) and the finance ledger (收支帳目), kept in the RecordStore Durable Object.
//
// Both used to be one JSON list each in KV (members:list, finance:transactions), changed by
// reading the whole list, editing it and writing it back. KV is eventually consistent and has
// no compare-and-set, so two officers saving at the same moment could silently overwrite each
// other's change. Here every write names the version it was based on; the Durable Object accepts
// it only if nobody wrote in between, otherwise updateRecords() reads again and redoes the change.
//
// Migration: the first time a list is read, the Durable Object is filled from the old KV value.
// From then on the Durable Object is the only source of truth. After each successful write the
// list is also copied back to its old KV key, best effort only: two writes can land out of order and
// KV accepts about one write per second per key, so the copy can lag. It is there so that a rollback
// to the previous code starts from recent data; the daily backup exports the Durable Object itself.
// Without a RECORD_STORE binding (some unit tests) the old KV behaviour is used unchanged.
import { isExportRequest, exportStorage } from './do-export.js';
import { FINANCE_TRANSACTIONS_KEY, MEMBERS_KEY } from './kv-keys.js';
import { parseStoredList } from './validation.js';

// List name -> the KV key it lived under before.
export const RECORD_LISTS = Object.freeze({ members: MEMBERS_KEY, transactions: FINANCE_TRANSACTIONS_KEY });
export const RECORD_STORE_NAME = 'club-records';
const MAX_ITEMS = 20000;
const CHUNK_SIZE = 100;   // items per stored value, so no value nears the 2 MB limit even with long audit trails
const MAX_ATTEMPTS = 6;

export class RecordStoreBusyError extends Error {
    constructor() {
        super('資料正被其他人同時修改，請稍後再試一次');
        this.status = 503;
    }
}

function storeStub(env) {
    const namespace = env.RECORD_STORE;
    return namespace ? namespace.get(namespace.idFromName(RECORD_STORE_NAME)) : null;
}

async function call(stub, path, payload) {
    const response = await stub.fetch(`https://record-store${path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
    });
    let body = null;
    try { body = await response.json(); } catch { /* handled below */ }
    return { status: response.status, body };
}

// { list, version } from the Durable Object, filling it from KV the first time.
async function readVersioned(env, stub, name) {
    let result = await call(stub, '/read', { name });
    if (result.status === 200 && result.body?.initialized === false) {
        const legacy = parseStoredList(await env.DRONE_DB.get(RECORD_LISTS[name]));
        if (legacy.length > MAX_ITEMS) console.error(`Record list ${name} has ${legacy.length} entries in KV, over the ${MAX_ITEMS} limit; it cannot be migrated`);
        result = await call(stub, '/initialize', { name, list: legacy });
    }
    if (result.status !== 200 || !Array.isArray(result.body?.list)) {
        throw new Error(`Record store read failed (${result.status}): ${result.body?.error || 'no body'}`);
    }
    return result.body;
}

function checkName(name) {
    if (!Object.hasOwn(RECORD_LISTS, name)) throw new Error(`Unknown record list ${name}`);
}

// The current list (a fresh copy the caller may change freely).
export async function readRecords(env, name) {
    checkName(name);
    const stub = storeStub(env);
    if (!stub) return parseStoredList(await env.DRONE_DB.get(RECORD_LISTS[name]));
    return (await readVersioned(env, stub, name)).list;
}

// Read-modify-write without lost updates.
// change(list) gets a fresh copy of the list and returns { list, value }:
//   * list: the new list to save; leave it out to save nothing (e.g. a 404 or validation reply).
//   * value: what updateRecords() returns (often a Response).
// change() may run more than once when someone else saved in between, so it must not have side
// effects outside the list (do other writes after updateRecords() returns).
export async function updateRecords(env, name, change) {
    checkName(name);
    const key = RECORD_LISTS[name];
    const stub = storeStub(env);
    if (!stub) {
        const outcome = (await change(parseStoredList(await env.DRONE_DB.get(key)))) || {};
        if (Array.isArray(outcome.list)) await env.DRONE_DB.put(key, JSON.stringify(outcome.list));
        return outcome.value;
    }
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const { list, version } = await readVersioned(env, stub, name);
        const outcome = (await change(list)) || {};
        if (!Array.isArray(outcome.list)) return outcome.value;
        const written = await call(stub, '/write', { name, list: outcome.list, version });
        if (written.status === 200) {
            try { await env.DRONE_DB.put(key, JSON.stringify(outcome.list)); }
            catch (error) { console.error('Record KV mirror failed', name, error?.message || String(error)); }
            return outcome.value;
        }
        if (written.status !== 409) throw new Error(`Record store write failed (${written.status}): ${written.body?.error || 'no body'}`);
    }
    throw new RecordStoreBusyError();
}

// ---- Durable Object --------------------------------------------------------------------------

const metaKey = name => `records:${name}:meta`;
const chunkKey = (name, index) => `records:${name}:chunk:${String(index).padStart(5, '0')}`;

async function loadList(storage, name, meta) {
    const list = [];
    for (let index = 0; index < meta.chunks; index++) list.push(...((await storage.get(chunkKey(name, index))) || []));
    return list;
}

async function saveList(storage, name, list, version, previous) {
    const chunks = Math.ceil(list.length / CHUNK_SIZE);
    for (let index = 0; index < chunks; index++) await storage.put(chunkKey(name, index), list.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE));
    const stale = [];
    for (let index = chunks; index < (previous?.chunks || 0); index++) stale.push(chunkKey(name, index));
    for (let index = 0; index < stale.length; index += 100) await storage.delete(stale.slice(index, index + 100)); // delete() takes at most 128 keys
    await storage.put(metaKey(name), { version, chunks, count: list.length, updatedAt: new Date().toISOString() });
}

function validList(list) {
    return Array.isArray(list) && list.length <= MAX_ITEMS && list.every(item => item && typeof item === 'object' && !Array.isArray(item));
}

export class RecordStore {
    constructor(ctx) {
        this.storage = ctx.storage;
    }

    async fetch(request) {
        try {
            if (isExportRequest(request)) return await exportStorage(this.storage);
            if (request.method !== 'POST') return Response.json({ error: '方法不允許' }, { status: 405 });
            const path = new URL(request.url).pathname;
            const payload = await request.json();
            const name = String(payload?.name || '');
            if (!Object.hasOwn(RECORD_LISTS, name)) return Response.json({ error: '未知的資料清單' }, { status: 400 });
            // The old KV value is taken as it is, minus anything that is not a record.
            if (path === '/initialize' && Array.isArray(payload.list)) payload.list = payload.list.filter(item => item && typeof item === 'object' && !Array.isArray(item));
            if ((path === '/initialize' || path === '/write') && !validList(payload.list)) return Response.json({ error: '資料清單格式錯誤' }, { status: 400 });
            const result = await this.storage.transaction(async storage => {
                const meta = await storage.get(metaKey(name));
                if (path === '/read') {
                    if (!meta) return { status: 200, body: { initialized: false } };
                    return { status: 200, body: { list: await loadList(storage, name, meta), version: meta.version } };
                }
                if (path === '/initialize') {
                    // Only the first call fills the list; a second, concurrent one just reads it.
                    if (!meta) {
                        await saveList(storage, name, payload.list, 0, null);
                        return { status: 200, body: { list: payload.list, version: 0 } };
                    }
                    return { status: 200, body: { list: await loadList(storage, name, meta), version: meta.version } };
                }
                if (path === '/write') {
                    if (!meta || meta.version !== payload.version) return { status: 409, body: { error: '資料已被其他人修改', version: meta?.version ?? null } };
                    await saveList(storage, name, payload.list, meta.version + 1, meta);
                    return { status: 200, body: { version: meta.version + 1 } };
                }
                return { status: 404, body: { error: '找不到此操作' } };
            });
            return Response.json(result.body, { status: result.status });
        } catch (error) {
            console.error('RecordStore request failed', error?.message || String(error));
            return Response.json({ error: '資料儲存發生錯誤' }, { status: 500 });
        }
    }
}
