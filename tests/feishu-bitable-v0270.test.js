'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.27.0 launcher entry uses frosted 小助手 pill with sparkles icon and top-right reset', () => {
    assert.match(source, /const POSITION_KEY = 'fbe_launcher_position_v2';/);
    assert.match(source, /const left = hasSaved \? b\.maxLeft \* launcherPosition\.x : Math\.max\(0, b\.maxLeft - 16\);/);
    assert.match(source, /const top = hasSaved \? b\.maxTop \* launcherPosition\.y : Math\.min\(56, b\.maxTop\);/);
    assert.match(source, /<span class="fbe-launcher-label">小助手<\/span>/);
    assert.match(source, /class="fbe-launcher-ico"/);
    assert.match(source, /const BRAND_SPARKLE_SVG = '<svg /);
    assert.match(source, /\.fbe-launcher-btn \{[\s\S]*?backdrop-filter: blur\(22px\) saturate\(180%\);/);
    assert.match(source, /right: calc\(100% \+ 8px\);/);
});

test('v0.27.0 applies Apple HIG Liquid Glass dual-layer style, green switches, and scoped dark mode', () => {
    assert.match(source, /--hig-green: #28a745;/);
    assert.match(source, /--hig-green: #30d158;/);
    assert.match(source, /@media \(prefers-color-scheme: dark\) \{\s*#\$\{UI_ROOT_ID\} \{/);
    assert.match(source, /@media \(prefers-color-scheme: dark\) \{\s*\.fbe-ws-quick-panel \{/);
    assert.match(source, /\.fbe-feature-list \{[\s\S]*?border-radius: 14px;[\s\S]*?background: var\(--hig-bg-cell\);/);
    assert.match(source, /\.fbe-feature-icon\.cat-view \{/);
    assert.match(source, /\.fbe-feature-icon\.cat-pro \{/);
    assert.match(source, /sectionCounts\.set\(category\.key, sectionCount\)/);
    assert.match(source, /class="fbe-panel-cards"|panelCards\.className = 'fbe-panel-cards'/);
    assert.match(source, /cardEl\.dataset\.cardFor = key;/);
    assert.doesNotMatch(source, /createElementNS\(/);
    // Ensure old duplicate .fbe-tabs override was removed.
    assert.doesNotMatch(source, /#\$\{UI_ROOT_ID\} \.fbe-tabs \{\s*gap: 2px;\s*padding: 2px;\s*\}/);
});
