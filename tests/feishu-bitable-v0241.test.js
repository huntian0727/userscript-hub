'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.24.1 update flow: check button only checks; clickable status badge opens update page', () => {
    // Badge is a real clickable button only when an update exists.
    assert.match(source, /const updateBadge = document\.createElement\('button'\);/);
    assert.match(source, /updateBadge\.disabled = !clickable;/);
    assert.match(source, /is-\$\{cache\.status\}\$\{clickable \? ' is-clickable' : ''\}/);
    assert.match(source, /updateBadge\.addEventListener\('click'/);
    assert.match(source, /if \(updateBadge\.disabled \|\| !updateBadge\.classList\.contains\('is-update'\)\) return;/);
    assert.match(source, /updateBadge\.addEventListener\('click'[\s\S]{0,220}window\.open\(SCRIPT_DOWNLOAD_URL, '_blank', 'noopener'\);/);

    // Manual "检查更新" on finding an update no longer opens a page automatically.
    assert.match(source, /if \(!auto && result\.status === 'update'\) \{\s*finishUpdateCheck\(result, `发现新版本 v\$\{remoteVersion\}，请点击右侧「有更新」前往更新。`\);\s*return;\s*\}/);
    assert.doesNotMatch(source, /if \(!auto && result\.status === 'update'\) \{[^}]{0,160}window\.open/);
});
