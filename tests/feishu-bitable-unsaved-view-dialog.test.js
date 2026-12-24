'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

function createMockElement(tagName, attrs = {}, text = '') {
    const attrMap = new Map(Object.entries(attrs).map(([k, v]) => [k, String(v)]));
    const classes = new Set((attrs.class || '').split(/\s+/).filter(Boolean));
    const el = {
        nodeType: 1,
        tagName: tagName.toUpperCase(),
        parentElement: null,
        children: [],
        dataset: {},
        textContent: text,
        get id() { return attrMap.get('id') || ''; },
        get className() { return Array.from(classes).join(' '); },
        set className(val) {
            classes.clear();
            String(val || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
        },
        getAttribute(name) { return attrMap.has(name) ? attrMap.get(name) : null; },
        setAttribute(name, value) {
            const v = String(value);
            attrMap.set(name, v);
            if (name === 'class') {
                classes.clear();
                v.split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
            }
        },
        removeAttribute(name) { attrMap.delete(name); },
        hasAttribute(name) { return attrMap.has(name); },
        append(...nodes) {
            for (const n of nodes) {
                n.parentElement = el;
                el.children.push(n);
            }
        },
        insertBefore(node, ref) {
            node.parentElement = el;
            const idx = el.children.indexOf(ref);
            if (idx === -1) el.children.push(node);
            else el.children.splice(idx, 0, node);
            return node;
        },
        remove() {
            if (!el.parentElement) return;
            const idx = el.parentElement.children.indexOf(el);
            if (idx !== -1) el.parentElement.children.splice(idx, 1);
            el.parentElement = null;
        },
        contains(other) {
            let cur = other;
            while (cur) {
                if (cur === el) return true;
                cur = cur.parentElement;
            }
            return false;
        },
        matches(selector) {
            return selector.split(',').some((part) => {
                const s = part.trim();
                if (!s) return false;
                if (s.startsWith('.')) return classes.has(s.slice(1));
                const attrMatch = s.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
                if (attrMatch) {
                    const [, name, val] = attrMatch;
                    if (!attrMap.has(name)) return false;
                    return val === undefined ? true : attrMap.get(name) === val;
                }
                if (s === 'button') return el.tagName === 'BUTTON';
                return false;
            });
        },
        closest(selector) {
            let cur = el;
            while (cur) {
                if (cur.matches?.(selector)) return cur;
                cur = cur.parentElement;
            }
            return null;
        },
        querySelectorAll(selector) {
            const results = [];
            const walk = (node) => {
                for (const child of node.children || []) {
                    if (child.matches?.(selector)) results.push(child);
                    walk(child);
                }
            };
            walk(el);
            return results;
        },
        querySelector(selector) {
            return el.querySelectorAll(selector)[0] || null;
        },
    };
    return el;
}

function createUnsavedDialog({
    title = '视图设置未保存',
    body = '当前数据表存在未保存的视图设置，是否保存？',
    discardText = '不保存',
    saveText = '保存',
    saveTitle = null,
    discardTabIndex = null,
} = {}) {
    const dialog = createMockElement('div', { class: 'ud__dialog', role: 'dialog' });
    const titleEl = createMockElement('div', { class: 'ud__dialog-title' }, title);
    const bodyEl = createMockElement('div', { class: 'ud__dialog-body' }, body);
    const footerEl = createMockElement('div', { class: 'ud__dialog-footer' });
    const discardBtn = createMockElement('button', { class: 'ud__button' }, discardText);
    if (discardTabIndex !== null) discardBtn.setAttribute('tabindex', String(discardTabIndex));
    const saveBtn = createMockElement('button', { class: 'ud__button ud__button--filled' }, saveText);
    if (saveTitle !== null) saveBtn.setAttribute('title', saveTitle);
    footerEl.append(discardBtn, saveBtn);
    dialog.append(titleEl, bodyEl, footerEl);
    Object.defineProperty(dialog, 'textContent', {
        get() { return `${titleEl.textContent} ${bodyEl.textContent} ${discardBtn.textContent} ${saveBtn.textContent}`; },
    });
    return { dialog, bodyEl, footerEl, discardBtn, saveBtn };
}

test('识别飞书原生「视图设置未保存」弹窗并忽略无关弹窗', () => {
    const zh = createUnsavedDialog();
    assert.equal(helpers.isUnsavedViewSettingsDialog(zh.dialog), true);

    const en = createUnsavedDialog({
        title: 'Unsaved view settings',
        body: 'You have unsaved view settings. Do you want to save?',
        discardText: "Don't save",
        saveText: 'Save',
    });
    assert.equal(helpers.isUnsavedViewSettingsDialog(en.dialog), true);

    const unrelated = createUnsavedDialog({
        title: '删除记录',
        body: '确认删除这条记录吗？',
        discardText: '取消',
        saveText: '删除',
    });
    assert.equal(helpers.isUnsavedViewSettingsDialog(unrelated.dialog), false);

    const fbeModal = createUnsavedDialog();
    fbeModal.dialog.setAttribute('data-fbe-ui', '1');
    assert.equal(helpers.isUnsavedViewSettingsDialog(fbeModal.dialog), false);
});

test('增强弹窗时隐藏不保存按钮、新增绿色个人保存按钮、将保存改为红色全局保存并修正文案，且支持幂等与卸载恢复', () => {
    const { dialog, footerEl, discardBtn, saveBtn } = createUnsavedDialog({
        saveTitle: '保存当前视图',
        discardTabIndex: '0',
    });
    const prevDocument = global.document;
    global.document = {
        createElement: (tag) => createMockElement(tag),
        createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
        querySelectorAll: (selector) => dialog.matches(selector) ? [dialog, ...dialog.querySelectorAll(selector)] : dialog.querySelectorAll(selector),
    };

    try {
        assert.equal(helpers.enhanceUnsavedViewSettingsDialog(dialog), true);
        assert.equal(dialog.getAttribute('data-fbe-unsaved-view-dialog'), '1');

        // 不保存按钮通过属性隐藏，不从 DOM 移除以免 React 卸载报错
        assert.equal(discardBtn.parentElement, footerEl);
        assert.equal(discardBtn.getAttribute('data-fbe-unsaved-discard-hidden'), '1');
        assert.equal(discardBtn.getAttribute('aria-hidden'), 'true');
        assert.equal(discardBtn.getAttribute('tabindex'), '-1');

        // 新增绿色个人保存按钮
        const personalBtn = footerEl.querySelector('.fbe-unsaved-personal-save-btn');
        assert.ok(personalBtn);
        assert.equal(personalBtn.textContent, '个人保存');
        assert.equal(footerEl.children.indexOf(personalBtn), footerEl.children.indexOf(saveBtn) - 1);

        // 保存按钮改名为全局保存、标红并添加悬浮提示
        assert.equal(saveBtn.textContent, '全局保存');
        assert.equal(saveBtn.getAttribute('data-fbe-unsaved-save-danger'), '1');
        assert.match(saveBtn.getAttribute('title'), /影响全员/);

        // 提示条和默认保存勾选框插在 footer 前面，且重复扫描不会重复插入
        assert.equal(dialog.querySelectorAll('.fbe-unsaved-view-warning').length, 1);
        assert.equal(dialog.querySelectorAll('.fbe-unsaved-auto-check').length, 1);
        const warning = dialog.querySelector('.fbe-unsaved-view-warning');
        const autoCheck = dialog.querySelector('.fbe-unsaved-auto-check');
        assert.equal(dialog.children.indexOf(warning), dialog.children.indexOf(footerEl) - 2);
        assert.equal(dialog.children.indexOf(autoCheck), dialog.children.indexOf(footerEl) - 1);
        const warningText = warning.children.map(line => (line.children || []).map(c => c.textContent).join('') || line.textContent).join(' ');
        assert.match(warningText, /个人保存/);
        assert.match(warningText, /全局保存/);
        assert.match(warningText, /覆盖当前公共视图并同步给所有协作者/);
        assert.match(warningText, /影响全员/);
        assert.match(warningText, /慎重操作/);
        assert.equal(footerEl.getAttribute('data-fbe-unsaved-footer'), '1');

        // 幂等（改名为全局保存后仍能识别，不会重复插入按钮或提示）
        assert.equal(helpers.enhanceUnsavedViewSettingsDialog(dialog), true);
        assert.equal(footerEl.querySelectorAll('.fbe-unsaved-personal-save-btn').length, 1);
        assert.equal(dialog.querySelectorAll('.fbe-unsaved-view-warning').length, 1);
        assert.equal(dialog.querySelectorAll('.fbe-unsaved-auto-check').length, 1);

        // 卸载恢复
        helpers.teardownUnsavedViewDialogEnhancements();
        assert.equal(dialog.getAttribute('data-fbe-unsaved-view-dialog'), null);
        assert.equal(footerEl.getAttribute('data-fbe-unsaved-footer'), null);
        assert.equal(dialog.querySelectorAll('.fbe-unsaved-view-warning').length, 0);
        assert.equal(dialog.querySelectorAll('.fbe-unsaved-auto-check').length, 0);
        assert.equal(footerEl.querySelectorAll('.fbe-unsaved-personal-save-btn').length, 0);
        assert.equal(discardBtn.getAttribute('data-fbe-unsaved-discard-hidden'), null);
        assert.equal(discardBtn.getAttribute('aria-hidden'), null);
        assert.equal(discardBtn.getAttribute('tabindex'), '0');
        assert.equal(saveBtn.getAttribute('data-fbe-unsaved-save-danger'), null);
        assert.equal(saveBtn.getAttribute('title'), '保存当前视图');
        assert.equal(saveBtn.textContent, '保存');
    } finally {
        global.document = prevDocument;
    }
});

test('样式规则包含隐藏不保存、绿色个人保存和红色全局保存定义', () => {
    assert.match(source, /\[\$\{UNSAVED_DISCARD_HIDDEN_ATTR\}="1"\]\s*\{[^}]*display:\s*none\s*!important/);
    assert.match(source, /\.fbe-unsaved-personal-save-btn\s*\{[\s\S]*?#2ea121/);
    assert.match(source, /\[\$\{UNSAVED_SAVE_DANGER_ATTR\}="1"\][\s\S]*?#f54a45/);
    assert.match(source, /\[data-fbe-unsaved-footer="1"\][\s\S]*?flex-direction:\s*row\s*!important/);
    assert.match(source, /\.fbe-unsaved-view-warning\s*\{[\s\S]*?text-align:\s*left\s*!important/);
    assert.match(source, /teardownUnsavedViewDialogEnhancements\(\)/);
    assert.match(source, /liveDiscardBtn\.click\(\)/);
    assert.match(source, /scanAndEnhanceUnsavedViewDialogs\(\)/);
});

test('切页默认个人保存开关默认关闭、归属视图与保护，并在弹窗开启时二次确认提示关闭路径', () => {
    assert.equal(helpers.DEFAULT_SETTINGS.autoSavePersonalViewOnLeave, false);
    const feature = helpers.FEATURE_LIST.find(f => f.key === 'autoSavePersonalViewOnLeave');
    assert.ok(feature);
    assert.equal(feature.category, 'view');
    assert.equal(feature.group, 'view-manage');
    assert.equal(helpers.normalizeSettings({}).autoSavePersonalViewOnLeave, false);
    assert.equal(helpers.normalizeSettings({ autoSavePersonalViewOnLeave: true }).autoSavePersonalViewOnLeave, true);
    assert.match(source, /function showEnableAutoSaveConfirmModal\(/);
    assert.match(source, /视图与保护/);
    assert.match(source, /确认开启/);
    assert.match(source, /function performPersonalSaveAndProceed\(/);
});
