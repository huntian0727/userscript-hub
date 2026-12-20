'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.22.0 presets: exact counts (lite=9, standard=10, pro=13) and valid keys', () => {
    assert.equal(helpers.NEW_USER_DEFAULT_PRESET, 'standard');
    assert.deepEqual(helpers.FEATURE_PRESETS.map(p => p.key), ['lite', 'standard', 'pro']);

    const allKeys = new Set(Object.keys(helpers.DEFAULT_SETTINGS));
    const expectedCounts = { lite: 9, standard: 10, pro: 13 };

    for (const [presetKey, count] of Object.entries(expectedCounts)) {
        const preset = helpers.FEATURE_PRESETS.find(p => p.key === presetKey);
        assert.ok(preset, `preset ${presetKey} should exist`);
        assert.equal(preset.keys.length, count, `${presetKey} should have ${count} keys`);
        assert.equal(new Set(preset.keys).size, count, `${presetKey} keys should be unique`);
        for (const k of preset.keys) {
            assert.ok(allKeys.has(k), `${presetKey} key ${k} must exist in DEFAULT_SETTINGS`);
        }

        const built = helpers.buildPresetSettings(presetKey);
        const enabledKeys = Object.entries(built).filter(([, v]) => v === true).map(([k]) => k);
        assert.equal(enabledKeys.length, count);
        assert.equal(helpers.detectActivePreset(built), presetKey);
    }

    // Standard is a strict subset of Pro; Lite includes Excel newcomer helpers
    const lite = helpers.FEATURE_PRESETS.find(p => p.key === 'lite');
    const standard = helpers.FEATURE_PRESETS.find(p => p.key === 'standard');
    const pro = helpers.FEATURE_PRESETS.find(p => p.key === 'pro');
    assert.ok(lite.keys.includes('excelMappingGuide'));
    assert.ok(lite.keys.includes('fieldTypeAssistant'));
    for (const k of standard.keys) {
        assert.ok(pro.keys.includes(k), `pro should include standard key ${k}`);
    }
    // High-impact / niche features stay off in standard default
    const std = helpers.buildPresetSettings('standard');
    assert.equal(std.disableMentionNotify, false);
    assert.equal(std.cellColorMarks, false);
    assert.equal(std.schemaExport, false);
    assert.equal(std.schemaDiff, false);
    assert.equal(std.configBackup, false);
});

test('v0.22.0 presets: detectActivePreset returns custom on tweak and diffPresetSettings computes exact delta', () => {
    const std = helpers.buildPresetSettings('standard');
    const custom = { ...std, cellColorMarks: true };
    assert.equal(helpers.detectActivePreset(custom), 'custom');

    const diffToPro = helpers.diffPresetSettings(std, 'pro');
    assert.deepEqual(diffToPro.toEnable.map(i => i.key).sort(), ['fieldConfigOnlyVisible', 'schemaDiff', 'schemaExport']);
    assert.deepEqual(diffToPro.toDisable, []);

    const diffToLite = helpers.diffPresetSettings(std, 'lite');
    assert.deepEqual(diffToLite.toEnable.map(i => i.key).sort(), ['excelMappingGuide', 'fieldTypeAssistant']);
    assert.deepEqual(diffToLite.toDisable.map(i => i.key).sort(), ['filterSnapshots', 'globalCommandSearch', 'workStateSnapshots']);

    const diffSame = helpers.diffPresetSettings(std, 'standard');
    assert.deepEqual(diffSame.toEnable, []);
    assert.deepEqual(diffSame.toDisable, []);
});

test('v0.22.0 resolveInitialSettings: fresh install defaults to standard (10), existing user upgrade preserves all saved toggles', () => {
    // Fresh install (null / undefined / malformed) -> standard (10 items)
    for (const raw of [null, undefined, '', 42, []]) {
        const resolved = helpers.resolveInitialSettings(raw);
        assert.equal(helpers.detectActivePreset(resolved), 'standard');
        assert.equal(Object.values(resolved).filter(Boolean).length, 10);
    }

    // Existing user upgrading from older version (had all 20 true except 1 manually disabled)
    const oldSaved = { ...helpers.DEFAULT_SETTINGS, disableMentionNotify: false };
    const upgraded = helpers.resolveInitialSettings(oldSaved);
    assert.equal(upgraded.disableMentionNotify, false);
    assert.equal(upgraded.cellColorMarks, true);
    assert.equal(upgraded.schemaExport, true);
    assert.equal(upgraded.filterOnlyVisibleFields, true);
    assert.equal(Object.values(upgraded).filter(Boolean).length, 19);

    // Partial legacy object (missing newly added keys) still uses normalizeSettings defaults without clobbering
    const partial = helpers.resolveInitialSettings({ recordMarks: false, viewGuard: true });
    assert.equal(partial.recordMarks, false);
    assert.equal(partial.viewGuard, true);
    assert.equal(partial.schemaDiff, true);
});

test('v0.22.0 runtime: preset switch previews diff, honors cancel/confirm, and never deletes personal data', () => {
    const byId = new Map();
    const store = {
        fbe_record_marks_v1: { 'b|t': [{ recordId: 'r1', tag: 'important', title: '重要记录', note: '保留' }] },
        fbe_filter_snapshots_v1: [{ id: 'fs1', name: '我的筛选', filterInfo: { conjunction: 'and', conditions: [] } }],
        fbe_work_state_snapshots_v1: { 'b|t': [{ id: 'ws1', name: '视图快照', state: {} }] },
        fbe_cell_color_marks_v1: { 'b|t': { rows: { r1: 'yellow' }, cols: {}, cells: {} } },
    };

    function makeNode(tag = 'div') {
        const listeners = new Map();
        const classes = new Set();
        const el = {
            nodeType: 1,
            tagName: tag.toUpperCase(),
            style: { setProperty() {} },
            children: [],
            dataset: {},
            isConnected: true,
            hidden: false,
            textContent: '',
            offsetWidth: 40,
            offsetHeight: 40,
            offsetLeft: 0,
            offsetTop: 0,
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
            setAttribute() {},
            getAttribute() { return null; },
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
                return el.children.some(c => c && typeof c.contains === 'function' && c.contains(other));
            },
            getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 280, right: 320, bottom: 280 }),
            querySelector() { return null; },
            querySelectorAll() { return []; },
            focus() {},
            remove() { byId.delete(this.id); },
        };
        return el;
    }

    const collectText = (n) => {
        if (!n) return '';
        return [n.textContent || '', ...(n.children || []).map(collectText)].join(' ');
    };
    const findButtons = (n, out = []) => {
        if (!n) return out;
        if (n.tagName === 'BUTTON') out.push(n);
        for (const c of n.children || []) findButtons(c, out);
        return out;
    };

    const document = {
        body: makeNode('body'),
        head: makeNode('head'),
        documentElement: { clientWidth: 1280, clientHeight: 800 },
        createElement: (tag) => makeNode(tag),
        createDocumentFragment: () => makeNode('fragment'),
        createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
        getElementById: (id) => byId.get(id),
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener() {},
        removeEventListener() {},
    };

    const env = {
        URL,
        document,
        navigator: { platform: 'Win32', userAgent: 'Chrome' },
        location: { href: 'https://example.invalid/wiki/b?table=t&view=v', hostname: 'example.invalid' },
        window: { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} },
        GM_getValue: (key, d) => (Object.prototype.hasOwnProperty.call(store, key) ? structuredClone(store[key]) : d),
        GM_setValue: (key, val) => { store[key] = structuredClone(val); },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        requestAnimationFrame: (fn) => { fn(); return 1; },
        setTimeout: () => 1,
        clearTimeout() {},
    };
    env.window.location = env.location;

    const start = source.lastIndexOf('    if (document.body) {');
    assert.ok(start > 0);
    vm.runInNewContext(source.slice(0, start) + `
        mountLauncherUI();
        globalThis.api = {
            getSettings: () => ({ ...settings }),
            applyFeaturePreset,
        };
    })();`, env, { timeout: 2000 });

    const root = byId.get('fbe-launcher-root');
    assert.ok(root, 'launcher root should mount');
    const getPresetBtn = (key) => findButtons(root).find(b => b.dataset.presetKey === key);
    const btnLite = getPresetBtn('lite');
    const btnStd = getPresetBtn('standard');
    const btnPro = getPresetBtn('pro');
    assert.ok(btnLite && btnStd && btnPro, 'all 3 preset buttons should render');

    // Fresh install boot -> standard (10 items)
    assert.equal(helpers.detectActivePreset(env.api.getSettings()), 'standard');

    // Clicking already active standard preset -> no modal, toast only
    btnStd.click();
    assert.equal(byId.get('fbe-modal-overlay'), undefined);
    assert.match(byId.get('fbe-toast')?.textContent || '', /当前已是「标准模式」/);

    // Clicking pro -> opens diff preview modal; Cancel leaves settings untouched
    btnPro.click();
    const modal1 = byId.get('fbe-modal-overlay');
    assert.ok(modal1, 'should open diff preview modal');
    const modal1Text = collectText(modal1);
    assert.match(modal1Text, /将开启（3 项）/);
    assert.match(modal1Text, /完整保留/);
    const cancelBtn = findButtons(modal1).find(b => b.textContent === '取消');
    assert.ok(cancelBtn);
    cancelBtn.click();
    assert.equal(helpers.detectActivePreset(env.api.getSettings()), 'standard');

    // Clicking pro -> Confirm applies 13 items and preserves personal data
    btnPro.click();
    const modal2 = byId.get('fbe-modal-overlay');
    const confirmBtn = findButtons(modal2).find(b => b.textContent.includes('确认切换'));
    assert.ok(confirmBtn);
    confirmBtn.click();
    assert.equal(helpers.detectActivePreset(env.api.getSettings()), 'pro');
    assert.equal(Object.values(env.api.getSettings()).filter(Boolean).length, 13);
    assert.equal(helpers.detectActivePreset(store.fbe_settings_v1), 'pro');

    // Clicking lite (9 items) -> Confirm disables 6 items, enables 2 items, ZERO personal data deleted
    btnLite.click();
    const modal3 = byId.get('fbe-modal-overlay');
    const modal3Text = collectText(modal3);
    assert.match(modal3Text, /将开启（2 项）/);
    assert.match(modal3Text, /将关闭（6 项）/);
    findButtons(modal3).find(b => b.textContent.includes('确认切换')).click();
    assert.equal(helpers.detectActivePreset(env.api.getSettings()), 'lite');
    assert.equal(Object.values(env.api.getSettings()).filter(Boolean).length, 9);
    assert.equal(store.fbe_record_marks_v1['b|t'].length, 1);
    assert.equal(store.fbe_filter_snapshots_v1.length, 1);
    assert.equal(store.fbe_work_state_snapshots_v1['b|t'].length, 1);
    assert.equal(store.fbe_cell_color_marks_v1['b|t'].rows.r1, 'yellow');
});

test('v0.22.0 dead-code cleanup: zero legacy symbols, overlays, keys, stubs, or listeners remain', () => {
    const forbidden = [
        'NAV_FAVORITES_KEY', 'NAV_RECENTS_KEY', 'FIELD_ALIASES_KEY', 'FORMULA_HISTORY_KEY', 'FORMULA_FAVORITES_KEY',
        'COMPARE_OVERLAY_ID', 'FORMULA_OVERLAY_ID', 'DEP_OVERLAY_ID', 'DQ_OVERLAY_ID',
        'fbe-compare-overlay', 'fbe-formula-overlay', 'fbe-dep-overlay', 'fbe-dq-overlay',
        'fbe-nav-fav-', 'fbe-alias-card', 'fbe-filter-summary-box', 'fbe-p5-card',
        'formatFilterReadableSummary', 'diffRecordValues', 'normalizeNavFavorites', 'toggleNavFavorite',
        'normalizeFieldAliases', 'setFieldAliasEntry', 'formatFieldWithAlias', 'buildBitableCurlExample',
        'extractFormulaFieldRefs', 'checkFormulaBrackets', 'formatBitableFormula',
        'buildFieldDependencyGraph', 'runDataQualityScan',
        'openRecordCompareModal', 'openFormulaWorkbenchModal', 'openFieldDependencyModal', 'openDataQualityModal',
        'aliasUIHandles', 'devToolboxUIHandles', 'formulaCardUIHandles', 'depCardUIHandles', 'dqCardUIHandles',
        '_unused', 'if (false)',
        'filterSummaryText', 'navFavorites', 'recordCompare', 'devToolbox',
        'formulaEnhancer', 'fieldDependencyAnalysis', 'dataQualityCheck', 'fieldAliases',
    ];
    for (const token of forbidden) {
        assert.equal(source.includes(token), false, `Removed dead-code token still found: ${token}`);
    }

    // Active nav helpers required by Alt+K globalCommandSearch must remain intact
    assert.match(source, /function getCurrentNavMeta\(/);
    assert.match(source, /function jumpToNavEntry\(/);
    assert.match(source, /fbe-preset-bar/);
});
