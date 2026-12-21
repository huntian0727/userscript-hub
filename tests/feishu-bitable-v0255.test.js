'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.25.5 hides undo when saved globally and renders only non-default saved-view settings without stat header', () => {
    assert.match(source, /undoBtn\.hidden = currentViewGlobalSaved;/);
    assert.match(source, /if \(currentViewGlobalSaved\) \{[\s\S]*?不支持撤销/);
    assert.doesNotMatch(source, /const badges = summarizeWorkStateBadges\(state\);\s*const defaultName/);
    assert.doesNotMatch(source, /appendViewDetailLine\(detailWrap, '隐藏字段'/);

    function makeNode(tag) {
        const node = {
            nodeType: 1,
            tagName: tag.toUpperCase(),
            textContent: '',
            title: '',
            className: '',
            style: { cssText: '' },
            dataset: {},
            children: [],
            isConnected: true,
            append(...nodes) { this.children.push(...nodes); },
            set innerHTML(_v) { this.children = []; },
            setAttribute() {},
            addEventListener() {},
        };
        return node;
    }

    const collectText = (n) => [n?.textContent || '', ...(n?.children || []).map(collectText)].join(' ');
    const listEl = makeNode('div');
    const saved = {
        'b|t|v': [
            {
                id: 'ws_default',
                name: '筛选 1 / 排序 1 / 分组 1 / 隐藏 3',
                createdAt: new Date(2026, 11, 21, 9, 30).getTime(),
                state: {
                    filterInfo: { conjunction: 'and', conditions: [] },
                    sortInfo: [],
                    group: [],
                    hiddenFieldIds: ['f1', 'f2', 'f3'],
                    rowHeightLevel: 1,
                    frozenColCount: 1,
                },
                fieldNames: { f1: '字段A', f2: '字段B', f3: '字段C' },
            },
            {
                id: 'ws_changed',
                name: '表格 · 筛选 1 / 排序 1 / 分组 1 / 隐藏 3',
                createdAt: new Date(2026, 11, 21, 9, 31).getTime(),
                state: {
                    filterInfo: { conjunction: 'and', conditions: [{ fieldId: 'f1', operator: 'is', value: '完成' }] },
                    sortInfo: [{ fieldId: 'f2', desc: true }],
                    group: [],
                    hiddenFieldIds: ['f3'],
                    rowHeightLevel: 3,
                    frozenColCount: 2,
                },
                fieldNames: { f1: '状态', f2: '日期', f3: '备注' },
            },
        ],
    };

    const env = {
        URL,
        document: {
            body: makeNode('body'),
            createElement: (tag) => makeNode(tag),
            getElementById: () => null,
            querySelector: () => null,
            querySelectorAll: () => [],
        },
        location: { href: 'https://example.invalid/base/b?table=t&view=v', hostname: 'example.invalid' },
        window: { location: { href: 'https://example.invalid/base/b?table=t&view=v' }, innerWidth: 1280, innerHeight: 800 },
        GM_getValue: (k, d) => {
            if (k === 'fbe_work_state_snapshots_v1') return structuredClone(saved);
            if (k === 'fbe_settings_v1') return { workStateSnapshots: true };
            return d;
        },
        GM_setValue() {},
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        requestAnimationFrame: (fn) => { fn(); return 1; },
        setTimeout: () => 1,
        clearTimeout() {},
    };

    const start = source.lastIndexOf('    if (document.body) {');
    vm.runInNewContext(source.slice(0, start) + `
        getCurrentViewSettingsList = () => workStateSnapshotsMap['b|t|v'] || [];
        renderWorkStateSnapshotList(globalThis.targetList);
    })();`, { ...env, targetList: listEl }, { timeout: 2000 });

    assert.equal(listEl.children.length, 2);

    const card1Text = collectText(listEl.children[0]);
    assert.match(card1Text, /12-21 09:30/);
    assert.match(card1Text, /默认视图/);
    assert.doesNotMatch(card1Text, /筛选 1|排序 1|分组 1|隐藏 3|分组|行高|冻结列|隐藏字段/);

    const card2Text = collectText(listEl.children[1]);
    assert.match(card2Text, /12-21 09:31/);
    assert.match(card2Text, /筛选/);
    assert.match(card2Text, /排序/);
    assert.match(card2Text, /等级 3/);
    assert.match(card2Text, /冻结 2 列/);
    assert.doesNotMatch(card2Text, /表格 ·|筛选 1 \/|分组|隐藏字段|隐藏 3/);
});
