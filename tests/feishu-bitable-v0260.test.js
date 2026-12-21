'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.26.0 upgrades toolbar view-settings trigger to labeled icon button with unsaved state', () => {
    assert.match(source, /btnLabel\.textContent = '视图设置';/);
    assert.match(source, /fbe-ws-fab-icon/);
    assert.match(source, /fbe-ws-fab-dot/);
    assert.match(source, /fbe-ws-fab-caret/);
    assert.match(source, /\.fbe-ws-fab-btn\.is-unsaved \{/);
    assert.match(source, /btn\.classList\.toggle\('is-unsaved', !currentViewGlobalSaved\);/);
    assert.match(source, /unsavedDot\.hidden = currentViewGlobalSaved;/);
    // Avoid createElementNS so button mounts cleanly in lightweight DOM environments.
    assert.doesNotMatch(source, /createElementNS\(/);
});
