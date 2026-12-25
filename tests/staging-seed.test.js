// The staging seed data must be obviously fake and must never look like a real person's details.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeMembers, fakePosts, fakePages, fakeEquipment, fakeTransactions, FAKE_BUDGETS, TEST_ACCOUNTS, seedStaging } from '../scripts/staging/seed-data.mjs';

test('fake members use test-only 學號, phone numbers and e-mail addresses', () => {
    const members = fakeMembers();
    assert.equal(members.length, 30);
    assert.equal(new Set(members.map(m => m.studentId)).size, members.length, '學號 are unique');
    for (const member of members) {
        assert.match(member.studentId, /^TEST\d+$/);
        assert.match(member.email, /@example\.com$/);
        assert.match(member.phone, /^0900-000-\d{3}$/);
    }
});

test('fake content is marked as test data', () => {
    for (const post of fakePosts()) assert.match(post.title, /測試|Test/);
    for (const page of fakePages()) assert.match(page.title, /^【測試】/);
    for (const asset of fakeEquipment()) assert.match(asset.assetName, /^【測試】/);
    for (const entry of fakeTransactions(new Date('2026-12-25T00:00:00Z'))) assert.match(entry.item, /^【測試】/);
    const budgets = new Set(FAKE_BUDGETS.map(b => b.id));
    for (const entry of fakeTransactions(new Date())) {
        if (entry.budgetId) {
            assert.ok(budgets.has(entry.budgetId), entry.item);
            assert.equal(entry.kind, 'expense', 'only expenses can be put in a budget');
        }
    }
});

test('seedStaging reports failed items instead of stopping', async () => {
    const calls = [];
    const request = async (path, init = {}) => {
        calls.push([init.method || 'GET', path]);
        if (path === '/api/members') return { status: 201, body: { id: `m${calls.length}` } };
        if (path === '/api/classes') return { status: 201, body: { id: 'c1' } };
        if (path === '/api/notes') return { status: 500, body: { error: 'boom' } };
        return { status: 200, body: { id: 'x' } };
    };
    const result = await seedStaging({ request, password: 'local-check-password', today: new Date('2026-12-25T00:00:00Z') });
    assert.equal(result.members, 30);
    assert.deepEqual(result.errors, ['note: HTTP 500 {"error":"boom"}']);
    for (const account of TEST_ACCOUNTS) assert.ok(calls.some(([m, p]) => m === 'POST' && p === '/api/users'), account.username);
    assert.ok(calls.some(([, p]) => p === '/api/files'), 'uploads files');
});

test('the seed script refuses to write to the production KV namespace or keep a remote session', () => {
    const script = readFileSync(new URL('../scripts/staging/seed.mjs', import.meta.url), 'utf8');
    assert.match(script, /Refusing to seed: that is the production KV namespace/);
    assert.match(script, /--keep-session only works with --local/);
});
