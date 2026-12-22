'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('No installation, upgrade or activity reporting in the shipped script', () => {
    assert.doesNotMatch(source, /telemetry|workflow\/webhook|sendBeacon|\bfetch\s*\(|new XMLHttpRequest\s*\(/i);
});

test('No profile extraction or tracking identifiers for reporting', () => {
    assert.doesNotMatch(source, /unsafeWindow|readFeishuUserIdentity|bitable_spa_next_user_cache|generateLocalDeviceId|deviceId|userEmail/);
    assert.doesNotMatch(source, /@connect\s+baili-pharm\.feishu\.cn/);
});
test('Feedback only prefills hidden script version and coarse browser environment', () => {
    assert.match(source, /feedbackBtn\.textContent = '问题反馈'/);
    assert.match(source, /FEEDBACK_FORM_URL = 'https:\/\/baili-pharm\.feishu\.cn\/share\/base\/form\/\w+'/);
    assert.match(source, /window\.open\(buildFeedbackUrl\(navigator\.userAgent \|\| '', LOCAL_VERSION\), '_blank', 'noopener,noreferrer'\)/);
    const { buildFeedbackUrl } = require(userscriptPath);
    for (const [ua, expected] of [
        ['Windows NT 10.0 Chrome/145.1.88 Edg/144.99', 'Edge 144 / Windows'],
        ['Macintosh Chrome/145.0.112', 'Chrome 145 / macOS'],
        ['Linux Firefox/140.9', 'Firefox 140 / Linux'],
        ['Unknown', '其他浏览器 / 其他系统'],
    ]) {
        const url = new URL(buildFeedbackUrl(ua + ' user@example.org', '0.32.2'));
        assert.equal(url.origin, 'https://baili-pharm.feishu.cn');
        assert.equal(url.searchParams.size, 4);
        assert.deepEqual(Object.fromEntries(url.searchParams), {
            'prefill_脚本版本': '0.32.2', 'hide_脚本版本': '1',
            'prefill_浏览器环境': expected, 'hide_浏览器环境': '1',
        });
    }
    assert.equal(source.match(/GM_xmlhttpRequest\(\{/g).length, 1);
    assert.match(source, /method: 'GET',\s*anonymous: true,\s*url: .\$\{SCRIPT_META_URL\}\?t=\$\{Date\.now\(\)\}.,/);
});
