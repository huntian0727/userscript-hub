'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.23.1 personal filter chip mounts right after the toolbar fill-color button', () => {
    assert.match(source, /function mountPersonalFilterChip\(wrap\)/);
    assert.match(source, /\.bitable-toolbar \.toolbar-color-wrapper/);
    assert.match(source, /#base_view_color_toolbar_entry/);
    assert.match(source, /colorWrapper\.insertAdjacentElement\('afterend', wrap\)/);
    assert.match(source, /wrap\.dataset\.statusText = statusText \|\| '';\s*mountPersonalFilterChip\(wrap\);/);
    // Fallback placement stays available when the toolbar fill entry is missing.
    assert.match(source, /\.bitable-view-tab-bar/);
});
