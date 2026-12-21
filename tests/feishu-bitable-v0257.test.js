'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.25.7 keeps bottom toast visible for at least 3000ms', () => {
    assert.match(source, /function showFbeToast\(message, duration = 3000, undoAction = null\)/);
    for (const match of source.matchAll(/showFbeToast\([^;]+?,\s*(\d+)\s*[,)]/g)) {
        assert.ok(Number(match[1]) >= 3000, `toast duration ${match[1]}ms should be >= 3000ms: ${match[0]}`);
    }
});
