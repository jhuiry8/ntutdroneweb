// Takes the PR test screenshots (.github/workflows/pr-screenshots.yml) of a LOCAL dev server
// that scripts/staging/seed.mjs --local filled with fake data: public pages, the login page and every back-office
// panel, each in light and dark mode at desktop and phone width.
//
//   node tools/screenshots/capture.mjs http://127.0.0.1:8787 <session-token> <out-dir>
//
// Writes <out-dir>/*.jpg and <out-dir>/manifest.json (what was shot, HTTP status, script
// errors seen on the page). Exits 1 when a page answers 5xx or throws a script error, so the
// check also catches pages that break, not only pages that look wrong.
// CHROMIUM_PATH can point at a Chromium binary to use instead of Playwright's own.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [base = 'http://127.0.0.1:8787', token, outDir = 'screenshots'] = process.argv.slice(2);
const host = new URL(base).hostname;
if (!['127.0.0.1', 'localhost'].includes(host)) throw new Error(`capture.mjs only runs against a local dev server, not ${host}`);
if (!token) throw new Error('usage: node tools/screenshots/capture.mjs <base-url> <session-token> <out-dir>');
mkdirSync(outDir, { recursive: true });

const PUBLIC_PAGES = [
    { name: 'home', title: '首頁', path: '/' },
    { name: 'home-en', title: '首頁（英文）', path: '/?lang=en' },
    { name: 'blog', title: '文章列表', path: '/blog' },
    { name: 'blog-post', title: '文章內容', path: '/blog/test-first-flight' },
    { name: 'custom-page', title: '自訂頁面', path: '/page/test-about' },
    { name: 'calendar', title: '行事曆', path: '/calendar' },
    { name: 'equipment-loan', title: '器材借用單', path: '/forms/equipment-loan' },
    { name: 'download', title: '下載頁', path: '/download' },
    { name: 'login', title: '後台登入', path: '/admin' }
];
const THEMES = ['light', 'dark'];
const DEVICES = {
    desktop: { viewport: { width: 1366, height: 900 } },
    phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' }
};

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {});
const shots = [];
const problems = [];

async function newPage(theme, device, signedIn) {
    const context = await browser.newContext({ ...DEVICES[device], colorScheme: theme, locale: 'zh-TW', timezoneId: 'Asia/Taipei', reducedMotion: 'reduce' });
    // The site keeps the theme choice in localStorage (public/theme.js); set it before any script runs.
    await context.addInitScript(value => { try { localStorage.setItem('ntut-theme', value); } catch (_) {} }, theme);
    if (signedIn) await context.addCookies([{ name: 'session', value: token, url: base }]);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error.message || error).slice(0, 300)));
    return { context, page, errors };
}

async function settle(page) {
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
    await page.waitForTimeout(400);
}

const MAX_HEIGHT = 5000;

// The back office scrolls inside its main column, not the page, so a full-page shot would
// stop at the window's bottom edge. Grow the window by however much the tallest scrolling
// box overflows (layouts sized in vh grow with it), shoot, then put the window back.
async function shoot(page, entry, theme, device, errors, status) {
    const file = `${entry.group}-${entry.name}-${theme}-${device}.jpg`;
    const size = page.viewportSize();
    const extra = await page.evaluate(() => {
        let most = 0;
        for (const el of document.querySelectorAll('body *')) {
            const style = getComputedStyle(el);
            if (!/(auto|scroll)/.test(style.overflowY) || el.clientHeight < 200) continue;
            most = Math.max(most, el.scrollHeight - el.clientHeight);
        }
        return most;
    });
    if (extra > 0) {
        await page.setViewportSize({ width: size.width, height: Math.min(MAX_HEIGHT, size.height + extra) });
        await page.waitForTimeout(300);
    }
    // Very long pages (a full roster on a phone) are cut at MAX_HEIGHT to keep the images small.
    const height = Math.min(MAX_HEIGHT, await page.evaluate(() => document.documentElement.scrollHeight));
    await page.screenshot({ path: join(outDir, file), fullPage: true, clip: { x: 0, y: 0, width: page.viewportSize().width, height },
        type: 'jpeg', quality: 70, animations: 'disabled' });
    if (extra > 0) await page.setViewportSize(size);
    shots.push({ ...entry, theme, device, file, status, errors: [...errors] });
    if (status >= 500) problems.push(`${entry.path} [${theme}/${device}] HTTP ${status}`);
    for (const error of errors) problems.push(`${entry.path} [${theme}/${device}] script error: ${error}`);
    errors.length = 0;
}

for (const theme of THEMES) {
    for (const device of Object.keys(DEVICES)) {
        // Public pages, signed out.
        {
            const { context, page, errors } = await newPage(theme, device, false);
            for (const item of PUBLIC_PAGES) {
                const response = await page.goto(base + item.path, { waitUntil: 'load' }).catch(error => { errors.push(String(error.message)); return null; });
                await settle(page);
                await shoot(page, { group: 'public', ...item }, theme, device, errors, response ? response.status() : 0);
            }
            await context.close();
        }
        // Back office, signed in as the seeded president session: every panel the page has.
        {
            const { context, page, errors } = await newPage(theme, device, true);
            // PREVIEW ONLY (PR #75, not for merging): show the AI chat waiting for an answer, so the thinking orb from #70 is in the shot.
            await page.addInitScript(() => sessionStorage.setItem('ntutDroneAiChat', JSON.stringify([{ role: 'user', content: '這學期還有誰沒繳社費？' }, { role: 'assistant', pending: true }])));
            const response = await page.goto(base + '/admin', { waitUntil: 'load' });
            await settle(page);
            const status = response.status();
            const panels = await page.evaluate(() => {
                const titles = {};
                document.querySelectorAll('.sidebar-nav .nav-item[data-on-click]').forEach(button => {
                    const match = /"showPanel","([^"]+)"/.exec(button.getAttribute('data-on-click'));
                    if (match && !titles[match[1]]) titles[match[1]] = button.textContent.trim();
                });
                return [...document.querySelectorAll('.panel[id^="panel-"]')].map(panel => {
                    const name = panel.id.slice('panel-'.length);
                    return { name, title: titles[name] || name };
                });
            });
            if (!panels.length) problems.push(`/admin [${theme}/${device}] no back-office panels found (not signed in?)`);
            for (const panel of panels) {
                // Click the panel's own menu button, like a person would, so its loader runs too.
                await page.evaluate(name => {
                    const button = [...document.querySelectorAll('.sidebar-nav .nav-item[data-on-click]')]
                        .find(b => b.getAttribute('data-on-click').includes(`"showPanel","${name}"`));
                    if (button) button.click(); else if (typeof showPanel === 'function') showPanel(name);
                    window.scrollTo(0, 0);
                }, panel.name);
                await settle(page);
                await shoot(page, { group: 'admin', name: panel.name, title: panel.title, path: `/admin#${panel.name}` }, theme, device, errors, status);
            }
            await context.close();
        }
    }
}
await browser.close();

writeFileSync(join(outDir, 'manifest.json'), JSON.stringify({ shots, problems }, null, 2));
console.log(`${shots.length} screenshots in ${outDir}`);
if (problems.length) {
    console.log(`\n${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
    process.exitCode = 1;
}
