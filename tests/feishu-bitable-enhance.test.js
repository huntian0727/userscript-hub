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

test('metadata defines v0.5.7, removes top sticky sidebar box, and preserves hub update URLs', () => {
    const meta = readMetadata(source);
    assert.equal(meta.name, '飞书多维表格增强助手');
    assert.equal(meta.namespace, 'feishu-bitable-enhance.local');
    assert.equal(meta.version, '0.5.7');
    const served = withUpdateUrls(source, 'feishu-bitable-enhance', 'https://huntian0727.github.io/userscript-hub');
    assert.equal(served.updateUrl, 'https://huntian0727.github.io/userscript-hub/userscripts/feishu-bitable-enhance.meta.js');
    assert.equal(served.downloadUrl, 'https://huntian0727.github.io/userscript-hub/userscripts/feishu-bitable-enhance.user.js');
    assert.doesNotMatch(source, /\bobserver\.unobserve\b/);
    assert.doesNotMatch(source, /\bview\s*:\s*window\b/, 'Never pass sandboxed GM window as MouseEvent view');
    assert.equal(Object.prototype.hasOwnProperty.call(helpers.DEFAULT_SETTINGS, 'dangerConfirm'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(helpers.DEFAULT_SETTINGS, 'columnAutoFit'), false);
    assert.deepEqual(helpers.FEATURE_LIST.map(f => f.key), [
        'disableMentionNotify',
        'viewGuard',
        'fieldConfigOnlyVisible',
        'pluginFavorites',
    ]);
    assert.deepEqual(helpers.FEATURE_CATEGORIES.map(c => c.key), ['view', 'field', 'plugins']);
    for (const item of helpers.FEATURE_LIST) {
        assert.ok(helpers.FEATURE_CATEGORIES.some(c => c.key === item.category), `${item.key} should belong to a tab`);
    }
    assert.equal(Object.prototype.hasOwnProperty.call(helpers.DEFAULT_SETTINGS, 'pluginAutoLoad'), true);
    assert.match(source, /fbe-tabs/);
    assert.match(source, /fbe-plugin-card/);
    assert.match(source, /插件收藏夹/);
    assert.match(source, /新表自动固定收藏插件到侧边栏/);
    assert.match(source, /最近使用/);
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

test('findPluginPinButton and isPluginPinButtonPinned accurately identify native sidebar pin controls', () => {
    // Row mirroring Feishu "最近使用" row: [icon] [开发工具] [★ 已收藏] [...] [📌]
    const row = new MockElement('div', { class: 'plugin-row', _rect: { left: 100, width: 300, height: 44, right: 400 } });
    row.append(new MockElement('span', { class: 'plugin-title' }, '开发工具'));

    const starWrap = new MockElement('span', { class: 'fbe-plugin-star-wrap', 'data-fbe-ui': '1' });
    starWrap.append(new MockElement('button', { class: 'fbe-plugin-star', 'data-fbe-ui': '1' }, '★ 已收藏'));
    row.append(starWrap);

    const moreBtn = new MockElement('button', { class: 'more-btn', 'aria-label': '更多', _rect: { left: 320, width: 28, height: 28, right: 348 } });
    moreBtn.append(new MockElement('svg', { 'data-icon': 'MoreOutlined' }));
    row.append(moreBtn);

    const pinBtn = new MockElement('button', { class: 'pin-btn', 'aria-label': '将插件固定至侧边栏，方便协作者快速使用', _rect: { left: 356, width: 28, height: 28, right: 384 } });
    pinBtn.append(new MockElement('svg', { 'data-icon': 'PinOutlined' }));
    row.append(pinBtn);

    assert.equal(helpers.findPluginPinButton(row), pinBtn);
    assert.equal(helpers.isPluginPinButtonPinned(pinBtn), false);

    // Pinned state via label or PinFilled icon
    const pinnedByLabel = new MockElement('button', { 'aria-label': '取消固定' });
    assert.equal(helpers.isPluginPinButtonPinned(pinnedByLabel), true);

    const pinnedByIcon = new MockElement('button', { class: 'action-btn' });
    pinnedByIcon.append(new MockElement('svg', { 'data-icon': 'PinFilled' }));
    assert.equal(helpers.isPluginPinButtonPinned(pinnedByIcon), true);

    // Feishu live DOM pinned state: PinOutlined with teal inline color rgb(45, 190, 171)
    const pinnedByFeishuTeal = new MockElement('button', { class: 'ud__button' });
    const tealSpan = new MockElement('span', { class: 'universe-icon' });
    tealSpan.style.color = 'rgb(45, 190, 171)';
    tealSpan.append(new MockElement('svg', { 'data-icon': 'PinOutlined' }));
    pinnedByFeishuTeal.append(tealSpan);
    assert.equal(helpers.isPluginPinButtonPinned(pinnedByFeishuTeal), true);

    const unpinnedByNeutralGray = new MockElement('button', { class: 'ud__button' });
    const graySpan = new MockElement('span', { class: 'universe-icon' });
    graySpan.style.color = 'rgb(100, 106, 115)';
    graySpan.append(new MockElement('svg', { 'data-icon': 'PinOutlined' }));
    unpinnedByNeutralGray.append(graySpan);
    assert.equal(helpers.isPluginPinButtonPinned(unpinnedByNeutralGray), false);

    // Obfuscated span/div SVG wrappers (not <button>) with left plugin logo ignored
    const obfRow = new MockElement('div', { class: 'r_abc', _rect: { left: 0, width: 340, height: 44, right: 340 } });
    const leftLogo = new MockElement('span', { class: 'logo_0', _rect: { left: 12, width: 28, height: 28, right: 40 } });
    leftLogo.append(new MockElement('svg'));
    obfRow.append(leftLogo, new MockElement('span', {}, '开发工具'));
    const obfMore = new MockElement('span', { class: 'icon_1', _rect: { left: 266, width: 24, height: 24, right: 290 } }, '···');
    obfMore.append(new MockElement('svg'));
    const obfPin = new MockElement('span', { class: 'icon_2', _rect: { left: 300, width: 24, height: 24, right: 324 } });
    obfPin.append(new MockElement('svg'));
    obfRow.append(obfMore, obfPin);

    assert.equal(helpers.findPluginPinButton(obfRow), obfPin);

    // Regression: row before hover only has Feishu MoreOutlined ("···") — MUST return null, never click "···"
    const preHoverRow = new MockElement('div', { class: 'extension-market-grid-list-flex-container-v4-item-v4', _rect: { left: 0, width: 345, height: 52, right: 345 } });
    preHoverRow.append(new MockElement('div', { class: 'extension-market-grid-list-flex-container-v4-item-content-title-recommend' }, '视图管理器'));
    const preMoreBtn = new MockElement('button', { class: 'ud__button ud__button--icon', _rect: { left: 300, width: 28, height: 28, right: 328 } });
    const preMoreSpan = new MockElement('span', { class: 'universe-icon' });
    preMoreSpan.append(new MockElement('svg', { 'data-icon': 'MoreOutlined' }));
    preMoreBtn.append(preMoreSpan);
    preHoverRow.append(preMoreBtn);

    assert.equal(helpers.findPluginPinButton(preHoverRow), null);
    assert.equal(helpers.findPluginPinButton(preHoverRow, { explicitOnly: true }), null);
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
    assert.equal(helpers.classifyViewSaveClick(clearBtn), null);

    // Unrelated modal Save button (no 清除 / view-change context)
    const otherModal = new MockElement('div', { class: 'formula-modal' });
    const otherTitle = new MockElement('div', {}, '编辑公式');
    const otherSave = new MockElement('button', {}, '保存');
    otherModal.append(otherTitle, otherSave);
    assert.equal(helpers.classifyViewSaveClick(otherSave), null);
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
