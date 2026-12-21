'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.30.10 renders date filter keywords in Chinese', () => {
    const parts = helpers.filterConditionParts([
        { fieldId: 'f1', fieldType: 5, operator: 'is', value: 'Today' },
        { fieldId: 'f2', fieldType: 5, operator: 'is', value: ['TheLastWeek'] },
        { fieldId: 'f3', fieldType: 5, operator: 'is', value: ['TheNextMonth'] },
        { fieldId: 'f4', fieldType: 5, operator: 'is', value: ['ExactDate', '1767225600000'] },
    ], { f1: '日期', f2: '本月第一天', f3: '到期', f4: '截止' });

    assert.deepEqual(parts.map(p => p.value), ['今天', '过去七天内', '未来三十天内', '具体日期（2026/01/01）']);

    // Date keywords are always localized, regardless of field type.
    const textParts = helpers.filterConditionParts([
        { fieldId: 'f5', fieldType: 1, operator: 'is', value: ['Today'] },
    ], { f5: '文本列' });
    assert.equal(textParts[0].value, '今天');

    // Snapshot names use the Chinese wording too.
    assert.equal(
        helpers.summarizeFilterSnapshot([{ fieldId: 'f1', fieldType: 5, operator: 'is', value: 'Today' }], { f1: '日期' }),
        '日期 等于 今天'
    );
});

test('v0.30.10 field type helper starts collapsed and offers a full type guide modal', () => {
    // Collapsed on every mount (no persisted expanded state).
    assert.match(source, /let fieldHelperExpanded = false;/);
    assert.doesNotMatch(source, /writeStorage\(FIELD_HELPER_EXPANDED_KEY/);

    // Guide entry + modal.
    assert.match(source, /guideBtn\.className = 'fbe-field-type-guide-btn';/);
    assert.match(source, /function openFieldTypeGuideModal\(\)/);
    assert.match(source, /helper\.append\(headRow, body\);/);
    assert.match(source, /https:\/\/www\.feishu\.cn\/hc\/zh-CN\/articles\/541575577400/);
    assert.match(source, /fbe-ftg-item-example/);
});