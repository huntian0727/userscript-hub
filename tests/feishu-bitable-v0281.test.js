'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.28.1 replaces field config 只看显示 button with 只看显示字段 sliding switch', () => {
    assert.doesNotMatch(source, /fbe-only-visible-btn/);
    assert.doesNotMatch(source, /✓ 只看显示/);
    assert.match(source, /className = 'fbe-field-filter-toggle'/);
    assert.match(source, /label\.className = 'fbe-filter-visible-toggle-label';\s*label\.textContent = '只看显示字段';/);
    assert.match(source, /button\.className = 'fbe-filter-visible-switch';/);
    assert.match(source, /button\.setAttribute\('role', 'switch'\);/);
    assert.match(source, /button\.setAttribute\('aria-label', '只看显示字段'\);/);
    assert.match(source, /button\.setAttribute\('aria-checked', 'false'\);/);
    assert.match(source, /toggle\.classList\.toggle\('is-active', state\.onlyVisible\);/);
    assert.match(source, /\.fbe-field-filter-bar\[data-fbe-theme="dark"\]/);
    assert.match(source, /只看显示\(\?:字段\)\?/);
    assert.match(source, /document\.querySelectorAll\?\.\('\.fbe-field-filter-bar'\)/);
});
