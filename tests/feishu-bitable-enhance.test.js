'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readMetadata, withUpdateUrls } = require('../scripts/build-pages');

const scriptPath = path.join(__dirname, '..', 'userscripts', 'feishu-bitable-enhance.user.js');
const source = fs.readFileSync(scriptPath, 'utf8');
const helpers = require(scriptPath);

// Minimal DOM mock for testing selector/classification helpers in Node
class MockElement {
    constructor(tagName, attrs = {}, text = '') {
        this.nodeType = 1;
        this.tagName = tagName.toUpperCase();
        this.attrs = { ...attrs };
        this.className = attrs.class || '';
        this.id = attrs.id || '';
        this.textContent = text;
        this.checked = attrs.checked;
        this.disabled = Boolean(attrs.disabled);
        this.hidden = Boolean(attrs.hidden);
        this.children = [];
        this.parentElement = null;
        this.dataset = {};
        this.style = {};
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
        return this.hidden ? { width: 0, height: 0 } : { width: 200, height: 40 };
    }

    matches(selectorList) {
        return selectorList.split(',').some(sel => this._matchSingle(sel.trim()));
    }

    _matchSingle(sel) {
        if (!sel) return false;
        // Handle simple compound selectors used in helpers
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

test('metadata defines v0.2.0, hub update URLs, and no broken observer.unobserve', () => {
    const meta = readMetadata(source);
    assert.equal(meta.name, '飞书多维表格增强助手');
    assert.equal(meta.namespace, 'feishu-bitable-enhance.local');
    assert.equal(meta.version, '0.2.0');
    const served = withUpdateUrls(source, 'feishu-bitable-enhance', 'https://huntian0727.github.io/userscript-hub');
    assert.equal(served.updateUrl, 'https://huntian0727.github.io/userscript-hub/userscripts/feishu-bitable-enhance.meta.js');
    assert.equal(served.downloadUrl, 'https://huntian0727.github.io/userscript-hub/userscripts/feishu-bitable-enhance.user.js');
    assert.doesNotMatch(source, /\bobserver\.unobserve\b/);
});

test('compareScriptVersions and normalizeSettings handle edge cases', () => {
    assert.equal(helpers.compareScriptVersions('0.2.0', '0.1.0') > 0, true);
    assert.equal(helpers.compareScriptVersions('0.2.0', '0.2.0'), 0);
    assert.equal(helpers.compareScriptVersions('0.1.9', '0.2.0') < 0, true);
    assert.deepEqual(helpers.normalizeSettings(null), helpers.DEFAULT_SETTINGS);
    assert.deepEqual(
        helpers.normalizeSettings({ viewGuard: false, unknown: true }),
        { ...helpers.DEFAULT_SETTINGS, viewGuard: false }
    );
});

test('isFieldRowVisible classifies checkbox, switch, eye icon and hidden-row variants accurately', () => {
    // 1. Checkbox checked / unchecked
    const checkedRow = new MockElement('div', { class: 'field-item' });
    checkedRow.append(new MockElement('input', { type: 'checkbox', checked: true }));
    assert.equal(helpers.isFieldRowVisible(checkedRow), true);

    const uncheckedRow = new MockElement('div', { class: 'field-item' });
    uncheckedRow.append(new MockElement('input', { type: 'checkbox', checked: false }));
    assert.equal(helpers.isFieldRowVisible(uncheckedRow), false);

    // 2. ARIA switch
    const ariaOn = new MockElement('div', { class: 'field-item' });
    ariaOn.append(new MockElement('button', { role: 'switch', 'aria-checked': 'true' }));
    assert.equal(helpers.isFieldRowVisible(ariaOn), true);

    const ariaOff = new MockElement('div', { class: 'field-item' });
    ariaOff.append(new MockElement('button', { role: 'switch', 'aria-checked': 'false' }));
    assert.equal(helpers.isFieldRowVisible(ariaOff), false);

    // 3. Feishu Universe Design switch classes
    const udOn = new MockElement('div', { class: 'field-item' });
    udOn.append(new MockElement('div', { class: 'ud__switch ud__switch-checked' }));
    assert.equal(helpers.isFieldRowVisible(udOn), true);

    const udOff = new MockElement('div', { class: 'field-item' });
    udOff.append(new MockElement('div', { class: 'ud__switch' }));
    assert.equal(helpers.isFieldRowVisible(udOff), false);

    // 4. Eye icon where wrapper button has "visible" in className but child svg has "invisible-outlined"
    const eyeHidden = new MockElement('div', { class: 'field-item' });
    const eyeBtn = new MockElement('button', { class: 'field-visible-toggle' });
    eyeBtn.append(new MockElement('svg', { class: 'ud-icon-invisible-outlined' }));
    eyeHidden.append(eyeBtn);
    assert.equal(helpers.isFieldRowVisible(eyeHidden), false);

    const eyeShown = new MockElement('div', { class: 'field-item' });
    const eyeBtn2 = new MockElement('button', { class: 'field-visible-toggle' });
    eyeBtn2.append(new MockElement('svg', { class: 'ud-icon-visible-outlined' }));
    eyeShown.append(eyeBtn2);
    assert.equal(helpers.isFieldRowVisible(eyeShown), true);

    // 5. Action aria-label ("显示" means currently hidden; "隐藏" means currently visible)
    const labelHidden = new MockElement('div', { class: 'field-item' });
    labelHidden.append(new MockElement('button', { 'aria-label': '显示字段' }));
    assert.equal(helpers.isFieldRowVisible(labelHidden), false);

    const labelShown = new MockElement('div', { class: 'field-item' });
    labelShown.append(new MockElement('button', { 'aria-label': '隐藏字段' }));
    assert.equal(helpers.isFieldRowVisible(labelShown), true);
});

test('isFieldConfigPanel and findFieldConfigRows detect field config popover and promote DnD wrapper', () => {
    const panel = new MockElement('div', { class: 'ud__popover bitable-field-config' }, '字段配置 全部隐藏 全部显示');
    const list = new MockElement('div', { class: 'field-list' });

    const wrap1 = new MockElement('div', { role: 'listitem' });
    const item1 = new MockElement('div', { class: 'field-config-item' }, '标题');
    item1.append(new MockElement('input', { type: 'checkbox', checked: true }));
    wrap1.append(item1);

    const wrap2 = new MockElement('div', { role: 'listitem' });
    const item2 = new MockElement('div', { class: 'field-config-item' }, '备注');
    item2.append(new MockElement('input', { type: 'checkbox', checked: false }));
    wrap2.append(item2);

    list.append(wrap1, wrap2);
    panel.append(list);

    assert.equal(helpers.isFieldConfigPanel(panel), true);
    const rows = helpers.findFieldConfigRows(panel);
    assert.equal(rows.length, 2);
    assert.equal(rows[0], wrap1);
    assert.equal(rows[1], wrap2);
    assert.equal(helpers.isFieldRowVisible(rows[0]), true);
    assert.equal(helpers.isFieldRowVisible(rows[1]), false);
});

test('classifyDangerClick intercepts modal danger confirms and direct destructive menu items only', () => {
    // Modal confirm -> intercepted
    const modal = new MockElement('div', { role: 'dialog', class: 'ud__modal' }, '确认删除字段？删除后不可恢复');
    const delBtn = new MockElement('button', { class: 'ud__button-danger' }, '删除');
    const cancelBtn = new MockElement('button', { class: 'ud__button-default' }, '取消');
    modal.append(delBtn, cancelBtn);

    const danger = helpers.classifyDangerClick(delBtn);
    assert.ok(danger);
    assert.equal(danger.actionLabel, '删除字段');
    assert.equal(helpers.classifyDangerClick(cancelBtn), null);

    // Direct destructive menu item -> intercepted
    const menu = new MockElement('div', { role: 'menu', class: 'ud__menu' });
    const clearItem = new MockElement('div', { role: 'menuitem' }, '清空内容');
    const renameItem = new MockElement('div', { role: 'menuitem' }, '重命名');
    menu.append(clearItem, renameItem);

    const directDanger = helpers.classifyDangerClick(clearItem);
    assert.ok(directDanger);
    assert.equal(directDanger.actionLabel, '清空内容');
    assert.equal(helpers.classifyDangerClick(renameItem), null);
});

test('matchViewConfigTrigger detects toolbar filter/sort/group buttons and lock status', () => {
    const toolbar = new MockElement('div', { class: 'bitable-toolbar' });
    const filterBtn = new MockElement('button', {}, '筛选 2');
    const sortBtn = new MockElement('button', {}, '排序');
    const otherBtn = new MockElement('button', {}, '分享');
    toolbar.append(filterBtn, sortBtn, otherBtn);

    assert.equal(helpers.matchViewConfigTrigger(filterBtn), '筛选');
    assert.equal(helpers.matchViewConfigTrigger(sortBtn), '排序');
    assert.equal(helpers.matchViewConfigTrigger(otherBtn), null);

    const unlockedDoc = new MockElement('div');
    assert.equal(helpers.isCurrentViewLocked(unlockedDoc), false);

    const lockedDoc = new MockElement('div');
    lockedDoc.append(new MockElement('span', { class: 'bitable-view-lock', 'aria-label': '视图已锁定' }, '已锁定'));
    assert.equal(helpers.isCurrentViewLocked(lockedDoc), true);
});
