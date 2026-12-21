'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.25.0 view state detail renders explicit filter/sort/group/layout/hidden content', () => {
    const detail = helpers.buildViewStateDetail({
        filterInfo: { conjunction: 'and', conditions: [{ fieldId: 'f1', operator: 'contains', value: 'ABC' }, { fieldId: 'f2', operator: 'isEmpty' }] },
        sortInfo: [{ fieldId: 'f1', desc: true }],
        group: [{ fieldId: 'f3', desc: false }],
        hiddenFieldIds: ['f2', 'f4'],
        rowHeightLevel: 2,
        frozenColCount: 1,
    }, { f1: '项目名称', f2: '备注', f3: '中心', f4: '金额' });

    assert.deepEqual(detail.filterLines, ['项目名称 包含 ABC', '备注 为空']);
    assert.deepEqual(detail.sortLines, ['项目名称 降序']);
    assert.deepEqual(detail.groupLines, ['中心 升序']);
    assert.equal(detail.rowHeightLevel, 2);
    assert.equal(detail.frozenColCount, 1);
    assert.deepEqual(detail.hiddenFields, ['备注', '金额']);
});

test('v0.25.0 view settings panel: current/saved sections, apply to global, undo, per-view scope', () => {
    assert.match(source, /titleEl\.textContent = '🎛 视图设置';/);
    assert.match(source, /currentTitleText\.textContent = '当前视图';/);
    assert.match(source, /'保存当前视图'/);
    assert.match(source, /'应用到全局'/);
    assert.match(source, /'撤销'/);
    assert.match(source, /title: '应用到全局'/);
    assert.match(source, /label: '确认应用', variant: 'danger'/);
    assert.match(source, /如非必要，请不要保存/);
    assert.match(source, /fbe-modal-highlight/);
    assert.match(source, /同步给所有协作者，所有人都将看到此视图/);
    assert.match(source, /currentStatus\.textContent = currentViewGlobalSaved \? '已保存全局' : '仅个人可见';/);
    assert.match(source, /function applyUndoViewSnapshot\(\)/);
    assert.match(source, /function captureUndoViewSnapshot\(\)/);
    assert.match(source, /function applyViewSettingEntry\(entry\)/);
    assert.match(source, /function getCurrentViewSettingsKey\(/);
    assert.match(source, /function setCurrentViewSettingsList\(/);
    assert.doesNotMatch(source, /savedCount\.textContent/);
    assert.match(source, /'应用'/);
    assert.match(source, /'删除'/);
});

test('v0.25.0 keeps independent filter snapshots while view settings use view-scoped storage', () => {
    assert.match(source, /\[key\]: \[entry, \.\.\.curList\]\.slice\(0, 30\)/);
    assert.match(source, /const key = getCurrentViewSettingsKey\(snap\)/);
    // Independent "我的筛选" feature remains intact.
    assert.match(source, /fbe_filter_snapshots_v1/);
    assert.match(source, /function captureCurrentFilterSnapshot\(\)/);
});