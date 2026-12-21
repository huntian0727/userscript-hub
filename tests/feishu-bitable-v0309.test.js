'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.30.9 renders each saved condition as field / operator / value with refined typography', () => {
    const parts = helpers.filterConditionParts([
        { fieldId: 'f1', operator: 'is', value: ['孙晓林'] },
        { fieldId: 'f2', operator: 'contains', value: ['a', 'b'] },
    ], { f1: '人员', f2: '上月计算' });
    assert.deepEqual(parts, [
        { fieldId: 'f1', field: '人员', operator: '等于', value: '孙晓林', deleted: false },
        { fieldId: 'f2', field: '上月计算', operator: '包含', value: 'a、b', deleted: false },
    ]);

    // Structured DOM: one row per condition, three styled segments.
    assert.match(source, /nameEl\.className = 'fbe-filter-snapshot-name';/);
    assert.match(source, /condEl\.className = 'fbe-filter-cond';/);
    assert.match(source, /fieldEl\.className = part\.deleted/);
    assert.match(source, /fbe-filter-cond-field/);
    assert.match(source, /opEl\.className = 'fbe-filter-cond-op';/);
    assert.match(source, /valEl\.className = 'fbe-filter-cond-val';/);

    // Typography: smaller base size, muted operator, semibold field, dashed separators.
    assert.match(source, /\.fbe-filter-cond \{[\s\S]*?font-size: 12\.5px;/);
    assert.match(source, /\.fbe-filter-cond-field \{[\s\S]*?font-weight: 600;/);
    assert.match(source, /\.fbe-filter-cond-op \{[\s\S]*?color: #8e8e93;/);
    assert.match(source, /\.fbe-filter-cond-val \{[\s\S]*?overflow-wrap: anywhere;/);

    // Plain-text blob rendering is gone.
    assert.doesNotMatch(source, /white-space: pre-line;/);
});