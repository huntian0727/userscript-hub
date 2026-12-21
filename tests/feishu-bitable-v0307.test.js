'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.30.7 distinguishes the two 我的筛选 backup labels without parentheses', () => {
    assert.match(source, /FILTER_SNAPSHOTS_KEY, label: '我的筛选 · 快照'/);
    assert.match(source, /FILTER_CACHE_KEY, label: '我的筛选 · 缓存'/);
    assert.doesNotMatch(source, /我的筛选（个人筛选快照）|我的筛选（当前生效缓存）/);
});