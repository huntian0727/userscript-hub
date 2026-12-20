'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

// Run the browser branch without installing the document-wide listeners.
function fixture() {
    const byId = new Map();
    function element() {
        return {
            style: {}, dataset: {}, children: [], isConnected: true,
            setAttribute() {},
            append(...nodes) {
                this.children.push(...nodes);
                for (const node of nodes) if (node.id) byId.set(node.id, node);
            },
            set innerHTML(value) { this.children = []; },
            remove() { byId.delete(this.id); },
        };
    }
    const rows = ['rA', 'rB'], fields = ['fA', 'fB'];
    const grid = { source: {}, rowHeaderWidth: 50, getCellRect: ({ row, col }) =>
        ({ x: 50 + col * 120, y: 36 + row * 32, width: 120, height: 32 }) };
    const activeModuleStore = {
        activeTable: { id: 'T' },
        activeView: { getVisibleRecords: () => rows, getVisibleFields: () => fields },
        renderer: { getActiveWidget: () => grid },
    };
    const canvas = {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 400 }),
        __reactFiberTest: { stateNode: { activeModuleStore, getActiveTableAndView() {} } },
    };
    const document = {
        body: element(), createElement: element, createDocumentFragment: element,
        getElementById: id => byId.get(id),
        querySelector: selector => selector.includes('canvas') ? canvas : null,
        querySelectorAll: () => [],
    };
    const stored = { 'baseA|T': { rows: { rA: 'yellow' }, cells: { 'rA|fA': 'yellow' } } };
    const env = {
        URL, document, location: { href: 'https://example.invalid/wiki/baseA?table=T&view=A' },
        GM_getValue: (key, fallback) => (
            key === 'fbe_cell_color_marks_v1'
                ? stored
                : (key === 'fbe_settings_v1' ? { ...helpers.DEFAULT_SETTINGS } : fallback)
        ),
        MutationObserver: class { observe() {} },
        requestAnimationFrame: cb => cb(), Event,
    };
    const start = source.lastIndexOf('    if (document.body) {');
    assert.ok(start > 0);
    vm.runInNewContext(source.slice(0, start) + `
        globalThis.api = { renderGridColorOverlay, processMentionWrapper, searchRecentPerson,
            applyFieldConfigFilter, panelFilterState, mayAffectPluginPanel };
    })();`, env);
    const overlay = () => byId.get('fbe-grid-color-overlay');
    return { ...env.api, rows, fields, grid, overlay };
}

test('colors follow in-place row/field swaps and disappear after equal-count filtering', () => {
    const f = fixture();
    const render = () => {
        f.renderGridColorOverlay();
        return f.overlay().children[0].children.map(el => el.style.cssText);
    };
    assert.match(render()[1], /left:50px;top:36px/);
    const frag = f.overlay().children[0];
    render();
    assert.equal(f.overlay().children[0], frag);
    f.rows.reverse();
    for (const band of render()) assert.match(band, /top:68px/);
    f.fields.reverse();
    assert.match(render()[1], /left:170px;top:68px/);
    f.rows[1] = 'other';
    assert.equal(render().length, 0);
    f.rows[0] = 'rA';
    assert.match(render()[1], /left:170px;top:36px/);
    f.grid.getCellRect = () => { throw Error('layout changed'); };
    f.renderGridColorOverlay();
    assert.equal(f.overlay(), undefined);
});

test('color fill layer and mark rail stay below Feishu popovers in stacking order', () => {
    const f = fixture();
    f.renderGridColorOverlay();
    const overlayStyle = f.overlay().style.cssText || '';
    const overlayZ = Number((overlayStyle.match(/z-index:\s*(-?\d+)/) || [])[1]);
    assert.equal(overlayZ, 0);
    assert.ok(overlayZ < 10, 'overlay must stay below Feishu popovers (z-index >= 10)');
    assert.match(source, /rail\.style\.cssText = 'position:fixed;z-index:1;/);
});

test('large virtual grid reads the viewport rather than all record IDs', () => {
    const f = fixture();
    f.rows.length = 50000;
    f.rows[40000] = 'rA';
    Object.defineProperty(f.rows, 1000, { get() { throw Error('offscreen ID read'); } });
    let calls = 0;
    f.grid.getCellRect = ({row, col}) => {
        calls++;
        return { x: 50 + col * 120, y: 36 + (row - 40000) * 32, width: 120, height: 32 };
    };
    f.renderGridColorOverlay();
    assert.match(f.overlay().children[0].children[1].style.cssText, /top:36px/);
    assert.ok(calls < 60);
});

test('recent names populate search only, never click the first match or submit Enter', () => {
    const f = fixture();
    const events = [];
    class Input { set value(v) { this.text = v; } }
    const input = new Input();
    input.dispatchEvent = e => events.push(e.type);
    const root = { isConnected: true, querySelector: () => input,
        querySelectorAll() { throw Error('do not resolve identity by name'); } };
    f.searchRecentPerson('同名测试', root);
    assert.equal(input.text, '同名测试');
    assert.deepEqual(events, ['input', 'change']);
});

test('notification badge follows manual changes and never claims a rejected click succeeded', async () => {
    for (const rejected of [true, false]) {
        const f = fixture();
        let badge = null;
        const handlers = {};
        const input = { checked: true, matches: () => true, click() { if (!rejected) this.checked = !this.checked; } };
        const wrapper = {
            isConnected: true, querySelector: s => s === '.fbe-mention-badge' ? badge : input,
            addEventListener: (k, fn) => { handlers[k] = fn; },
            append(el) { badge = el; el.remove = () => { badge = null; }; },
        };
        await f.processMentionWrapper(wrapper);
        assert.equal(!!badge, !rejected);
        input.checked = true;
        handlers.change();
        assert.equal(badge, null);
        await f.processMentionWrapper(wrapper);
        assert.equal(input.checked, true);
        input.checked = false;
        handlers.change();
        assert.ok(badge);
    }
});

test('unchanged panel counts do not cause DOM writes or start plugin searches', () => {
    const f = fixture();
    const panel = { isConnected: true, querySelectorAll: () => [], querySelector: () => null };
    let writes = 0;
    const stat = { set textContent(v) { this.text = v; writes++; }, get textContent() { return this.text; } };
    f.panelFilterState.set(panel, { onlyVisible: false, stat });
    f.applyFieldConfigFilter(panel);
    f.applyFieldConfigFilter(panel);
    assert.equal(writes, 1);
    assert.equal(f.mayAffectPluginPanel({ textContent: '显示 38 / 隐藏 3' }), false);
    assert.equal(f.mayAffectPluginPanel({ textContent: '探索插件市场' }), true);
});
