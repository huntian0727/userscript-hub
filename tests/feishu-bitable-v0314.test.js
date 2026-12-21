'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.30.14 keeps grouped-view fills visible instead of dropping the overlay', () => {
    // 分组视图不再用「最后一行」收紧数据区底边，避免边界塌陷导致整层不绘制。
    assert.doesNotMatch(source, /findLastValidRow/);
    assert.match(source, /分组视图：末行边界不可靠/);

    // 分组视图读取行/单元格矩形时不容错中断，避免异常把整层覆盖物移除。
    assert.match(source, /const rowRead = grouped \? safeReadGridRowRect : readGridRowRect;/);
    assert.match(source, /const readCellRect = \(row, col\) => \{/);
    assert.match(source, /collectVisibleRows\(grid, headerHeight, dataBottom, rowUpperBound, rowRead\)/);

    // 未分组视图仍保留「布局失效即移除覆盖层」的保护。
    assert.match(source, /if \(!grouped\) return grid\.getCellRect\(\{ row, col \}\);/);
});