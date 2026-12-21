'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

function createLayoutSandbox(viewState, execImpl) {
    const calls = [];
    const ams = {
        activeTableId: 'T',
        activeViewId: 'V',
        activeTable: { id: 'T', name: '测试表' },
        activeTableFields: { f1: { id: 'f1', name: '标题' } },
        activeView: {
            id: 'V',
            name: '表格',
            property: {
                colInfos: { f1: { hidden: false } },
                rowHeightLevel: viewState.rowHeightLevel,
                frozenColCount: viewState.frozenColCount,
            },
            getRowHeightLevel: () => viewState.rowHeightLevel,
            getRowHeightPx: () => viewState.rowHeightPx ?? null,
            getFrozenColumnCount: () => viewState.frozenColCount,
            getVisibleRecords: () => ['r1'],
            getVisibleFields: () => ['f1'],
        },
        renderer: {
            getActiveWidget: () => ({ source: {}, rowHeaderWidth: 50, getCellRect: () => ({ x: 50, y: 36, width: 120, height: 32 }) }),
            commandManager: {
                execute(cmd) {
                    calls.push(cmd);
                    return execImpl(cmd);
                },
            },
        },
    };
    const canvas = {
        getBoundingClientRect: () => ({ top: 0, left: 0, width: 600, height: 400 }),
        __reactFiberTest: { stateNode: { activeModuleStore: ams, getActiveTableAndView() {} } },
    };
    const env = {
        URL,
        document: {
            body: { append() {} },
            createElement: () => ({ style: {}, dataset: {}, append() {}, setAttribute() {}, addEventListener() {} }),
            getElementById: () => null,
            querySelector: (s) => (s.includes('canvas') ? canvas : null),
            querySelectorAll: () => [],
        },
        location: { href: 'https://example.invalid/base/b?table=T&view=V', hostname: 'example.invalid' },
        window: { location: { href: 'https://example.invalid/base/b?table=T&view=V' } },
        GM_getValue: (_k, d) => d,
        GM_setValue() {},
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        requestAnimationFrame: (fn) => { fn(); return 1; },
        setTimeout: () => 1,
        clearTimeout() {},
    };
    const start = source.lastIndexOf('    if (document.body) {');
    vm.runInNewContext(source.slice(0, start) + `
        globalThis.apply = applyWorkStateSnapshot;
    })();`, env, { timeout: 2000 });
    return { apply: env.apply, calls };
}

test('v0.25.6 treats unchanged rowHeight and frozenColCount as success instead of false failure', () => {
    const s = createLayoutSandbox(
        { rowHeightLevel: 1, frozenColCount: 5 },
        (cmd) => {
            if (cmd.cmd === 'SetGridRowHeight' || cmd.cmd === 'SetGridFrozenColumn') return null;
            return { result: 2 };
        }
    );
    const res = s.apply({
        id: '__undo__',
        name: '撤销上一版',
        state: { filterInfo: { conjunction: 'and', conditions: [] }, sortInfo: [], group: [], hiddenFieldIds: [], rowHeightLevel: 1, frozenColCount: 5 },
    }, true);
    assert.equal(res.ok, true);
    assert.equal(res.partial, false);
    assert.equal(res.failed.length, 0);
    assert.equal(s.calls.some(c => c.cmd === 'SetGridRowHeight'), false);
    assert.equal(s.calls.some(c => c.cmd === 'SetGridFrozenColumn'), false);

    // Real mismatch where Feishu still returns null -> still reported honestly as failure
    const sFail = createLayoutSandbox(
        { rowHeightLevel: 2, frozenColCount: 1 },
        (cmd) => {
            if (cmd.cmd === 'SetGridRowHeight' || cmd.cmd === 'SetGridFrozenColumn') return null;
            return { result: 2 };
        }
    );
    const resFail = sFail.apply({
        id: '__undo__',
        name: '撤销上一版',
        state: { filterInfo: { conjunction: 'and', conditions: [] }, sortInfo: [], group: [], hiddenFieldIds: [], rowHeightLevel: 1, frozenColCount: 5 },
    }, true);
    assert.equal(resFail.ok, false);
    assert.equal(resFail.partial, true);
    assert.deepEqual(Array.from(resFail.failed, f => f.key).sort(), ['frozen', 'rowHeight']);
});
