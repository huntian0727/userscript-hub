'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const source = require('node:fs').readFileSync(require.resolve('../userscripts/feishu-admin-favorites.user.js'), 'utf8');

const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const load = new Function(
    section('// --- role organization model (pure) ---', '// --- end role organization model ---') +
    '\nreturn { normalizeRoleOrg, roleLayout, syncRoleOrg, insertRoleIntoOrg, createRoleFolder, renameRoleFolder, removeRoleFolder, moveRoleFolder, toggleRoleFolder };'
);

test('role organization model normalizes and orders custom roles', () => {
    const model = load();

    assert.deepEqual(model.normalizeRoleOrg(null), { version: 1, enabled: true, order: [], folders: [] });

    const normalized = model.normalizeRoleOrg({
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

test('role organization model moves roles into folders and back', () => {
    const model = load();
    const org = model.normalizeRoleOrg(null);

    assert.equal(model.createRoleFolder(org, '  '), null);
    const folder = model.createRoleFolder(org, '业务组');
    assert.ok(folder);
    assert.equal(model.createRoleFolder(org, '业务组'), null, '目录名不能重复');

    assert.equal(model.insertRoleIntoOrg(org, 'PM', { type: 'folder', id: folder.id }), true);
    assert.equal(model.insertRoleIntoOrg(org, 'CTA', { type: 'folder', id: folder.id, index: 0 }), true);
    assert.equal(model.insertRoleIntoOrg(org, 'PMD', { type: 'root' }), true);
    assert.deepEqual(org.folders[0].roles, ['CTA', 'PM']);
    assert.deepEqual(org.order, ['PMD']);

    // 拖回根目录时从目录里移除，不会重复出现。
    model.insertRoleIntoOrg(org, 'PM', { type: 'root', index: 0 });
    assert.deepEqual(org.folders[0].roles, ['CTA']);
    assert.deepEqual(org.order, ['PM', 'PMD']);

    // 未记录的新角色按当前顺序补到根目录，目录里的角色优先于根顺序。
    const layout = model.roleLayout(['CTA', 'PM', 'PMD', 'NEW'], org);
    assert.deepEqual(layout.folders[0].roles, ['CTA']);
    assert.deepEqual(layout.root, ['PM', 'PMD', 'NEW']);

    // 删除目录后，角色回到根目录。
    const synced = model.syncRoleOrg(org, ['CTA', 'PM', 'PMD']);
    assert.equal(model.removeRoleFolder(synced, folder.id), true);
    assert.deepEqual(synced.folders, []);
    assert.deepEqual(synced.order, ['PM', 'PMD', 'CTA']);
});

test('role organization model reorders folders and toggles collapse', () => {
    const model = load();
    const org = model.normalizeRoleOrg(null);
    const first = model.createRoleFolder(org, 'A');
    const second = model.createRoleFolder(org, 'B');

    assert.equal(model.moveRoleFolder(org, second.id, 0), true);
    assert.deepEqual(org.folders.map(item => item.name), ['B', 'A']);

    assert.equal(model.toggleRoleFolder(org, first.id), true);
    assert.equal(org.folders.find(item => item.id === first.id).collapsed, true);

    assert.equal(model.renameRoleFolder(org, first.id, 'B'), false, '目录名不能重复');
    assert.equal(model.renameRoleFolder(org, first.id, 'A2'), true);
});

test('custom role organizer ships its host, styles and native-list fallback', () => {
    assert.match(source, /const roleOrgKey = 'customRoleOrganization';/);
    assert.match(source, /function installCustomRoleOrganizer\(\)/);
    assert.match(source, /const roleOrgHostId = 'faf-role-org-host';/);
    assert.match(source, /还原原生列表/);
    assert.match(source, /启用角色排序与目录/);
    assert.match(source, /row\.setAttribute\(roleHiddenAttribute, ''\);/);
});