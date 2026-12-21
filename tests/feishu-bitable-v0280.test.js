'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.28.0 consolidates 6 tabs into 4 cohesive tabs with flexible auto-column layout', () => {
    assert.deepEqual(
        helpers.FEATURE_CATEGORIES.map(c => [c.key, c.label]),
        [
            ['view', '视图'],
            ['field', '字段'],
            ['personal', '个人'],
            ['tools', '工具'],
        ]
    );
    assert.match(source, /\.fbe-tabs \{\s*display: grid;\s*grid-auto-flow: column;\s*grid-auto-columns: minmax\(0, 1fr\);/);
    assert.doesNotMatch(source, /grid-template-columns: repeat\(6, minmax\(0, 1fr\)\);/);
});

test('v0.28.0 maps every feature to an aligned tab and collapsible group', () => {
    const validCategories = new Set(helpers.FEATURE_CATEGORIES.map(c => c.key));
    const groupByKey = new Map(helpers.FEATURE_GROUPS.map(g => [g.key, g]));
    assert.equal(helpers.FEATURE_GROUPS.length, 10);

    for (const item of helpers.FEATURE_LIST) {
        assert.ok(validCategories.has(item.category), `${item.key} has valid category`);
        const grp = groupByKey.get(item.group);
        assert.ok(grp, `${item.key} references existing group ${item.group}`);
        assert.equal(grp.category, item.category, `${item.key} category matches its group category`);
    }

    const byKey = Object.fromEntries(helpers.FEATURE_LIST.map(f => [f.key, f]));
    assert.equal(byKey.workStateSnapshots.category, 'view');
    assert.equal(byKey.recordDetailEnhance.category, 'view');
    assert.equal(byKey.pluginFavorites.category, 'personal');
    assert.equal(byKey.schemaExport.category, 'tools');
    assert.equal(byKey.schemaDiff.category, 'tools');
    assert.equal(byKey.configBackup.category, 'tools');
    assert.equal(byKey.configBackup.alwaysOn, true);

    assert.match(source, /const GROUP_COLLAPSE_KEY = 'fbe_group_collapse_v1';/);
    assert.match(source, /className = 'fbe-group-header'/);
    assert.match(source, /className = 'fbe-group-body'/);
    assert.match(source, /writeStorage\(GROUP_COLLAPSE_KEY, groupCollapseMap\);/);
});
