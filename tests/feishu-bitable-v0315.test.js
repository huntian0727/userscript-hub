'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

const conditions = [
    { fieldId: 'fldckuqeJf', operator: 'is', value: ['孙晓林'] },
    { fieldId: 'f2', operator: 'is', value: 'Today' },
];

test('v0.30.15 recovers saved field names for legacy snapshots from the snapshot name', () => {
    // 完整名称：两条条件的字段名都能还原。
    assert.deepEqual(
        helpers.parseSnapshotFieldNames('人员 等于 孙晓林 · 日期-修改 等于 Today', conditions),
        { fldckuqeJf: '人员', f2: '日期-修改' }
    );

    // 名称被截断时仍能还原（运算符之前的部分完整）。
    assert.deepEqual(
        helpers.parseSnapshotFieldNames('人员 等于 孙晓林 · 日期-修改 等于 TheLa…', conditions),
        { fldckuqeJf: '人员', f2: '日期-修改' }
    );

    // 取值里含分隔符导致无法安全对齐时，只还原能确认的部分，不错位。
    assert.deepEqual(
        helpers.parseSnapshotFieldNames('人员 等于 a · b', conditions),
        { fldckuqeJf: '人员' }
    );
    assert.equal(helpers.parseSnapshotFieldNames('A 等于 x · y · B 等于 z', conditions), null);

    // 已存字段名优先于名称解析。
    assert.deepEqual(
        helpers.resolveSnapshotFieldNames({
            name: '人员 等于 孙晓林 · 日期-修改 等于 Today',
            fieldNames: { fldckuqeJf: '负责人' },
            filterInfo: { conditions },
        }),
        { fldckuqeJf: '负责人', f2: '日期-修改' }
    );

    // 渲染层使用还原后的字段名，而不是回退到字段 ID。
    assert.match(source, /const storedNames = resolveSnapshotFieldNames\(item\);/);
    assert.match(source, /names\[fieldId\] = storedNames\[fieldId\] \|\| fieldId;/);
});