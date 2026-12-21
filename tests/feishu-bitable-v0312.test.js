'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

// 模拟开启「分组」后的网格：渲染行里夹着分组标题行。
function makeGroupedGrid() {
    const rows = [
        { kind: 'group', label: '分组 A' },
        { kind: 'record', recordId: 'rec1' },
        { kind: 'record', recordId: 'rec2' },
        { kind: 'group', label: '分组 B' },
        { kind: 'record', recordId: 'rec3' },
    ];
    const rowHeight = 32;
    const grid = {
        getCellRect({ row }) {
            if (!Number.isInteger(row) || row < 0 || row >= rows.length) return null;
            return { x: 0, y: row * rowHeight, width: 100, height: rowHeight };
        },
    };
    const src = {
        isGrouped: true,
        getRecordIdByIndex(row) {
            return rows[row]?.kind === 'record' ? rows[row].recordId : undefined;
        },
    };
    return { grid, src, rows, rowHeight };
}

test('v0.30.12 maps rendered rows to records when the view is grouped', () => {
    const { grid, src, rowHeight } = makeGroupedGrid();
    const visibleRecords = ['rec1', 'rec2', 'rec3'];

    assert.equal(helpers.isGroupedGridSource(src), true);

    // 分组标题行没有记录 ID；记录行按渲染行号解析，而不是 visibleRecords 下标。
    assert.equal(helpers.resolveRenderedRowRecordId(src, visibleRecords, 0, true), null);
    assert.equal(helpers.resolveRenderedRowRecordId(src, visibleRecords, 1, true), 'rec1');
    assert.equal(helpers.resolveRenderedRowRecordId(src, visibleRecords, 4, true), 'rec3');

    // 未分组时仍按 visibleRecords 下标解析。
    assert.equal(helpers.resolveRenderedRowRecordId({ isGrouped: false }, visibleRecords, 0, false), 'rec1');

    // 命中测试落在正确的渲染行上。
    assert.equal(helpers.findRowAtY(grid, rowHeight * 1 + 5, helpers.getRenderedRowUpperBound(3)), 1);
    assert.equal(helpers.findRowAtY(grid, rowHeight * 3 + 5, helpers.getRenderedRowUpperBound(3)), 3);
    assert.equal(helpers.findRowAtY(grid, rowHeight * 9, helpers.getRenderedRowUpperBound(3)), -1);

    // 视口内行收集跳过越界行。
    const visible = helpers.collectVisibleRows(grid, 0, rowHeight * 3, helpers.getRenderedRowUpperBound(3));
    assert.deepEqual(visible.map(v => v.row), [0, 1, 2]);
    assert.equal(helpers.findFirstRecordRow(grid, src, visibleRecords, true, helpers.getRenderedRowUpperBound(3)), 1);
});

test('v0.30.12 keeps layout failures visible so stale overlays are dropped', () => {
    // 渲染层读取行矩形时保留异常信号（外层 catch 会移除旧覆盖层）。
    assert.throws(() => helpers.readGridRowRect({ getCellRect: () => { throw new Error('layout changed'); } }, 0));
    // 事件/几何路径使用安全读取，不抛错。
    assert.equal(helpers.safeReadGridRowRect({ getCellRect: () => { throw new Error('layout changed'); } }, 0), null);
});

test('v0.30.12 no longer bails out when the grid source is grouped', () => {
    assert.doesNotMatch(source, /if \(src\.isGrouped \|\| src\.isHierarchyValid\?\.\(\)\) return null;/);
    assert.match(source, /const grouped = isGroupedGridSource\(src\);/);
    assert.match(source, /resolveRenderedRowRecordId\(src, visibleRecords, row, grouped\)/);
    assert.match(source, /collectVisibleRows\(grid, headerHeight, dataBottom, rowUpperBound, rowRead\)/);
});