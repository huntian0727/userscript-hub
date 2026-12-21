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
    const calls = [];
    const store = structuredClone(initialStore);
    const lsStore = new Map();

    function node(tag = 'div') {
        return {
            tagName: tag.toUpperCase(),
            style: { setProperty() {} },
            children: [],
            dataset: {},
            isConnected: true,
            classList: { add() {}, remove() {}, toggle() {} },
            append(...nodes) {
                this.children.push(...nodes);
                for (const n of nodes) if (n?.id) byId.set(n.id, n);
            },
            set innerHTML(v) { this.children = []; },
            setAttribute() {},
            getAttribute() { return null; },
            addEventListener() {},
            select() {},
            remove() { byId.delete(this.id); },
        };
    }

    const rows = ['rA', 'rB'];
    const fields = ['fA', 'fB'];
    const grid = {
        source: {},
        rowHeaderWidth: 50,
        getCellRect: ({ row, col }) => ({ x: 50 + col * 120, y: 36 + row * 32, width: 120, height: 32 }),
    };
    const ams = {
        activeTableId: 'T',
        activeViewId: 'A',
        activeTable: { id: 'T', name: '表A' },
        activeTableFields: { fA: { id: 'fA', name: '字段A' }, fB: { id: 'fB', name: '字段B' } },
        activeView: {
            id: 'A',
            name: '视图A',
            property: { colInfos: { fA: { hidden: false }, fB: { hidden: false } } },
            getVisibleRecords: () => rows,
            getVisibleFields: () => fields,
        },
        renderer: {
            getActiveWidget: () => grid,
            commandManager: {
                execute(cmd) {
                    calls.push(cmd);
                    return { result: 2 };
                },
            },
        },
    };
    const canvas = {
        getBoundingClientRect: () => ({ top: 0, left: 0, width: 600, height: 400 }),
        __reactFiberTest: { stateNode: { activeModuleStore: ams, getActiveTableAndView() {} } },
    };

    let localFilterBarNodes = [];
    const document = {
        body: node('body'),
        createElement: (tag) => node(tag),
        createDocumentFragment: () => node('fragment'),
        getElementById: (id) => byId.get(id),
        querySelector: (s) => (s.includes('canvas') ? canvas : null),
        querySelectorAll: (s) => (s.includes('local-operation-notice-tag-content') ? localFilterBarNodes : []),
        execCommand: () => false,
    };

    const env = {
        URL,
        document,
        location: { href: 'https://example.invalid/wiki/baseA?table=T&view=A', hostname: 'example.invalid' },
        navigator: { clipboard: {} },
        window: { confirm: options.confirm ?? (() => true), prompt: options.prompt ?? (() => '') },
        GM_getValue: (key, d) => (Object.prototype.hasOwnProperty.call(store, key) ? structuredClone(store[key]) : d),
        GM_setValue: (key, val) => { store[key] = structuredClone(val); },
        localStorage: {
            getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
            setItem: (k, v) => { lsStore.set(k, String(v)); },
            removeItem: (k) => { lsStore.delete(k); },
        },
        requestAnimationFrame: (fn) => { fn(); return 1; },
        setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
        clearTimeout() {},
    };
    env.window.location = env.location;

    const start = source.lastIndexOf('    if (document.body) {');
    assert.ok(start > 0);
    vm.runInNewContext(source.slice(0, start) + `
        globalThis.api = {
            readStorage, writeStorage,
            executeGlobalFilterSave, performViewSaveClick, checkViewChanged,
            applyWorkStateSnapshot, captureCurrentWorkStateSnapshot,
            applyFilterSnapshotById, captureCurrentFilterSnapshot, maybeRestoreFilterCache,
            pasteImportBitableHeadersToActiveTable,
            createCurrentConfigBackup, applyImportedConfigBackup,
            getGrace: () => ({ until: saveGraceUntil, viewKey: saveGraceViewKey }),
            getWorkStateReports: () => lastWorkStateApplyReports,
        };
    })();`, env, { timeout: 2000 });

    return {
        env,
        api: env.api,
        store,
        lsStore,
        ams,
        timers,
        calls,
        byId,
        toast: () => byId.get('fbe-toast')?.textContent || '',
        setLocalFilterBar(present) {
            localFilterBarNodes = present
                ? [{
                    textContent: '你调整了筛选 清除 保存',
                    dataset: {},
                    style: {},
                    isConnected: true,
                    getBoundingClientRect: () => ({ width: 200, height: 28 }),
                    querySelectorAll: () => [],
                    closest: () => null,
                }]
                : [];
        },
    };
}

test('BUG-04: disconnected save button never claims success and view switch never wipes view B cache', () => {
    const cacheKey = 'fbe_filter_cache_v1';
    const fi = { conjunction: 'and', conditions: [{ fieldId: 'fA', operator: 'is', value: 'x' }] };
    const entry = { filterInfo: fi, snapshotId: 's1', updatedAt: 100 };

    // Case 1: disconnected save button -> zero clicks, no success toast, both A & B caches preserved
    const s1 = createSandbox({ [cacheKey]: { 'baseA|T|A': entry, 'baseA|T|B': entry } });
    let clicks = 0;
    const ok1 = s1.api.executeGlobalFilterSave({ clickable: { isConnected: false, click() { clicks++; } } });
    assert.equal(ok1, false);
    assert.equal(clicks, 0);
    assert.doesNotMatch(s1.toast(), /^已保存到公共视图$/);
    assert.deepEqual(Object.keys(s1.store[cacheKey]).sort(), ['baseA|T|A', 'baseA|T|B']);
    assert.equal(s1.api.getGrace().until, 0);

    // Case 2: connected save button clicked on View A, then user switches to View B before finalize -> neither cache cleared, grace cleared
    const s2 = createSandbox({ [cacheKey]: { 'baseA|T|A': entry, 'baseA|T|B': entry } });
    let clicks2 = 0;
    const ok2 = s2.api.executeGlobalFilterSave({ clickable: { isConnected: true, click() { clicks2++; } } });
    assert.equal(ok2, true);
    assert.equal(clicks2, 1);
    assert.equal(s2.api.getGrace().viewKey, '/wiki/baseA|T|A');
    s2.ams.activeViewId = 'B';
    s2.env.location.href = 'https://example.invalid/wiki/baseA?table=T&view=B';
    s2.api.checkViewChanged();
    assert.equal(s2.api.getGrace().until, 0);
    assert.equal(s2.api.getGrace().viewKey, '');
    s2.timers.find(t => t.ms === 300).fn();
    assert.deepEqual(Object.keys(s2.store[cacheKey]).sort(), ['baseA|T|A', 'baseA|T|B']);

    // Case 3: connected save button confirmed on same View A (local bar gone) -> clears ONLY View A cache, preserves View B
    const s3 = createSandbox({ [cacheKey]: { 'baseA|T|A': entry, 'baseA|T|B': entry } });
    s3.setLocalFilterBar(false);
    s3.api.executeGlobalFilterSave({ clickable: { isConnected: true, click() {} } });
    s3.timers.find(t => t.ms === 300).fn();
    assert.deepEqual(Object.keys(s3.store[cacheKey]), ['baseA|T|B']);
    assert.equal(s3.toast(), '已保存到公共视图');
});

test('BUG-05: work state apply reports total/partial failure accurately and supports single-item retry', () => {
    const fi = { conjunction: 'and', conditions: [{ fieldId: 'fA', operator: 'is', value: 'v1' }] };
    const snapshot = { id: 'ws1', name: '测试态', state: { filterInfo: fi } };

    // All commands throw
    const s1 = createSandbox();
    s1.ams.renderer.commandManager.execute = () => { throw new Error('模拟不可用'); };
    const rThrow = s1.api.applyWorkStateSnapshot(snapshot);
    assert.equal(rThrow.ok, false);
    assert.equal(rThrow.succeeded.length, 0);
    assert.equal(rThrow.failed.length, 4);
    assert.match(rThrow.message, /失败/);

    // Single step rejected -> partial failure + single-item retry succeeds and clears failure report
    const s2 = createSandbox();
    let rejectSort = true;
    s2.ams.renderer.commandManager.execute = (cmd) => {
        if (cmd.cmd === 'SortRecordV2' && rejectSort) return { result: 1, failInfo: '排序被拒' };
        return { result: 2 };
    };
    const rPartial = s2.api.applyWorkStateSnapshot(snapshot);
    assert.equal(rPartial.ok, false);
    assert.equal(rPartial.partial, true);
    assert.deepEqual(Array.from(rPartial.failed.map(f => f.key)), ['sort']);
    assert.match(rPartial.message, /部分生效/);
    assert.match(rPartial.message, /排序/);
    assert.equal(s2.api.getWorkStateReports().get('ws1').failed.length, 1);

    // Retry only the failed step ('sort')
    rejectSort = false;
    const rRetry = s2.api.applyWorkStateSnapshot(snapshot, false, ['sort']);
    assert.equal(rRetry.ok, true);
    assert.deepEqual(Array.from(rRetry.succeeded.map(x => x.key)), ['sort']);
    assert.equal(s2.api.getWorkStateReports().has('ws1'), false);
    assert.match(rRetry.message, /仅临时生效/);
});

test('BUG-06: personal filter snapshots block cross-table/missing-field apply and preserve cache on rejected restore for retry', () => {
    const fi = { conjunction: 'and', conditions: [{ fieldId: 'fA', operator: 'is', value: '条件A' }] };

    // Cross-table snapshot blocked before any command executes
    const s1 = createSandbox({
        fbe_filter_snapshots_v1: [{ id: 's1', name: '来源A', tableKey: 'baseA|T', tableId: 'T', filterInfo: fi }],
    });
    s1.ams.activeTableId = 'T2';
    s1.ams.activeTable = { id: 'T2', name: '表B' };
    s1.env.location.href = 'https://example.invalid/wiki/baseB?table=T2&view=A';
    const crossRes = s1.api.applyFilterSnapshotById('s1');
    assert.equal(crossRes.ok, false);
    assert.equal(crossRes.reason, 'cross-table');
    assert.equal(s1.calls.length, 0);

    // Same-table snapshot with missing field blocked before execute
    const s2 = createSandbox({
        fbe_filter_snapshots_v1: [{ id: 's2', name: '缺字段', tableKey: 'baseA|T', tableId: 'T', filterInfo: { conjunction: 'and', conditions: [{ fieldId: 'fMissing', operator: 'is', value: '1' }] } }],
    });
    const missRes = s2.api.applyFilterSnapshotById('s2');
    assert.equal(missRes.ok, false);
    assert.equal(missRes.reason, 'missing-fields');
    assert.equal(s2.calls.length, 0);

    // Same-table valid snapshot succeeds
    const s3 = createSandbox({
        fbe_filter_snapshots_v1: [{ id: 's3', name: '合法', tableKey: 'baseA|T', tableId: 'T', filterInfo: fi }],
    });
    const validRes = s3.api.applyFilterSnapshotById('s3');
    assert.equal(validRes.ok, true);
    assert.equal(s3.calls.length, 1);

    // Filter cache restore rejected -> does NOT claim restored, preserves cache, and retries on next check
    const s4 = createSandbox({
        fbe_filter_cache_v1: { 'baseA|T|A': { filterInfo: fi, snapshotId: 's3', updatedAt: 1 } },
    });
    let attempts = 0;
    s4.ams.renderer.commandManager.execute = () => {
        attempts += 1;
        return attempts === 1 ? { result: 1, failInfo: '视图未就绪' } : { result: 2 };
    };
    const first = s4.api.maybeRestoreFilterCache();
    assert.equal(first.ok, false);
    assert.equal(first.preservedCache, true);
    assert.doesNotMatch(s4.toast(), /已恢复个人筛选缓存/);
    assert.ok(s4.store.fbe_filter_cache_v1['baseA|T|A']);

    const second = s4.api.maybeRestoreFilterCache();
    assert.equal(second.ok, true);
    assert.equal(attempts, 2);
    assert.match(s4.toast(), /已恢复个人筛选缓存/);
});

test('BUG-07: storage write failures are surfaced honestly, localStorage fallback is readable on reload, and export still recovers session state', () => {
    // Case 1: GM fails, localStorage succeeds -> readStorage falls back to localStorage on reload
    const s1 = createSandbox();
    s1.env.GM_setValue = () => { throw new Error('GM quota'); };
    const w1 = s1.api.writeStorage('fbe_settings_v1', { recordMarks: false });
    assert.equal(w1.ok, true);
    assert.equal(w1.backend, 'localStorage');
    const r1 = s1.api.readStorage('fbe_settings_v1', null);
    assert.deepEqual(JSON.parse(JSON.stringify(r1)), { recordMarks: false });

    // Case 2: Both GM and localStorage fail -> captureCurrentWorkStateSnapshot reports failure (not persisted) and backup still recovers live session state
    const s2 = createSandbox();
    s2.env.GM_setValue = () => { throw new Error('GM unavailable'); };
    s2.env.localStorage.setItem = () => { throw new Error('localStorage full'); };
    const cap = s2.api.captureCurrentWorkStateSnapshot();
    assert.equal(cap.ok, false);
    assert.equal(cap.persisted, false);
    assert.match(cap.message, /写入失败/);
    const recovery = s2.api.createCurrentConfigBackup({ includeBusinessData: true });
    assert.equal(recovery.data.fbe_work_state_snapshots_v1['baseA|T|A'].length, 1);
});

test('DATA-01: default backup exports all 15 categories including marks, color marks, view settings, and my filters', () => {
    const s = createSandbox({
        fbe_settings_v1: { viewGuard: true },
        fbe_plugin_favorites_v1: [{ id: 'p1', name: '开发工具' }],
        fbe_record_marks_v1: { 'baseA|T': [{ recordId: 'r1', tag: 'important', title: '机密客户A', note: '敏感备注' }] },
        fbe_cell_color_marks_v1: { 'baseA|T': { rows: { r1: 'yellow' }, cols: {}, cells: {} } },
        fbe_work_state_snapshots_v1: { 'baseA|T|V': [{ id: 'ws1', name: '视图快照', state: {} }] },
        fbe_filter_hide_hidden_fields_v1: false,
        fbe_people_usage_v1: { '张伟': { name: '张伟', count: 3, lastUsed: 1 } },
        fbe_filter_snapshots_v1: [{ id: 'f1', name: '大客户', filterInfo: { conjunction: 'and', conditions: [{ fieldId: 'fA', operator: 'is', value: '内部价' }] } }],
        fbe_schema_snapshots_v1: { 'baseA|T': [{ id: 'sc1', kind: 'manual', label: '基线', schema: { fields: [{ fieldId: 'f1', name: '毛利', type: 20, formula: 'SUM([A])' }] } }] },
    });
    const fullBackup = s.api.createCurrentConfigBackup();
    assert.equal(fullBackup.scope, 'full');
    assert.equal(fullBackup.includesBusinessData, true);
    assert.ok(fullBackup.data.fbe_settings_v1);
    assert.ok(fullBackup.data.fbe_plugin_favorites_v1);
    assert.ok(fullBackup.data.fbe_record_marks_v1);
    assert.ok(fullBackup.data.fbe_cell_color_marks_v1);
    assert.ok(fullBackup.data.fbe_work_state_snapshots_v1);
    assert.ok(fullBackup.data.fbe_filter_snapshots_v1);
    assert.equal(fullBackup.data.fbe_filter_hide_hidden_fields_v1, false);
    assert.ok(fullBackup.data.fbe_schema_snapshots_v1);

    const prefsOnly = s.api.createCurrentConfigBackup({ includeBusinessData: false });
    const prefsText = JSON.stringify(prefsOnly);
    assert.equal(prefsOnly.scope, 'preferences');
    assert.equal(prefsOnly.includesBusinessData, false);
    for (const forbidden of ['机密客户A', '敏感备注', '张伟', '内部价', 'SUM([A])']) {
        assert.equal(prefsText.includes(forbidden), false, `preferences-only backup must not contain ${forbidden}`);
    }
});

test('DATA-02: incompatible/corrupted backups are rejected with zero writes, and corrupted legacy storage still boots cleanly', () => {
    // Reject wrong scriptId, wrong schemaVersion, and null field inside schema snapshots
    assert.equal(helpers.parseConfigBackupPayload(JSON.stringify({
        scriptId: 'other', schemaVersion: 1, data: { fbe_settings_v1: { viewGuard: true } },
    })).ok, false);
    assert.equal(helpers.parseConfigBackupPayload(JSON.stringify({
        scriptId: 'feishu-bitable-enhance', schemaVersion: 999, data: { fbe_settings_v1: { viewGuard: true } },
    })).ok, false);
    const badNested = {
        scriptId: 'feishu-bitable-enhance',
        schemaVersion: 1,
        data: { fbe_schema_snapshots_v1: { T: [{ schema: { fields: [null] } }] } },
    };
    assert.equal(helpers.parseConfigBackupPayload(JSON.stringify(badNested)).ok, false);

    // applyImportedConfigBackup performs zero writes on invalid payload
    const s = createSandbox({ fbe_settings_v1: { viewGuard: true } });
    const imp = s.api.applyImportedConfigBackup(badNested, 'merge');
    assert.equal(imp.ok, false);
    assert.equal(imp.appliedCount, 0);
    assert.equal(s.store.fbe_schema_snapshots_v1, undefined);

    // Corrupted historical storage with null field still boots without throwing
    const boot = createSandbox({
        fbe_schema_snapshots_v1: { T: [{ id: 'legacy', schema: { fields: [null, { fieldId: 'f1', name: '标题', type: 1 }] } }] },
    });
    assert.ok(boot.api);
    assert.equal(helpers.normalizeSchemaSnapshotsV2({
        T: [{ schema: { fields: [null, { fieldId: 'f1', name: '标题', type: 1 }] } }],
    }).T[0].schema.fields.length, 1);

    // Valid backup round-trips cleanly
    const good = s.api.createCurrentConfigBackup();
    const okImp = s.api.applyImportedConfigBackup(good, 'merge');
    assert.equal(okImp.ok, true);
    assert.ok(okImp.appliedCount >= 1);
});

test('DATA-03: header copy preserves 201+ options without silent truncation and skips unsupported formula/link/lookup fields cleanly', async () => {
    const schema = {
        tableName: '源表',
        fields: [
            { name: '计算', type: 20, formula: '1+1' },
            { name: '关联', type: 18, linkTableId: 'T2' },
            { name: '引用', type: 19, targetField: 'F2' },
            { name: '选项201', type: 3, options: Array.from({ length: 201 }, (_, i) => `选项${i}`) },
            { name: '字段A', type: 1, description: '同名列应跳过' },
            { name: '备注', type: 1, description: '普通文本' },
        ],
    };
    const payload = helpers.buildBitableHeaderClipboardPayload(schema, false);
    assert.equal(payload.fields[3].options.length, 201);

    const parsed = helpers.parseBitableHeaderClipboardPayload(JSON.stringify(payload));
    assert.equal(parsed.ok, true);
    assert.equal(parsed.fields[3].options.length, 201);
    assert.equal(parsed.fields[1].linkTableId, 'T2');
    assert.equal(parsed.fields[2].targetField, 'F2');

    const plan = helpers.planBitableHeaderImport(parsed.fields, ['字段A']);
    assert.deepEqual(plan.creatable.map(f => f.name), ['选项201', '备注']);
    assert.deepEqual(plan.duplicates.map(d => d.field.name), ['字段A']);
    assert.deepEqual(plan.unsupported.map(u => u.field.name), ['计算', '关联', '引用']);

    // Interactive cancel on unsupported preview creates zero columns
    const sCancel = createSandbox({}, { confirm: () => false });
    sCancel.env.navigator.clipboard.readText = async () => JSON.stringify(payload);
    const cancelRes = await sCancel.api.pasteImportBitableHeadersToActiveTable();
    assert.equal(cancelRes.cancelled, true);
    assert.equal(sCancel.calls.length, 0);

    // Confirmed import creates ONLY creatable columns with all 201 options and zero broken formula/link AddField calls
    const sOk = createSandbox({}, { confirm: () => true });
    sOk.env.navigator.clipboard.readText = async () => JSON.stringify(payload);
    const okRes = await sOk.api.pasteImportBitableHeadersToActiveTable();
    assert.equal(okRes.ok, true);
    assert.equal(okRes.created, 2);
    assert.equal(okRes.skipped, 1);
    assert.equal(okRes.unsupported.length, 3);
    assert.deepEqual(sOk.calls.map(c => c.data.name), ['选项201', '备注']);
    assert.equal(sOk.calls[0].data.property.options.length, 201);
});
