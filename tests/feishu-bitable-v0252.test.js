'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.25.2 drops redundant view-name prefix on saved views and strengthens card separation', () => {
    assert.match(source, /const defaultName = \(badges\.length \? badges\.join\(' \/ '\) : '默认视图'\)\.slice\(0, 50\);/);
    assert.doesNotMatch(source, /const defaultName = `\$\{cleanText\(snap\.activeView\?\.name \|\| '视图'\)\} · \$\{badges\.join\('\/'\)\}`/);
    assert.match(source, /n\.startsWith\(`\$\{activeViewName\} · `\)/);
    assert.match(source, /n\.replace\(\/\^表格\\s\*·\\s\*\/, ''\)/);
    assert.match(source, /#\$\{UI_ROOT_ID\} \.fbe-ws-item \{\s*display: grid;[\s\S]*?border: 1px solid #d0d3d6;[\s\S]*?background: #f7f8fa;/);
    assert.match(source, /#\$\{UI_ROOT_ID\} \.fbe-ws-row-top \{[\s\S]*?border-bottom: 1px solid #e5e6eb;/);
    assert.match(source, /\.fbe-ws-quick-panel \.fbe-ws-list \{[\s\S]*?gap: 12px;[\s\S]*?padding: 2px 2px 4px;/);
});
