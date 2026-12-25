// The Content-Security-Policy forbids inline scripts. These tests keep it that way:
// no page may carry an inline <script> or an on*="..." handler attribute, and every
// data-on-* action must name a function that the page scripts really define.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';
import { parseDocument } from 'htmlparser2';
import { CONTENT_SECURITY_POLICY } from '../src/worker.js';
import {
    renderAdminDashboard, renderLandingPage, renderLogin, renderBlogList, renderBlogPost,
    renderCustomPage, renderPublicLoanForm, renderOfficersPage
} from '../src/templates.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

function elements(html) {
    const result = [];
    (function visit(node) {
        if (node.name && node.attribs) result.push(node);
        for (const child of node.children || []) visit(child);
    })(parseDocument(html));
    return result;
}

// Runs public/actions.js in a bare page context.
function pageActions() {
    const page = { console: { error() {} }, document: { addEventListener() {} } };
    page.window = page;
    vm.runInNewContext(read('../public/actions.js'), page);
    return page;
}

const EXECUTABLE_TYPES = new Set(['', 'text/javascript', 'application/javascript', 'module']);
const ROLES = ['president', 'finance', 'cadre', 'member'];

function pages() {
    const post = { title: 't', slug: 's', date: '2026-01-01T00:00:00.000Z', content: 'c', lang: 'zh' };
    const list = [
        ['landing zh', renderLandingPage([post], 'zh', {})],
        ['landing en', renderLandingPage([post], 'en', {})],
        ['login', renderLogin('', '', { id: 'x', svg: '<svg></svg>' })],
        ['login turnstile', renderLogin('', 'site-key')],
        ['blog list', renderBlogList([post], 'zh')],
        ['blog post', renderBlogPost(post, '<p>c</p>', 'zh')],
        ['custom page', renderCustomPage({ title: 'p', slug: 'p', content: 'c' }, '<p>c</p>', 'zh')],
        ['public loan', renderPublicLoanForm('', { id: 'x', svg: '<svg></svg>' })],
        ['officers', renderOfficersPage({ officers: [], year: '115' }, 'zh')]
    ];
    for (const role of ROLES) list.push([`admin ${role}`, renderAdminDashboard([post], [{ title: 'p', slug: 'p' }], { username: role, role })]);
    return list;
}

test('script-src does not allow inline scripts', () => {
    const scriptSrc = CONTENT_SECURITY_POLICY.split(';').map(part => part.trim()).find(part => part.startsWith('script-src'));
    assert.ok(scriptSrc, 'the policy must set script-src');
    assert.doesNotMatch(scriptSrc, /'unsafe-inline'|'unsafe-eval'/);
});

test('rendered pages have no inline handlers and no inline scripts', () => {
    for (const [name, html] of pages()) {
        for (const node of elements(html)) {
            const handlers = Object.keys(node.attribs).filter(key => /^on/i.test(key));
            assert.deepEqual(handlers, [], `${name}: <${node.name}> has inline handler ${handlers[0]}`);
            if (node.name === 'script' && !node.attribs.src) {
                const type = (node.attribs.type || '').toLowerCase();
                assert.ok(!EXECUTABLE_TYPES.has(type), `${name}: inline <script${type ? ` type="${type}"` : ''}> would be blocked by the CSP`);
            }
            for (const attr of ['href', 'src', 'action', 'formaction']) {
                assert.ok(!/^\s*javascript:/i.test(node.attribs[attr] || ''), `${name}: javascript: URL in ${attr}`);
            }
        }
    }
});

test('no source file builds HTML with an inline handler', () => {
    const files = [
        ...readdirSync(new URL('../src/', import.meta.url)).filter(f => f.endsWith('.js')).map(f => `../src/${f}`),
        ...readdirSync(new URL('../src/templates/', import.meta.url)).filter(f => f.endsWith('.js')).map(f => `../src/templates/${f}`),
        ...readdirSync(new URL('../public/', import.meta.url)).filter(f => f.endsWith('.js') || f.endsWith('.html')).map(f => `../public/${f}`)
    ];
    for (const file of files) {
        const code = read(file);
        // An attribute such as onclick="…" or onchange='…' inside HTML text or a string.
        const match = code.match(/[\s"'`]on(?:click|change|input|submit|keydown|keyup|load|error|focus|blur|mouse\w+|touch\w+|drag\w*|drop|paste|toggle)\s*=\s*\\?["']/i);
        assert.equal(match, null, `${file} builds an inline handler: ${match && match[0]}`);
        assert.doesNotMatch(code, /setAttribute\(\s*['"]on/i, `${file} sets an inline handler with setAttribute`);
    }
});

// Global functions the page scripts define: function declarations at the top level and window.x = ….
function definedGlobals() {
    const names = new Set();
    for (const file of readdirSync(new URL('../public/', import.meta.url)).filter(f => f.endsWith('.js'))) {
        const code = read(`../public/${file}`);
        for (const m of code.matchAll(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
        for (const m of code.matchAll(/window\.([A-Za-z_$][\w$]*)\s*=/g)) names.add(m[1]);
    }
    return names;
}

test('every data-on-* action calls a function the page defines', () => {
    const globals = definedGlobals();
    const page = pageActions();
    const allowed = new Set(page.ClubActions.names());
    const specs = [];
    for (const [name, html] of pages()) {
        for (const node of elements(html)) {
            for (const [key, value] of Object.entries(node.attribs)) if (key.startsWith('data-on-')) specs.push([name, key, value]);
        }
    }
    // Actions built inside public/*.js strings, e.g. data-on-click=\'["editMember","@data.id"]\'.
    for (const file of readdirSync(new URL('../public/', import.meta.url)).filter(f => f.endsWith('.js'))) {
        // '+index+' style concatenations count as a number.
        const code = read(`../public/${file}`).replace(/'\+\w+\+'/g, '0');
        for (const m of code.matchAll(/data-on-[a-z]+=\\?'(\[[^']*?\])\\?'/g)) specs.push([file, 'data-on', m[1]]);
        for (const m of code.matchAll(/setAttribute\('data-on-[a-z]+',\s*'(\[[^']*?\])'\)/g)) specs.push([file, 'setAttribute', m[1]]);
    }
    assert.ok(specs.length > 100, `expected the dashboard actions, found ${specs.length}`);
    for (const [where, key, spec] of specs) {
        const calls = page.ClubActions.parse(spec);
        assert.ok(calls.length > 0, `${where} ${key}: not valid action JSON: ${spec}`);
        for (const call of calls) {
            assert.ok(globals.has(call[0]), `${where} ${key}: ${call[0]} is not a global function`);
            assert.ok(allowed.has(call[0]), `${where} ${key}: add ${call[0]} to ACTIONS in public/actions.js`);
        }
    }
});

test('actions.js passes element values and runs calls in order', () => {
    const page = pageActions();
    const calls = [];
    page.ClubActions.allow('first', 'second');
    page.first = function (...args) { calls.push(['first', this, ...args]); };
    page.second = (...args) => calls.push(['second', ...args]);
    const el = { value: 'v', checked: true, textContent: 'text', dataset: { id: '42' } };
    const event = { type: 'click' };
    page.ClubActions.run('[["first","@data.id","@value","@checked"],["second","@text","@event","@el",3,"plain"]]', el, event);
    assert.equal(calls.length, 2);
    assert.equal(calls[0][1], el, 'this must be the element, as in an inline handler');
    assert.deepEqual(calls[0].slice(2), ['42', 'v', true]);
    assert.deepEqual(calls[1].slice(1, 3), ['text', event]);
    assert.equal(calls[1][3], el);
    assert.deepEqual(calls[1].slice(4), [3, 'plain']);
});

test('actions.js never evaluates code and ignores unknown names', () => {
    const page = pageActions();
    let ran = false;
    page.safe = () => { ran = true; };
    page.fetch = () => { ran = true; };
    for (const spec of ['["safe"]', '["fetch","/api/x"]', '["alert(1)"]', '["constructor"]', '["safe.call"]', 'not json', '[]', '{"0":"safe"}']) {
        assert.doesNotThrow(() => page.ClubActions.run(spec, { dataset: {} }, null), spec);
    }
    assert.equal(ran, false, 'only listed actions may run');
    page.ClubActions.allow('safe');
    page.ClubActions.run('["safe"]', { dataset: {} }, null);
    assert.equal(ran, true);
});
