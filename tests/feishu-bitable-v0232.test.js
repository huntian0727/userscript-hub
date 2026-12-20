'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.23.2 filter panel toggle: placed after the filter header title and controls hidden-field filtering', () => {
    assert.equal(helpers.DEFAULT_SETTINGS.filterOnlyVisibleFields, true);
    assert.match(source, /FILTER_HIDE_HIDDEN_FIELDS_KEY = 'fbe_filter_hide_hidden_fields_v1'/);
    assert.match(source, /function ensureFilterVisibleFieldsToggle\(panel\)/);
    assert.match(source, /\.bitable-intelligent-filter__title/);
    assert.match(source, /fbe-filter-visible-toggle/);
    assert.match(source, /fbe-filter-visible-switch/);
    assert.match(source, /setAttribute\('role', 'switch'\)/);
    assert.match(source, /setAttribute\('aria-checked', String\(filterHideHiddenFields\)\)/);
    assert.match(source, /filterHideHiddenFields = !filterHideHiddenFields/);
    assert.match(source, /writeStorage\(FILTER_HIDE_HIDDEN_FIELDS_KEY, filterHideHiddenFields\)/);
    assert.match(source, /let filterHideHiddenFields = readStorage\(FILTER_HIDE_HIDDEN_FIELDS_KEY, true\) !== false/);
    // Toggle off restores the native dropdown; toggle on re-enables the visible-only picker.
    assert.match(source, /if \(!filterHideHiddenFields\) \{\s*teardownFilterFieldPickers\(\);/);
    assert.match(source, /if \(!settings\.filterOnlyVisibleFields \|\| !filterHideHiddenFields \|\| !root \|\| !root\.isConnected\) return;/);
    assert.match(source, /function teardownFilterOnlyVisibleFieldsUI\(\)/);
});
