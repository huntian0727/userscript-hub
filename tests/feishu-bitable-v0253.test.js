'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

function makeBarFixture(workStateEnabled = true) {
    function makeNode(tag, text = '') {
        const attrs = new Map();
        const styleProps = new Map();
        return {
            nodeType: 1,
            tagName: tag.toUpperCase(),
            textContent: text,
            dataset: {},
            isConnected: true,
            style: {
                display: '',
                setProperty(k, v, p) {
                    styleProps.set(k, { v, p });
                    if (k === 'display') this.display = v;
                },
                getPropertyPriority(k) { return styleProps.get(k)?.p || ''; },
            },
            getAttribute: (k) => attrs.get(k) || null,
            setAttribute: (k, v) => attrs.set(k, String(v)),
            hasAttribute: (k) => attrs.has(k),
            closest: () => null,
            querySelectorAll: () => [],
            getBoundingClientRect: () => ({ width: 220, height: 28 }),
        };
    }

    const parentTag = makeNode('div', '你调整了筛选 清除 保存');
    const content = makeNode('div', '你调整了筛选 清除 保存');
    const clearBtn = makeNode('button', '清除');
    const saveBtn = makeNode('button', '保存');
    let saveClicks = 0;
    saveBtn.click = () => { saveClicks += 1; };
    content.querySelectorAll = (sel) => (sel.includes('button') ? [clearBtn, saveBtn] : []);
    content.closest = (sel) => (sel.includes('local-operation-notice-tag') && !sel.includes('-content') ? parentTag : null);

    let barPresent = true;
    const document = {
        body: makeNode('body'),
        createElement: (tag) => makeNode(tag),
        getElementById: () => null,
        querySelector: () => null,
        querySelectorAll: (sel) => {
            if (sel.includes('[data-fbe-collapsed="1"]')) {
                return [content, parentTag].filter(el => el.dataset.fbeCollapsed === '1');
            }
            if (sel.includes('local-operation-notice-tag-content')) {
                return barPresent ? [content] : [];
            }
            return [];
        },
    };

    const env = {
        URL,
        document,
        location: { href: 'https://example.invalid/base/b?table=t&view=v', hostname: 'example.invalid' },
        window: { location: { href: 'https://example.invalid/base/b?table=t&view=v' }, innerWidth: 1280, innerHeight: 800 },
        GM_getValue: (k, d) => (k === 'fbe_settings_v1' ? { workStateSnapshots: workStateEnabled } : d),
        GM_setValue() {},
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        requestAnimationFrame: (fn) => { fn(); return 1; },
        setTimeout: () => 1,
        clearTimeout() {},
    };

    const start = source.lastIndexOf('    if (document.body) {');
    vm.runInNewContext(source.slice(0, start) + `
        globalThis.api = {
            applyPersonalFilterCollapse,
            restoreCollapsedFilterBars,
            findAllViewSaveBarInfos,
            findViewSaveBarInfo,
            syncCurrentViewGlobalState,
            getGlobalSaved: () => currentViewGlobalSaved,
            setOverride: (v) => { currentViewHasUnsavedOverride = v; },
            applyGlobalSaveNow,
        };
    })();`, env, { timeout: 2000 });

    return {
        api: env.api,
        content,
        parentTag,
        getSaveClicks: () => saveClicks,
        setBarPresent: (v) => { barPresent = v; },
    };
}

test('v0.25.3 hides native local-operation notice bar when view settings is enabled and restores it when disabled', () => {
    const fOn = makeBarFixture(true);
    fOn.api.applyPersonalFilterCollapse();
    assert.equal(fOn.content.style.display, 'none');
    assert.equal(fOn.content.dataset.fbeCollapsed, '1');
    assert.equal(fOn.parentTag.style.display, 'none');
    assert.equal(fOn.parentTag.dataset.fbeCollapsed, '1');
    // Hidden bar remains discoverable for internal global-save trigger.
    assert.ok(fOn.api.findViewSaveBarInfo()?.saveBtn);

    const fOff = makeBarFixture(false);
    fOff.content.dataset.fbeCollapsed = '1';
    fOff.content.style.display = 'none';
    fOff.api.applyPersonalFilterCollapse();
    assert.equal(fOff.content.style.display, '');
    assert.equal(fOff.content.dataset.fbeCollapsed, undefined);
});

test('v0.25.3 tracks global saved state accurately and hides apply-to-global button when already saved globally', () => {
    const f = makeBarFixture(true);
    f.api.applyPersonalFilterCollapse();
    // Native bar exists -> unsaved locally -> show apply-to-global button
    assert.equal(f.api.syncCurrentViewGlobalState(), false);

    // No native bar and no local override -> saved globally -> hide button
    f.setBarPresent(false);
    assert.equal(f.api.syncCurrentViewGlobalState(), true);

    // Explicit local override (applying saved view / undo) -> unsaved locally
    f.api.setOverride(true);
    assert.equal(f.api.syncCurrentViewGlobalState(), false);

    // Static check: syncCurrentStatus binds globalBtn.hidden to currentViewGlobalSaved
    assert.match(source, /syncCurrentViewGlobalState\(\);[\s\S]*?globalBtn\.hidden = currentViewGlobalSaved;/);
});
