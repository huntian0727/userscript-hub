'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.30.6 我的筛选 title and backup labels drop parentheses; panel adopts Apple UI styling', () => {
    // Panel title keeps only 我的筛选.
    assert.match(source, /title\.textContent = '我的筛选';/);
    assert.doesNotMatch(source, /仅筛选条件 · 本表/);

    // Backup/export labels no longer carry parenthetical explanations.
    assert.doesNotMatch(source, /我的筛选（个人筛选快照）/);
    assert.doesNotMatch(source, /我的筛选（当前生效缓存）/);
    const filterLabels = helpers.BACKUP_STORAGE_KEYS
        .filter(k => k.key === 'fbe_filter_snapshots_v1' || k.key === 'fbe_filter_cache_v1')
        .map(k => k.label);
    assert.deepEqual(filterLabels, ['我的筛选 · 快照', '我的筛选 · 缓存']);

    // Apple UI styling: frosted glass + iOS system blue pill buttons.
    assert.match(source, /\.fbe-filter-snapshot-panel \{[\s\S]*?backdrop-filter: blur\(24px\) saturate\(180%\);/);
    assert.match(source, /\.fbe-filter-snapshot-save \{[\s\S]*?background: #007aff;/);
    assert.match(source, /\.fbe-filter-snapshot-save \{[\s\S]*?border-radius: 980px;/);
    assert.match(source, /\.fbe-filter-snapshot-btn\.is-remove \{[\s\S]*?color: #ff3b30;/);
});