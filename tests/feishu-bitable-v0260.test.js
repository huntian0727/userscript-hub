'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.29.4 toolbar view-settings trigger stays clean without dot/badge and waits for real toolbar without duplicates', () => {
    assert.match(source, /btnLabel\.textContent = '视图设置';/);
    assert.match(source, /fbe-ws-fab-icon/);
    assert.match(source, /fbe-ws-fab-caret/);
    assert.match(source, /btn\.append\(iconWrap, btnLabel, caretWrap\);/);
    assert.doesNotMatch(source, /fbe-ws-fab-dot/);
    assert.doesNotMatch(source, /fbe-ws-fab-badge/);
    assert.match(source, /\.fbe-ws-fab-btn\.is-unsaved \{/);
    assert.match(source, /btn\.classList\.toggle\('is-unsaved', !currentViewGlobalSaved\);/);
    assert.match(source, /btn\.dataset\.fbeMountPending = '1';/);
    assert.match(source, /\.fbe-ws-fab-btn\[data-fbe-mount-pending="1"\] \{\s*display: none !important;\s*\}/);
    const fnStart = source.indexOf('function mountWorkStateQuickButton(btn)');
    const fnEnd = source.indexOf('function scheduleWorkStateQuickButtonMount()');
    const mountFn = source.slice(fnStart, fnEnd);
    assert.doesNotMatch(mountFn, /bitable-view-tab-bar/);
    assert.match(mountFn, /for \(const stale of document\.querySelectorAll\('\.fbe-ws-fab-btn'\)\) \{\s*if \(stale !== btn\) stale\.remove\(\);/);
    // Avoid createElementNS so button mounts cleanly in lightweight DOM environments.
    assert.doesNotMatch(source, /createElementNS\(/);
});
