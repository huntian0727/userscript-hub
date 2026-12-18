// ==UserScript==
// @name         飞书多维表格增强助手
// @namespace    feishu-bitable-enhance.local
// @version      0.2.0
// @description  飞书多维表格增强脚本：人员字段默认不通知、未锁定公共视图防改乱提醒、高危删除/清空二次确认、字段配置「只看显示」过滤，以及可拖动迷你开关面板与一键检查更新。
// @author       huntian0727 (based on Austin.Young)
// @match        https://*.feishu.cn/base/*
// @match        https://*.feishu.cn/wiki/*
// @icon         data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==
// @license      MIT
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_xmlhttpRequest
// @connect      huntian0727.github.io
// @updateURL   https://huntian0727.github.io/userscript-hub/userscripts/feishu-bitable-enhance.meta.js
// @downloadURL https://huntian0727.github.io/userscript-hub/userscripts/feishu-bitable-enhance.user.js
// ==/UserScript==

(() => {
    'use strict';

    const SCRIPT_ID = 'feishu-bitable-enhance';
    const SCRIPT_META_URL = `https://huntian0727.github.io/userscript-hub/userscripts/${SCRIPT_ID}.meta.js`;
    const SCRIPT_DOWNLOAD_URL = `https://huntian0727.github.io/userscript-hub/userscripts/${SCRIPT_ID}.user.js`;
    const LOCAL_VERSION = typeof GM_info !== 'undefined' && GM_info?.script?.version
        ? String(GM_info.script.version)
        : '0.2.0';

    const SETTINGS_KEY = 'fbe_settings_v1';
    const POSITION_KEY = 'fbe_launcher_position_v1';
    const UI_ROOT_ID = 'fbe-launcher-root';
    const BANNER_ID = 'fbe-view-guard-banner';
    const CONFIRM_OVERLAY_ID = 'fbe-danger-confirm-overlay';
    const STYLE_ID = 'fbe-enhance-style';

    const DEFAULT_SETTINGS = Object.freeze({
        disableMentionNotify: true,
        viewGuard: true,
        dangerConfirm: true,
        fieldConfigOnlyVisible: true,
    });

    const FEATURE_LIST = [
        {
            key: 'disableMentionNotify',
            label: '人员默认不通知',
            hint: '自动取消人员字段下拉菜单的默认通知勾选',
        },
        {
            key: 'viewGuard',
            label: '公共视图防改乱',
            hint: '未锁定视图修改筛选/排序/分组时弹出提醒',
        },
        {
            key: 'dangerConfirm',
            label: '高危操作二次确认',
            hint: '删除表/视图/字段/记录或清空数据时二次拦截',
        },
        {
            key: 'fieldConfigOnlyVisible',
            label: '字段配置只看显示',
            hint: '在字段配置弹窗中增加「只看显示」过滤按钮',
        },
    ];

    // =========================================================================
    // Pure helper functions (also directly unit-tested)
    // =========================================================================

    function compareScriptVersions(a, b) {
        const pa = String(a ?? '').split('.').map(n => parseInt(n, 10) || 0);
        const pb = String(b ?? '').split('.').map(n => parseInt(n, 10) || 0);
        const len = Math.max(pa.length, pb.length);
        for (let i = 0; i < len; i++) {
            const diff = (pa[i] || 0) - (pb[i] || 0);
            if (diff !== 0) return diff;
        }
        return 0;
    }

    function normalizeSettings(raw) {
        const result = { ...DEFAULT_SETTINGS };
        if (raw && typeof raw === 'object') {
            for (const key of Object.keys(DEFAULT_SETTINGS)) {
                if (typeof raw[key] === 'boolean') result[key] = raw[key];
            }
        }
        return result;
    }

    function cleanText(text) {
        return String(text ?? '').replace(/\s+/g, ' ').trim();
    }

    function clamp(value, max) {
        if (!Number.isFinite(value)) return 0;
        if (!Number.isFinite(max) || max <= 0) return 0;
        return Math.min(Math.max(0, value), max);
    }

    function isElementVisible(el) {
        if (!el || el.nodeType !== 1) return false;
        if (el.hidden) return false;
        if (typeof getComputedStyle === 'function') {
            const style = getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
                return false;
            }
        }
        if (typeof el.getBoundingClientRect === 'function') {
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
        }
        return true;
    }

    function getClassString(el) {
        if (!el) return '';
        if (typeof el.className === 'string') return el.className;
        if (el.className && typeof el.className.baseVal === 'string') return el.className.baseVal;
        return el.getAttribute?.('class') || '';
    }

    function getCurrentViewKey(href) {
        try {
            const url = new URL(href || location.href);
            const table = url.searchParams.get('table') || '';
            const view = url.searchParams.get('view') || '';
            return `${url.pathname}|${table}|${view}`;
        } catch {
            return String(href || '');
        }
    }

    /**
     * Determine whether a field row inside Feishu Bitable's "字段配置" panel
     * is currently visible (true), hidden (false), or unknown (null).
     */
    function isFieldRowVisible(row) {
        if (!row || row.nodeType !== 1) return null;

        // 1. Explicit data attributes on row or toggle descendants
        const dataHost = row.matches?.('[data-visible], [data-hidden]')
            ? row
            : row.querySelector?.('[data-visible], [data-hidden]');
        if (dataHost) {
            const dataHidden = dataHost.getAttribute('data-hidden');
            if (dataHidden === 'true' || dataHidden === '1') return false;
            if (dataHidden === 'false' || dataHidden === '0') return true;
            const dataVisible = dataHost.getAttribute('data-visible');
            if (dataVisible === 'true' || dataVisible === '1') return true;
            if (dataVisible === 'false' || dataVisible === '0') return false;
        }

        // 2. Native checkbox input
        const checkbox = row.querySelector?.('input[type="checkbox"]');
        if (checkbox) {
            if (typeof checkbox.checked === 'boolean') {
                if (checkbox.disabled && !checkbox.checked) {
                    const wrap = checkbox.closest?.('[class*="switch"], [class*="checkbox"]');
                    const wrapCls = getClassString(wrap);
                    if (/checked|active/i.test(wrapCls) && !/unchecked/i.test(wrapCls)) return true;
                }
                return checkbox.checked;
            }
        }

        // 3. ARIA switch / checkbox
        const ariaToggle = row.querySelector?.('[role="switch"], [role="checkbox"]');
        if (ariaToggle) {
            const checked = ariaToggle.getAttribute('aria-checked');
            if (checked === 'true') return true;
            if (checked === 'false') return false;
        }

        // 4. Feishu Universe Design / Semi / custom switch classes
        const switchEl = row.querySelector?.('.ud__switch, .semi-switch, [class*="switch"]');
        if (switchEl) {
            const cls = getClassString(switchEl);
            if (/(?:^|[\s_-])unchecked(?:$|[\s_-])|(?:^|[\s_-])switch[-_]?off(?:$|[\s_-])/i.test(cls)) return false;
            if (/(?:^|[\s_-])checked(?:$|[\s_-])|(?:^|[\s_-])active(?:$|[\s_-])|(?:^|[\s_-])switch[-_]?on(?:$|[\s_-])/i.test(cls)) return true;
            if (switchEl.getAttribute('aria-disabled') === 'true' || /(?:^|[\s_-])disabled(?:$|[\s_-])/i.test(cls)) {
                // Primary/index column switch is disabled and always visible
                return true;
            }
            return false;
        }

        // 5. Eye / visibility toggle icon button (two-pass so child invisible icon beats parent wrapper class)
        const iconCandidates = Array.from(row.querySelectorAll?.(
            'button, [role="button"], [class*="eye"], [class*="visible"], [class*="invisible"], [class*="hide"], [data-testid*="eye"], [data-testid*="visible"], [data-testid*="hide"], svg, use'
        ) || []);

        const hiddenIconPattern = /invisible|unvisible|not[-_]?visible|eye[-_]?off|eye[-_]?close|eye[-_]?slash|eye[-_]?hide|hide[-_]?eye|icon[-_]?hide|hide[-_]?outlined|field[-_]?hide|hidden[-_]?icon/i;
        const visibleIconPattern = /eye[-_]?open|eye[-_]?on|eye[-_]?show|visible[-_]?icon|visible[-_]?outlined|icon[-_]?show|icon[-_]?visible/i;

        // Pass 1: explicit hidden icon or explicit action label
        for (const el of iconCandidates) {
            const label = cleanText(el.getAttribute?.('aria-label') || el.getAttribute?.('title') || '');
            if (label) {
                // Action label "显示" / "取消隐藏" means the field is currently hidden
                if (/^(显示|显示字段|取消隐藏|show|unhide)/i.test(label)) return false;
                // Action label "隐藏" means the field is currently visible
                if (/^(隐藏|隐藏字段|hide)/i.test(label)) return true;
            }
            const meta = [
                getClassString(el),
                el.getAttribute?.('data-icon') || '',
                el.getAttribute?.('data-testid') || '',
                el.getAttribute?.('xlink:href') || '',
                el.getAttribute?.('href') || '',
            ].join(' ');
            if (hiddenIconPattern.test(meta)) return false;
        }

        // Pass 2: explicit visible icon or aria-pressed state
        for (const el of iconCandidates) {
            const meta = [
                getClassString(el),
                el.getAttribute?.('data-icon') || '',
                el.getAttribute?.('data-testid') || '',
                el.getAttribute?.('xlink:href') || '',
                el.getAttribute?.('href') || '',
            ].join(' ');
            if (visibleIconPattern.test(meta)) return true;

            const pressed = el.getAttribute?.('aria-pressed');
            if (pressed === 'false' && /eye|visible|hide/i.test(meta)) return false;
            if (pressed === 'true' && /eye|visible|hide/i.test(meta)) return true;
        }

        // 6. Row-level hidden class fallback
        const rowCls = getClassString(row);
        if (/(?:^|[\s_-])(is[-_]?hidden|field[-_]?hidden|hidden[-_]?field|row[-_]?hidden|item[-_]?hidden|invisible|unvisible|unchecked)(?:$|[\s_-])/i.test(rowCls)) {
            return false;
        }
        if (/(?:^|[\s_-])(is[-_]?visible|field[-_]?visible|visible[-_]?field|checked)(?:$|[\s_-])/i.test(rowCls)) {
            return true;
        }

        return null;
    }

    /**
     * Find field item rows inside a "字段配置" panel container.
     */
    function findFieldConfigRows(panel) {
        if (!panel || panel.nodeType !== 1) return [];

        const isExcluded = (el) => Boolean(
            el.closest?.('[data-fbe-ui="1"]')
            || el.hasAttribute?.('data-fbe-ui')
            || /^(全部隐藏|隐藏全部|全部显示|显示全部|新增字段|新建字段|添加字段|字段配置|只看显示)$/.test(cleanText(el.textContent))
        );

        // Strategy 1: explicit class / data attributes
        const explicitSelectors = [
            '[data-field-id]',
            '[data-testid*="field-config-item"]',
            '[data-testid*="field-item"]',
            '[class*="field-config-item"]',
            '[class*="fieldConfigItem"]',
            '[class*="field-setting-item"]',
            '[class*="fieldSettingItem"]',
            '[class*="field-manage-item"]',
            '[class*="fieldManageItem"]',
            '[class*="field-item"]',
            '[class*="fieldItem"]',
            '[class*="column-item"]',
        ];
        for (const selector of explicitSelectors) {
            const matches = Array.from(panel.querySelectorAll(selector))
                .filter(el => !isExcluded(el) && isFieldRowVisible(el) !== null);
            if (matches.length > 0) {
                // Avoid returning nested descendants if both parent and child matched
                const deduped = matches.filter(el => !matches.some(other => other !== el && other.contains(el)));
                // Promote to immediate sole-child DnD/listitem wrapper to avoid leaving empty slots
                return deduped.map(el => {
                    const p = el.parentElement;
                    if (
                        p
                        && p !== panel
                        && p.children.length === 1
                        && p.matches?.('[role="listitem"], [draggable="true"], [data-rbd-draggable-id]')
                    ) {
                        return p;
                    }
                    return el;
                });
            }
        }

        // Strategy 2: structural fallback from repeating switch/checkbox/eye toggles
        const toggles = Array.from(panel.querySelectorAll(
            'input[type="checkbox"], [role="switch"], .ud__switch, .semi-switch, [class*="switch"], [class*="eye"], [aria-label*="隐藏"], [aria-label*="显示"], [title*="隐藏"], [title*="显示"]'
        )).filter(el => !isExcluded(el));

        if (toggles.length === 0) return [];

        // Deduplicate toggles that sit inside another matched toggle
        const leafToggles = toggles.filter(el => !toggles.some(other => other !== el && el.contains(other)));

        // Group ancestor rows by their parent container to find the repeating field list
        const parentGroups = new Map();
        for (const toggle of leafToggles) {
            let cur = toggle.parentElement;
            let depth = 0;
            while (cur && cur !== panel && depth < 6) {
                const parent = cur.parentElement;
                if (!parent || parent === panel.parentElement) break;
                if (!parentGroups.has(parent)) parentGroups.set(parent, new Set());
                parentGroups.get(parent).add(cur);
                cur = parent;
                depth += 1;
            }
        }

        let bestRows = [];
        for (const [, rowSet] of parentGroups) {
            const rows = Array.from(rowSet).filter(row => !isExcluded(row) && isFieldRowVisible(row) !== null);
            if (rows.length > bestRows.length) {
                bestRows = rows;
            }
        }
        return bestRows;
    }

    /**
     * Check whether an element is Feishu Bitable's "字段配置" popover panel.
     */
    function isFieldConfigPanel(el) {
        if (!el || el.nodeType !== 1) return false;
        if (el.id === UI_ROOT_ID || el.closest?.(`#${UI_ROOT_ID}`) || el.closest?.(`#${CONFIRM_OVERLAY_ID}`)) {
            return false;
        }
        const cls = getClassString(el);
        const testId = el.getAttribute?.('data-testid') || '';
        const hasExplicitHint = /field[-_]?config|fieldConfig|field[-_]?manage|fieldManage|field[-_]?setting|column[-_]?config/i.test(`${cls} ${testId}`);

        const text = cleanText(el.textContent);
        const hasBatchAction = /(全部隐藏|隐藏全部|全部显示|显示全部|Hide all|Show all)/i.test(text);
        const hasTitle = /(字段配置|字段管理|管理字段|Field configuration|Manage fields)/i.test(text);
        const hasSearchInput = Boolean(el.querySelector?.(
            'input[placeholder*="搜索字段"], input[placeholder*="查找字段"], input[placeholder*="Search field"], input[placeholder*="搜索"]'
        ));

        if (!hasExplicitHint && !hasBatchAction && !(hasTitle && hasSearchInput)) {
            return false;
        }
        const rows = findFieldConfigRows(el);
        return rows.length > 0;
    }

    /**
     * Classify whether clicking target is a high-risk destructive action.
     * Returns { actionLabel, detail, category } or null.
     */
    function classifyDangerClick(target) {
        if (!target || target.nodeType !== 1) return null;
        if (target.closest?.(`#${UI_ROOT_ID}, #${BANNER_ID}, #${CONFIRM_OVERLAY_ID}`)) return null;

        const clickable = target.closest?.('button, [role="button"], [role="menuitem"], li, a, [class*="menu-item"], [class*="dropdown-item"]') || target;
        if (clickable.disabled || clickable.getAttribute?.('aria-disabled') === 'true') return null;

        const buttonText = cleanText(clickable.textContent);
        if (!buttonText || buttonText.length > 40) return null;

        // Ignore explicit cancel / close buttons
        if (/^(取消|关闭|返回|暂不|保留|Cancel|Close)$/i.test(buttonText)) return null;

        // Case 1: Confirm button inside a modal / alertdialog
        const dialog = clickable.closest?.(
            '[role="dialog"], [role="alertdialog"], dialog[open], .ud__modal, .ud__dialog, .semi-modal, .arco-modal, .ant-modal, [class*="modal-content"], [class*="dialog-content"]'
        );
        if (dialog) {
            const dialogText = cleanText(dialog.textContent);
            const btnCls = getClassString(clickable);
            const isConfirmBtn = /^(删除|确认删除|确定删除|确定|确认|清空|确认清空|继续删除|永久删除|Delete|Confirm|Clear)$/i.test(buttonText)
                || (/(删除|清空|Delete|Clear)/i.test(buttonText) && /danger|error|destructive|red|primary/i.test(btnCls));
            const dangerContextMatch = dialogText.match(
                /(删除数据表|删除此表|删除表格|删除视图|删除字段|删除该字段|删除列|删除所选记录|删除记录|批量删除|清空数据|清空内容|清空字段|清空记录|永久删除|不可恢复|Delete table|Delete view|Delete field|Delete record|Clear)/i
            );
            if (isConfirmBtn && dangerContextMatch) {
                const actionLabel = dangerContextMatch[1];
                return {
                    actionLabel,
                    detail: `即将在弹窗中点击「${buttonText}」执行「${actionLabel}」，请确认操作无误。`,
                    category: `modal:${actionLabel}`,
                    clickable,
                };
            }
            return null;
        }

        // Case 2: Direct destructive menu items (operations that may execute immediately without native modal)
        const inMenu = Boolean(clickable.closest?.(
            '[role="menu"], [role="listbox"], .ud__menu, .ud__dropdown, .ud__popover, [class*="menu"], [class*="dropdown"], [class*="context"]'
        ));
        if (inMenu) {
            const directDangerMatch = buttonText.match(
                /^(删除所选记录|删除记录|删除行|批量删除|清空内容|清空数据|清空字段|清空记录|清空单元格|Delete record|Delete rows|Clear content)$/i
            );
            if (directDangerMatch) {
                const actionLabel = directDangerMatch[1];
                return {
                    actionLabel,
                    detail: `即将执行「${actionLabel}」，此操作可能直接修改或移除数据，请确认。`,
                    category: `direct:${actionLabel}`,
                    clickable,
                };
            }
        }

        return null;
    }

    /**
     * Detect whether a clicked toolbar control or active popover indicates
     * modifying Filter / Sort / Group on the current view.
     */
    function matchViewConfigTrigger(target) {
        if (!target || target.nodeType !== 1) return null;
        if (target.closest?.(`#${UI_ROOT_ID}, #${BANNER_ID}, #${CONFIRM_OVERLAY_ID}`)) return null;

        const control = target.closest?.('button, [role="button"], [class*="toolbar-item"], [class*="tool-item"], [class*="action-item"]') || target;
        const label = cleanText(
            control.textContent
            || control.getAttribute?.('aria-label')
            || control.getAttribute?.('title')
            || ''
        );

        // Toolbar buttons: "筛选", "筛选 2", "排序", "分组", etc.
        const toolbarMatch = label.match(/^(筛选|排序|分组|Filter|Sort|Group)(?:\s*\d+)?$/i);
        if (toolbarMatch) {
            const inToolbar = Boolean(control.closest?.(
                '[class*="toolbar"], [class*="tool-bar"], [class*="view-bar"], [class*="header"], #bitable-container, #bitable'
            ));
            if (inToolbar) return toolbarMatch[1];
        }

        // Interaction inside an open filter/sort/group popover
        const popover = target.closest?.(
            '[class*="filter-panel"], [class*="filterPanel"], [class*="sort-panel"], [class*="sortPanel"], [class*="group-panel"], [class*="groupPanel"], .ud__popover, [role="dialog"]'
        );
        if (popover) {
            const popCls = getClassString(popover);
            const popText = cleanText(popover.textContent);
            if (/filter/i.test(popCls) || /(添加条件|符合以下|筛选条件|Add condition)/i.test(popText)) return '筛选';
            if (/sort/i.test(popCls) || /(添加排序|自动排序|按.*排序|Sort by)/i.test(popText)) return '排序';
            if (/group/i.test(popCls) || /(添加分组|分组依据|Group by)/i.test(popText)) return '分组';
        }

        return null;
    }

    /**
     * Best-effort check whether the active Feishu Bitable view is locked.
     */
    function isCurrentViewLocked(doc = document) {
        if (!doc) return false;
        const lockSelectors = [
            '[data-testid*="view-lock"]',
            '[data-testid*="unlock-view"]',
            '[class*="view-lock"]',
            '[class*="viewLock"]',
            '[class*="locked-view"]',
            '[class*="view-locked"]',
            '[aria-label*="已锁定"]',
            '[aria-label*="解锁视图"]',
            '[title*="已锁定"]',
            '[title*="解锁视图"]',
        ];
        for (const selector of lockSelectors) {
            const nodes = doc.querySelectorAll?.(selector) || [];
            for (const node of nodes) {
                if (!isElementVisible(node)) continue;
                const meta = `${getClassString(node)} ${node.getAttribute?.('aria-label') || ''} ${node.getAttribute?.('title') || ''} ${cleanText(node.textContent)}`;
                if (/unlock[-_]?view|已锁定|解锁视图|视图已锁定|is[-_]?locked|view[-_]?locked/i.test(meta)
                    && !/未锁定/i.test(meta)) {
                    return true;
                }
            }
        }
        return false;
    }

    // =========================================================================
    // Test hook export (for Node unit tests only, no effect in browser)
    // =========================================================================
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            compareScriptVersions,
            normalizeSettings,
            isFieldRowVisible,
            findFieldConfigRows,
            isFieldConfigPanel,
            classifyDangerClick,
            matchViewConfigTrigger,
            isCurrentViewLocked,
            getCurrentViewKey,
            DEFAULT_SETTINGS,
        };
        return;
    }

    // =========================================================================
    // Runtime state & GM storage helpers
    // =========================================================================

    function readStorage(key, fallback) {
        try {
            if (typeof GM_getValue === 'function') return GM_getValue(key, fallback);
        } catch { /* fallback below */ }
        try {
            const raw = localStorage.getItem(key);
            return raw === null ? fallback : JSON.parse(raw);
        } catch {
            return fallback;
        }
    }

    function writeStorage(key, value) {
        try {
            if (typeof GM_setValue === 'function') {
                GM_setValue(key, value);
                return;
            }
        } catch { /* fallback below */ }
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch { /* ignore quota errors */ }
    }

    let settings = normalizeSettings(readStorage(SETTINGS_KEY, null));
    let launcherPosition = readStorage(POSITION_KEY, null);

    function updateSettings(patch) {
        settings = normalizeSettings({ ...settings, ...patch });
        writeStorage(SETTINGS_KEY, settings);
        onSettingsChanged();
    }

    // =========================================================================
    // Styles
    // =========================================================================

    function ensureStyles() {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            #${UI_ROOT_ID} {
                position: fixed;
                left: 0;
                top: 0;
                z-index: 2147483000;
                width: 36px;
                height: 36px;
                font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                touch-action: none;
                user-select: none;
            }
            #${UI_ROOT_ID} .fbe-launcher-btn {
                display: grid;
                place-items: center;
                box-sizing: border-box;
                width: 36px;
                height: 36px;
                padding: 0;
                border: 1px solid #dee0e3;
                border-radius: 10px;
                background: #ffffff;
                color: #1f2329;
                box-shadow: 0 2px 10px rgba(31, 35, 41, 0.14);
                font: 600 15px/1 -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
                cursor: pointer;
                transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
            }
            #${UI_ROOT_ID} .fbe-launcher-btn.is-active {
                background: #eaf0ff;
                border-color: #3370ff;
                color: #245bdb;
            }
            #${UI_ROOT_ID} .fbe-launcher-btn:hover {
                border-color: #3370ff;
            }
            #${UI_ROOT_ID} .fbe-menu {
                position: absolute;
                box-sizing: border-box;
                width: min(268px, calc(100vw - 16px));
                max-height: calc(100vh - 16px);
                overflow: auto;
                padding: 10px;
                border: 1px solid #dee0e3;
                border-radius: 10px;
                background: #ffffff;
                color: #1f2329;
                box-shadow: 0 8px 24px rgba(31, 35, 41, 0.16);
                user-select: text;
            }
            #${UI_ROOT_ID} .fbe-menu[hidden] {
                display: none !important;
            }
            #${UI_ROOT_ID} .fbe-menu-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                margin-bottom: 8px;
                padding-bottom: 8px;
                border-bottom: 1px solid #eff0f1;
            }
            #${UI_ROOT_ID} .fbe-menu-title {
                font-size: 13px;
                font-weight: 600;
                color: #1f2329;
            }
            #${UI_ROOT_ID} .fbe-version-tag {
                padding: 1px 6px;
                border-radius: 999px;
                background: #f2f3f5;
                color: #646a73;
                font-size: 11px;
                font-weight: 500;
            }
            #${UI_ROOT_ID} .fbe-feature-list {
                display: grid;
                gap: 6px;
            }
            #${UI_ROOT_ID} .fbe-feature-btn {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                width: 100%;
                padding: 7px 9px;
                border: 1px solid #dee0e3;
                border-radius: 7px;
                background: #ffffff;
                color: #1f2329;
                text-align: left;
                cursor: pointer;
                font: inherit;
                transition: background-color 0.15s ease, border-color 0.15s ease;
            }
            #${UI_ROOT_ID} .fbe-feature-btn.is-on {
                background: #f0f4ff;
                border-color: #3370ff;
            }
            #${UI_ROOT_ID} .fbe-feature-btn:hover {
                border-color: #3370ff;
            }
            #${UI_ROOT_ID} .fbe-feature-text {
                display: flex;
                flex-direction: column;
                gap: 2px;
                min-width: 0;
            }
            #${UI_ROOT_ID} .fbe-feature-name {
                font-size: 13px;
                font-weight: 500;
                color: #1f2329;
            }
            #${UI_ROOT_ID} .fbe-feature-hint {
                font-size: 11px;
                color: #646a73;
                line-height: 1.3;
            }
            #${UI_ROOT_ID} .fbe-feature-pill {
                flex-shrink: 0;
                padding: 2px 7px;
                border-radius: 999px;
                font-size: 11px;
                font-weight: 600;
                background: #f2f3f5;
                color: #646a73;
            }
            #${UI_ROOT_ID} .fbe-feature-btn.is-on .fbe-feature-pill {
                background: #3370ff;
                color: #ffffff;
            }
            #${UI_ROOT_ID} .fbe-menu-footer {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                margin-top: 9px;
                padding-top: 8px;
                border-top: 1px solid #eff0f1;
            }
            #${UI_ROOT_ID} .fbe-update-btn {
                padding: 4px 10px;
                border: 1px solid #dee0e3;
                border-radius: 6px;
                background: #ffffff;
                color: #1f2329;
                font: 500 12px/1.4 inherit;
                cursor: pointer;
            }
            #${UI_ROOT_ID} .fbe-update-btn:hover:not(:disabled) {
                border-color: #3370ff;
                color: #3370ff;
                background: #f5f8ff;
            }
            #${UI_ROOT_ID} .fbe-update-btn:disabled {
                opacity: 0.6;
                cursor: wait;
            }
            #${UI_ROOT_ID} .fbe-status {
                margin-top: 6px;
                color: #646a73;
                font-size: 11px;
                line-height: 1.4;
                overflow-wrap: anywhere;
            }
            #${UI_ROOT_ID} .fbe-status[hidden] {
                display: none !important;
            }

            /* Mention auto-unchecked subtle badge */
            .fbe-mention-badge {
                display: inline-flex;
                align-items: center;
                margin-left: 6px;
                padding: 1px 6px;
                border-radius: 4px;
                background: #e8f7ed;
                color: #137333;
                font-size: 11px;
                line-height: 1.4;
                font-weight: 500;
                white-space: nowrap;
                vertical-align: middle;
                pointer-events: none;
            }

            /* Field config "只看显示" bar */
            .fbe-field-filter-bar {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                padding: 6px 12px;
                border-bottom: 1px solid #eff0f1;
                background: #fafbfc;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
            }
            .fbe-only-visible-btn {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                padding: 3px 9px;
                border: 1px solid #dee0e3;
                border-radius: 5px;
                background: #ffffff;
                color: #1f2329;
                font-size: 12px;
                line-height: 1.4;
                font-weight: 500;
                cursor: pointer;
                transition: all 0.15s ease;
            }
            .fbe-only-visible-btn:hover {
                border-color: #3370ff;
                color: #3370ff;
            }
            .fbe-only-visible-btn.is-active {
                background: #3370ff;
                border-color: #3370ff;
                color: #ffffff;
            }
            .fbe-field-filter-stat {
                font-size: 11px;
                color: #646a73;
                white-space: nowrap;
            }

            /* View guard floating top banner */
            #${BANNER_ID} {
                position: fixed;
                top: 12px;
                left: 50%;
                transform: translateX(-50%);
                z-index: 2147483001;
                display: flex;
                align-items: center;
                gap: 10px;
                max-width: min(680px, calc(100vw - 24px));
                padding: 8px 14px;
                border: 1px solid #ffd591;
                border-radius: 8px;
                background: #fffbe6;
                color: #8c4a00;
                box-shadow: 0 4px 16px rgba(31, 35, 41, 0.14);
                font: 13px/1.4 -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
            }
            #${BANNER_ID}[hidden] {
                display: none !important;
            }
            #${BANNER_ID} .fbe-banner-text {
                flex: 1 1 auto;
            }
            #${BANNER_ID} .fbe-banner-actions {
                display: inline-flex;
                gap: 6px;
                flex-shrink: 0;
            }
            #${BANNER_ID} .fbe-banner-btn {
                padding: 3px 8px;
                border: 1px solid #ffc069;
                border-radius: 5px;
                background: #ffffff;
                color: #8c4a00;
                font-size: 12px;
                cursor: pointer;
            }
            #${BANNER_ID} .fbe-banner-btn:hover {
                background: #fff2cc;
            }

            /* Danger secondary confirmation overlay */
            #${CONFIRM_OVERLAY_ID} {
                position: fixed;
                inset: 0;
                z-index: 2147483005;
                display: grid;
                place-items: center;
                padding: 16px;
                background: rgba(31, 35, 41, 0.48);
                font: 13px/1.5 -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
            }
            #${CONFIRM_OVERLAY_ID} .fbe-confirm-card {
                width: min(400px, 100%);
                padding: 18px 20px;
                border-radius: 10px;
                background: #ffffff;
                color: #1f2329;
                box-shadow: 0 12px 32px rgba(31, 35, 41, 0.24);
            }
            #${CONFIRM_OVERLAY_ID} .fbe-confirm-title {
                margin: 0 0 8px;
                font-size: 15px;
                font-weight: 600;
                color: #d83931;
            }
            #${CONFIRM_OVERLAY_ID} .fbe-confirm-body {
                margin: 0 0 16px;
                font-size: 13px;
                color: #4e5969;
                word-break: break-word;
            }
            #${CONFIRM_OVERLAY_ID} .fbe-confirm-actions {
                display: flex;
                justify-content: flex-end;
                gap: 8px;
            }
            #${CONFIRM_OVERLAY_ID} .fbe-btn-cancel {
                padding: 6px 14px;
                border: 1px solid #dee0e3;
                border-radius: 6px;
                background: #ffffff;
                color: #1f2329;
                font: 500 13px/1.4 inherit;
                cursor: pointer;
            }
            #${CONFIRM_OVERLAY_ID} .fbe-btn-cancel:hover {
                background: #f5f6f7;
            }
            #${CONFIRM_OVERLAY_ID} .fbe-btn-danger {
                padding: 6px 14px;
                border: 1px solid #f54a45;
                border-radius: 6px;
                background: #f54a45;
                color: #ffffff;
                font: 500 13px/1.4 inherit;
                cursor: pointer;
            }
            #${CONFIRM_OVERLAY_ID} .fbe-btn-danger:hover {
                background: #d83931;
                border-color: #d83931;
            }
        `;
        (document.head || document.documentElement).append(style);
    }

    // =========================================================================
    // Feature 1: 人员字段默认不通知 (improved & multi-entry)
    // =========================================================================

    const handledMentionWrappers = new WeakSet();

    function findMentionWrappers(root) {
        const wrappers = [];
        if (!root || root.nodeType !== 1) return wrappers;
        if (root.matches?.('.mention-checkbox-wrapper')) {
            wrappers.push(root);
        }
        const nested = root.querySelectorAll?.('.mention-checkbox-wrapper');
        if (nested && nested.length) {
            for (const el of nested) wrappers.push(el);
        }
        return wrappers;
    }

    function attachMentionBadge(wrapper) {
        if (!wrapper || wrapper.querySelector('.fbe-mention-badge')) return;
        const badge = document.createElement('span');
        badge.className = 'fbe-mention-badge';
        badge.setAttribute('data-fbe-ui', '1');
        badge.textContent = '已取消通知';
        wrapper.append(badge);
    }

    function removeAllMentionBadges() {
        document.querySelectorAll('.fbe-mention-badge').forEach(el => el.remove());
    }

    async function waitForSelector(root, selector, timeout = 3000, interval = 50) {
        const start = Date.now();
        while (Date.now() - start < timeout) {
            if (!root.isConnected) return null;
            const found = root.querySelector(selector);
            if (found) return found;
            await new Promise(resolve => setTimeout(resolve, interval));
        }
        return null;
    }

    async function processMentionWrapper(wrapper) {
        if (!settings.disableMentionNotify) return;
        if (!wrapper || handledMentionWrappers.has(wrapper)) return;
        handledMentionWrappers.add(wrapper);

        const checkbox = await waitForSelector(wrapper, 'input[type="checkbox"], input, [role="checkbox"]', 3000, 50);
        if (!checkbox || !settings.disableMentionNotify || !wrapper.isConnected) return;

        const isChecked = checkbox.tagName === 'INPUT'
            ? Boolean(checkbox.checked)
            : checkbox.getAttribute('aria-checked') === 'true';

        if (isChecked) {
            checkbox.click();
            attachMentionBadge(wrapper);
        }
    }

    function scanMentionWrappers(root) {
        if (!settings.disableMentionNotify) return;
        for (const wrapper of findMentionWrappers(root)) {
            processMentionWrapper(wrapper);
        }
    }

    // =========================================================================
    // Feature 2: 公共视图防改乱提醒 (unlocked view guard)
    // =========================================================================

    const mutedViewKeys = new Set();
    let dismissedViewKey = '';
    let bannerTimer = null;

    function getOrCreateViewGuardBanner() {
        let banner = document.getElementById(BANNER_ID);
        if (banner) return banner;
        banner = document.createElement('div');
        banner.id = BANNER_ID;
        banner.hidden = true;
        banner.setAttribute('role', 'status');
        banner.setAttribute('data-fbe-ui', '1');

        const text = document.createElement('span');
        text.className = 'fbe-banner-text';

        const actions = document.createElement('span');
        actions.className = 'fbe-banner-actions';

        const dismissBtn = document.createElement('button');
        dismissBtn.type = 'button';
        dismissBtn.className = 'fbe-banner-btn';
        dismissBtn.textContent = '知道了';
        dismissBtn.addEventListener('click', () => {
            dismissedViewKey = getCurrentViewKey(location.href);
            hideViewGuardBanner();
        });

        const muteBtn = document.createElement('button');
        muteBtn.type = 'button';
        muteBtn.className = 'fbe-banner-btn';
        muteBtn.textContent = '本视图不再提醒';
        muteBtn.addEventListener('click', () => {
            mutedViewKeys.add(getCurrentViewKey(location.href));
            hideViewGuardBanner();
        });

        actions.append(dismissBtn, muteBtn);
        banner.append(text, actions);
        document.body.append(banner);
        return banner;
    }

    function hideViewGuardBanner() {
        const banner = document.getElementById(BANNER_ID);
        if (banner) banner.hidden = true;
        if (bannerTimer) {
            clearTimeout(bannerTimer);
            bannerTimer = null;
        }
    }

    function showViewGuardBanner(actionName) {
        if (!settings.viewGuard) return;
        if (window.top !== window.self) return;
        const viewKey = getCurrentViewKey(location.href);
        if (mutedViewKeys.has(viewKey) || dismissedViewKey === viewKey) return;
        if (isCurrentViewLocked(document)) return;

        const banner = getOrCreateViewGuardBanner();
        const text = banner.querySelector('.fbe-banner-text');
        if (text) {
            text.textContent = `当前视图未锁定：正在操作「${actionName}」，修改将同步影响协作视图，请注意确认。`;
        }
        banner.hidden = false;
        if (bannerTimer) clearTimeout(bannerTimer);
        bannerTimer = setTimeout(() => {
            hideViewGuardBanner();
        }, 8000);
    }

    let lastSeenViewKey = getCurrentViewKey(location.href);
    function checkViewChanged() {
        const nextKey = getCurrentViewKey(location.href);
        if (nextKey !== lastSeenViewKey) {
            lastSeenViewKey = nextKey;
            dismissedViewKey = '';
            hideViewGuardBanner();
        }
    }

    // =========================================================================
    // Feature 3: 高危操作二次确认
    // =========================================================================

    const approvedDangerGrace = new Map();
    let bypassClickTarget = null;

    function isDangerGraceActive(category) {
        const expireAt = approvedDangerGrace.get(category) || 0;
        if (expireAt > Date.now()) return true;
        approvedDangerGrace.delete(category);
        return false;
    }

    function openDangerConfirmDialog(info) {
        const existing = document.getElementById(CONFIRM_OVERLAY_ID);
        if (existing) existing.remove();

        const overlay = document.createElement('div');
        overlay.id = CONFIRM_OVERLAY_ID;
        overlay.setAttribute('role', 'alertdialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('data-fbe-ui', '1');

        const card = document.createElement('div');
        card.className = 'fbe-confirm-card';

        const title = document.createElement('h3');
        title.className = 'fbe-confirm-title';
        title.textContent = `高危操作二次确认：${info.actionLabel}`;

        const body = document.createElement('p');
        body.className = 'fbe-confirm-body';
        body.textContent = info.detail;

        const actions = document.createElement('div');
        actions.className = 'fbe-confirm-actions';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'fbe-btn-cancel';
        cancelBtn.textContent = '取消';

        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'fbe-btn-danger';
        confirmBtn.textContent = `确认执行「${info.actionLabel}」`;

        const close = () => {
            document.removeEventListener('keydown', onKeyDown, true);
            overlay.remove();
        };

        const onKeyDown = (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                close();
            }
        };

        cancelBtn.addEventListener('click', close);
        overlay.addEventListener('click', (event) => {
            if (event.target === overlay) close();
        });
        confirmBtn.addEventListener('click', () => {
            close();
            approvedDangerGrace.set(info.category, Date.now() + 4000);
            // Also grant modal grace for the same action name if direct menu click opens a native modal
            approvedDangerGrace.set(`modal:${info.actionLabel}`, Date.now() + 4000);
            if (info.clickable && info.clickable.isConnected) {
                bypassClickTarget = info.clickable;
                try {
                    info.clickable.click();
                } finally {
                    setTimeout(() => {
                        if (bypassClickTarget === info.clickable) bypassClickTarget = null;
                    }, 0);
                }
            }
        });

        actions.append(cancelBtn, confirmBtn);
        card.append(title, body, actions);
        overlay.append(card);
        document.body.append(overlay);
        document.addEventListener('keydown', onKeyDown, true);
        cancelBtn.focus({ preventScroll: true });
    }

    // =========================================================================
    // Feature 4: 字段配置「只看显示」按钮
    // =========================================================================

    const panelFilterState = new WeakMap();
    const enhancedPanels = new Set();

    function applyFieldConfigFilter(panel) {
        const state = panelFilterState.get(panel);
        if (!state || !panel.isConnected) return;

        const rows = findFieldConfigRows(panel);
        let visibleCount = 0;
        let hiddenCount = 0;

        for (const row of rows) {
            const visible = isFieldRowVisible(row);
            if (visible === false) {
                hiddenCount += 1;
                if (state.onlyVisible) {
                    if (row.dataset.fbeHiddenByFilter !== '1') {
                        row.dataset.fbePrevDisplay = row.style.display || '';
                        row.dataset.fbeHiddenByFilter = '1';
                    }
                    row.style.setProperty('display', 'none', 'important');
                } else if (row.dataset.fbeHiddenByFilter === '1') {
                    row.style.display = row.dataset.fbePrevDisplay || '';
                    delete row.dataset.fbeHiddenByFilter;
                    delete row.dataset.fbePrevDisplay;
                }
            } else {
                visibleCount += 1;
                if (row.dataset.fbeHiddenByFilter === '1') {
                    row.style.display = row.dataset.fbePrevDisplay || '';
                    delete row.dataset.fbeHiddenByFilter;
                    delete row.dataset.fbePrevDisplay;
                }
            }
        }

        const { button, stat } = state;
        if (button) {
            button.classList.toggle('is-active', state.onlyVisible);
            button.setAttribute('aria-pressed', String(state.onlyVisible));
            button.textContent = state.onlyVisible ? '✓ 只看显示' : '只看显示';
        }
        if (stat) {
            stat.textContent = state.onlyVisible
                ? `显示 ${visibleCount} 项（已隐藏 ${hiddenCount} 项）`
                : `显示 ${visibleCount} / 隐藏 ${hiddenCount}`;
        }
    }

    function teardownFieldConfigPanel(panel) {
        const state = panelFilterState.get(panel);
        if (!state) return;
        state.onlyVisible = false;
        if (panel.isConnected) {
            panel.querySelectorAll('[data-fbe-hidden-by-filter="1"]').forEach(row => {
                row.style.display = row.dataset.fbePrevDisplay || '';
                delete row.dataset.fbeHiddenByFilter;
                delete row.dataset.fbePrevDisplay;
            });
        }
        state.bar?.remove();
        state.observer?.disconnect();
        panelFilterState.delete(panel);
        enhancedPanels.delete(panel);
    }

    function teardownAllFieldConfigPanels() {
        for (const panel of Array.from(enhancedPanels)) {
            teardownFieldConfigPanel(panel);
        }
    }

    function mountFieldConfigFilterBar(panel) {
        if (!settings.fieldConfigOnlyVisible) return;
        if (!panel || !panel.isConnected || panelFilterState.has(panel)) return;

        const bar = document.createElement('div');
        bar.className = 'fbe-field-filter-bar';
        bar.setAttribute('data-fbe-ui', '1');

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'fbe-only-visible-btn';
        button.setAttribute('aria-pressed', 'false');
        button.textContent = '只看显示';

        const stat = document.createElement('span');
        stat.className = 'fbe-field-filter-stat';

        bar.append(button, stat);

        // Prefer inserting right after search box wrapper, or at the top of the panel
        const searchInput = panel.querySelector(
            'input[placeholder*="搜索"], input[placeholder*="查找"], input[placeholder*="Search"]'
        );
        const searchContainer = searchInput?.closest?.('[class*="search"], [class*="input-wrapper"], [class*="header"]');
        if (searchContainer && searchContainer.parentElement && panel.contains(searchContainer.parentElement)) {
            searchContainer.insertAdjacentElement('afterend', bar);
        } else {
            panel.insertBefore(bar, panel.firstChild);
        }

        const state = {
            onlyVisible: false,
            bar,
            button,
            stat,
            rafId: 0,
            observer: null,
        };

        const scheduleRefresh = () => {
            if (state.rafId) return;
            state.rafId = requestAnimationFrame(() => {
                state.rafId = 0;
                if (!panel.isConnected) {
                    teardownFieldConfigPanel(panel);
                    return;
                }
                applyFieldConfigFilter(panel);
            });
        };

        button.addEventListener('click', (event) => {
            event.stopPropagation();
            state.onlyVisible = !state.onlyVisible;
            applyFieldConfigFilter(panel);
        });

        const panelObserver = new MutationObserver((mutations) => {
            const relevant = mutations.some(m => !m.target?.closest?.('[data-fbe-ui="1"]'));
            if (relevant) scheduleRefresh();
        });
        panelObserver.observe(panel, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['class', 'aria-checked', 'aria-pressed', 'aria-label', 'title', 'checked', 'data-visible', 'data-hidden'],
        });
        state.observer = panelObserver;

        panelFilterState.set(panel, state);
        enhancedPanels.add(panel);
        applyFieldConfigFilter(panel);
    }

    function scanFieldConfigPanels() {
        if (!settings.fieldConfigOnlyVisible) return;

        // Prune disconnected panels
        for (const panel of Array.from(enhancedPanels)) {
            if (!panel.isConnected) teardownFieldConfigPanel(panel);
        }

        const candidateSelector = [
            '[class*="field-config"]',
            '[class*="fieldConfig"]',
            '[class*="field-manage"]',
            '[class*="fieldManage"]',
            '[class*="field-setting"]',
            '[class*="column-config"]',
            '.ud__popover',
            '.ud__popover-content',
            '.semi-popover',
            '[role="dialog"]',
            '[role="tooltip"]',
        ].join(', ');

        const candidates = Array.from(document.querySelectorAll(candidateSelector))
            .filter(el => isElementVisible(el) && isFieldConfigPanel(el));

        // Keep only innermost matching panels so we don't inject twice on nested wrappers
        const innermost = candidates.filter(
            el => !candidates.some(other => other !== el && el.contains(other))
        );

        for (const panel of innermost) {
            if (panelFilterState.has(panel)) {
                applyFieldConfigFilter(panel);
            } else {
                mountFieldConfigFilterBar(panel);
            }
        }
    }

    // =========================================================================
    // Feature 6: 迷你浮动入口 + 独立开关 + 一键检查更新
    // =========================================================================

    let uiHandles = null;

    function mountLauncherUI() {
        if (window.top !== window.self) return;
        if (document.getElementById(UI_ROOT_ID)) return;
        ensureStyles();

        const root = document.createElement('div');
        root.id = UI_ROOT_ID;
        root.setAttribute('data-fbe-ui', '1');

        const launcher = document.createElement('button');
        launcher.type = 'button';
        launcher.className = 'fbe-launcher-btn';
        launcher.textContent = '表';
        launcher.setAttribute('aria-label', '飞书多维表格增强助手');
        launcher.setAttribute('aria-expanded', 'false');
        launcher.title = '飞书多维表格增强助手（点击开关功能，可拖动）';

        const menu = document.createElement('div');
        menu.id = `${UI_ROOT_ID}-menu`;
        menu.className = 'fbe-menu';
        menu.hidden = true;
        menu.setAttribute('role', 'group');
        menu.setAttribute('aria-label', '飞书多维表格增强助手设置');
        launcher.setAttribute('aria-controls', menu.id);

        const header = document.createElement('div');
        header.className = 'fbe-menu-header';

        const title = document.createElement('span');
        title.className = 'fbe-menu-title';
        title.textContent = '多维表增强助手';

        const versionTag = document.createElement('span');
        versionTag.className = 'fbe-version-tag';
        versionTag.textContent = `v${LOCAL_VERSION}`;

        header.append(title, versionTag);

        const featureListEl = document.createElement('div');
        featureListEl.className = 'fbe-feature-list';

        const featureButtons = new Map();
        for (const item of FEATURE_LIST) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'fbe-feature-btn';
            btn.dataset.featureKey = item.key;

            const textWrap = document.createElement('span');
            textWrap.className = 'fbe-feature-text';

            const nameEl = document.createElement('span');
            nameEl.className = 'fbe-feature-name';
            nameEl.textContent = item.label;

            const hintEl = document.createElement('span');
            hintEl.className = 'fbe-feature-hint';
            hintEl.textContent = item.hint;

            textWrap.append(nameEl, hintEl);

            const pill = document.createElement('span');
            pill.className = 'fbe-feature-pill';

            btn.append(textWrap, pill);
            btn.addEventListener('click', () => {
                updateSettings({ [item.key]: !settings[item.key] });
            });

            featureListEl.append(btn);
            featureButtons.set(item.key, { btn, pill });
        }

        const footer = document.createElement('div');
        footer.className = 'fbe-menu-footer';

        const updateBtn = document.createElement('button');
        updateBtn.type = 'button';
        updateBtn.className = 'fbe-update-btn';
        updateBtn.textContent = '检查更新';

        const hubLink = document.createElement('a');
        hubLink.href = 'https://huntian0727.github.io/userscript-hub/';
        hubLink.target = '_blank';
        hubLink.rel = 'noopener noreferrer';
        hubLink.textContent = '安装中心';
        hubLink.style.cssText = 'font-size:12px;color:#3370ff;text-decoration:none';

        footer.append(updateBtn, hubLink);

        const statusEl = document.createElement('div');
        statusEl.className = 'fbe-status';
        statusEl.setAttribute('role', 'status');
        statusEl.hidden = true;

        menu.append(header, featureListEl, footer, statusEl);
        root.append(launcher, menu);
        document.body.append(root);

        function setStatus(message) {
            statusEl.textContent = message || '';
            statusEl.hidden = !message;
        }

        // Update checker (same pattern as feishu-admin-favorites)
        let forceReinstallUntil = 0;
        updateBtn.addEventListener('click', () => {
            if (forceReinstallUntil > Date.now()) {
                forceReinstallUntil = 0;
                window.open(SCRIPT_DOWNLOAD_URL, '_blank', 'noopener');
                setStatus('已打开脚本更新安装页。');
                return;
            }
            if (typeof GM_xmlhttpRequest !== 'function') {
                window.open(SCRIPT_DOWNLOAD_URL, '_blank', 'noopener');
                setStatus('已打开脚本安装页。');
                return;
            }

            updateBtn.disabled = true;
            updateBtn.textContent = '检查中…';
            setStatus('正在检查最新版本…');

            const finish = (message) => {
                updateBtn.disabled = false;
                updateBtn.textContent = '检查更新';
                if (message) setStatus(message);
            };

            GM_xmlhttpRequest({
                method: 'GET',
                url: `${SCRIPT_META_URL}?t=${Date.now()}`,
                headers: { 'Cache-Control': 'no-cache' },
                timeout: 10000,
                onload: (res) => {
                    const match = res.status >= 200 && res.status < 300
                        ? String(res.responseText ?? '').match(/^\/\/\s*@version\s+([^\s]+)/m)
                        : null;
                    const remoteVersion = match?.[1]?.trim() ?? '';
                    if (!remoteVersion) {
                        window.open(SCRIPT_DOWNLOAD_URL, '_blank', 'noopener');
                        finish('未能解析远端版本号，已直接打开最新版安装页。');
                        return;
                    }
                    if (!LOCAL_VERSION || compareScriptVersions(remoteVersion, LOCAL_VERSION) > 0) {
                        window.open(SCRIPT_DOWNLOAD_URL, '_blank', 'noopener');
                        finish(`发现新版本 v${remoteVersion}，已打开更新安装页。`);
                        return;
                    }
                    forceReinstallUntil = Date.now() + 8000;
                    finish(`当前已是最新版 v${LOCAL_VERSION}（8 秒内再次点击可强制重装）。`);
                },
                onerror: () => {
                    window.open(SCRIPT_DOWNLOAD_URL, '_blank', 'noopener');
                    finish('检查版本失败，已直接打开最新版安装页。');
                },
                ontimeout: () => {
                    window.open(SCRIPT_DOWNLOAD_URL, '_blank', 'noopener');
                    finish('检查版本超时，已直接打开最新版安装页。');
                },
            });
        });

        // Position & drag logic
        let drag = null;
        let suppressClick = false;

        function bounds() {
            return {
                maxLeft: Math.max(0, document.documentElement.clientWidth - root.offsetWidth),
                maxTop: Math.max(0, document.documentElement.clientHeight - root.offsetHeight),
            };
        }

        function placeMenu() {
            if (menu.hidden) return;
            const { clientWidth, clientHeight } = document.documentElement;
            const { left, top, right, bottom } = root.getBoundingClientRect();
            const { offsetWidth, offsetHeight } = menu;
            const gap = 8;
            let menuLeft = left - gap - offsetWidth;
            let menuTop = top;
            if (menuLeft < 8) {
                menuLeft = right + gap;
                if (menuLeft + offsetWidth > clientWidth - 8) {
                    menuLeft = left;
                    menuTop = clientHeight - bottom >= top ? bottom + gap : top - gap - offsetHeight;
                }
            }
            menu.style.left = `${clamp(menuLeft, clientWidth - offsetWidth - 8) - left}px`;
            menu.style.top = `${clamp(menuTop, clientHeight - offsetHeight - 8) - top}px`;
        }

        function moveRoot(left, top, b = bounds()) {
            root.style.left = `${clamp(left, b.maxLeft)}px`;
            root.style.top = `${clamp(top, b.maxTop)}px`;
            placeMenu();
        }

        function restorePosition() {
            if (drag) return;
            const b = bounds();
            const hasSaved = launcherPosition
                && typeof launcherPosition.x === 'number'
                && typeof launcherPosition.y === 'number';
            const left = hasSaved ? b.maxLeft * launcherPosition.x : Math.max(0, b.maxLeft - 20);
            const top = hasSaved ? b.maxTop * launcherPosition.y : Math.max(0, b.maxTop - 72);
            moveRoot(left, top, b);
        }

        function setMenuOpen(open) {
            menu.hidden = !open;
            launcher.setAttribute('aria-expanded', String(open));
            if (open) placeMenu();
        }

        launcher.addEventListener('pointerdown', (event) => {
            if (!event.isPrimary || event.button !== 0) return;
            suppressClick = false;
            drag = {
                pointerId: event.pointerId,
                x: event.clientX,
                y: event.clientY,
                left: root.offsetLeft,
                top: root.offsetTop,
                moved: false,
            };
            launcher.setPointerCapture(event.pointerId);
        });

        launcher.addEventListener('pointermove', (event) => {
            if (drag?.pointerId !== event.pointerId) return;
            const dx = event.clientX - drag.x;
            const dy = event.clientY - drag.y;
            if (!drag.moved && Math.hypot(dx, dy) < 5) return;
            drag.moved = true;
            launcher.style.cursor = 'grabbing';
            moveRoot(drag.left + dx, drag.top + dy);
        });

        function finishDrag(event) {
            if (drag?.pointerId !== event.pointerId) return;
            const { moved } = drag;
            drag = null;
            launcher.style.cursor = 'pointer';
            if (!moved) return;
            suppressClick = true;
            if (event.type === 'pointerup') {
                const b = bounds();
                launcherPosition = {
                    x: b.maxLeft ? root.offsetLeft / b.maxLeft : 1,
                    y: b.maxTop ? root.offsetTop / b.maxTop : 1,
                };
                writeStorage(POSITION_KEY, launcherPosition);
            }
            restorePosition();
        }

        for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            launcher.addEventListener(eventName, finishDrag);
        }

        launcher.addEventListener('click', () => {
            if (suppressClick) {
                suppressClick = false;
                return;
            }
            setMenuOpen(menu.hidden);
        });

        document.addEventListener('pointerdown', (event) => {
            if (!menu.hidden && !root.contains(event.target)) {
                setMenuOpen(false);
            }
        });

        document.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape' || menu.hidden) return;
            const focusInside = root.contains(document.activeElement);
            setMenuOpen(false);
            if (focusInside) launcher.focus({ preventScroll: true });
        });

        window.addEventListener('resize', restorePosition);
        if (typeof ResizeObserver === 'function') {
            new ResizeObserver(placeMenu).observe(menu);
        }

        function renderMenu() {
            let enabledCount = 0;
            for (const item of FEATURE_LIST) {
                const active = settings[item.key] === true;
                if (active) enabledCount += 1;
                const entry = featureButtons.get(item.key);
                if (!entry) continue;
                entry.btn.classList.toggle('is-on', active);
                entry.btn.setAttribute('aria-pressed', String(active));
                entry.pill.textContent = active ? '开' : '关';
            }
            launcher.classList.toggle('is-active', enabledCount > 0);
            launcher.title = `飞书多维表格增强助手（已开启 ${enabledCount}/${FEATURE_LIST.length} 项，可拖动）`;
        }

        uiHandles = { renderMenu, restorePosition };
        renderMenu();
        restorePosition();
    }

    // =========================================================================
    // Unified lifecycle & event wiring
    // =========================================================================

    function onSettingsChanged() {
        uiHandles?.renderMenu();
        if (!settings.disableMentionNotify) {
            removeAllMentionBadges();
        } else if (document.body) {
            scanMentionWrappers(document.body);
        }
        if (!settings.viewGuard) {
            hideViewGuardBanner();
        }
        if (!settings.fieldConfigOnlyVisible) {
            teardownAllFieldConfigPanels();
        } else {
            scanFieldConfigPanels();
        }
    }

    let fieldScanScheduled = false;
    function scheduleFieldConfigScan() {
        if (!settings.fieldConfigOnlyVisible || fieldScanScheduled) return;
        fieldScanScheduled = true;
        requestAnimationFrame(() => {
            fieldScanScheduled = false;
            scanFieldConfigPanels();
        });
    }

    function installObserversAndListeners() {
        ensureStyles();
        mountLauncherUI();

        // Single clean body observer for mention wrappers and field config panels
        const bodyObserver = new MutationObserver((mutations) => {
            let needFieldScan = false;
            for (const mutation of mutations) {
                if (mutation.type !== 'childList') continue;
                for (const node of mutation.addedNodes) {
                    if (node.nodeType !== 1) continue;
                    if (node.id === UI_ROOT_ID || node.id === BANNER_ID || node.id === CONFIRM_OVERLAY_ID) continue;
                    if (node.hasAttribute?.('data-fbe-ui')) continue;
                    if (settings.disableMentionNotify) {
                        scanMentionWrappers(node);
                    }
                    needFieldScan = true;
                }
                if (mutation.removedNodes.length > 0 && enhancedPanels.size > 0) {
                    needFieldScan = true;
                }
            }
            if (needFieldScan) scheduleFieldConfigScan();
        });

        bodyObserver.observe(document.body, {
            childList: true,
            subtree: true,
        });

        // Initial pass for any already-mounted elements
        scanMentionWrappers(document.body);
        scanFieldConfigPanels();

        // Capture-phase click handler for danger confirm & view guard
        document.addEventListener('click', (event) => {
            checkViewChanged();
            const target = event.target;
            if (!target || target.nodeType !== 1) return;

            // 1. Danger confirm guard
            if (settings.dangerConfirm) {
                if (bypassClickTarget && (target === bypassClickTarget || bypassClickTarget.contains(target))) {
                    return;
                }
                const danger = classifyDangerClick(target);
                if (danger && !isDangerGraceActive(danger.category)) {
                    event.preventDefault();
                    event.stopPropagation();
                    event.stopImmediatePropagation();
                    openDangerConfirmDialog(danger);
                    return;
                }
            }

            // 2. View guard notice
            if (settings.viewGuard) {
                const trigger = matchViewConfigTrigger(target);
                if (trigger) {
                    showViewGuardBanner(trigger);
                }
            }

            // 3. Re-scan field config panel shortly after toolbar click
            if (settings.fieldConfigOnlyVisible) {
                setTimeout(scheduleFieldConfigScan, 120);
            }
        }, true);

        // Watch URL changes for view switches
        window.addEventListener('popstate', checkViewChanged);
        window.addEventListener('hashchange', checkViewChanged);
        setInterval(checkViewChanged, 1500);

        // Cross-tab settings & position sync
        if (typeof GM_addValueChangeListener === 'function') {
            GM_addValueChangeListener(SETTINGS_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                settings = normalizeSettings(newVal);
                onSettingsChanged();
            });
            GM_addValueChangeListener(POSITION_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                launcherPosition = newVal;
                uiHandles?.restorePosition();
            });
        }
    }

    if (document.body) {
        installObserversAndListeners();
    } else {
        document.addEventListener('DOMContentLoaded', installObserversAndListeners, { once: true });
    }
})();
