const test = require('node:test');
const assert = require('node:assert/strict');
const {
    createMailRequest,
    chooseRequestMail,
    mailKey,
    pruneUsedCodes,
    parseMailTimestamp,
    extractMailRecordsFromPlainText,
} = require('../userscripts/feishu-admin-verification-helper.user.js');

const minute = Date.UTC(2026, 11, 16, 6, 28);
const start = minute + 35000;
const row = (code, listOrder = 0) => ({
    code, listOrder, receivedAt: minute, receivedAtUpperBound: minute + 59999, exact: false, priority: 2,
});

test('same-minute resend excludes snapshot and prefers a new top row', () => {
    const old = { ...row('123456', 1), priority: 3 };
    const request = createMailRequest(start, { publishedAt: start - 100, records: [old] });
    assert.match(chooseRequestMail(request, [old], new Set(), start).hint, /发码前/);
    const next = row('234567');
    assert.equal(chooseRequestMail(request, [next, old], new Set(), start + 500).record.code, next.code);
});

test('cold start waits, incomplete fill may be retried, tried newest blocks older rows', () => {
    const request = createMailRequest(start);
    const rows = [row('345678'), row('234567', 1)];
    const choose = ms => chooseRequestMail(request, rows, new Set(), start + ms).record;
    assert.equal(choose(100), undefined);
    assert.equal(choose(2100).code, rows[0].code);
    assert.equal(choose(3100).code, rows[0].code);
    request.attempted.add(mailKey(rows[0]));
    assert.equal(choose(4100), undefined);
});

test('same digits in another minute are distinct and history expires at ten minutes', () => {
    const old = row('123456');
    const entry = { code: old.code, key: mailKey(old), usedAt: start };
    assert.equal(pruneUsedCodes([entry], start + 599999).length, 1);
    assert.equal(pruneUsedCodes([entry], start + 600000).length, 0);
    const next = { ...old, receivedAt: minute + 60000, receivedAtUpperBound: minute + 119999 };
    const request = createMailRequest(start + 60000);
    const used = new Set([entry.key]);
    chooseRequestMail(request, [next], used, start + 60000);
    assert.equal(chooseRequestMail(request, [next], used, start + 62500).record.code, next.code);
    assert.equal(chooseRequestMail(request, [next], used, start + 660000).record, undefined);
});

test('parseMailTimestamp never misattributes older date formats to today', () => {
    const now = new Date(2026, 11, 28, 17, 5, 35).getTime();
    const olderSamples = [
        '2026年12月26日',
        '2026-12-26',
        '2026/12/26',
        '2026.12.26',
        '2026.12.26 17:05',
        '2026年12月26日(周六)17:05',
        '12月26日',
        '12月26日(周六) 17:05',
        '12/26',
        '12-26',
        '12/26/2026 17:05',
        '12/26/2026, 5:05 PM',
        'Dec 26',
        'Dec 26, 17:05',
        'Dec 26, 2026 5:05 PM',
        '26 Dec 2026 17:05',
        'Sat, Dec 26, 17:05',
        'Sat 17:05',
        '前天',
        '前天 17:05',
        '周六',
        '周六 17:05',
        '星期六 17:05',
        '2天前',
        '2 days ago',
        'Sat, 26 Dec 2026 17:05:00 +0800',
    ];
    for (const sample of olderSamples) {
        const parsed = parseMailTimestamp(sample, now);
        assert.ok(parsed, `expected parsed timestamp for: ${sample}`);
        const d = new Date(parsed.receivedAt);
        assert.equal(d.getFullYear(), 2026, sample);
        assert.equal(d.getMonth(), 11, sample);
        assert.equal(d.getDate(), 26, sample);
        assert.ok(parsed.receivedAtUpperBound < now - 3600 * 1000, `expected upper bound before now for: ${sample}`);
    }
    assert.equal(parseMailTimestamp('17:05', now).hasDate, false);
});

test('stale Dec 26 email and untimestamped/dateOnly initial rows are rejected', () => {
    const reqTime = new Date(2026, 11, 28, 17, 5, 35).getTime();
    const request = createMailRequest(reqTime);
    const stale = {
        code: '654321',
        sender: 'lark_passport@service.feishu.cn',
        subject: '飞书验证码 654321',
        ...parseMailTimestamp('12月26日', reqTime),
        firstSeenAt: reqTime + 6000,
        observedAfterBoot: true,
        priority: 3,
    };
    assert.equal(chooseRequestMail(request, [stale], new Set(), reqTime + 6000).record, undefined);
    assert.equal(chooseRequestMail(request, [stale], new Set(), reqTime + 15000).record, undefined);

    const requestNoTime = createMailRequest(reqTime);
    const noTime = {
        code: '112233',
        sender: 'lark_passport@service.feishu.cn',
        subject: '飞书验证码 112233',
        firstSeenAt: reqTime + 5000,
        observedAfterBoot: true,
        priority: 3,
    };
    assert.equal(chooseRequestMail(requestNoTime, [noTime], new Set(), reqTime + 5000).record, undefined);
    assert.match(chooseRequestMail(requestNoTime, [noTime], new Set(), reqTime + 10000).hint, /首批/);

    const requestTodayDateOnly = createMailRequest(reqTime);
    const todayDateOnly = {
        code: '445566',
        sender: 'lark_passport@service.feishu.cn',
        subject: '飞书验证码 445566',
        ...parseMailTimestamp('12月28日', reqTime),
        firstSeenAt: reqTime + 5000,
        observedAfterBoot: true,
        priority: 3,
    };
    assert.equal(chooseRequestMail(requestTodayDateOnly, [todayDateOnly], new Set(), reqTime + 5000).record, undefined);
    assert.equal(chooseRequestMail(requestTodayDateOnly, [todayDateOnly], new Set(), reqTime + 10000).record, undefined);
});

test('extractMailRecordsFromPlainText prefers date-bearing line over nearby bare clock time', () => {
    const now = new Date(2026, 11, 28, 17, 5, 35).getTime();
    const text = ['普通会议通知', '17:05', '飞书安全中心', '你的飞书验证码是 778899', '12月26日'].join('\n');
    const records = extractMailRecordsFromPlainText(text, now);
    assert.equal(records.length, 1);
    assert.equal(new Date(records[0].receivedAt).getDate(), 26);
    assert.equal(records[0].dateOnly, true);
});
