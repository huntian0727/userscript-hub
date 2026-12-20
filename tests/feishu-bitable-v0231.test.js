'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.25.0 view settings button docks right after the toolbar fill-color button', () => {
    assert.match(source, /function mountWorkStateQuickButton\(btn\)/);
    assert.match(source, /\.bitable-toolbar \.toolbar-color-wrapper/);
    assert.match(source, /#base_view_color_toolbar_entry/);
    assert.match(source, /colorWrapper\.insertAdjacentElement\('afterend', btn\)/);
    // View settings trigger still mounts after toolbar fill button.
    assert.match(source, /mountWorkStateQuickButton\(btn\)/);
});