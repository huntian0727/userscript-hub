'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.23.3 feature module toggles use sliding switch visuals', () => {
    assert.match(source, /\.fbe-feature-pill \{[\s\S]*?width: 38px;[\s\S]*?height: 22px;[\s\S]*?border-radius: 999px;/);
    assert.match(source, /\.fbe-feature-pill::after \{[\s\S]*?border-radius: 50%;/);
    assert.match(source, /\.fbe-feature-btn\.is-on \.fbe-feature-pill::after \{[\s\S]*?transform: translateX\(16px\);/);
    assert.match(source, /entry\.pill\.title = active \? '点击关闭' : '点击开启';/);
    assert.doesNotMatch(source, /entry\.pill\.textContent = active \? '开' : '关'/);
    assert.match(source, /pill\.setAttribute\('aria-checked'/);
});
