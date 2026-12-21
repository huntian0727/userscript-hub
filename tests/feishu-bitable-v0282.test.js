'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.28.2 uses 收藏 button wording for plugin favorites and adds direct open-plugin actions', () => {
    assert.doesNotMatch(source, /☆ 置顶|★ 已置顶|还没有置顶插件/);
    assert.match(source, /btn\.textContent = active \? '★ 已收藏' : '☆ 收藏';/);
    assert.match(source, /badge\.textContent = '收藏';/);
    assert.match(source, /unpinBtn\.textContent = '★ 已收藏';/);
    assert.match(source, /openPanelBtn\.textContent = '打开插件';/);
    assert.match(source, /await ensurePluginPanelOpen\(\)/);
    assert.match(source, /async function launchFavoriteFromCard\(favorite\)/);
    assert.match(source, /openBtn\.textContent = '打开';/);
    assert.match(source, /className = 'fbe-plugin-open-btn'/);
});
