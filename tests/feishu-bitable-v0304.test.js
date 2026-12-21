'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.30.4 makes 问题反馈 red and swaps footer order (使用说明 left, 问题反馈 right)', () => {
    // 问题反馈 is styled red inline.
    assert.match(source, /feedbackBtn\.style\.cssText = '[^']*color:#e5484d;[^']*';/);

    // Footer order: 使用说明 first (left), 问题反馈 second (right).
    assert.match(source, /footerLinks\.append\(helpLink, feedbackBtn\);/);

    // Both links still present and unchanged otherwise.
    assert.match(source, /helpLink\.textContent = '使用说明';/);
    assert.match(source, /feedbackBtn\.textContent = '问题反馈';/);
});