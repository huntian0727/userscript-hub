'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.25.4 omits detail lines under current view while keeping them on saved view cards', () => {
    assert.doesNotMatch(source, /currentDetailEl/);
    assert.doesNotMatch(source, /function renderCurrentViewDetail\(/);
    assert.match(source, /currentBlock\.append\(currentTitle, currentActions\);/);
    // Saved view cards still display full snapshot details.
    assert.match(source, /appendViewDetailLine\(detailWrap, '筛选'/);
    assert.match(source, /appendViewDetailLine\(detailWrap, '分组'/);
    assert.match(source, /appendViewDetailLine\(detailWrap, '排序'/);
    assert.match(source, /appendViewDetailLine\(detailWrap, '行高'/);
    assert.match(source, /appendViewDetailLine\(detailWrap, '冻结列'/);
    assert.match(source, /appendViewDetailLine\(detailWrap, '隐藏字段'/);
});
