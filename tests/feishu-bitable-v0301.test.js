'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.30.1 hides the two 只看显示 switches but keeps them always-on', () => {
    for (const key of ['fieldConfigOnlyVisible', 'filterOnlyVisibleFields']) {
        const item = helpers.FEATURE_LIST.find(f => f.key === key);
        assert.ok(item, `${key} should remain in FEATURE_LIST`);
        assert.equal(item.alwaysOn, true, `${key} should be marked alwaysOn`);
    }

    // Runtime forces these two on regardless of stored/preset settings.
    const prefs = helpers.normalizeBasePreferences({ fieldConfigOnlyVisible: false, filterOnlyVisibleFields: false });
    assert.equal(prefs.defaults.flags.fieldConfigOnlyVisible, true);
    assert.equal(prefs.defaults.flags.filterOnlyVisibleFields, true);

    // Menu row builder skips always-on entries (no switch rendered).
    assert.match(source, /if \(!item\.alwaysOn\) \{\s*list\.append\(createFeatureButton\(item\)\);\s*\}/);

    // Counts treat them like the existing always-on configBackup.
    assert.match(source, /const isAlwaysOn = Boolean\(item\.alwaysOn\);/);

    // Global command search no longer exposes toggles for always-on features.
    assert.match(source, /for \(const f of FEATURE_LIST\.filter\(f => !f\.alwaysOn\)\) \{/);
});