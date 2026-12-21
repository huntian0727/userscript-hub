'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

function createSandbox(initialStore = {}, options = {}) {
    const byId = new Map();
    const timers = [];
    const store = structuredClone(initialStore);
    if (!Object.prototype.hasOwnProperty.call(store, 'fbe_settings_v1')) {
        store.fbe_settings_v1 = { ...helpers.DEFAULT_SETTINGS };
    }
    const docListeners = new Map();

    function makeNode(tag = 'div') {
        const classes = new Set();
        const attrs = new Map();
        const listeners = new Map();
        const el = {
            nodeType: 1,
            tagName: tag.toUpperCase(),
            style: { setProperty() {} },
            children: [],
            dataset: {},
            isConnected: true,
            hidden: false,
            scrollHeight: 800,
            clientHeight: 280,
            scrollTop: 0,
            get className() { return [...classes].join(' '); },
            set className(v) {
                classes.clear();
                for (const p of String(v || '').split(/\s+/).filter(Boolean)) classes.add(p);
            },
            classList: {
                add(...list) { for (const c of list) classes.add(c); },
                remove(...list) { for (const c of list) classes.delete(c); },
                toggle(c, force) {
                    const next = force === undefined ? !classes.has(c) : Boolean(force);
                    if (next) classes.add(c);
                    else classes.delete(c);
                    return next;
                },
                contains: (c) => classes.has(c),
            },
            append(...nodes) {
                for (const n of nodes) {
                    if (n && typeof n === 'object') {
                        n.parentElement = el;
                        this.children.push(n);
                        if (n.id) byId.set(n.id, n);
                    }
                }
            },
            set innerHTML(_v) { this.children = []; },
            setAttribute(k, v) { attrs.set(k, String(v)); },
            getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
            addEventListener(type, fn) {
                if (!listeners.has(type)) listeners.set(type, []);
                listeners.get(type).push(fn);
            },
            click() {
                for (const fn of listeners.get('click') || []) {
                    fn({ target: el, preventDefault() {}, stopPropagation() {} });
                }
            },
            contains(other) {
                if (other === el) return true;
                for (const c of el.children) {
                    if (c && typeof c.contains === 'function' && c.contains(other)) return true;
                }
                return false;
            },
            querySelector(sel) {
                const cls = sel.startsWith('.') ? sel.slice(1) : '';
                const stack = [...el.children];
                while (stack.length) {
                    const cur = stack.shift();
                    if (!cur || typeof cur !== 'object') continue;
                    if (cls && cur.classList?.contains?.(cls)) return cur;
                    if (Array.isArray(cur.children)) stack.push(...cur.children);
                }
                return null;
            },
            querySelectorAll() { return []; },
            getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 280, right: 320, bottom: 280 }),
            select() {},
            focus() {},
            remove() { byId.delete(this.id); },
        };
        return el;
    }

    const ams = {
        activeTableId: 'T',
        activeViewId: 'A',
        activeTable: { id: 'T', name: '测试表' },
        activeTableFields: {
            f1: { id: 'f1', name: '标题', type: 1 },
            f2: { id: 'f2', name: '引用', type: 19, property: { targetField: 'A' } },
        },
        activeView: {
            id: 'A',
            name: '主视图',
            property: {
                filterInfo: options.filterInfo ?? { conjunction: 'and', conditions: [] },
                sortInfo: [{ fieldId: 'f1', desc: false }],
                group: [{ fieldId: 'f1', desc: false }],
            },
            getVisibleRecords: () => ['r1'],
            getVisibleFields: () => ['f1', 'f2'],
        },
        renderer: {
            getActiveWidget: () => ({ source: {}, rowHeaderWidth: 50, getCellRect: () => ({ x: 50, y: 36, width: 120, height: 32 }) }),
            commandManager: { execute: () => ({ result: 2 }) },
        },
    };
    const canvas = {
        getBoundingClientRect: () => ({ top: 0, left: 0, width: 600, height: 400 }),
        __reactFiberTest: { stateNode: { activeModuleStore: ams, getActiveTableAndView() {} } },
    };
    if (options.canvasFiber) {
        delete canvas.__reactFiberTest;
        canvas.parentElement = { __reactFiber$test: options.canvasFiber };
    }

    const body = makeNode('body');
    const document = {
        body,
        createElement: (tag) => makeNode(tag),
        createDocumentFragment: () => makeNode('fragment'),
        createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
        getElementById: (id) => byId.get(id),
        querySelector: (s) => (s.includes('canvas') ? canvas : null),
        querySelectorAll: () => [],
        addEventListener(type, fn) {
            if (!docListeners.has(type)) docListeners.set(type, []);
            docListeners.get(type).push(fn);
        },
        removeEventListener() {},
        execCommand: options.execCommand ?? (() => false),
    };

    const env = {
        URL,
        document,
        location: { href: 'https://example.invalid/wiki/baseA?table=T&view=A', hostname: 'example.invalid' },
        navigator: { clipboard: options.clipboard ?? {} },
        window: {
            innerWidth: 1280,
            innerHeight: 800,
            prompt: options.prompt ?? (() => null),
            addEventListener() {},
            removeEventListener() {},
        },
        GM_getValue: (key, d) => (Object.prototype.hasOwnProperty.call(store, key) ? structuredClone(store[key]) : d),
        GM_setValue: (key, val) => { store[key] = structuredClone(val); },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        requestAnimationFrame: (fn) => { fn(); return 1; },
        setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
        clearTimeout() {},
    };
    env.window.location = env.location;

    const start = source.lastIndexOf('    if (document.body) {');
    assert.ok(start > 0);
    vm.runInNewContext(source.slice(0, start) + `
        globalThis.api = {
            showTextHoverPreview, hideTextHoverPreview, scheduleHoverPreview, isInsideHoverPreview,
            findTruncatedDomPreviewElement,
            getInternalBitableFaster,
            isEditableKeyboardTarget,
            saveManualSchemaBaseline,
            buildGlobalCommandItems,
            copyTextToClipboard,
            clearPersonalFilterState,
            undoLastSnapshotDelete,
            showFbeToast,
            mountLauncherUI,
            getSettings: () => settings,
            getSchemaSnapshots: () => schemaSnapshotsMap,
            getFilterSnapshots: () => filterSnapshots,
            saveFilterSnapshots,
        };
    })();`, env, { timeout: 2000 });

    return {
        env,
        api: env.api,
        store,
        ams,
        byId,
        timers,
        toast: () => byId.get('fbe-toast')?.textContent || '',
    };
}

test('UX-01: long hover preview becomes interactive/scrollable, supports pinning, and force-hides on Esc/close', () => {
    const s = createSandbox();
    const longText = '测试超长文本内容。'.repeat(60);
    s.api.showTextHoverPreview(longText, 100, 100, 'cell-1');
    const tip = s.byId.get('fbe-text-hover-tooltip');
    assert.ok(tip);
    assert.equal(tip.classList.contains('is-visible'), true);
    assert.equal(tip.classList.contains('is-interactive'), true);

    const body = tip.querySelector('.fbe-hover-body');
    const pinBtn = tip.querySelector('.fbe-hover-pin');
    assert.ok(body && pinBtn);
    assert.equal(s.api.isInsideHoverPreview(body), true);

    // Moving cursor inside the tooltip must not hide it
    s.api.scheduleHoverPreview({ target: body, clientX: 120, clientY: 120 });
    assert.equal(tip.classList.contains('is-visible'), true);

    // Pinning keeps tooltip visible on non-forced hide (e.g. outside mousemove), and force hide (Esc/close) dismisses it
    pinBtn.click();
    assert.equal(tip.classList.contains('is-pinned'), true);
    s.api.hideTextHoverPreview(false);
    assert.equal(tip.classList.contains('is-visible'), true);
    s.api.hideTextHoverPreview(true);
    assert.equal(tip.classList.contains('is-visible'), false);
    assert.equal(tip.classList.contains('is-pinned'), false);
});

test('v0.22.2: internal bitable store is found via canvas ancestor chain even in huge fiber trees', () => {
    function makeFiber(stateNode = null) {
        return { stateNode, return: null, sibling: null, child: null };
    }
    const activeStore = {
        activeModuleStore: { activeView: { id: 'A', name: '基础表格-不开放' }, activeTable: { id: 'T', name: '4-1 中心进展&入组数据' } },
        getActiveTableAndView() { return {}; },
    };
    const activeFiber = makeFiber(activeStore);
    const leaf = makeFiber(null);
    leaf.return = activeFiber;
    const branchTop = makeFiber(null);
    activeFiber.return = branchTop;
    const root = makeFiber(null);
    branchTop.return = root;

    // Simulate a large sidebar tree (>30k fibers) that is visited before the canvas branch.
    let cursor = makeFiber(null);
    root.child = cursor;
    cursor.return = root;
    for (let i = 0; i < 32000; i += 1) {
        const next = makeFiber(null);
        next.return = cursor;
        cursor.child = next;
        cursor = next;
    }
    cursor.sibling = branchTop;

    const s = createSandbox({}, { canvasFiber: leaf });
    assert.equal(s.api.getInternalBitableFaster(), activeStore);
});

test('v0.22.1: hover preview never concatenates toolbar/action groups and still previews real truncated text', () => {
    const s = createSandbox();
    const labels = ['添加记录', '字段配置', '视图配置1', '筛选', '分组', '排序', '行高', '填色', '智能提醒', '生成页面', '已选 0 行', '复制', '评论'];
    const children = labels.map(text => ({
        nodeType: 1,
        textContent: text,
        children: [],
        classList: { contains: () => false },
    }));
    const makeTarget = ({ childNodes = [], text = '', hasInteractive = false, toolbarClosest = false }) => ({
        nodeType: 1,
        tagName: 'DIV',
        children: childNodes,
        textContent: text,
        scrollWidth: 520,
        clientWidth: 180,
        classList: { contains: () => false },
        hasAttribute: () => false,
        parentElement: null,
        closest(sel) {
            if (sel.includes('canvas')) return null;
            if (sel.includes('#bitable-container')) return {};
            if (sel.includes('toolbar') || sel.includes('tool-bar')) return toolbarClosest ? {} : null;
            return null;
        },
        matches() { return false; },
        querySelector(sel) {
            if (hasInteractive && /button|role=/.test(sel)) return { nodeType: 1 };
            return null;
        },
    });

    // Toolbar wrapper containing interactive controls is ignored
    const toolbar = makeTarget({ childNodes: children, text: labels.join(''), hasInteractive: true });
    assert.equal(s.api.findTruncatedDomPreviewElement(toolbar), null);
    // Toolbar recognized by class/role is ignored immediately
    const labelGroup = makeTarget({ childNodes: children, text: labels.join(''), toolbarClosest: true });
    assert.equal(s.api.findTruncatedDomPreviewElement(labelGroup), null);
    // Plain container of multiple short labels is also ignored even without button roles
    const plainGroup = makeTarget({ childNodes: children, text: labels.join('') });
    assert.equal(s.api.findTruncatedDomPreviewElement(plainGroup), null);

    // Real truncated text still produces a preview
    const realText = '这是一段确实被截断的长文本内容，需要在悬停时显示完整内容';
    const cell = makeTarget({ text: realText });
    const preview = s.api.findTruncatedDomPreviewElement(cell);
    assert.ok(preview);
    assert.equal(preview.text, realText);

    // Hovering toolbar wrappers must not schedule a tooltip timer
    const before = s.timers.length;
    s.api.scheduleHoverPreview({ target: labelGroup, clientX: 10, clientY: 10 });
    s.api.scheduleHoverPreview({ target: toolbar, clientX: 10, clientY: 10 });
    assert.equal(s.timers.length, before);
});

test('BUG-08: cancelling schema baseline prompt adds 0 snapshots; blank OK adds 1; named OK adds 1', () => {
    const s = createSandbox();
    const cancelRes = s.api.saveManualSchemaBaseline(() => null);
    assert.equal(cancelRes.saved, false);
    assert.equal(cancelRes.cancelled, true);
    assert.equal(Object.keys(s.api.getSchemaSnapshots()).length, 0);

    const blankRes = s.api.saveManualSchemaBaseline(() => '');
    assert.equal(blankRes.saved, true);
    assert.equal(s.api.getSchemaSnapshots()['baseA|T'].length, 1);

    const namedRes = s.api.saveManualSchemaBaseline(() => '上线基线');
    assert.equal(namedRes.saved, true);
    assert.equal(s.api.getSchemaSnapshots()['baseA|T'].length, 2);
    assert.equal(s.api.getSchemaSnapshots()['baseA|T'][0].label, '上线基线');
});

test('BUG-09: diffTableSchemas and computeSchemaFingerprint share field rules and detect lookup targetField & old/new values', () => {
    const oldSchema = {
        fields: [
            { fieldId: 'F1', name: '引用列', type: 19, targetField: 'fldOld', description: '旧说明' },
            { fieldId: 'F2', name: '计算列', type: 20, formula: '1+1' },
        ],
    };
    const newSchema = {
        fields: [
            { fieldId: 'F1', name: '引用列', type: 19, targetField: 'fldNew', description: '新说明' },
            { fieldId: 'F2', name: '计算列', type: 20, formula: '2+2' },
        ],
    };
    assert.notEqual(helpers.computeSchemaFingerprint(oldSchema), helpers.computeSchemaFingerprint(newSchema));
    const diff = helpers.diffTableSchemas(oldSchema, newSchema);
    assert.equal(diff.changed.length, 2);
    assert.ok(diff.changed[0].diffs.some(d => d.includes('fldOld') && d.includes('fldNew')));
    assert.ok(diff.changed[0].diffs.some(d => d.includes('旧说明') && d.includes('新说明')));
    assert.ok(diff.changed[1].diffs.some(d => d.includes('1+1') && d.includes('2+2')));
});

test('BUG-10: disabled features are excluded from global command search and expose zero private record marks', () => {
    const s = createSandbox({
        fbe_settings_v1: {
            configBackup: false,
            recordMarks: false,
            schemaExport: false,
            shortcutCheatSheet: false,
            excelMappingGuide: false,
            workStateSnapshots: false,
        },
        fbe_record_marks_v1: { 'baseA|T': [{ recordId: 'r1', title: '机密客户', note: '私密备注', tag: 'important' }] },
    });
    const items = s.api.buildGlobalCommandItems();
    const leaked = items.filter(it => /^(act:header|act:shortcut|act:work-state|mark:)/.test(it.id));
    assert.equal(leaked.length, 0);
    // Config backup is always-on built-in (no toggle switch required).
    assert.equal(items.filter(it => /^act:backup-/.test(it.id)).length, 2);
    assert.equal(JSON.stringify(items).includes('机密客户'), false);
});

test('BUG-11: clipboard fallback returning false reports failure and opens manual copy dialog instead of claiming success', async () => {
    const s = createSandbox({}, { execCommand: () => false });
    const ok = await s.api.copyTextToClipboard('表头A\t表头B', '复制成功');
    assert.equal(ok, false);
    assert.match(s.toast(), /复制失败/);
    assert.ok(s.byId.get('fbe-manual-copy-overlay'));
});

test('UX-02: clearing personal filter reports whether public filter conditions remain and never touches sort/group', () => {
    // Public view has 1 existing filter condition
    const sWithPub = createSandbox({}, {
        filterInfo: { conjunction: 'and', conditions: [{ fieldId: 'f1', operator: 'is', value: '公共条件' }] },
    });
    const res1 = sWithPub.api.clearPersonalFilterState();
    assert.equal(res1.ok, true);
    assert.equal(res1.remainingPublicConditions, 1);
    assert.match(sWithPub.toast(), /公共视图原有的 1 条筛选条件/);
    assert.match(sWithPub.toast(), /排序与分组不受影响/);

    // Public view has 0 filter conditions
    const sNoPub = createSandbox({}, {
        filterInfo: { conjunction: 'and', conditions: [] },
    });
    const res2 = sNoPub.api.clearPersonalFilterState();
    assert.equal(res2.remainingPublicConditions, 0);
    assert.match(sNoPub.toast(), /无公共筛选条件/);
});

test('UX-03: clicking feature label never disables switch; only dedicated switch toggles; editable inputs block shortcuts', () => {
    const s = createSandbox();
    assert.equal(s.api.isEditableKeyboardTarget({ nodeType: 1, tagName: 'INPUT' }), true);
    assert.equal(s.api.isEditableKeyboardTarget({ nodeType: 1, tagName: 'TEXTAREA' }), true);
    assert.equal(s.api.isEditableKeyboardTarget({ nodeType: 1, tagName: 'DIV', isContentEditable: true }), true);
    assert.equal(s.api.isEditableKeyboardTarget({ nodeType: 1, tagName: 'DIV', isContentEditable: false }), false);

    // Verify menu DOM separates .fbe-feature-main from .fbe-feature-pill[role="switch"]
    assert.match(source, /mainBtn\.className = 'fbe-feature-main'/);
    assert.match(source, /pill\.setAttribute\('role', 'switch'\)/);
    assert.match(source, /if \(isEditableKeyboardTarget\(event\.target\)\) return;/);
});

test('UX-04: three snapshot types use distinct content-based names and support undo delete recovery', () => {
    const labelByKey = Object.fromEntries(helpers.FEATURE_LIST.map(f => [f.key, f.label]));
    assert.equal(labelByKey.filterSnapshots, '我的筛选');
    assert.equal(labelByKey.workStateSnapshots, '视图设置');
    assert.equal(labelByKey.schemaDiff, '结构变更记录');

    // Undo delete recovery restores deleted snapshot
    const fi = { conjunction: 'and', conditions: [{ fieldId: 'f1', operator: 'is', value: 'x' }] };
    const s = createSandbox({
        fbe_filter_snapshots_v1: [{ id: 's1', name: '高优待办', tableKey: 'baseA|T', filterInfo: fi }],
    });
    const prev = s.api.getFilterSnapshots().slice();
    s.api.saveFilterSnapshots([]);
    assert.equal(s.api.getFilterSnapshots().length, 0);
    s.api.showFbeToast('已删除我的筛选「高优待办」', 6500, {
        label: '高优待办',
        restore: () => s.api.saveFilterSnapshots(prev),
    });
    const undoRes = s.api.undoLastSnapshotDelete();
    assert.equal(undoRes.ok, true);
    assert.equal(s.api.getFilterSnapshots().length, 1);
    assert.equal(s.api.getFilterSnapshots()[0].name, '高优待办');
});
