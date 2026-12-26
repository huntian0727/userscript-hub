const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const source = fs.readFileSync(require.resolve('../userscripts/feishu-admin-favorites.user.js'), 'utf8');

function makeEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    return {
        tagName: tag.toUpperCase(),
        children: [],
        parentElement: null,
        className: '',
        textContent: '',
        innerHTML: '',
        title: '',
        type: '',
        hidden: false,
        dataset: {},
        style: {},
        append(...nodes) {
            for (const node of nodes) {
                node.parentElement = this;
                this.children.push(node);
            }
        },
        setAttribute(key, value) { attrs.set(key, String(value)); },
        getAttribute(key) { return attrs.get(key); },
        removeAttribute(key) { attrs.delete(key); },
        addEventListener(type, fn) { listeners.set(type, fn); },
        click() { listeners.get('click')?.({ stopPropagation() {} }); },
        getBoundingClientRect() { return { width: this._width ?? 240 }; },
    };
}

test('Sidebar bottom quick toggle shares handler and styles sticky footer', () => {
    assert.ok(source.includes('function toggleMenuFiltering()'));
    assert.ok(source.includes("filterSwitch.addEventListener('click', toggleMenuFiltering);"));
    assert.ok(source.includes('data-feishu-favorites-sidebar-toggle'));
    assert.ok(source.includes('position: sticky; bottom: 0;'));
    assert.ok(source.includes('data-collapsed="true"'));
});

test('Sidebar bottom quick toggle syncs state, hides when empty, and collapses when narrow', () => {
    let enabled = true;
    let refreshCalls = 0;
    let autoSyncCalls = 0;
    const mockSidebar = makeEl('aside');
    mockSidebar._width = 240;

    const start = source.indexOf('const sidebarToggleBarClass =');
    const end = source.indexOf('let hiddenNodes = new Set();');
    const fnStart = source.indexOf('function toggleMenuFiltering()');
    const fnEnd = source.indexOf('function refreshSidebar()');

    const harness = new Function('document', 'GM_setValue', 'menuFilterKey', 'menuFilteringIsEnabled', 'status', 'refreshSidebar', 'scheduleChangeAutoSync', 'ResizeObserver', `
        ${source.slice(start, end)}
        ${source.slice(fnStart, fnEnd)}
        return {
            setSidebar(s) { sidebar = s; },
            ensureSidebarToggle,
            updateSidebarToggleCollapse,
            getBar: () => sidebarToggleBar,
            getBtn: () => sidebarToggleButton,
        };
    `);

    const ctx = harness(
        { createElement: makeEl },
        (_k, v) => { enabled = v; },
        'sidebarFilteringEnabled',
        () => enabled,
        { textContent: '' },
        () => { refreshCalls++; },
        () => { autoSyncCalls++; },
        undefined,
    );
    ctx.setSidebar(mockSidebar);

    ctx.ensureSidebarToggle(0, true);
    assert.equal(ctx.getBar().hidden, true);
    assert.equal(mockSidebar.children.length, 1);

    ctx.ensureSidebarToggle(3, true);
    assert.equal(ctx.getBar().hidden, false);
    assert.equal(ctx.getBtn().getAttribute('aria-checked'), 'true');
    assert.match(ctx.getBtn().title, /已隐藏 3 条规则/);

    ctx.getBtn().click();
    assert.equal(enabled, false);
    assert.equal(refreshCalls, 1);
    assert.equal(autoSyncCalls, 1);

    ctx.ensureSidebarToggle(3, false);
    assert.equal(ctx.getBtn().getAttribute('aria-checked'), 'false');
    assert.match(ctx.getBtn().title, /保留 3 条规则/);

    mockSidebar._width = 64;
    ctx.updateSidebarToggleCollapse();
    assert.equal(ctx.getBar().getAttribute('data-collapsed'), 'true');

    mockSidebar._width = 240;
    ctx.updateSidebarToggleCollapse();
    assert.equal(ctx.getBar().getAttribute('data-collapsed'), undefined);

    ctx.ensureSidebarToggle(3, false);
    assert.equal(mockSidebar.children.length, 1);
});
