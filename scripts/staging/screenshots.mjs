#!/usr/bin/env node
// Screenshots of a seeded site, for pull requests (see .github/workflows/staging.yml).
//   node scripts/staging/screenshots.mjs --url http://127.0.0.1:8787 --session-file .staging-session --out staging-screenshots
// Needs the playwright package and its Chromium (the workflow installs them outside the project).
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const options = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 2) options[argv[i].replace(/^--/, '')] = argv[i + 1];
const base = String(options.url || '').replace(/\/+$/, '');
const out = options.out || 'staging-screenshots';
const token = readFileSync(options['session-file'], 'utf8').trim();
// playwright lives outside the project, so resolve it through NODE_PATH.
const { chromium } = createRequire(join(process.cwd(), 'noop.js'))('playwright');

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const host = new URL(base).hostname;
const shots = [
    { name: '01-home', path: '/' },
    { name: '02-blog', path: '/blog' },
    { name: '03-admin-dashboard', path: '/admin/dashboard', admin: true },
    { name: '04-admin-members', path: '/admin/dashboard', admin: true, panel: 'members' },
    { name: '05-admin-finance', path: '/admin/dashboard', admin: true, panel: 'finance' },
    { name: '06-admin-equipment', path: '/admin/dashboard', admin: true, panel: 'equipment' },
    { name: '07-admin-events', path: '/admin/dashboard', admin: true, panel: 'events' },
    { name: '08-home-phone', path: '/', phone: true },
    { name: '09-admin-phone', path: '/admin/dashboard', admin: true, phone: true }
];
const failures = [];
for (const shot of shots) {
    const context = await browser.newContext(shot.phone
        ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-TW' }
        : { viewport: { width: 1440, height: 900 }, locale: 'zh-TW' });
    if (shot.admin) await context.addCookies([{ name: 'session', value: token, domain: host, path: '/', httpOnly: true, secure: false, sameSite: 'Lax' }]);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
        const response = await page.goto(base + shot.path, { waitUntil: 'networkidle' });
        if (!response || response.status() >= 400) throw new Error(`HTTP ${response?.status()}`);
        if (shot.panel) {
            await page.click(`.sidebar [data-on-click*='"${shot.panel}"']`);
            await page.waitForLoadState('networkidle');
        }
        await page.waitForTimeout(800);
        await page.screenshot({ path: join(out, `${shot.name}.png`), fullPage: !shot.phone });
        if (errors.length) failures.push(`${shot.name}: script error ${errors[0]}`);
        console.log(`✓ ${shot.name}`);
    } catch (error) {
        failures.push(`${shot.name}: ${error.message}`);
        console.log(`✗ ${shot.name}: ${error.message}`);
    }
    await context.close();
}
await browser.close();
if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
