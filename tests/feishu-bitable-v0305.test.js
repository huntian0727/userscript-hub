'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.30.5 caps tab panels so switching tabs (esp. 工具) never stretches the menu', () => {
    // The tab panel is height-limited and scrolls internally instead of growing the menu.
    assert.match(source, /\.fbe-tab-panel \{[\s\S]*?height: clamp\(140px, calc\(100vh - 295px\), 420px\);/);
    assert.match(source, /\.fbe-tab-panel \{[\s\S]*?overflow-y: auto;/);
});