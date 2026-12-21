'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.30.3 removes 检查更新 button and keeps only the 有更新 badge (silent check)', () => {
    // The manual "检查更新" button and its CSS are gone; badge is the only update UI.
    assert.doesNotMatch(source, /updateBtn/);
    assert.doesNotMatch(source, /fbe-update-btn/);
    assert.doesNotMatch(source, /textContent = '检查更新'/);

    // Footer update group now wraps only the badge.
    assert.match(source, /updateGroup\.append\(updateBadge\);/);

    // Badge appears ONLY when an update is found; latest/error no longer render a badge.
    assert.match(source, /if \(!cache \|\| cache\.status !== 'update'\) \{/);
    assert.match(source, /updateBadge\.className = 'fbe-update-badge is-update is-clickable';/);
    assert.match(source, /updateBadge\.textContent = '有更新';/);
    assert.doesNotMatch(source, /已是最新|检查失败|is-latest|is-error/);

    // Silent auto-check still runs (startup + on menu open) so the badge can appear.
    assert.match(source, /performUpdateCheck\(\{ auto: true \}\)/);
    assert.match(source, /runStartupUpdateCheck\(\{ force: true \}\);/);

    // Badge stays clickable to open the update page when an update exists.
    assert.match(source, /if \(updateBadge\.disabled \|\| !updateBadge\.classList\.contains\('is-update'\)\) return;/);
});