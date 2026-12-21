'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.24.0 update check helpers: local date key, status resolution, cache normalization', () => {
    assert.equal(helpers.getLocalDateKey(new Date(2026, 11, 21, 8, 30)), '2026-12-21');
    assert.equal(helpers.getLocalDateKey(new Date(2026, 0, 2, 23, 59)), '2026-01-02');
    assert.equal(helpers.getLocalDateKey('not-a-date'), '');

    assert.deepEqual(helpers.resolveUpdateCheckStatus('0.25.0', '0.24.0'), { status: 'update', remoteVersion: '0.25.0' });
    assert.deepEqual(helpers.resolveUpdateCheckStatus('0.24.0', '0.24.0'), { status: 'latest', remoteVersion: '0.24.0' });
    assert.deepEqual(helpers.resolveUpdateCheckStatus('0.23.9', '0.24.0'), { status: 'latest', remoteVersion: '0.23.9' });
    assert.deepEqual(helpers.resolveUpdateCheckStatus('', '0.24.0'), { status: 'error', remoteVersion: '' });

    assert.deepEqual(
        helpers.normalizeUpdateCheckCache({ date: '2026-12-21', status: 'update', remoteVersion: ' 0.25.0 ', checkedAt: '123' }),
        { date: '2026-12-21', status: 'update', remoteVersion: '0.25.0', checkedAt: 123 }
    );
    assert.equal(helpers.normalizeUpdateCheckCache({ date: 'bad', status: 'latest' }), null);
    assert.equal(helpers.normalizeUpdateCheckCache({ date: '2026-12-21', status: 'unknown' }), null);
    assert.equal(helpers.normalizeUpdateCheckCache(null), null);

    // Stale "update" cache must be recomputed against current localVersion so upgrading never keeps showing "有更新".
    assert.deepEqual(
        helpers.resolveCachedUpdateBadgeStatus({ date: '2026-12-21', status: 'update', remoteVersion: '0.29.3' }, '0.29.3'),
        { status: 'latest', remoteVersion: '0.29.3' }
    );
    assert.deepEqual(
        helpers.resolveCachedUpdateBadgeStatus({ date: '2026-12-21', status: 'update', remoteVersion: '0.29.4' }, '0.29.3'),
        { status: 'update', remoteVersion: '0.29.4' }
    );
    assert.equal(
        helpers.resolveCachedUpdateBadgeStatus({ date: '2026-12-21', status: 'error', remoteVersion: '' }, '0.29.3'),
        null
    );
});

test('v0.24.0 layout wiring: work state left of filter chip slot, shortcut inside header, daily update badge', () => {
    // Work-state quick button docks in toolbar immediately right of personal filter chip / fill color button.
    assert.match(source, /function mountWorkStateQuickButton\(btn\)/);
    assert.match(source, /chip\.nextElementSibling !== btn\) chip\.insertAdjacentElement\('afterend', btn\)/);
    assert.match(source, /colorWrapper\.nextElementSibling !== btn\) colorWrapper\.insertAdjacentElement\('afterend', btn\)/);
    assert.match(source, /root\.append\(panel\);\s*mountWorkStateQuickButton\(btn\);/);

    // Shortcut cheat sheet button mounts inside menu header right after title, not as an external floating button.
    assert.match(source, /function createShortcutCheatSheet\(root, onOpen, headerEl = null\)/);
    assert.match(source, /menuTitle\.insertAdjacentElement\('afterend', btn\)/);
    assert.match(source, /createShortcutCheatSheet\(root, \(\) => \{[\s\S]*?\}, header\);/);
    assert.match(source, /\.fbe-menu-header \{[\s\S]*?justify-content: flex-start;/);
    assert.match(source, /\.fbe-shortcut-btn \{[\s\S]*?position: static;/);

    // Check for updates on every page refresh (recomputing cached badge against LOCAL_VERSION).
    assert.match(source, /UPDATE_CHECK_STORAGE_KEY = 'fbe_update_check_v1'/);
    assert.match(source, /const updateGroup = document\.createElement\('span'\);/);
    assert.match(source, /updateGroup\.append\(updateBadge\)/);
    assert.match(source, /function runStartupUpdateCheck\(\{ force = false \} = \{\}\)/);
    assert.match(source, /function performUpdateCheck\(\{ auto = false \} = \{\}\)/);
    assert.match(source, /performUpdateCheck\(\{ auto: true \}\)/);
    assert.doesNotMatch(source, /cached\.date === today/);
    assert.match(source, /resolveCachedUpdateBadgeStatus\(readStorage\(UPDATE_CHECK_STORAGE_KEY, null\), LOCAL_VERSION\)/);
    assert.match(source, /cache\.status !== 'update'/);
    assert.match(source, /updateBadge\.textContent = '有更新';/);
    assert.match(source, /fbe-update-badge\.is-update/);
    assert.doesNotMatch(source, /已是最新|检查失败|is-latest|is-error|fbe-update-btn/);
    assert.match(source, /if \(open\) \{[\s\S]{0,160}runStartupUpdateCheck\(\);/);
    assert.match(source, /restorePosition\(\);\s*runStartupUpdateCheck\(\{ force: true \}\);/);
});
