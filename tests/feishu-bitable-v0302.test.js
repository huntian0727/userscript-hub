'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.30.2 replaces 安装中心 footer link with 使用说明 pointing to internal Feishu doc', () => {
    // 安装中心 link is fully removed.
    assert.doesNotMatch(source, /hubLink/);
    assert.doesNotMatch(source, /textContent = '安装中心'/);

    // 使用说明 link points to the company-internal Feishu docx.
    assert.match(source, /helpLink\.href = 'https:\/\/baili-pharm\.feishu\.cn\/docx\/[A-Za-z0-9]+';/);
    assert.match(source, /helpLink\.textContent = '使用说明';/);
    assert.match(source, /helpLink\.className = 'fbe-hub-link';/);

    // 使用说明 on the left, 问题反馈 on the right.
    assert.match(source, /footerLinks\.append\(helpLink, feedbackBtn\);/);
    assert.match(source, /feedbackBtn\.textContent = '问题反馈';/);

    // Update-check error copy no longer references the removed 安装中心.
    assert.doesNotMatch(source, /点击安装中心|或点击安装中心/);
    assert.match(source, /当前环境无法检查更新，请前往内网更新地址手动更新。/);
});