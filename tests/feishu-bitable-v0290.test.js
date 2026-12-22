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
test('Feedback opens only on request and carries no prefilled fields', () => {
    assert.match(source, /feedbackBtn\.textContent = '问题反馈'/);
    assert.match(source, /FEEDBACK_FORM_URL = 'https:\/\/baili-pharm\.feishu\.cn\/share\/base\/form\/\w+'/);
    assert.match(source, /window\.open\(FEEDBACK_FORM_URL, '_blank', 'noopener,noreferrer'\)/);
    assert.doesNotMatch(source, /prefill_|自动预填/);
    assert.equal(source.match(/GM_xmlhttpRequest\(\{/g).length, 1);
    assert.match(source, /method: 'GET',\s*anonymous: true,\s*url: .\$\{SCRIPT_META_URL\}\?t=\$\{Date\.now\(\)\}.,/);
});
