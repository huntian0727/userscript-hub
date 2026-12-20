'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.24.3 filter snapshots belong only to their own table; legacy unbound snapshots are hidden', () => {
    assert.equal(helpers.doesFilterSnapshotBelongToTable({ tableKey: 'baseA|T', tableId: 'T' }, 'baseA|T', 'T'), true);
    assert.equal(helpers.doesFilterSnapshotBelongToTable({ tableKey: 'baseA|T2', tableId: 'T2' }, 'baseA|T', 'T'), false);
    assert.equal(helpers.doesFilterSnapshotBelongToTable({ tableKey: 'wikiToken|T', tableId: 'T' }, 'baseToken|T', 'T'), true);
    assert.equal(helpers.doesFilterSnapshotBelongToTable({ tableId: 'T' }, 'other|T2', 'T'), true);
    assert.equal(helpers.doesFilterSnapshotBelongToTable({ tableId: 'T2' }, 'baseA|T', 'T'), false);
    assert.equal(helpers.doesFilterSnapshotBelongToTable({ name: 'legacy' }, 'baseA|T', 'T'), false);
    assert.equal(helpers.doesFilterSnapshotBelongToTable(null, 'baseA|T', 'T'), false);

    // Validation also rejects legacy snapshots that cannot be attributed to the current table.
    const legacy = { id: 's1', name: '旧快照', filterInfo: { conjunction: 'and', conditions: [{ fieldId: 'f1', operator: 'is', value: 'x' }] } };
    const res = helpers.validateFilterSnapshotForTable(legacy, 'baseA|T', 'T', { f1: { id: 'f1' } }, '');
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'cross-table');
});

test('v0.24.3 filter panel renders only current table snapshots and no other-table wording', () => {
    assert.match(source, /function doesFilterSnapshotBelongToTable\(snapshot, currentTableKey = '', currentTableId = ''\)/);
    assert.match(source, /title\.textContent = `我的筛选（仅筛选条件 · 本表 \$\{visibleSnapshots\.length\}）`;/);
    assert.doesNotMatch(source, /其他表 \$\{hiddenOtherCount\}/);
    assert.doesNotMatch(source, /hiddenOtherCount/);
    assert.match(source, /const visibleSnapshots = filterSnapshots\.filter\(item => \{[\s\S]*?return doesFilterSnapshotBelongToTable\(item, currentTableKey, currentTableId\);/);
    assert.match(source, /const existingIndex = filterSnapshots\.findIndex\(item =>\s*doesFilterSnapshotBelongToTable\(item, tableKey, tableId\)/);
});
