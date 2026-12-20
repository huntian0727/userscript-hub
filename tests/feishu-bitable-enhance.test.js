'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readMetadata, withUpdateUrls } = require('../scripts/build-pages');

const scriptPath = path.join(__dirname, '..', 'userscripts', 'feishu-bitable-enhance.user.js');
const source = fs.readFileSync(scriptPath, 'utf8');
const helpers = require(scriptPath);

class MockElement {
    constructor(tagName, attrs = {}, text = '') {
        this.nodeType = 1;
        this.tagName = tagName.toUpperCase();
        this.attrs = { ...attrs };
        this.className = attrs.class || '';
        this.id = attrs.id || '';
        this._ownText = text;
        this.checked = attrs.checked;
        this.disabled = Boolean(attrs.disabled);
        this.hidden = Boolean(attrs.hidden);
        this.children = [];
        this.parentElement = null;
        this.dataset = {};
        this.style = {};
        this._rect = attrs._rect || null;
    }

    get textContent() {
        return [this._ownText, ...this.children.map(c => c.textContent)].filter(Boolean).join(' ');
    }

    set textContent(v) {
        this._ownText = String(v ?? '');
    }

    append(...nodes) {
        for (const node of nodes) {
            node.parentElement = this;
            this.children.push(node);
        }
        return this;
    }

    getAttribute(name) {
        if (name === 'class') return this.className;
        if (name === 'id') return this.id;
        return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    }

    hasAttribute(name) {
        return this.getAttribute(name) !== null;
    }

    contains(other) {
        if (other === this) return true;
        return this.children.some(child => child.contains(other));
    }

    getBoundingClientRect() {
        if (this.hidden) return { width: 0, height: 0 };
        return this._rect || { width: 260, height: 36 };
    }

    matches(selectorList) {
        return selectorList.split(',').some(sel => this._matchSingle(sel.trim()));
    }

    _matchSingle(sel) {
        if (!sel) return false;
        if (sel.includes(' ')) {
            const parts = sel.split(/\s+/);
            if (!this._matchSingle(parts[parts.length - 1])) return false;
            let cur = this.parentElement;
            let idx = parts.length - 2;
            while (cur && idx >= 0) {
                if (cur._matchSingle(parts[idx])) idx -= 1;
                cur = cur.parentElement;
            }
            return idx < 0;
        }
        let rest = sel;
        const tagMatch = rest.match(/^[a-zA-Z0-9]+/);
        if (tagMatch) {
            if (this.tagName !== tagMatch[0].toUpperCase()) return false;
            rest = rest.slice(tagMatch[0].length);
        }
        while (rest.length) {
            if (rest.startsWith('#')) {
                const m = rest.match(/^#([A-Za-z0-9_-]+)/);
                if (!m || this.id !== m[1]) return false;
                rest = rest.slice(m[0].length);
            } else if (rest.startsWith('.')) {
                const m = rest.match(/^\.([A-Za-z0-9_-]+)/);
                const classes = this.className.split(/\s+/).filter(Boolean);
                if (!m || !classes.includes(m[1])) return false;
                rest = rest.slice(m[0].length);
            } else if (rest.startsWith('[')) {
                const m = rest.match(/^\[([A-Za-z0-9_:-]+)(?:(\*?=)"([^"]*)")?\]/);
                if (!m) return false;
                const [, attrName, op, expected] = m;
                const val = this.getAttribute(attrName);
                if (!op) {
                    if (val === null) return false;
                } else if (op === '=') {
                    if (val !== expected) return false;
                } else if (op === '*=') {
                    if (val === null || !val.includes(expected)) return false;
                }
                rest = rest.slice(m[0].length);
            } else {
                return false;
            }
        }
        return true;
    }

    closest(selectorList) {
        let cur = this;
        while (cur) {
            if (cur.matches(selectorList)) return cur;
            cur = cur.parentElement;
        }
        return null;
    }

    querySelectorAll(selectorList) {
        const results = [];
        const walk = (node) => {
            for (const child of node.children) {
                if (child.matches(selectorList)) results.push(child);
                walk(child);
            }
        };
        walk(this);
        return results;
    }

    querySelector(selectorList) {
        return this.querySelectorAll(selectorList)[0] || null;
    }
}

test('metadata defines v0.21.4 release and preserves hub update URLs', () => {
    const meta = readMetadata(source);
    assert.equal(meta.name, '飞书多维表格增强助手');
    assert.equal(meta.namespace, 'feishu-bitable-enhance.local');
    assert.equal(meta.version, '0.21.4');
    const served = withUpdateUrls(source, 'feishu-bitable-enhance', 'https://huntian0727.github.io/userscript-hub');
    assert.equal(served.updateUrl, 'https://huntian0727.github.io/userscript-hub/userscripts/feishu-bitable-enhance.meta.js');
    assert.equal(served.downloadUrl, 'https://huntian0727.github.io/userscript-hub/userscripts/feishu-bitable-enhance.user.js');
    assert.doesNotMatch(source, /\bobserver\.unobserve\b/);
    assert.doesNotMatch(source, /\bview\s*:\s*window\b/, 'Never pass sandboxed GM window as MouseEvent view');
    assert.equal(Object.prototype.hasOwnProperty.call(helpers.DEFAULT_SETTINGS, 'dangerConfirm'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(helpers.DEFAULT_SETTINGS, 'columnAutoFit'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(helpers.DEFAULT_SETTINGS, 'pluginAutoLoad'), false);
    // Removed in v0.18.0 & v0.19.0 per user audit
    for (const removedKey of ['filterSummaryText', 'navFavorites', 'recordCompare', 'devToolbox', 'formulaEnhancer', 'fieldDependencyAnalysis', 'dataQualityCheck', 'fieldAliases']) {
        assert.equal(Object.prototype.hasOwnProperty.call(helpers.DEFAULT_SETTINGS, removedKey), false, `${removedKey} should be removed`);
    }
    assert.deepEqual(helpers.FEATURE_LIST.map(f => f.key), [
        'disableMentionNotify',
        'viewGuard',
        'fieldConfigOnlyVisible',
        'pluginFavorites',
        'filterSnapshots',
        'textHoverPreview',
        'recentPeopleFirst',
        'shortcutCheatSheet',
        'excelMappingGuide',
        'impactScopeHints',
        'fieldTypeAssistant',
        'recordDetailEnhance',
        'recordMarks',
        'cellColorMarks',
        'workStateSnapshots',
        'schemaExport',
        'schemaDiff',
        'globalCommandSearch',
        'configBackup',
    ]);
    assert.deepEqual(helpers.FEATURE_CATEGORIES.map(c => c.key), ['view', 'field', 'personal', 'plugins', 'tools', 'pro']);
    assert.equal(helpers.DEFAULT_SETTINGS.configBackup, true);
    assert.match(source, /fbe-backup-overlay/);
    assert.equal(helpers.DEFAULT_SETTINGS.globalCommandSearch, true);
    assert.match(source, /fbe-cmd-overlay/);
    assert.equal(helpers.DEFAULT_SETTINGS.schemaExport, true);
    assert.equal(helpers.DEFAULT_SETTINGS.schemaDiff, true);
    assert.match(source, /fbe-pro-card/);
    assert.match(source, /fbe-schema-diff-overlay/);
    assert.equal(helpers.DEFAULT_SETTINGS.workStateSnapshots, true);
    assert.match(source, /fbe-ws-card/);
    assert.equal(helpers.DEFAULT_SETTINGS.recordDetailEnhance, true);
    assert.equal(helpers.DEFAULT_SETTINGS.recordMarks, true);
    assert.equal(helpers.DEFAULT_SETTINGS.cellColorMarks, true);
    assert.match(source, /fbe-grid-color-overlay/);
    assert.match(source, /fbe-grid-color-menu/);
    assert.match(source, /fbe-grid-mark-rail/);
    assert.match(source, /fbe-grid-mark-menu/);
    assert.match(source, /fbe-record-toolbar/);
    assert.match(source, /fbe-marks-card/);
    assert.match(source, /fbe-compare-overlay/);
    assert.equal(helpers.DEFAULT_SETTINGS.textHoverPreview, true);
    assert.equal(helpers.DEFAULT_SETTINGS.recentPeopleFirst, true);
    assert.equal(helpers.DEFAULT_SETTINGS.filterSnapshots, true);
    assert.equal(helpers.DEFAULT_SETTINGS.shortcutCheatSheet, true);
    assert.equal(helpers.DEFAULT_SETTINGS.excelMappingGuide, true);
    assert.equal(helpers.DEFAULT_SETTINGS.impactScopeHints, true);
    assert.equal(helpers.DEFAULT_SETTINGS.fieldTypeAssistant, true);
    assert.match(source, /fbe-shortcut-mode-switch/);
    assert.match(source, /Excel 对照/);
    assert.match(source, /fbe-impact-badge/);
    assert.match(source, /fbe-field-type-helper/);
    assert.match(source, /fbe-locate-pulse/);
    assert.match(source, /fbe-shortcut-panel/);
    assert.match(source, /fbe-shortcut-btn/);
    assert.match(source, /Alt \+ \//);
    assert.match(source, /BITABLE_SHORTCUTS/);
    assert.match(source, /fbe-text-hover-tooltip/);
    assert.match(source, /fbe-recent-people-block/);
    assert.match(source, /fbe-filter-snapshot-panel/);
    assert.match(source, /showFilterSaveChoiceModal/);
    assert.match(source, /个人保存/);
    assert.match(source, /全局保存/);
    assert.doesNotMatch(source, /fbe-filter-card|createFilterSnapshotsCard|filterSnapshotCard/);
    assert.match(source, /SetFilterInfo/);
    assert.match(source, /getInternalBitableSnapshot/);
    assert.match(source, /areFilterInfosEquivalent/);
    assert.match(source, /maybeRestoreFilterCache/);
    assert.match(source, /syncFilterCacheFromCurrentView/);
    assert.match(source, /FILTER_CACHE_KEY/);
    assert.match(source, /fbe-personal-filter-chip/);
    assert.match(source, /applyPersonalFilterCollapse/);
    assert.match(source, /保存到公共视图/);
    assert.match(source, /清除个人筛选/);
    assert.match(source, /打开我的筛选/);
    for (const item of helpers.FEATURE_LIST) {
        assert.ok(helpers.FEATURE_CATEGORIES.some(c => c.key === item.category), `${item.key} should belong to a tab`);
    }
    assert.match(source, /fbe-tabs/);
    assert.match(source, /fbe-plugin-card/);
    assert.match(source, /fbe-recent-pinned-block/);
    assert.match(source, /插件收藏置顶/);
    assert.match(source, /最近使用/);
    assert.doesNotMatch(source, /fbe-plugin-dock|个人插件快捷栏|从「最近使用」一键导入|fbe-plugin-import-btn|fbe-plugin-input|输入插件名称/);
    assert.doesNotMatch(source, /新表自动固定收藏插件到侧边栏|pinFavoritePlugin|PinOutlined|PinFilled|runPluginAutoLoad|maybeAutoLoadPlugins/);
    assert.doesNotMatch(source, /fbe-sidebar-favorites|ensureSidebarFavoritesSection|renderSidebarFavoritesSection/);
    assert.doesNotMatch(source, /columnAutoFit|applyAutoFitColumns|一键美化视图|按照内容调整列宽|按照表头调整列宽|fbe-beauty-card/);
});

test('plugin favorites normalize, toggle, and derive table context keys deterministically', () => {
    const normalized = helpers.normalizePluginFavorites([
        ' 查找替换 ',
        { id: 'x', name: '导出 Excel' },
        { name: '查找替换' },
        '',
        null,
    ]);
    assert.deepEqual(normalized, [
        { id: '查找替换', name: '查找替换' },
        { id: 'x', name: '导出 Excel' },
    ]);

    const added = helpers.togglePluginFavorite(normalized, '删除重复记录');
    assert.equal(added.added, true);
    assert.deepEqual(added.list.map(f => f.name), ['查找替换', '导出 Excel', '删除重复记录']);
    const removed = helpers.togglePluginFavorite(added.list, '导出 excel');
    assert.equal(removed.added, false);
    assert.equal(removed.favorite.name, '导出 Excel');
    assert.deepEqual(removed.list.map(f => f.name), ['查找替换', '删除重复记录']);

    assert.equal(
        helpers.deriveBitableContextKey('https://x.feishu.cn/base/bascnABC?table=tbl123&view=vew1'),
        'bascnABC|tbl123'
    );
    assert.equal(
        helpers.deriveBitableContextKey('https://x.feishu.cn/wiki/wikCNxyz?table=tbl999&view=vew2'),
        'wikCNxyz|tbl999'
    );
    assert.equal(
        helpers.deriveBitableBaseKey('https://x.feishu.cn/base/bascnABC?table=tbl123&view=vew1'),
        'bascnABC'
    );
    assert.equal(
        helpers.deriveBitableBaseKey('https://x.feishu.cn/base/bascnABC?table=tbl999&view=vew2'),
        'bascnABC'
    );
    assert.equal(
        helpers.normalizePluginMatchKey('字段管理器 | 一键适配列宽'),
        helpers.normalizePluginMatchKey('字段管理器|一键适配列宽')
    );
    assert.equal(
        helpers.normalizePluginMatchKey('字段管理器 ｜ 一键适配列宽'),
        helpers.normalizePluginMatchKey('字段管理器 | 一键适配列宽')
    );
});

test('movePluginFavorite and mergePluginFavorites reorder and deduplicate while updating icon URLs', () => {
    const initial = [
        { id: '开发工具', name: '开发工具' },
        { id: '视图管理器', name: '视图管理器', iconUrl: 'https://cdn.example.com/view.png' },
        { id: '数据表管理器', name: '数据表管理器' },
    ];

    // Move up / down and clamp at boundaries
    const up = helpers.movePluginFavorite(initial, '视图管理器', -1);
    assert.equal(up.moved, true);
    assert.deepEqual(up.list.map(i => i.name), ['视图管理器', '开发工具', '数据表管理器']);

    const upAtTop = helpers.movePluginFavorite(up.list, '视图管理器', -1);
    assert.equal(upAtTop.moved, false);
    assert.deepEqual(upAtTop.list.map(i => i.name), ['视图管理器', '开发工具', '数据表管理器']);

    const down = helpers.movePluginFavorite(up.list, '开发工具', 1);
    assert.equal(down.moved, true);
    assert.deepEqual(down.list.map(i => i.name), ['视图管理器', '数据表管理器', '开发工具']);

    const downAtBottom = helpers.movePluginFavorite(down.list, '开发工具', 1);
    assert.equal(downAtBottom.moved, false);

    // Merge incoming recent plugins: updates missing iconUrl, skips duplicates regardless of pipe spacing, appends new
    const merged = helpers.mergePluginFavorites(initial, [
        { name: '开发工具', iconUrl: 'https://cdn.example.com/dev.png' },
        { name: '视图管理器', iconUrl: 'https://cdn.example.com/view.png' },
        { name: '字段管理器 | 一键适配列宽', iconUrl: 'https://cdn.example.com/field.png' },
        { name: '字段管理器｜一键适配列宽', iconUrl: 'https://cdn.example.com/field2.png' },
    ]);
    assert.equal(merged.addedCount, 1);
    assert.equal(merged.updatedCount, 1);
    assert.deepEqual(merged.list, [
        { id: '开发工具', name: '开发工具', iconUrl: 'https://cdn.example.com/dev.png' },
        { id: '视图管理器', name: '视图管理器', iconUrl: 'https://cdn.example.com/view.png' },
        { id: '数据表管理器', name: '数据表管理器' },
        { id: '字段管理器 | 一键适配列宽', name: '字段管理器 | 一键适配列宽', iconUrl: 'https://cdn.example.com/field.png' },
    ]);
});

test('hover preview, recent people and filter snapshot helpers are deterministic', () => {
    assert.equal(helpers.shouldShowHoverPreview('1', 180), false);
    assert.equal(helpers.shouldShowHoverPreview('这是一段非常长的文本内容需要被悬停预览显示出来', 120), true);
    assert.equal(helpers.shouldShowHoverPreview('第一行\n第二行', 200), true);
    assert.ok(helpers.estimatePreviewTextWidth('中文') > helpers.estimatePreviewTextWidth('ab'));

    let usage = {};
    usage = helpers.recordPersonUsage(usage, { name: '张茂林', avatar: 'https://cdn.example.com/a.png' }, 100);
    usage = helpers.recordPersonUsage(usage, { name: '刘亮' }, 200);
    usage = helpers.recordPersonUsage(usage, { name: '张茂林' }, 300);
    usage = helpers.recordPersonUsage(usage, { name: '张茂林', avatar: 'javascript:alert(1)' }, 400);
    assert.equal(usage['张茂林'].count, 3);
    assert.equal(usage['张茂林'].avatar, 'https://cdn.example.com/a.png');
    assert.deepEqual(helpers.getTopRecentPeople(usage, 2).map(p => p.name), ['张茂林', '刘亮']);

    const rawFilter = {
        conjunction: 'or',
        conditions: [
            { conditionId: 'con1', fieldId: 'fld1', fieldType: 1, operator: 'contains', value: ['无有效数字'] },
            { conditionId: 'con2', fieldId: 'fld2', fieldType: 3, operator: 'is', value: ['进行中'] },
            { fieldId: '', operator: 'is', value: ['ignored'] },
        ],
    };
    const sanitized = helpers.sanitizeFilterInfoSnapshot(rawFilter);
    assert.equal(sanitized.conjunction, 'or');
    assert.equal(sanitized.conditions.length, 2);
    assert.equal(Object.prototype.hasOwnProperty.call(sanitized.conditions[0], 'conditionId'), false);
    assert.equal(
        helpers.summarizeFilterSnapshot(sanitized.conditions, { fld1: '文本 17', fld2: '状态' }),
        '文本 17 包含 无有效数字 · 状态 等于 进行中'
    );

    const normalizedSnapshots = helpers.normalizeFilterSnapshots([
        { id: 'a', name: '我的筛选', createdAt: 123, filterInfo: rawFilter },
        { id: 'b', name: '空筛选', filterInfo: { conjunction: 'and', conditions: [] } },
        { id: 'a', name: '重复 ID', filterInfo: rawFilter },
    ]);
    assert.equal(normalizedSnapshots.length, 2);
    assert.equal(normalizedSnapshots[0].id, 'a');
    assert.equal(normalizedSnapshots[1].id, 'a_2');
    assert.equal(normalizedSnapshots[0].filterInfo.conditions[0].conditionId, undefined);
});

test('filter info equivalence and persistent filter cache helpers work deterministically', () => {
    const a = { conjunction: 'and', conditions: [
        { conditionId: 'c1', fieldId: 'fld1', fieldType: 1, operator: 'contains', value: ['abc'] },
        { conditionId: 'c2', fieldId: 'fld2', fieldType: 3, operator: 'is', value: ['x'] },
    ] };
    const b = { conjunction: 'and', conditions: [
        { fieldId: 'fld2', fieldType: 3, operator: 'is', value: ['x'], conditionId: 'c9' },
        { fieldId: 'fld1', fieldType: 1, operator: 'contains', value: ['abc'] },
    ] };
    const c = { conjunction: 'or', conditions: a.conditions };
    assert.equal(helpers.areFilterInfosEquivalent(a, b), true);
    assert.equal(helpers.areFilterInfosEquivalent(a, c), false);
    assert.equal(helpers.areFilterInfosEquivalent({ conjunction: 'and', conditions: [] }, { conjunction: 'and', conditions: [] }), true);

    let cache = {};
    cache = helpers.setFilterCacheEntry(cache, 'base|tbl|vew', a, 'snap1', 1000);
    assert.deepEqual(Object.keys(cache), ['base|tbl|vew']);
    assert.equal(cache['base|tbl|vew'].snapshotId, 'snap1');
    assert.equal(helpers.areFilterInfosEquivalent(cache['base|tbl|vew'].filterInfo, a), true);
    const cleared = helpers.clearFilterCacheEntry(cache, 'base|tbl|vew');
    assert.deepEqual(cleared, {});
    const clearedBySnap = helpers.clearFilterCacheBySnapshotId(cache, 'snap1');
    assert.deepEqual(clearedBySnap, {});
    const normalizedCache = helpers.normalizeFilterCache({ empty: { filterInfo: { conditions: [] } }, keep: cache['base|tbl|vew'] });
    assert.deepEqual(Object.keys(normalizedCache), ['keep']);
});

test('shortcut cheat sheet data covers official shortcuts and filters by query/category/platform', () => {
    assert.deepEqual(helpers.SHORTCUT_CATEGORIES.map(c => c.key), ['edit', 'select', 'record', 'view']);
    assert.ok(helpers.BITABLE_SHORTCUTS.length >= 19);
    for (const item of helpers.BITABLE_SHORTCUTS) {
        assert.ok(item.action);
        assert.ok(helpers.SHORTCUT_CATEGORIES.some(c => c.key === item.category));
        assert.ok(Array.isArray(item.mac) && item.mac.length > 0);
        assert.ok(Array.isArray(item.windows) && item.windows.length > 0);
    }
    assert.equal(helpers.detectShortcutPlatform('MacIntel', 'Macintosh'), 'mac');
    assert.equal(helpers.detectShortcutPlatform('Win32', 'Windows NT'), 'windows');
    assert.deepEqual(helpers.filterBitableShortcuts('复制', 'all', 'windows').map(i => i.id), ['copy']);
    assert.ok(helpers.filterBitableShortcuts('Ctrl + F', 'all', 'windows').some(i => i.id === 'find-table'));
    assert.equal(helpers.filterBitableShortcuts('', 'view', 'mac').length, 5);
    assert.equal(helpers.filterBitableShortcuts('不存在的操作', 'all', 'windows').length, 0);
    assert.deepEqual(helpers.getShortcutCombos(helpers.BITABLE_SHORTCUTS.find(i => i.id === 'redo'), 'mac'), [['⌘', 'Y'], ['⌘', 'Shift', 'Z']]);
});

test('isFieldRowVisible classifies checkbox, switch, Universe Design data-icon, eye icon and labels', () => {
    const checkedRow = new MockElement('div', { class: 'row_a1' });
    checkedRow.append(new MockElement('input', { type: 'checkbox', checked: true }));
    assert.equal(helpers.isFieldRowVisible(checkedRow), true);

    const uncheckedRow = new MockElement('div', { class: 'row_a1' });
    uncheckedRow.append(new MockElement('input', { type: 'checkbox', checked: false }));
    assert.equal(helpers.isFieldRowVisible(uncheckedRow), false);

    const udIconHidden = new MockElement('div', { class: 'row_x9' });
    const btn = new MockElement('button', { class: 'visible-wrap' });
    btn.append(new MockElement('span', { 'data-icon': 'InvisibleOutlined' }));
    udIconHidden.append(btn);
    assert.equal(helpers.isFieldRowVisible(udIconHidden), false);

    const udIconVisible = new MockElement('div', { class: 'row_x9' });
    const btn2 = new MockElement('button', { class: 'visible-wrap' });
    btn2.append(new MockElement('span', { 'data-icon': 'VisibleOutlined' }));
    udIconVisible.append(btn2);
    assert.equal(helpers.isFieldRowVisible(udIconVisible), true);

    const labelHidden = new MockElement('div', { class: 'row_x9' });
    labelHidden.append(new MockElement('button', { 'aria-label': '显示字段' }));
    assert.equal(helpers.isFieldRowVisible(labelHidden), false);

    const labelShown = new MockElement('div', { class: 'row_x9' });
    labelShown.append(new MockElement('button', { 'aria-label': '隐藏字段' }));
    assert.equal(helpers.isFieldRowVisible(labelShown), true);
});

test('findFieldConfigPanels discovers obfuscated popovers via anchor-upward search and finds rows', () => {
    const body = new MockElement('body', { _rect: { width: 1440, height: 900 } });
    const portal = new MockElement('div', { class: 'portal_99x', _rect: { width: 280, height: 420 } });
    const searchWrap = new MockElement('div', { class: 'search_a1' });
    searchWrap.append(new MockElement('input', { placeholder: '搜索字段' }));

    const list = new MockElement('div', { class: 'scroll_b2' });
    const row1 = new MockElement('div', { class: 'r_1' }, '项目名称');
    row1.append(new MockElement('svg', { 'data-icon': 'VisibleOutlined' }));
    const row2 = new MockElement('div', { class: 'r_2' }, '隐藏备注');
    row2.append(new MockElement('svg', { 'data-icon': 'InvisibleOutlined' }));
    list.append(row1, row2);

    const footer = new MockElement('div', { class: 'foot_c3' });
    footer.append(new MockElement('button', {}, '全部隐藏'));
    footer.append(new MockElement('button', {}, '新增字段'));

    portal.append(searchWrap, list, footer);
    body.append(portal);

    const fakeDoc = {
        body,
        documentElement: body,
        querySelectorAll: (sel) => body.querySelectorAll(sel),
    };

    const panels = helpers.findFieldConfigPanels(fakeDoc);
    assert.equal(panels.length, 1);
    assert.equal(panels[0], portal);

    const rows = helpers.findFieldConfigRows(panels[0]);
    assert.equal(rows.length, 2);
    assert.equal(helpers.isFieldRowVisible(rows[0]), true);
    assert.equal(helpers.isFieldRowVisible(rows[1]), false);
});

test('classifyViewSaveClick intercepts "保存" on "你调整了排序 清除 保存" bar and ignores "清除" or unrelated Save', () => {
    const bar = new MockElement('div', { class: 'view-change-capsule' });
    const label = new MockElement('span', {}, '你调整了排序');
    const clearBtn = new MockElement('button', {}, '清除');
    const saveBtn = new MockElement('button', {}, '保存');
    const saveSpan = new MockElement('span', {}, '保存');
    saveBtn.append(saveSpan);
    bar.append(label, clearBtn, saveBtn);

    const hit = helpers.classifyViewSaveClick(saveSpan);
    assert.ok(hit);
    assert.equal(hit.summary, '你调整了排序');
    assert.equal(hit.isFilter, false);
    assert.equal(helpers.classifyViewSaveClick(clearBtn), null);

    // Filter adjustment bar (Chinese + English) should be flagged as filter save
    const filterBar = new MockElement('div', { class: 'local-operation-notice-tag-content' });
    filterBar.append(
        new MockElement('span', {}, '你调整了筛选'),
        new MockElement('button', {}, '清除'),
        new MockElement('button', {}, '保存')
    );
    const filterHit = helpers.classifyViewSaveClick(filterBar.children[2]);
    assert.ok(filterHit);
    assert.equal(filterHit.summary, '你调整了筛选');
    assert.equal(filterHit.isFilter, true);

    const enBar = new MockElement('div', { class: 'local-operation-notice-tag-content' });
    enBar.append(
        new MockElement('span', {}, 'Configured: Filter'),
        new MockElement('button', {}, 'Clear'),
        new MockElement('button', {}, 'Save')
    );
    const enHit = helpers.classifyViewSaveClick(enBar.children[2]);
    assert.ok(enHit);
    assert.equal(enHit.summary, 'Filter');
    assert.equal(enHit.isFilter, true);

    const enResetBar = new MockElement('div', { class: 'local-operation-notice-tag-content' });
    enResetBar.append(
        new MockElement('span', {}, 'You modified the sort'),
        new MockElement('button', {}, 'Reset'),
        new MockElement('button', {}, 'Save')
    );
    const enResetHit = helpers.classifyViewSaveClick(enResetBar.children[2]);
    assert.ok(enResetHit);
    assert.equal(enResetHit.summary, 'You modified the sort');
    assert.equal(enResetHit.isFilter, false);
    assert.equal(helpers.classifyViewSaveClick(enResetBar.children[1]), null);

    // Unrelated modal Save button (no 清除 / view-change context)
    const otherModal = new MockElement('div', { class: 'formula-modal' });
    const otherTitle = new MockElement('div', {}, '编辑公式');
    const otherSave = new MockElement('button', {}, '保存');
    otherModal.append(otherTitle, otherSave);
    assert.equal(helpers.classifyViewSaveClick(otherSave), null);
});

test('v0.15.2 fixes: resolveCanvasScrolledRow handles scroll offset and variable heights, and findFieldConfigPanels ignores drawer user-selector', () => {
    // Header guard
    assert.equal(helpers.resolveCanvasScrolledRow(20, 36, 73, 32, () => ({ y: 36, height: 32 })), -1);
    // Scrolled down (row 0 at y = -1772, uniform 32px rows -> y = 55 is row 57)
    assert.equal(
        helpers.resolveCanvasScrolledRow(55, 36, 73, 32, (r) => ({ y: -1772 + r * 32, height: 32 })),
        57
    );
    // Variable row height adjustment (rows 0..10 are 48px instead of 32px)
    const varRect = (r) => {
        let top = 36;
        for (let i = 0; i < r; i++) top += i < 10 ? 48 : 32;
        return { y: top, height: r < 10 ? 48 : 32 };
    };
    // Row 5 spans [276, 324)
    assert.equal(helpers.resolveCanvasScrolledRow(290, 36, 30, 32, varRect), 5);

    // Drawer user-selector dropdown must never be matched as a field config panel
    const drawer = new MockElement('div', { class: 'bitable-drawer-card' });
    const userSel = new MockElement('div', { class: 'bitable-user-editor-selector' });
    const dd = new MockElement('div', { class: 'b-select-dropdown-content' });
    const userPanel = new MockElement('div', { class: 'ud-user-panel-container' });
    const fakeTitle = new MockElement('div', {}, '字段配置');
    const fakeInput = new MockElement('input', { placeholder: 'Search field' });
    const fakeBtn = new MockElement('button', {}, '全部隐藏');
    dd.append(userPanel, fakeTitle, fakeInput, fakeBtn);
    userSel.append(dd);
    drawer.append(userSel);
    const mockDoc = {
        body: drawer,
        documentElement: drawer,
        querySelectorAll: (sel) => drawer.querySelectorAll(sel),
    };
    assert.equal(helpers.findFieldConfigPanels(mockDoc).length, 0);
});

test('v0.16.0 #18 filterGlobalCommands ranks prefix, substring, keyword, and alias matches', () => {
    const items = [
        { id: '1', label: '打开公式工作台', subtitle: '格式化', keywords: 'formula', categoryLabel: '专业' },
        { id: '2', label: '单选 3（别名：状态码）', subtitle: '单选 · fld123', keywords: 'status 状态码 fld123', categoryLabel: '字段' },
        { id: '3', label: '公式', subtitle: '精准匹配', keywords: '', categoryLabel: '字段' },
        { id: '4', label: '导出 Markdown', subtitle: '表结构文档', keywords: 'schema export', categoryLabel: '导出' },
    ];
    assert.deepEqual(helpers.filterGlobalCommands(items, '').map(x => x.id), ['1', '2', '3', '4']);
    assert.deepEqual(helpers.filterGlobalCommands(items, '公式').map(x => x.id), ['3', '1']);
    assert.deepEqual(helpers.filterGlobalCommands(items, '状态码').map(x => x.id), ['2']);
    assert.deepEqual(helpers.filterGlobalCommands(items, 'SCHEMA').map(x => x.id), ['4']);
    assert.equal(helpers.filterGlobalCommands(items, 'no-such-item').length, 0);
});

test('v0.17.0 #24 config backup helpers build, validate, strip unknown keys, summarize, and merge safely', () => {
    assert.equal(helpers.BACKUP_STORAGE_KEYS.length, 14);
    const store = {
        fbe_settings_v1: { viewGuard: false, configBackup: true },
        fbe_plugin_favorites_v1: [{ id: 'p1', name: '开发工具' }],
        fbe_record_marks_v1: { 'b|t': [{ recordId: 'rec1', tag: 'important', title: 'A' }] },
        evil_secret_key: 'must-not-export',
    };
    const payload = helpers.buildConfigBackupPayload((k) => store[k], '0.21.3', '2026-12-20T07:00:00.000Z');
    assert.equal(payload.schemaVersion, 1);
    assert.equal(payload.scope, 'preferences');
    assert.equal(payload.includesBusinessData, false);
    assert.equal(Object.prototype.hasOwnProperty.call(payload.data, 'evil_secret_key'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(payload.data, 'fbe_record_marks_v1'), false);

    const fullPayload = helpers.buildConfigBackupPayload((k) => store[k], '0.21.3', '2026-12-20T07:00:00.000Z', { includeBusinessData: true });
    assert.equal(fullPayload.scope, 'full');
    assert.equal(fullPayload.includesBusinessData, true);
    assert.equal(Object.prototype.hasOwnProperty.call(fullPayload.data, 'fbe_record_marks_v1'), true);

    // Invalid JSON / missing data
    assert.equal(helpers.parseConfigBackupPayload('{bad json').ok, false);
    assert.equal(helpers.parseConfigBackupPayload('{"foo":1}').ok, false);

    // Strip unknown keys on import
    const injected = JSON.stringify({ ...fullPayload, data: { ...fullPayload.data, sneaky_key: 'drop-me' } });
    const parsed = helpers.parseConfigBackupPayload(injected);
    assert.equal(parsed.ok, true);
    assert.equal(Object.prototype.hasOwnProperty.call(parsed.payload.data, 'sneaky_key'), false);

    const summary = helpers.summarizeConfigBackup(parsed.payload);
    assert.equal(summary.length, 3);
    assert.equal(summary.find(s => s.key === 'fbe_record_marks_v1')?.count, 1);

    // Merge dedupes arrays and preserves existing entries
    const mergedArr = helpers.mergeConfigBackupValue(
        'fbe_plugin_favorites_v1',
        [{ id: 'p1', name: '开发工具' }],
        [{ id: 'p1', name: '开发工具' }, { id: 'p2', name: '视图管理器' }]
    );
    assert.equal(mergedArr.length, 2);

    const mergedMarks = helpers.mergeConfigBackupValue(
        'fbe_record_marks_v1',
        { 'b|t': [{ recordId: 'rec1', title: 'A' }], 'b|t2': [{ recordId: 'rec9', title: 'Z' }] },
        { 'b|t': [{ recordId: 'rec1', title: 'A' }, { recordId: 'rec2', title: 'B' }] }
    );
    assert.equal(mergedMarks['b|t'].length, 2);
    assert.equal(mergedMarks['b|t2'].length, 1);

    const mergedSettings = helpers.mergeConfigBackupValue(
        'fbe_settings_v1',
        { viewGuard: true, configBackup: true },
        { viewGuard: false }
    );
    assert.equal(mergedSettings.viewGuard, false);
    assert.equal(mergedSettings.configBackup, true);
});

test('v0.18.0 header copy (Bitable + Excel) and schemaDiff auto-10 / manual long-term retention', () => {
    const schema = {
        tableName: '测试表',
        fields: [
            { fieldId: 'f1', name: '项目<名>', type: 1, visibleInView: true, options: [], description: 'desc' },
            { fieldId: 'f2', name: '状态', type: 3, visibleInView: true, options: ['进行中', '已完成'], description: '' },
            { fieldId: 'f3', name: '隐藏列', type: 1, visibleInView: false, options: [], description: '' },
        ],
    };
    const bPayload = helpers.buildBitableHeaderClipboardPayload(schema, false);
    assert.equal(bPayload.format, 'fbe-bitable-schema-v1');
    assert.equal(bPayload.fields.length, 3);
    const bParsed = helpers.parseBitableHeaderClipboardPayload(JSON.stringify(bPayload));
    assert.equal(bParsed.ok, true);
    assert.equal(bParsed.fields[1].options.length, 2);
    assert.equal(helpers.parseBitableHeaderClipboardPayload('{"bad":1}').ok, false);

    const xl = helpers.buildExcelHeaderClipboardData(schema, true);
    assert.equal(xl.fieldCount, 2);
    assert.equal(xl.tsv, '项目<名>\t状态');
    assert.match(xl.html, /项目&lt;名&gt;/);
    assert.match(xl.html, /background-color:#eef3ff/);

    // Manual snapshot must stay long-term even after 15 auto changes
    let map = {};
    const mRes = helpers.recordSchemaSnapshotEntry(map, 'b|t', schema, 'manual', '上线基线', 10, 1000);
    assert.equal(mRes.saved, true);
    map = mRes.map;
    // Duplicate auto snapshot ignored
    const dup = helpers.recordSchemaSnapshotEntry(map, 'b|t', schema, 'auto', '', 10, 1500);
    assert.equal(dup.saved, true); // first auto saves
    map = dup.map;
    const dup2 = helpers.recordSchemaSnapshotEntry(map, 'b|t', schema, 'auto', '', 10, 1600);
    assert.equal(dup2.saved, false);
    for (let i = 1; i <= 14; i++) {
        const changed = { ...schema, fields: [...schema.fields, { fieldId: `fx${i}`, name: `列${i}`, type: 1, options: [] }] };
        const r = helpers.recordSchemaSnapshotEntry(map, 'b|t', changed, 'auto', '', 10, 2000 + i * 100);
        assert.equal(r.saved, true);
        map = r.map;
    }
    const list = map['b|t'];
    assert.equal(list.filter(x => x.kind === 'manual').length, 1);
    assert.equal(list.filter(x => x.kind === 'manual')[0].label, '上线基线');
    assert.equal(list.filter(x => x.kind === 'auto').length, 10);
    // Regression: usage notes must wrap instead of truncating with ellipsis
    const noteCss = source.match(/\.fbe-marks-note\s*\{[^}]*\}/)?.[0] || '';
    assert.ok(noteCss.includes('white-space: normal'));
    assert.ok(!noteCss.includes('text-overflow: ellipsis'));
    assert.match(source, /场景 1 · 复制到另一张多维表/);
    assert.match(source, /场景 2 · 复制到 Excel \/ WPS/);
    // Regression: schemaDiff snapshot card stays compact without wrapping buttons or truncating field count
    assert.match(source, /titleEl\.textContent = '🔍 结构变更记录'/);
    assert.match(source, /saveSnapBtn\.textContent = '＋ 保存基线'/);
    const snapMetaCss = source.match(/\.fbe-snap-meta\s*\{[^}]*\}/)?.[0] || '';
    assert.ok(snapMetaCss.includes('flex-shrink: 0'));
    assert.ok(snapMetaCss.includes('white-space: nowrap'));
    const wsBtnCss = source.match(/\.fbe-plugin-item-actions \.fbe-plugin-mini-btn\s*\{[^}]*\}/)?.[0] || '';
    assert.ok(wsBtnCss.includes('white-space: nowrap'));
    assert.ok(wsBtnCss.includes('flex-shrink: 0'));
    // Regression: workStateSnapshots is externalized to a dedicated floating button + quick panel with no TDZ
    assert.match(source, /function createWorkStateQuickPanel\(/);
    assert.match(source, /fbe-ws-fab-btn/);
    assert.match(source, /fbe-ws-quick-panel/);
    assert.match(source, /let workStateQuickHandles = null;/);
    const declIdx = source.indexOf('let workStateQuickHandles = null;');
    const useIdx = source.indexOf('workStateQuickHandles?.render?.();');
    assert.ok(declIdx > 0 && useIdx > declIdx, 'workStateQuickHandles must be declared before use in mountLauncherUI');
});

test('v0.21.0 Excel-style cellColorMarks helpers normalize, update, clear, merge, and clip frozen columns', () => {
    assert.ok(helpers.EXCEL_COLOR_PALETTE.length >= 6);
    let map = {};
    map = helpers.setCellColorMark(map, 'b|t', 'row', 'rec1', 'yellow');
    map = helpers.setCellColorMark(map, 'b|t', 'col', 'fld2', 'blue');
    map = helpers.setCellColorMark(map, 'b|t', 'cell', 'rec1|fld2', 'green');
    map = helpers.setCellColorMark(map, 'b|t', 'row', 'recBad', 'not-a-color');
    assert.deepEqual(helpers.countTableColorMarks(map, 'b|t'), { rows: 1, cols: 1, cells: 1, total: 3 });

    // Merge backup preserves both existing and incoming row/col/cell entries
    const incoming = helpers.setCellColorMark({}, 'b|t', 'row', 'rec2', 'red');
    const merged = helpers.mergeConfigBackupValue('fbe_cell_color_marks_v1', map, incoming);
    assert.equal(merged['b|t'].rows.rec1, 'yellow');
    assert.equal(merged['b|t'].rows.rec2, 'red');
    assert.equal(merged['b|t'].cols.fld2, 'blue');
    assert.equal(merged['b|t'].cells['rec1|fld2'], 'green');

    // Removing single entry and clearing table prunes empty buckets
    map = helpers.setCellColorMark(map, 'b|t', 'cell', 'rec1|fld2', '');
    assert.equal(helpers.countTableColorMarks(map, 'b|t').cells, 0);
    map = helpers.clearTableColorMarks(map, 'b|t');
    assert.equal(Object.keys(map).length, 0);

    // Frozen column clipping math
    assert.deepEqual(
        helpers.computeClippedHorizontalSpan(20, 120, 0, 1, 40, 160, 800),
        { left: 40, width: 100 }
    );
    assert.equal(
        helpers.computeClippedHorizontalSpan(50, 100, 1, 1, 40, 160, 800),
        null
    );
    assert.deepEqual(
        helpers.computeClippedHorizontalSpan(120, 120, 1, 1, 40, 160, 800),
        { left: 160, width: 80 }
    );
    assert.deepEqual(
        helpers.computeClippedHorizontalSpan(750, 120, 3, 1, 40, 160, 800),
        { left: 750, width: 50 }
    );

    // Exact table body clipping (no overflow into + add row, footer summary bar, or right blank area)
    const shortBounds = helpers.computeGridDataBounds({
        headerHeight: 36,
        canvasWidth: 1040,
        canvasHeight: 652,
        rowHeaderWidth: 58,
        fallbackFrozenRight: 277,
        leftTableRect: { x: 0, y: 36, w: 277, h: 580 },
        rightTableRect: { x: 277, y: 36, w: 763, h: 580 },
        lastRowRect: { x: 58, y: 500, width: 219, height: 32 },
        lastColRect: { x: 700, y: 36, width: 200, height: 32 },
    });
    assert.deepEqual(shortBounds, {
        dataTop: 36,
        dataBottom: 532,
        dataRight: 900,
        viewportBottom: 616,
        viewportRight: 1040,
        frozenRight: 277,
    });

    const tallWideBounds = helpers.computeGridDataBounds({
        headerHeight: 36,
        canvasWidth: 1040,
        canvasHeight: 652,
        rowHeaderWidth: 58,
        fallbackFrozenRight: 200,
        leftTableRect: { x: 0, y: 36, w: 277, h: 580 },
        rightTableRect: { x: 277, y: 36, w: 763, h: 580 },
        lastRowRect: { x: 58, y: 836, width: 219, height: 32 },
        lastColRect: { x: 1648, y: 36, width: 420, height: 32 },
    });
    assert.equal(tallWideBounds.dataBottom, 616);
    assert.equal(tallWideBounds.dataRight, 1040);
    assert.equal(tallWideBounds.frozenRight, 277);

    const emptyBounds = helpers.computeGridDataBounds({
        headerHeight: 36,
        canvasWidth: 1040,
        canvasHeight: 652,
        rowHeaderWidth: 58,
        hasRows: false,
        hasCols: false,
    });
    assert.equal(emptyBounds.dataBottom, 36);
    assert.equal(emptyBounds.dataRight, 58);
});

test('Phase 1 helpers: Excel guide filtering, action impact classification, and field type recommendations', () => {
    // #1 Excel guide
    assert.deepEqual(helpers.EXCEL_GUIDE_CATEGORIES.map(c => c.key), ['model', 'formula', 'view', 'collab']);
    assert.ok(helpers.EXCEL_TO_BITABLE_GUIDE.length >= 14);
    assert.ok(helpers.filterExcelGuide('VLOOKUP', 'all').some(i => i.id === 'vlookup'));
    assert.ok(helpers.filterExcelGuide('前导零', 'model').some(i => i.id === 'phone-leading-zero'));
    assert.equal(helpers.filterExcelGuide('不存在的Excel术语', 'all').length, 0);

    // #2 Impact scope hints (CN & EN + contextual Delete)
    assert.equal(helpers.classifyActionImpact('Delete', { menuKind: 'field' })?.level, 'danger');
    assert.equal(helpers.classifyActionImpact('Delete', { menuKind: 'field' })?.badge, '影响整表');
    assert.equal(helpers.classifyActionImpact('Edit', { menuKind: 'field' })?.level, 'warn');
    assert.equal(helpers.classifyActionImpact('Add Field To Group', { menuKind: 'field' })?.level, 'info');
    assert.equal(helpers.classifyActionImpact('删除记录')?.level, 'danger');
    assert.equal(helpers.classifyActionImpact('删除视图')?.level, 'warn');
    assert.equal(helpers.classifyActionImpact('隐藏字段')?.level, 'info');
    assert.equal(helpers.classifyActionImpact('创建个人视图')?.level, 'safe');
    assert.equal(helpers.classifyActionImpact('Delete', { menuKind: '' }), null);
    assert.equal(helpers.classifyActionImpact('无关按钮'), null);

    // #3 Field type recommendations
    assert.ok(helpers.FIELD_TYPE_RECOMMENDATIONS.length >= 15);
    assert.equal(helpers.recommendFieldTypes('').length, 4);
    assert.equal(helpers.recommendFieldTypes('订单号')[0]?.id, 'code-id');
    assert.equal(helpers.recommendFieldTypes('手机号')[0]?.id, 'phone');
    assert.equal(helpers.recommendFieldTypes('负责人')[0]?.id, 'person');
    assert.equal(helpers.recommendFieldTypes('预算金额')[0]?.id, 'money');
    assert.equal(helpers.recommendFieldTypes('vlookup')[0]?.id, 'link');
    assert.equal(helpers.recommendFieldTypes('zzzz_nonexistent_xyz').length, 0);
});

test('Phase 2 helpers: readable filter summary, empty check keeping 0/false, marks, pin toggle, and record diff', () => {
    // #22 readable summary
    assert.equal(helpers.formatFilterReadableSummary({ conjunction: 'and', conditions: [] }), '当前无筛选条件');
    assert.equal(
        helpers.formatFilterReadableSummary({
            conjunction: 'or',
            conditions: [
                { fieldId: 'f1', operator: 'contains', value: ['深圳'] },
                { fieldId: 'f2', operator: 'isEmpty', value: null },
            ],
        }, { f1: '地址', f2: '备注' }),
        '满足任一条件：「地址」包含「深圳」 或 「备注」为空'
    );

    // #7 empty check strictly preserves 0 and false (unchecked checkbox)
    assert.equal(helpers.isRecordFieldValueEmpty(0, 2), false);
    assert.equal(helpers.isRecordFieldValueEmpty(false, 7), false);
    assert.equal(helpers.isRecordFieldValueEmpty(true, 7), false);
    assert.equal(helpers.isRecordFieldValueEmpty('', 1), true);
    assert.equal(helpers.isRecordFieldValueEmpty(null, 1), true);
    assert.equal(helpers.isRecordFieldValueEmpty(undefined, 1), true);
    assert.equal(helpers.isRecordFieldValueEmpty([], 3), true);
    assert.equal(helpers.isRecordFieldValueEmpty([{ type: 'text', text: '   ' }], 1), true);
    assert.equal(helpers.isRecordFieldValueEmpty([{ type: 'text', text: '有效' }], 1), false);

    // #7 display formatting
    assert.equal(helpers.formatRecordValueForDisplay(0, { type: 2 }), '0');
    assert.equal(helpers.formatRecordValueForDisplay(false, { type: 7 }), '未勾选');
    assert.equal(helpers.formatRecordValueForDisplay(true, { type: 7 }), '已勾选');
    assert.equal(
        helpers.formatRecordValueForDisplay(['opt1'], { type: 3, property: { options: [{ id: 'opt1', name: '进行中' }] } }),
        '进行中'
    );

    // #7 pin toggle
    const p1 = helpers.togglePinnedRecordField([], 'fld1');
    assert.deepEqual(p1, { list: ['fld1'], pinned: true });
    const p2 = helpers.togglePinnedRecordField(p1.list, 'fld1');
    assert.deepEqual(p2, { list: [], pinned: false });

    // #11 record marks
    let marks = {};
    marks = helpers.upsertRecordMark(marks, 'b|t', { recordId: 'rec1', tag: 'important', title: '记录一', note: '明天确认' }, 100);
    marks = helpers.upsertRecordMark(marks, 'b|t', { recordId: 'rec2', tag: 'question', title: '记录二' }, 200);
    assert.equal(marks['b|t'].length, 2);
    assert.equal(marks['b|t'][0].recordId, 'rec2');
    marks = helpers.upsertRecordMark(marks, 'b|t', { recordId: 'rec1', tag: 'todo', title: '记录一', note: '更新备注' }, 300);
    assert.equal(marks['b|t'].length, 2);
    assert.equal(marks['b|t'][0].tag, 'todo');
    assert.equal(marks['b|t'][0].note, '更新备注');
    marks = helpers.removeRecordMark(marks, 'b|t', 'rec1');
    assert.equal(marks['b|t'].length, 1);

    // #23 diff two records
    const diff = helpers.diffRecordValues(
        { f1: [{ type: 'text', text: '客户A' }], f2: 0, f3: false },
        { f1: [{ type: 'text', text: '客户B' }], f2: 0, f3: true },
        ['f1', 'f2', 'f3'],
        { f1: { name: '名称', type: 1 }, f2: { name: '金额', type: 2 }, f3: { name: '已确认', type: 7 } }
    );
    assert.equal(diff.totalCount, 3);
    assert.equal(diff.diffCount, 2);
    assert.equal(diff.rows[0].isDiff, true);
    assert.equal(diff.rows[1].isDiff, false);
    assert.equal(diff.rows[2].valueA, '未勾选');
    assert.equal(diff.rows[2].valueB, '已勾选');
});

test('Phase 3 helpers: nav favorites, field aliases, and work state snapshots', () => {
    // #5 nav favorites & recents
    let navFavs = {};
    const r1 = helpers.toggleNavFavorite(navFavs, 'base1', { tableId: 'tbl1', tableName: '客户', viewId: 'vew1', viewName: '跟进' });
    assert.equal(r1.added, true);
    const r2 = helpers.toggleNavFavorite(r1.map, 'base1', { tableId: 'tbl2', tableName: '订单', viewId: 'vew2', viewName: '全部' });
    assert.equal(r2.map.base1.length, 2);
    const moved = helpers.moveNavFavorite(r2.map, 'base1', 'tbl2|vew2', -1);
    assert.equal(moved.moved, true);
    assert.equal(moved.map.base1[0].tableId, 'tbl2');
    const aliased = helpers.updateNavFavoriteAlias(moved.map, 'base1', 'tbl2|vew2', '今日订单');
    assert.equal(aliased.base1[0].alias, '今日订单');
    const recents = helpers.recordNavRecent({}, 'base1', { tableId: 'tbl1', tableName: '客户', viewId: 'vew1', viewName: '跟进' }, 100);
    assert.equal(recents.base1.length, 1);

    // #21 field aliases
    let aliases = {};
    aliases = helpers.setFieldAliasEntry(aliases, 'b|t', 'fld1', '客户简称', '内部统一口径');
    assert.equal(helpers.formatFieldWithAlias('客户全称', aliases['b|t'].fld1), '客户简称（客户全称）');
    aliases = helpers.setFieldAliasEntry(aliases, 'b|t', 'fld1', '', '');
    assert.deepEqual(aliases, {});

    // #6 work state snapshots
    const st = helpers.sanitizeWorkStateSnapshot({
        filterInfo: { conjunction: 'and', conditions: [{ fieldId: 'f1', operator: 'contains', value: ['x'], conditionId: 'c1' }] },
        sortInfo: [{ fieldId: 'f2', desc: true }],
        group: [{ fieldId: 'f3', desc: false }],
        hiddenFieldIds: ['f4', 'f5', 'f4'],
        rowHeightLevel: 2,
        frozenColCount: 1,
    });
    assert.equal(st.filterInfo.conditions[0].conditionId, undefined);
    assert.deepEqual(st.hiddenFieldIds, ['f4', 'f5']);
    assert.deepEqual(helpers.summarizeWorkStateBadges(st), ['筛选 1', '排序 1', '分组 1', '隐藏 2']);
    const normWs = helpers.normalizeWorkStateSnapshots({ 'b|t': [{ id: 'ws1', name: '复盘', state: st }] });
    assert.equal(normWs['b|t'].length, 1);
    assert.equal(normWs['b|t'][0].name, '复盘');
});

test('Phase 4 helpers: schema type labels, markdown/TSV export, schema diff, and curl example', () => {
    assert.equal(helpers.getFieldTypeLabel(1), '文本');
    assert.equal(helpers.getFieldTypeLabel(19), '查找引用');
    assert.equal(helpers.getFieldTypeLabel(20), '公式');
    assert.equal(helpers.extractFieldDescriptionText({ content: [{ text: '说明' }, '文字'] }), '说明文字');
    assert.equal(helpers.extractFieldDescriptionText({}), '');

    const schemaA = {
        baseToken: 'app123',
        tableId: 'tbl123',
        tableName: '客户表',
        viewId: 'vew123',
        viewName: '全部',
        fields: [
            { fieldId: 'f1', name: '名称', type: 1, typeLabel: '文本', visibleInView: true, options: [], formula: '', linkTableId: '', description: '客户全称' },
            { fieldId: 'f2', name: '状态', type: 3, typeLabel: '单选', visibleInView: true, options: ['待跟进', '成交'], formula: '', linkTableId: '', description: '' },
            { fieldId: 'f3', name: '旧备注', type: 1, typeLabel: '文本', visibleInView: false, options: [], formula: '', linkTableId: '', description: '' },
        ],
        views: [{ viewId: 'vew123', name: '全部', filterCount: 1, sortCount: 0, groupCount: 0 }],
    };
    const md = helpers.formatSchemaAsMarkdown(schemaA);
    assert.match(md, /客户表 — 字段字典/);
    assert.match(md, /待跟进 \/ 成交/);
    const tsv = helpers.formatSchemaAsTsv(schemaA);
    assert.equal(tsv.split('\n').length, 4);

    const schemaB = {
        ...schemaA,
        fields: [
            schemaA.fields[0],
            { ...schemaA.fields[1], options: ['待跟进', '赢单', '丢单'] },
            { fieldId: 'f4', name: '公式列', type: 20, typeLabel: '公式', visibleInView: true, options: [], formula: '1+1', linkTableId: '', description: '' },
        ],
    };
    const diff = helpers.diffTableSchemas(schemaA, schemaB);
    assert.equal(diff.added.length, 1);
    assert.equal(diff.added[0].fieldId, 'f4');
    assert.equal(diff.missing.length, 1);
    assert.equal(diff.missing[0].fieldId, 'f3');
    assert.equal(diff.changed.length, 1);
    assert.ok(diff.changed[0].diffs.some(d => d.includes('赢单')));

    const curl = helpers.buildBitableCurlExample(schemaA);
    assert.match(curl, /apps\/app123\/tables\/tbl123\/records/);
    assert.match(curl, /<TOKEN>/);
});

test('Phase 5 helpers: formula tools, dependency graph, and data quality scanner', () => {
    // #15 Formula tools
    const sampleFormula = 'IF((NOW() - bitable::$table[tblA].$field[fld1]) > 1, "是", "")';
    assert.deepEqual(helpers.extractFormulaFieldRefs(sampleFormula), [{ tableId: 'tblA', fieldId: 'fld1' }]);
    assert.equal(helpers.checkFormulaBrackets(sampleFormula).ok, true);
    assert.equal(helpers.checkFormulaBrackets('IF((1+2, "x"').ok, false);
    assert.equal(helpers.checkFormulaBrackets('IF(1+2))').ok, false);
    const formatted = helpers.formatBitableFormula(sampleFormula);
    assert.ok(formatted.includes('\n'));

    // #12 Field dependency graph
    const graph = helpers.buildFieldDependencyGraph(
        {
            fld1: { name: '日期', type: 5, property: {} },
            fld2: { name: '公式列', type: 20, property: { formula: sampleFormula } },
            fld3: { name: '引用列', type: 19, property: { targetField: 'fld1' } },
        },
        [{ id: 'vew1', name: '默认视图', property: { filterInfo: { conditions: [{ fieldId: 'fld1' }] }, sortInfo: [{ fieldId: 'fld2' }] } }]
    );
    assert.equal(graph.forward.fld2.length, 1);
    assert.equal(graph.reverse.fld1.length, 3);
    assert.equal(graph.reverse.fld2.length, 1);

    // #17 Data quality scan
    const report = helpers.runDataQualityScan({
        recordsMap: {
            r1: { fldTitle: '订单1', fldSpace: ' 前导空格 ', fldPhone: '123', fldFormula: '#DIV/0!' },
            r2: { fldTitle: '订单1', fldSpace: '正常', fldPhone: '13800138000', fldFormula: '100' },
            r3: { fldTitle: '', fldSpace: '正常', fldPhone: '', fldFormula: '' },
        },
        fieldsMeta: {
            fldTitle: { name: '订单号', type: 1, isPrimary: true },
            fldSpace: { name: '备注', type: 1 },
            fldPhone: { name: '手机号', type: 1 },
            fldFormula: { name: '计算值', type: 20 },
        },
        filterSnapshots: [{ name: '旧筛选', filterInfo: { conditions: [{ fieldId: 'fldDeleted' }] } }],
    });
    assert.equal(report.scannedRecords, 3);
    const cats = new Set(report.issues.map(i => i.category));
    assert.ok(cats.has('empty'));
    assert.ok(cats.has('duplicate'));
    assert.ok(cats.has('space'));
    assert.ok(cats.has('format'));
    assert.ok(cats.has('formula'));
    assert.ok(cats.has('snapshot'));
});

test('view guard only exists on Save click and has no non-save popup triggers', () => {
    const toolbar = new MockElement('div', { class: 'bitable-toolbar' });
    const viewCfgBtn = new MockElement('button', {}, '视图配置');
    const filterBtn = new MockElement('button', {}, '筛选 2');
    const fieldCfgBtn = new MockElement('button', {}, '字段配置');
    toolbar.append(viewCfgBtn, filterBtn, fieldCfgBtn);

    assert.equal(helpers.matchViewConfigTrigger, undefined);
    assert.equal(helpers.findViewChangeSummaryInNode, undefined);
    assert.equal(helpers.matchFieldConfigToolbarClick(fieldCfgBtn), true);
    assert.doesNotMatch(source, /showViewGuardModal|matchViewConfigTrigger|findViewChangeSummaryInNode/);
});
