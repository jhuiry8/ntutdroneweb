import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { postMatchesQuery } from '../src/page-routes.js';
import { renderBlogList, renderLandingPage } from '../src/templates.js';

const post = { title: 'CAA 考照準備', summary: '學科題庫整理', slug: 'caa-exam', date: '2026-08-27T00:00:00.000Z', lang: 'zh' };

test('home page search sends the words to the blog list', () => {
    const html = renderLandingPage([], 'zh');
    assert.match(html, /<form class="hero-search-box" action="\/blog" method="get"/);
    assert.match(html, /name="q"/);
    assert.match(html, /<input type="hidden" name="lang" value="zh">/);
});

test('postMatchesQuery matches every word in title, summary or slug, ignoring case', () => {
    assert.equal(postMatchesQuery(post, ''), true);
    assert.equal(postMatchesQuery(post, '考照'), true);
    assert.equal(postMatchesQuery(post, 'caa 題庫'), true);
    assert.equal(postMatchesQuery(post, 'EXAM'), true);
    assert.equal(postMatchesQuery(post, '考照 空拍'), false);
});

test('blog list shows the search words escaped and a way back to all posts', () => {
    const html = renderBlogList([post], 'zh', '<b>考照</b>');
    assert.match(html, /搜尋「&lt;b&gt;考照&lt;\/b&gt;」：找到 1 篇/);
    assert.match(html, /href="\/blog\?lang=zh">看全部文章/);
    assert.match(renderBlogList([], 'zh', '空拍'), /找不到符合的文章/);
    assert.doesNotMatch(renderBlogList([post], 'zh'), /找到 \d+ 篇/);
});

test('cron triggers use weekday names, because Cloudflare counts weekday 1 as Sunday', () => {
    const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
    const crons = JSON.parse(toml.match(/^crons\s*=\s*(\[.*\])/m)[1]);
    assert.ok(crons.includes('0 1 * * MON'), 'weekly report runs on Monday');
    for (const cron of crons) assert.doesNotMatch(cron.split(' ')[4], /\d/, `${cron} uses a numeric weekday`);
});
