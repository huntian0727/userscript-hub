'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.23.0 filterOnlyVisibleFields: builder keeps only view-visible fields in view order', () => {
    const snap = {
        fields: {
            f1: { name: '字段A', type: 1 },
            f2: { name: '字段B', type: 2 },
            f3: { name: '字段C', type: 3 },
        },
        activeView: { getVisibleFields: () => ['f2', 'f1'] },
    };
    const out = helpers.buildFilterFieldPickerOptions(snap);
    assert.deepEqual(out.options.map(o => o.id), ['f2', 'f1']);
    assert.deepEqual(out.options.map(o => o.name), ['字段B', '字段A']);
    assert.equal(out.totalCount, 3);
    assert.equal(out.hiddenCount, 1);

    // Fallback to activeViewVisibleFields when getVisibleFields is unavailable
    const out2 = helpers.buildFilterFieldPickerOptions({
        fields: { f1: { name: '字段A' }, f2: { name: '字段B' } },
        ams: { activeViewVisibleFields: ['f2'] },
    });
    assert.deepEqual(out2.options.map(o => o.id), ['f2']);
    assert.equal(out2.hiddenCount, 1);

    // No visibility info -> keep all fields and report zero hidden
    const out3 = helpers.buildFilterFieldPickerOptions({
        fields: { f1: { name: '字段A' }, f2: { name: '字段B' } },
    });
    assert.deepEqual(out3.options.map(o => o.id), ['f1', 'f2']);
    assert.equal(out3.hiddenCount, 0);

    // Duplicate / missing field ids are ignored
    const out4 = helpers.buildFilterFieldPickerOptions({
        fields: { f1: { name: '字段A' }, f2: { name: '字段B' } },
        activeView: { getVisibleFields: () => ['f2', 'f2', 'missing', ''] },
    });
    assert.deepEqual(out4.options.map(o => o.id), ['f2']);
    assert.equal(out4.hiddenCount, 1);
});

test('v0.23.0 filterOnlyVisibleFields: enabled in all presets and wired into filter field dropdown', () => {
    const item = helpers.FEATURE_LIST.find(f => f.key === 'filterOnlyVisibleFields');
    assert.ok(item, 'feature entry should exist');
    assert.equal(item.label, '筛选字段只看显示');
    assert.equal(item.category, 'view');

    for (const presetKey of ['lite', 'standard', 'pro']) {
        const preset = helpers.FEATURE_PRESETS.find(p => p.key === presetKey);
        assert.ok(preset.keys.includes('filterOnlyVisibleFields'), `${presetKey} should include filterOnlyVisibleFields`);
        assert.equal(helpers.buildPresetSettings(presetKey).filterOnlyVisibleFields, true);
    }

    assert.match(source, /bitable-auto-test--condition-field-options/);
    assert.match(source, /fbe-filter-field-picker/);
    assert.match(source, /fbe-filter-field-native-hidden/);
    assert.match(source, /function scanFilterFieldPickers\(/);
    assert.match(source, /function scheduleFilterFieldPickerScan\(/);
    assert.match(source, /function teardownFilterFieldPickers\(/);
});
