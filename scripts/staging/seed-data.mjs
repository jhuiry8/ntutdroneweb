// Fake data for the staging site (測試機). Everything here is made up: names, 學號
// (all start with TEST), phone numbers (0900-000-xxx) and e-mail addresses (@example.com).
// Nothing is read from or copied out of the production site.
//
// seedStaging() fills an empty site through its normal HTTP API, signed in as the
// president, so the data goes through the same checks as data typed in by hand.

const SURNAMES = ['陳', '林', '黃', '張', '李', '王', '吳', '劉', '蔡', '楊', '許', '鄭', '謝', '郭', '洪'];
const GIVEN = ['冠宇', '宜庭', '承恩', '詠晴', '柏翰', '品妤', '宥辰', '思妤', '家豪', '佳穎', '彥廷', '子涵', '俊傑', '雅筑', '宗翰', '欣妤', '睿哲', '芷涵', '浩宇', '筱婷'];
const LEVELS = ['trial', 'trial', 'trial', 'member', 'member', 'member', 'member', 'prep', 'officer'];

export const TEST_ACCOUNTS = [
    { username: 'finance-test', role: 'finance', label: '財務' },
    { username: 'cadre-test', role: 'cadre', label: '幹部' },
    { username: 'member-test', role: 'member', label: '社員' }
];

const pad = (value, size) => String(value).padStart(size, '0');
export function isoDate(date) { return date.toISOString().slice(0, 10); }
export function addDays(date, days) { const copy = new Date(date); copy.setUTCDate(copy.getUTCDate() + days); return copy; }
// Taipei wall-clock time as an ISO string with its +08:00 offset.
function taipei(date, hour, minute = 0) { return `${isoDate(date)}T${pad(hour, 2)}:${pad(minute, 2)}:00+08:00`; }

export function fakeMembers(count = 30) {
    const members = [];
    for (let i = 0; i < count; i++) {
        const level = LEVELS[i % LEVELS.length];
        const feeStatus = i % 4 === 0 ? 'unpaid' : (i % 4 === 1 ? 'lifetime' : 'semester');
        members.push({
            name: SURNAMES[i % SURNAMES.length] + GIVEN[(i * 7) % GIVEN.length],
            studentId: `TEST114${pad(i + 1, 4)}`,
            email: `test${pad(i + 1, 2)}@example.com`,
            phone: `0900-000-${pad(i + 1, 3)}`,
            level,
            feeStatus,
            trialUses: level === 'trial' ? i % 3 : 0,
            note: '測試資料'
        });
    }
    return members;
}

export function fakePosts() {
    return [
        { title: '【測試】新手第一次飛行要準備什麼', slug: 'test-first-flight', lang: 'zh', content: '這是測試機的假文章。\n\n## 飛行前檢查\n\n- 電池電量\n- 螺旋槳有無裂痕\n- 天氣與風速\n\n第一次飛行建議在社課時由幹部陪同。' },
        { title: '【測試】考照題庫整理', slug: 'test-license-notes', lang: 'zh', content: '測試用文章：整理遙控無人機學科考試常見題型，內容為假資料。' },
        { title: '【測試】期末飛行日活動紀錄', slug: 'test-flight-day', lang: 'zh', content: '測試用活動紀錄。當天共有 18 位社員參加，練習穿圈與定點降落。' },
        { title: '[Test] Welcome to the drone club', slug: 'test-welcome-en', lang: 'en', content: 'This is a fake post on the staging site.' }
    ];
}

export function fakePages() {
    return [
        { title: '【測試】關於社團', slug: 'test-about', lang: 'zh', content: '這是測試機的假頁面。\n\n| 項目 | 說明 |\n| --- | --- |\n| 社課 | 每週四晚上 |\n| 地點 | 測試教室 101 |' }
    ];
}

export function fakeEquipment() {
    return [
        { assetName: '【測試】教學用小四軸 A', category: '無人機', serialNo: 'TEST-QUAD-001' },
        { assetName: '【測試】教學用小四軸 B', category: '無人機', serialNo: 'TEST-QUAD-002' },
        { assetName: '【測試】穿越機 FPV-1', category: '無人機', serialNo: 'TEST-FPV-001' },
        { assetName: '【測試】遙控器 TX-1', category: '遙控器', serialNo: 'TEST-TX-001' },
        { assetName: '【測試】遙控器 TX-2', category: '遙控器', serialNo: 'TEST-TX-002' },
        { assetName: '【測試】1S 電池組（10 顆）', category: '電池', serialNo: 'TEST-BAT-001' },
        { assetName: '【測試】平衡充電器', category: '充電器', serialNo: 'TEST-CHG-001' },
        { assetName: '【測試】FPV 眼鏡', category: '影像', serialNo: 'TEST-GOG-001' }
    ];
}

export function fakeTransactions(today) {
    const day = offset => isoDate(addDays(today, offset));
    return [
        { date: day(-60), item: '【測試】社費收入（第一批）', kind: 'income', account: 'cash', amount: 3000, approve: true },
        { date: day(-55), item: '【測試】學校社團補助', kind: 'income', account: 'postal', amount: 8000, approve: true },
        { date: day(-50), item: '【測試】教學用小四軸 2 台', kind: 'expense', account: 'postal', amount: 4200, budgetId: 'gear', approve: true },
        { date: day(-42), item: '【測試】1S 電池 10 顆', kind: 'expense', account: 'cash', amount: 1500, budgetId: 'gear', approve: true },
        { date: day(-35), item: '【測試】社課點心', kind: 'expense', account: 'cash', amount: 620, budgetId: 'class', approve: true },
        { date: day(-28), item: '【測試】社費存郵局', kind: 'transfer', account: 'cash', amount: 2000, approve: true },
        { date: day(-21), item: '【測試】飛行日場地費', kind: 'expense', account: 'postal', amount: 1200, budgetId: 'event', approve: true },
        { date: day(-14), item: '【測試】社費收入（第二批）', kind: 'income', account: 'cash', amount: 1500, approve: true },
        { date: day(-7), item: '【測試】螺旋槳耗材', kind: 'expense', account: 'cash', amount: 380, budgetId: 'gear' },
        { date: day(-2), item: '【測試】期末聚餐訂金', kind: 'expense', account: 'cash', amount: 1000, budgetId: 'event' }
    ];
}

export const FAKE_BUDGETS = [
    { id: 'gear', name: '器材', planned: 8000 },
    { id: 'class', name: '社課', planned: 2000 },
    { id: 'event', name: '活動', planned: 4000 }
];

// A 2x2 orange PNG, so the file library has an image to show.
const PNG_BYTES = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4/58BiP7/Z2BgYGBgAAA8XAX/2qC0zQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
// A one-page PDF that says it is test data.
function pdfBytes() {
    const text = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 44>>stream\nBT /F1 18 Tf 20 70 Td (Staging test file) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';
    return new TextEncoder().encode(text);
}

// request(path, { method, json, form, headers }) -> { status, body }. Signed in as the president.
export async function seedStaging({ request, password, today = new Date(), log = () => {} }) {
    const errors = [];
    const step = async (label, fn) => {
        try { return await fn(); }
        catch (error) { errors.push(`${label}: ${error.message}`); log(`  ✗ ${label}: ${error.message}`); return null; }
    };
    const ok = async (label, promise) => {
        const response = await promise;
        if (response.status >= 400) throw new Error(`HTTP ${response.status} ${JSON.stringify(response.body).slice(0, 300)}`);
        return response.body;
    };
    const send = (path, method, json) => request(path, { method, json });

    log('accounts');
    for (const account of TEST_ACCOUNTS) {
        await step(`account ${account.username}`, () => ok(account.username, send('/api/users', 'POST', { username: account.username, role: account.role, password })));
    }

    log('members');
    const members = [];
    for (const member of fakeMembers()) {
        const created = await step(`member ${member.studentId}`, () => ok('member', send('/api/members', 'POST', member)));
        if (created) members.push({ ...member, id: created.id });
    }

    log('fee receipts');
    for (const member of members.filter(m => m.feeStatus !== 'unpaid').slice(0, 5)) {
        await step(`receipt ${member.studentId}`, () => ok('receipt', send('/api/member-fee-receipts', 'POST', { studentId: member.studentId, amount: member.feeStatus === 'lifetime' ? 800 : 500, date: isoDate(addDays(today, -30)), receiver: '總務（測試）' })));
    }

    log('classes and attendance');
    const classes = [
        { offset: -21, topic: '【測試】飛行原理與安全', instructor: '陳冠宇', attendees: 12 },
        { offset: -14, topic: '【測試】模擬器練習', instructor: '林宜庭', attendees: 9 },
        { offset: -7, topic: '【測試】小四軸組裝', instructor: '黃承恩', attendees: 15 },
        { offset: 0, topic: '【測試】穿圈練習', instructor: '張詠晴', attendees: 6 },
        { offset: 7, topic: '【測試】期末飛行日行前說明', instructor: '李柏翰', attendees: 0 }
    ];
    for (const item of classes) {
        const created = await step(`class ${item.topic}`, () => ok('class', send('/api/classes', 'POST', { date: isoDate(addDays(today, item.offset)), time: '19:00', topic: item.topic, instructor: item.instructor, location: '綜科館 101（測試）' })));
        if (!created?.id) continue;
        for (const member of members.slice(0, item.attendees)) {
            await step(`attendance ${member.studentId}`, () => ok('attendance', send(`/api/classes/${created.id}/attendance`, 'POST', { memberId: member.id })));
        }
        if (item.offset < 0) await step(`close ${item.topic}`, () => ok('close', send(`/api/classes/${created.id}/status`, 'POST', { status: 'closed' })));
    }

    log('finance');
    await step('budgets', () => ok('budgets', send('/api/finance/budgets', 'PUT', { budgets: FAKE_BUDGETS })));
    for (const { approve, budgetId, ...fields } of fakeTransactions(today)) {
        const created = await step(`transaction ${fields.item}`, () => ok('transaction', send('/api/finance/transactions', 'POST', fields)));
        if (!created?.id) continue;
        if (budgetId) await step(`budget ${fields.item}`, () => ok('budget', send(`/api/finance/transactions/${created.id}/budget`, 'PATCH', { budgetId })));
        if (approve) await step(`approve ${fields.item}`, () => ok('approve', send(`/api/finance/transactions/${created.id}/review`, 'PATCH', { status: 'approved' })));
    }

    log('posts');
    for (const post of fakePosts()) await step(`post ${post.slug}`, () => ok('post', send('/api/posts', 'POST', post)));
    for (const page of fakePages()) await step(`page ${page.slug}`, () => ok('page', send('/api/pages', 'POST', page)));

    log('equipment');
    for (const asset of fakeEquipment()) await step(`equipment ${asset.serialNo}`, () => ok('equipment', send('/api/equipment', 'POST', asset)));

    log('events');
    const events = [
        { title: '【測試】期末飛行日', startsAt: taipei(addDays(today, 10), 13), endsAt: taipei(addDays(today, 10), 17), location: '操場（測試）', capacity: 30, audience: 'public' },
        { title: '【測試】FPV 體驗營', startsAt: taipei(addDays(today, 24), 9), endsAt: taipei(addDays(today, 24), 16), location: '綜科館（測試）', capacity: 20, audience: 'public' },
        { title: '【測試】幹部交接會', startsAt: taipei(addDays(today, 30), 18), endsAt: taipei(addDays(today, 30), 20), location: '社團辦公室（測試）', audience: 'officers' }
    ];
    for (const event of events) await step(`event ${event.title}`, () => ok('event', send('/api/events', 'POST', event)));

    log('announcements');
    await step('announcement 1', () => ok('announcement', send('/api/announcements', 'POST', { title: '【測試】期末飛行日報名開始', content: '這是測試機的公告，報名請到活動頁。', pinned: true })));
    await step('announcement 2', () => ok('announcement', send('/api/announcements', 'POST', { title: '【測試】本週社課改到 102 教室', content: '測試公告內容。' })));
    await step('announcement 3', () => ok('announcement', send('/api/announcements', 'POST', { title: '【測試】幹部會議', content: '幹部限定的測試公告。', audience: 'officers' })));

    log('meetings');
    await step('meeting assembly', () => ok('meeting', send('/api/meetings', 'POST', { title: '【測試】期末社員大會', type: 'assembly', date: isoDate(addDays(today, 14)), time: '19:00', location: '綜科館 101（測試）' })));
    await step('meeting officers', () => ok('meeting', send('/api/meetings', 'POST', { title: '【測試】幹部月會', type: 'officers', date: isoDate(addDays(today, 3)), time: '20:00', location: '線上（測試）' })));

    log('flights');
    const flights = [
        { offset: -20, type: 'aerial', aircraft: '教學用小四軸 A', minutes: 25, sorties: 3, weather: '晴' },
        { offset: -13, type: 'aerial', aircraft: '教學用小四軸 B', minutes: 40, sorties: 4, weather: '多雲' },
        { offset: -6, type: 'aerial', aircraft: '穿越機 FPV-1', minutes: 15, sorties: 5, weather: '晴' }
    ];
    for (const flight of flights) {
        await step(`flight ${flight.offset}`, () => ok('flight', send('/api/flights', 'POST', { date: isoDate(addDays(today, flight.offset)), location: '操場（測試）', type: flight.type, aircraft: flight.aircraft, minutes: flight.minutes, sorties: flight.sorties, weather: flight.weather })));
    }

    log('notes');
    await step('note', () => ok('note', send('/api/notes', 'POST', { title: '【測試】小四軸組裝筆記', date: isoDate(addDays(today, -7)), content: '測試用社課筆記：馬達方向、螺旋槳正反槳。' })));

    log('files');
    await step('file image', async () => {
        const form = new FormData();
        form.set('file', new File([PNG_BYTES], 'test-photo.png', { type: 'image/png' }));
        form.set('name', '【測試】飛行日照片.png');
        form.set('visibility', 'public');
        form.set('description', '測試機的假照片');
        return ok('file', request('/api/files', { method: 'POST', form }));
    });
    await step('file pdf', async () => {
        const form = new FormData();
        form.set('file', new File([pdfBytes()], 'test-budget.pdf', { type: 'application/pdf' }));
        form.set('name', '【測試】學期預算表.pdf');
        form.set('visibility', 'cadre');
        return ok('file', request('/api/files', { method: 'POST', form }));
    });

    return { errors, members: members.length };
}
