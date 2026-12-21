'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.27.1 removes OS prefers-color-scheme media queries and tracks Feishu page theme', () => {
    assert.doesNotMatch(source, /prefers-color-scheme/);
    assert.match(source, /function detectFeishuPageTheme\(\)/);
    assert.match(source, /function syncFeishuPageTheme\(\)/);
    assert.match(source, /function ensureFeishuThemeObserver\(\)/);
    assert.match(source, /#\$\{UI_ROOT_ID\}\[data-fbe-theme="dark"\] \{/);
    assert.match(source, /\.fbe-ws-fab-btn\[data-fbe-theme="dark"\] \{/);
    assert.match(source, /#\$\{UI_ROOT_ID\}\[data-fbe-theme="dark"\] \.fbe-ws-quick-panel \{/);
    assert.match(source, /#\$\{UI_ROOT_ID\}\[data-fbe-theme="dark"\] \.fbe-ws-item \{/);
});

test('v0.27.1 resolveThemeFromSignals prioritizes Feishu attributes/classes and background luminance', () => {
    assert.equal(helpers.resolveThemeFromSignals({ attrs: ['dark'], bgColors: ['rgb(255, 255, 255)'] }), 'dark');
    assert.equal(helpers.resolveThemeFromSignals({ attrs: ['light'], bgColors: ['rgb(20, 20, 20)'] }), 'light');
    assert.equal(helpers.resolveThemeFromSignals({ classes: ['foo ud__theme--dark bar'] }), 'dark');
    assert.equal(helpers.resolveThemeFromSignals({ classes: ['theme-light'] }), 'light');
    assert.equal(helpers.resolveThemeFromSignals({ bgColors: ['rgba(0, 0, 0, 0)', 'rgb(24, 24, 28)'] }), 'dark');
    assert.equal(helpers.resolveThemeFromSignals({ bgColors: ['transparent', '#ffffff'] }), 'light');
    assert.equal(helpers.resolveThemeFromSignals({}), 'light');
});

test('v0.27.1 parseColorLuminanceWithAlpha ignores transparent colors', () => {
    assert.equal(helpers.parseColorLuminanceWithAlpha('transparent'), null);
    assert.equal(helpers.parseColorLuminanceWithAlpha('rgba(0, 0, 0, 0)'), null);
    assert.equal(helpers.parseColorLuminanceWithAlpha('rgba(10, 10, 10, 0.02)'), null);
    assert.ok(helpers.parseColorLuminanceWithAlpha('rgb(20, 20, 24)') < 30);
    assert.ok(helpers.parseColorLuminanceWithAlpha('#f2f2f7') > 235);
});
