'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.29.1 uses silent native fetch (no @connect baili-pharm.feishu.cn prompt) and exposes telemetry/feedback entry points', () => {
    assert.doesNotMatch(source, /^\/\/ @connect\s+baili-pharm\.feishu\.cn$/m);
    assert.doesNotMatch(source, /^\/\/ @connect\s+\*/m);
    assert.match(source, /^\/\/ @connect\s+huntian0727\.github\.io$/m);
    assert.match(source, /^\/\/ @grant\s+unsafeWindow$/m);
    assert.match(source, /TELEMETRY_WEBHOOK_URL = 'https:\/\/baili-pharm\.feishu\.cn\/base\/workflow\/webhook\/event\/ShkIan9y0wv16UhKRK9c2WBAnAc'/);
    assert.match(source, /FEEDBACK_FORM_URL = 'https:\/\/baili-pharm\.feishu\.cn\/share\/base\/form\/shrcncyDA1FxSkGkFMUfbES2N6b'/);
    assert.match(source, /fetch\(TELEMETRY_WEBHOOK_URL,\s*\{[\s\S]*?credentials:\s*'omit'/);
    assert.doesNotMatch(source, /GM_xmlhttpRequest\(\{[\s\S]{0,160}TELEMETRY_WEBHOOK_URL/);
    assert.match(source, /feedbackBtn\.textContent = '问题反馈';/);
    assert.match(source, /id: 'act:feedback'/);
    assert.match(source, /maybeSendTelemetryHeartbeat\(\)/);
});

test('v0.29.0 telemetry helpers classify events, dedupe same-day attempts, and format payload cleanly', () => {
    assert.equal(helpers.detectBrowserEnvLabel('Mozilla/5.0 Windows NT 10.0 Chrome/130.0 Edg/130.0'), 'Edge / Windows');
    assert.equal(helpers.detectBrowserEnvLabel('Mozilla/5.0 Macintosh Intel Mac OS X Chrome/130.0'), 'Chrome / macOS');

    assert.equal(helpers.decideTelemetryEvent({}, '0.29.0', '2026-12-21'), '首次安装');
    assert.equal(helpers.decideTelemetryEvent({ lastAttemptDate: '2026-12-21', lastAttemptEvent: '首次安装' }, '0.29.0', '2026-12-21'), null);
    assert.equal(helpers.decideTelemetryEvent({ installedAt: '2026-12-20T00:00:00Z', lastVersion: '0.28.2', lastDailyDate: '2026-12-21' }, '0.29.0', '2026-12-21'), '版本升级');
    assert.equal(helpers.decideTelemetryEvent({ installedAt: '2026-12-20T00:00:00Z', lastVersion: '0.29.0', lastDailyDate: '2026-12-20' }, '0.29.0', '2026-12-21'), '每日活跃');
    assert.equal(helpers.decideTelemetryEvent({ installedAt: '2026-12-20T00:00:00Z', lastVersion: '0.29.0', lastDailyDate: '2026-12-21' }, '0.29.0', '2026-12-21'), null);

    const profile = helpers.parseBitableUserCacheProfile(JSON.stringify({
        userInfo: {
            display_name: { value: '张三', i18n_value: { zh_cn: '张三', en_us: 'San Zhang' } },
            email: 'zhangsan@baili-pharm.com',
            mobile: '13800000000',
        },
    }));
    assert.deepEqual(profile, { userName: '张三', userEmail: 'zhangsan@baili-pharm.com' });
    assert.deepEqual(helpers.parseBitableUserCacheProfile('invalid json'), { userName: '', userEmail: '' });
    assert.doesNotMatch(source, /userInfo\.mobile|\bu\.mobile\b/);

    const payload = helpers.buildTelemetryPayload({
        eventType: '首次安装',
        userId: '7625811570588765142',
        userName: '张三',
        userEmail: 'zhangsan@baili-pharm.com',
        tenantId: '7412845742786789404',
        deviceId: 'dev_abc',
        version: '0.29.2',
        browserEnv: 'Chrome / Windows',
        enabledLabels: ['公共视图防乱改', '我的筛选'],
        todayKey: '2026-12-21',
    });
    assert.deepEqual(Object.keys(payload).sort(), [
        'browserEnv',
        'deviceId',
        'enabledCount',
        'enabledFeatures',
        'eventKey',
        'eventType',
        'reportDate',
        'scriptVersion',
        'tenantId',
        'userEmail',
        'userId',
        'userName',
    ]);
    assert.equal(payload.enabledCount, 2);
    assert.equal(payload.userId, '7625811570588765142');
    assert.equal(payload.userName, '张三');
    assert.equal(payload.userEmail, 'zhangsan@baili-pharm.com');
});

test('v0.29.0 buildFeedbackFormUrl encodes prefill parameters safely', () => {
    const url = helpers.buildFeedbackFormUrl('https://baili-pharm.feishu.cn/share/base/form/shrcncyDA1FxSkGkFMUfbES2N6b', {
        version: '0.29.0',
        browserEnv: 'Chrome / Windows',
        userId: '7625811570588765142',
        enabledFeatures: '视图设置,我的筛选',
    });
    assert.ok(url.startsWith('https://baili-pharm.feishu.cn/share/base/form/shrcncyDA1FxSkGkFMUfbES2N6b?'));
    assert.ok(url.includes(`prefill_${encodeURIComponent('脚本版本')}=0.29.0`));
    assert.ok(url.includes(`prefill_${encodeURIComponent('用户ID')}=7625811570588765142`));
});
