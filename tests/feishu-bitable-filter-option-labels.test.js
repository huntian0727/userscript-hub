'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

const optionFields = {
    fStatus: {
        id: 'fStatus',
        name: '状态',
        type: 3,
        property: {
            options: [
                { id: 'optDoing', name: '进行中' },
                { id: 'optDone', name: '已完成' },
            ],
        },
    },
    fTags: {
        id: 'fTags',
        name: '标签',
        type: 4,
        _property: {
            options: [
                { id: 'optUrgent', name: '紧急' },
                { id: 'optImportant', name: '重要' },
            ],
        },
    },
};

test('我的筛选展示时把单选/多选选项 ID 解析为选项名称', () => {
    const conditions = [
        { fieldId: 'fStatus', fieldType: 3, operator: 'is', value: ['optDoing'] },
        { fieldId: 'fTags', fieldType: 4, operator: 'intersects', value: ['optUrgent', 'optImportant'] },
    ];
    const names = { fStatus: '状态', fTags: '标签' };

    const parts = helpers.filterConditionParts(conditions, names, null, optionFields);
    assert.deepEqual(parts.map(p => ({ field: p.field, operator: p.operator, value: p.value })), [
        { field: '状态', operator: '等于', value: '进行中' },
        { field: '标签', operator: '包含任一', value: '紧急、重要' },
    ]);

    assert.equal(
        helpers.summarizeFilterSnapshot(conditions, names, optionFields),
        '状态 等于 进行中 · 标签 包含任一 紧急,重要'
    );
    assert.equal(
        helpers.filterConditionLines(conditions, names, optionFields)[0],
        '状态 等于 进行中'
    );
});

test('选项 ID 解析兼容对象取值与 _property.options，且不改动原筛选条件', () => {
    const conditions = [
        { fieldId: 'fStatus', operator: 'is', value: [{ id: 'optDone' }] },
        { fieldId: 'fTags', operator: 'contains', value: { optionId: 'optImportant' } },
        { fieldId: 'fStatus', operator: 'isNot', value: 'optDoing' },
    ];
    const names = { fStatus: '状态', fTags: '标签' };
    const snapshot = JSON.stringify(conditions);

    const parts = helpers.filterConditionParts(conditions, names, null, optionFields);
    assert.deepEqual(parts.map(p => p.value), ['已完成', '重要', '进行中']);
    assert.equal(JSON.stringify(conditions), snapshot);
    assert.match(source, /describeFilterConditionValue\(cond, '、', fieldMeta\)/);
    assert.match(source, /filterConditionParts\(conditions, names, deletedIds, snap\?\.fields \|\| null\)/);
});

test('保存我的筛选时名称使用选项名称，快照内部仍保留选项 ID 以便正确套用', () => {
    const calls = [];
    const store = {};
    const fieldOptions = optionFields;
    const ams = {
        activeTableId: 'T',
        activeViewId: 'V',
        activeTable: { id: 'T', name: '测试表' },
        activeTableFields: fieldOptions,
        activeView: {
            id: 'V',
            name: '视图',
            property: {
                filterInfo: {
                    conjunction: 'and',
                    conditions: [{ fieldId: 'fStatus', fieldType: 3, operator: 'is', value: ['optDoing'] }],
                },
            },
        },
        renderer: {
            getActiveWidget: () => null,
            commandManager: { execute: (cmd) => { calls.push(cmd); return { result: 2 }; } },
        },
    };
    const canvas = {
        getBoundingClientRect: () => ({ top: 0, left: 0, width: 600, height: 400 }),
        __reactFiberTest: { stateNode: { activeModuleStore: ams, getActiveTableAndView() {} } },
    };
    const document = {
        body: null,
        createElement: () => ({ style: {}, dataset: {}, children: [], append() {}, setAttribute() {}, addEventListener() {} }),
        getElementById: () => null,
        querySelector: (s) => (s.includes('canvas') ? canvas : null),
        querySelectorAll: () => [],
    };
    const env = {
        URL,
        document,
        location: { href: 'https://example.invalid/wiki/baseA?table=T&view=V', hostname: 'example.invalid' },
        navigator: {},
        window: {},
        GM_getValue: (key, fallback) => (Object.prototype.hasOwnProperty.call(store, key) ? structuredClone(store[key]) : fallback),
        GM_setValue: (key, val) => { store[key] = structuredClone(val); },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        requestAnimationFrame: (fn) => { fn(); return 1; },
        setTimeout: () => 0,
        clearTimeout() {},
    };
    env.window.location = env.location;

    const start = source.lastIndexOf('    if (document.body) {');
    assert.ok(start > 0);
    vm.runInNewContext(source.slice(0, start) + `
        globalThis.api = { captureCurrentFilterSnapshot };
    })();`, env, { timeout: 2000 });

    const res = env.api.captureCurrentFilterSnapshot();
    assert.equal(res.ok, true);
    assert.match(res.message, /状态 等于 进行中/);
    assert.equal(res.snapshot.name, '状态 等于 进行中');
    assert.deepEqual([...res.snapshot.filterInfo.conditions[0].value], ['optDoing']);
    assert.equal(store.fbe_filter_snapshots_v1[0].name, '状态 等于 进行中');
    assert.deepEqual([...store.fbe_filter_snapshots_v1[0].filterInfo.conditions[0].value], ['optDoing']);
    assert.equal(calls.length, 0);
});
