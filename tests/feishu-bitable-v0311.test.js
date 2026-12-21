'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.30.11 keeps the saved field name for deleted fields and marks them', () => {
    // Parts carry fieldId + deleted flag.
    const parts = helpers.filterConditionParts([
        { fieldId: 'fldA', fieldType: 5, operator: 'is', value: 'Today' },
        { fieldId: 'fldB', fieldType: 5, operator: 'is', value: 'Today' },
    ], { fldA: '负责人', fldB: '已删字段' }, new Set(['fldB']));
    assert.equal(parts[0].deleted, false);
    assert.equal(parts[1].deleted, true);
    assert.equal(parts[1].field, '已删字段');

    // Render falls back to the name captured at save time instead of the raw field id.
    assert.match(source, /names\[fieldId\] = cleanText\(item\.fieldNames\?\.\[fieldId\] \|\| ''\) \|\| fieldId;/);
    assert.match(source, /if \(hasFieldMap\) deletedIds\.add\(fieldId\);/);

    // Deleted field renders red + strikethrough with an explicit （已删除） tag.
    assert.match(source, /fieldEl\.className = part\.deleted[\s\S]*?'fbe-filter-cond-field is-deleted'/);
    assert.match(source, /tagEl\.className = 'fbe-filter-cond-deleted-tag';/);
    assert.match(source, /tagEl\.textContent = '（已删除）';/);
    assert.match(source, /\.fbe-filter-cond-field\.is-deleted \{[\s\S]*?text-decoration: line-through;/);
    assert.match(source, /\.fbe-filter-cond-deleted-tag \{[\s\S]*?color: #ff3b30;/);

    // Saved snapshots keep the field-name map so it survives reloads and backups.
    const normalized = helpers.normalizeFilterSnapshots([{
        id: 'x',
        name: 'n',
        filterInfo: { conjunction: 'and', conditions: [{ fieldId: 'f1', operator: 'is', value: ['a'] }] },
        fieldNames: { f1: '人员', f2: '' },
    }]);
    assert.deepEqual(normalized[0].fieldNames, { f1: '人员' });
});