#!/usr/bin/env node
// Fills the staging site (測試機) with fake data. See README「測試機」.
//
//   STAGING_PASSWORD=... node scripts/staging/seed.mjs --url https://develop-ntut-drone-web.example.workers.dev --namespace-id <staging KV id>
//   STAGING_PASSWORD=... node scripts/staging/seed.mjs --url http://localhost:8787 --local      (against `npx wrangler dev`)
//
// The script signs in by writing a president account ("admin", password STAGING_PASSWORD) and a
// short-lived session straight into the staging KV namespace with `wrangler kv bulk put`, because the
// login page needs a CAPTCHA. It then creates everything else through the site's own API, signs out,
// and writes the key `staging:seeded`. Run it on an empty site: the workflow resets staging first.
// It refuses to write to the production KV namespace (CLOUDFLARE_KV_ID, when set).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { passwordHash } from '../../src/auth.js';
import { seedStaging, TEST_ACCOUNTS } from './seed-data.mjs';

function args(argv) {
    const out = {};
    for (let i = 0; i < argv.length; i++) {
        const key = argv[i].replace(/^--/, '');
        if (key === 'local') out.local = true;
        // --keep-session <file>: leave the president session signed in and write its token there (local runs only, for screenshots).
        else out[key] = argv[++i];
    }
    return out;
}

const options = args(process.argv.slice(2));
const password = process.env.STAGING_PASSWORD || '';
const base = String(options.url || '').replace(/\/+$/, '');
if (!base) throw new Error('--url is required');
if (password.length < 8) throw new Error('Set STAGING_PASSWORD (at least 8 characters).');
if (options['keep-session'] && !options.local) throw new Error('--keep-session only works with --local.');
if (!options.local && !options['namespace-id']) throw new Error('Give --namespace-id <staging KV id>, or --local for wrangler dev.');
if (options['namespace-id'] && process.env.CLOUDFLARE_KV_ID && options['namespace-id'].trim() === process.env.CLOUDFLARE_KV_ID.trim()) {
    throw new Error('Refusing to seed: that is the production KV namespace.');
}

function kvPut(entries) {
    const dir = mkdtempSync(join(tmpdir(), 'staging-seed-'));
    const file = join(dir, 'keys.json');
    try {
        writeFileSync(file, JSON.stringify(entries));
        const target = options.local ? ['--binding', 'DRONE_DB', '--local'] : ['--namespace-id', options['namespace-id'], '--remote'];
        execFileSync('npx', ['wrangler', 'kv', 'bulk', 'put', file, ...target], { stdio: ['ignore', 'ignore', 'inherit'] });
    } finally { rmSync(dir, { recursive: true, force: true }); }
}

const token = crypto.randomUUID();
const admin = { username: 'admin', role: 'president', active: true, passwordHash: await passwordHash(password), version: crypto.randomUUID(), createdAt: new Date().toISOString() };
kvPut([
    { key: 'user:admin', value: JSON.stringify(admin) },
    { key: `session:${token}`, value: JSON.stringify({ username: 'admin', version: admin.version }), expiration_ttl: 3600 }
]);

async function call(path, { method = 'GET', json, form } = {}) {
    const headers = { Origin: base, Cookie: `session=${token}` };
    let body;
    if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
    else if (form) body = form;
    for (let attempt = 0; ; attempt++) {
        const response = await fetch(base + path, { method, headers, body, redirect: 'manual' });
        // A new Preview can answer 5xx for a few seconds while it starts.
        if (response.status >= 500 && attempt < 3) { await new Promise(resolve => setTimeout(resolve, 2000 * (attempt + 1))); continue; }
        const text = await response.text();
        let parsed = text;
        try { parsed = JSON.parse(text); } catch { /* not JSON */ }
        return { status: response.status, body: parsed };
    }
}

const me = await call('/api/me');
if (me.status !== 200) throw new Error(`Could not sign in to ${base} with the seeded session (HTTP ${me.status}). Is --namespace-id the KV namespace that this site uses?`);

const result = await seedStaging({
    password,
    request: (path, init) => call(path, init),
    log: line => console.log(line)
});
if (options['keep-session']) writeFileSync(options['keep-session'], token);
else await call('/api/logout', { method: 'POST' });
kvPut([{ key: 'staging:seeded', value: new Date().toISOString() }]);

console.log(`\nSeeded ${base}: ${result.members} members. Sign in as admin (社長), ${TEST_ACCOUNTS.map(a => `${a.username} (${a.label})`).join(', ')} with STAGING_PASSWORD.`);
if (result.errors.length) {
    console.error(`\n${result.errors.length} item(s) failed:\n${result.errors.join('\n')}`);
    process.exit(1);
}
