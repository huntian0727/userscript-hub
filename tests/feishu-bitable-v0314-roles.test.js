'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.31.4 role organization model normalizes and orders custom roles', () => {
    assert.deepEqual(helpers.normalizeRoleOrg(null), { version: 1, enabled: true, order: [], folders: [] });

    const normalized = helpers.normalizeRoleOrg({
        enabled: false,
        order: ['rolA', 'rolA', ''],
        folders: [
            { id: 'a', name: '业务组', roles: ['rolB', 'rolB'] },
            { id: 'a', name: '重复 ID', roles: [] },
            { name: '', roles: ['x'] },
            null,
        ],
    });
    assert.equal(normalized.enabled, false);
    assert.deepEqual(normalized.order, ['rolA']);
    assert.equal(normalized.folders.length, 2);
    assert.deepEqual(normalized.folders[0].roles, ['rolB']);
    assert.notEqual(normalized.folders[0].id, normalized.folders[1].id);
});

test('v0.31.4 role organization model moves roles into folders and back', () => {
    const org = helpers.normalizeRoleOrg(null);

    assert.equal(helpers.createRoleFolder(org, '  '), null);
    const folder = helpers.createRoleFolder(org, '业务组');
    assert.ok(folder);
    assert.equal(helpers.createRoleFolder(org, '业务组'), null, '目录名不能重复');

    assert.equal(helpers.insertRoleIntoOrg(org, 'rolA', { type: 'folder', id: folder.id }), true);
    assert.equal(helpers.insertRoleIntoOrg(org, 'rolB', { type: 'folder', id: folder.id, index: 0 }), true);
    assert.equal(helpers.insertRoleIntoOrg(org, 'rolC', { type: 'root' }), true);
    assert.deepEqual(org.folders[0].roles, ['rolB', 'rolA']);
    assert.deepEqual(org.order, ['rolC']);

    helpers.insertRoleIntoOrg(org, 'rolA', { type: 'root', index: 0 });
    assert.deepEqual(org.folders[0].roles, ['rolB']);
    assert.deepEqual(org.order, ['rolA', 'rolC']);

    const layout = helpers.roleLayout(['rolB', 'rolA', 'rolC', 'rolNew'], org);
    assert.deepEqual(layout.folders[0].roles, ['rolB']);
    assert.deepEqual(layout.root, ['rolA', 'rolC', 'rolNew']);

    const synced = helpers.syncRoleOrg(org, ['rolB', 'rolA', 'rolC']);
    assert.equal(helpers.removeRoleFolder(synced, folder.id), true);
    assert.deepEqual(synced.folders, []);
    assert.deepEqual(synced.order, ['rolA', 'rolC', 'rolB']);
});

test('v0.31.4 role organization model reorders folders and toggles collapse', () => {
    const org = helpers.normalizeRoleOrg(null);
    const first = helpers.createRoleFolder(org, 'A');
    const second = helpers.createRoleFolder(org, 'B');

    assert.equal(helpers.moveRoleFolder(org, second.id, 0), true);
    assert.deepEqual(org.folders.map(item => item.name), ['B', 'A']);

    assert.equal(helpers.toggleRoleFolder(org, first.id), true);
    assert.equal(org.folders.find(item => item.id === first.id).collapsed, true);

    assert.equal(helpers.renameRoleFolder(org, first.id, 'B'), false, '目录名不能重复');
    assert.equal(helpers.renameRoleFolder(org, first.id, 'A2'), true);
});

test('v0.31.4 takes over the real Feishu custom-role list structure', () => {
    assert.doesNotMatch(source.split('==/UserScript==')[0], /\/admin\*/);
    assert.doesNotMatch(source, /pathname\.startsWith\('\/admin'\)/);

    assert.match(source, /const titleSelector = '\.bitable-perm-v2-role-menus-box__title\.custom-role-title';/);
    assert.match(source, /const rowSelector = '\.bitable-perm-v2-role-menu';/);
    assert.match(source, /const nameSelector = '\.bitable-perm-v2-role-menu-text-name';/);
    assert.match(source, /const moreSelector = '\.bitable-perm-v2-role-menu-more button';/);

    assert.match(source, /if \(node === title\) \{ afterTitle = true; continue; \}/);
    assert.match(source, /if \(\/\^rol\[A-Za-z0-9_-\]\+\$\/\.test\(cls\)\) return cls;/);
    assert.match(source, /box\.insertBefore\(host, rows\[0\]\.row\);/);

    assert.match(source, /more\.textContent = '⋯';/);
});

test('v0.31.4 folders drag to reorder, edit mode, no reset button', () => {
    // 目录可拖拽排序：拖目录到另一目录标题上按位置插入。
    assert.match(source, /drag = \{ kind: 'folder', id: folder\.id \};/);
    assert.match(source, /moveRoleFolder\(next, drag\.id, layout\.folders\.findIndex\(f => f\.id === folder\.id\) \+ \(before \? 0 : 1\)\);/);

    // 无「还原原生列表」回退入口。
    assert.doesNotMatch(source, /还原原生列表/);
    assert.doesNotMatch(source, /启用角色排序与目录/);

    // 编辑模式：新建目录旁「编辑/保存」，编辑时目录显示改名输入框和删除按钮。
    assert.match(source, /editBtn\.textContent = editing \? '保存' : '编辑';/);
    assert.match(source, /fbe-role-delete/);
    assert.match(source, /editBtn\.click\(\)/);

    // Apple 风格：胶囊按钮 + iOS 系统蓝。
    assert.match(source, /border-radius: 980px/);
    assert.match(source, /#007aff/);
    assert.match(source, /\.fbe-role-folder \{\s*border: 1px solid rgba\(60, 60, 67, 0\.10\); border-radius: 12px;/);

    // 数据没变不重建 + 输入框焦点保护。
    assert.match(source, /if \(!force && hostReady && signature === lastSignature\) return true;/);
    assert.match(source, /active\.tagName === 'INPUT'\) return true;/);
});