'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.30.13 keeps grouped-view fills inside real cells', () => {
    // 整列色带按记录行分段绘制，不压分组标题行与空白区。
    assert.match(source, /if \(grouped\) \{[\s\S]*?for \(const rect of rowRectById\.values\(\)\) \{/);
    assert.match(source, /分组视图：整列色带只覆盖真实记录行/);

    // 只有列标记时，分组视图也会收集视口行用于分段绘制。
    assert.match(source, /if \(counts\.rows \|\| counts\.cells \|\| \(grouped && counts\.cols\)\) \{/);
});