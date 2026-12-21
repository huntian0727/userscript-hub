'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.31.1 role organization model normalizes and orders custom roles', () => {
    assert.deepEqual(helpers.normalizeRoleOrg(null), { version: 1, enabled: true, order: [], folders: [] });

    const normalized = helpers.normalizeRoleOrg({
        enabled: false,
        order: ['PM', 'PM', ''],
        folders: [
            { id: 'a', name: '业务组', roles: ['CTA', 'CTA'] },
            { id: 'a', name: '重复 ID', roles: [] },
            { name: '', roles: ['x'] },
            null,
        ],
    });
    assert.equal(normalized.enabled, false);
    assert.deepEqual(normalized.order, ['PM']);
    assert.equal(normalized.folders.length, 2);
    assert.deepEqual(normalized.folders[0].roles, ['CTA']);
    assert.notEqual(normalized.folders[0].id, normalized.folders[1].id);
});

test('v0.31.1 role organization model moves roles into folders and back', () => {
    const org = helpers.normalizeRoleOrg(null);

    assert.equal(helpers.createRoleFolder(org, '  '), null);
    const folder = helpers.createRoleFolder(org, '业务组');
    assert.ok(folder);
    assert.equal(helpers.createRoleFolder(org, '业务组'), null, '目录名不能重复');

    assert.equal(helpers.insertRoleIntoOrg(org, 'PM', { type: 'folder', id: folder.id }), true);
    assert.equal(helpers.insertRoleIntoOrg(org, 'CTA', { type: 'folder', id: folder.id, index: 0 }), true);
    assert.equal(helpers.insertRoleIntoOrg(org, 'PMD', { type: 'root' }), true);
    assert.deepEqual(org.folders[0].roles, ['CTA', 'PM']);
    assert.deepEqual(org.order, ['PMD']);

    // 拖回根目录时从目录里移除，不会重复出现。
    helpers.insertRoleIntoOrg(org, 'PM', { type: 'root', index: 0 });
    assert.deepEqual(org.folders[0].roles, ['CTA']);
    assert.deepEqual(org.order, ['PM', 'PMD']);

    // 未记录的新角色按当前顺序补到根目录，目录里的角色优先于根顺序。
    const layout = helpers.roleLayout(['CTA', 'PM', 'PMD', 'NEW'], org);
    assert.deepEqual(layout.folders[0].roles, ['CTA']);
    assert.deepEqual(layout.root, ['PM', 'PMD', 'NEW']);

    // 删除目录后，角色回到根目录。
    const synced = helpers.syncRoleOrg(org, ['CTA', 'PM', 'PMD']);
    assert.equal(helpers.removeRoleFolder(synced, folder.id), true);
    assert.deepEqual(synced.folders, []);
    assert.deepEqual(synced.order, ['PM', 'PMD', 'CTA']);
});

test('v0.31.1 role organization model reorders folders and toggles collapse', () => {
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

test('v0.31.1 runs the custom role organizer inside the base page dialog', () => {
    // 只在多维表格页面运行，不再匹配管理后台。
    assert.doesNotMatch(source.split('==/UserScript==')[0], /\/admin\*/);
    assert.doesNotMatch(source, /pathname\.startsWith\('\/admin'\)/);

    // 随页面启动，与其余增强并存。
    assert.match(source, /function installCustomRoleOrganizer\(\)/);
    assert.match(source, /installObserversAndListeners\(\);\s*\n\s*installCustomRoleOrganizer\(\);/);

    // 只接管「自定义角色」标题之后的条目，不碰上方的系统角色。
    assert.match(source, /label\.compareDocumentPosition\(row\) & Node\.DOCUMENT_POSITION_FOLLOWING/);
    assert.match(source, /const roleIgnoredTexts = new Set\(\['自定义角色', '添加角色', '帮助中心'/);
    assert.match(source, /还原原生列表/);
    assert.match(source, /启用角色排序与目录/);
});