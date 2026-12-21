'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.25.4 omits detail lines under current view', () => {
    assert.doesNotMatch(source, /currentDetailEl/);
    assert.doesNotMatch(source, /function renderCurrentViewDetail\(/);
    assert.match(source, /currentBlock\.append\(currentTitle, currentActions\);/);
});
