'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.25.1 view settings panel UX refinements', () => {
    assert.match(source, /currentTitleText\.textContent = '当前视图';/);
    assert.match(source, /fbe-ws-current-status/);
    assert.match(source, /currentViewGlobalSaved \? '已保存全局' : '仅个人可见'/);
    assert.match(source, /saveViewBtn\.textContent = '保存当前视图';/);
    assert.match(source, /wsSaveBtn\.textContent = '保存当前视图';/);
    assert.match(source, /bodyHtml: '确认后会把当前视图（筛选、分组、排序、行高、字段显示等）保存为公共视图，并<span class="fbe-modal-highlight">同步给所有协作者，所有人都将看到此视图<\/span>。<br><br>如非必要，请不要保存。'/);
    assert.match(source, /\.fbe-modal-highlight \{/);
    // Current view no longer repeats filter/group detail lines.
    assert.doesNotMatch(source, /appendViewDetailLine\(currentDetailEl, '筛选'/);
    assert.doesNotMatch(source, /appendViewDetailLine\(currentDetailEl, '分组'/);
    // Saved items gain extra spacing for separation.
    assert.match(source, /\.fbe-ws-quick-panel \.fbe-ws-list \{\s*max-height: 320px;[\s\S]*?gap: 12px;/);
    assert.match(source, /#\$\{UI_ROOT_ID\} \.fbe-ws-item \{\s*display: grid;[\s\S]*?padding: 9px 10px;/);
});