// ==UserScript==
// @name         飞书多维表格增强助手
// @namespace    feishu-bitable-enhance.local
// @version      0.4.0
// @description  飞书多维表格增强脚本：人员字段默认不通知、公共视图防乱改（仅在点击「保存」时弹窗提醒确认）、字段配置「只看显示」过滤隐藏字段、一键美化视图（按内容/表头适配列宽），以及分页签的可拖动迷你开关面板与一键检查更新。
// @author       huntian0727 (based on Austin.Young)
// @match        https://*.feishu.cn/base/*
// @match        https://*.feishu.cn/wiki/*
// @icon         data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==
// @license      MIT
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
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
        : '0.4.0';

    const SETTINGS_KEY = 'fbe_settings_v1';
    const POSITION_KEY = 'fbe_launcher_position_v1';
    const WIDTH_SCOPE_KEY = 'fbe_width_scope_v1';
    const UI_ROOT_ID = 'fbe-launcher-root';
    const MODAL_OVERLAY_ID = 'fbe-modal-overlay';
    const STYLE_ID = 'fbe-enhance-style';

    const DEFAULT_SETTINGS = Object.freeze({
        disableMentionNotify: true,
        viewGuard: true,
        fieldConfigOnlyVisible: true,
        columnAutoFit: true,
    });

    const FEATURE_LIST = [
        {
            key: 'disableMentionNotify',
            label: '人员默认不通知',
            hint: '自动取消人员字段下拉菜单的默认通知勾选',
            category: 'field',
        },
        {
            key: 'viewGuard',
            label: '公共视图防乱改',
            hint: '仅在点击「保存」保存公共视图修改时弹窗提醒确认',
            category: 'view',
        },
        {
            key: 'fieldConfigOnlyVisible',
            label: '字段配置只看显示',
            hint: '在字段配置弹窗中增加「只看显示」过滤按钮',
            category: 'field',
        },
        {
            key: 'columnAutoFit',
            label: '一键美化视图',
            hint: '按照内容或表头一键适配列宽，支持单视图/全部视图',
            category: 'view',
        },
    ];

    const FEATURE_CATEGORIES = [
        { key: 'view', label: '视图美化' },
        { key: 'field', label: '字段效率' },
    ];

    // =========================================================================
    // Pure helper functions (directly unit-tested)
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

    function parseRgbLuminance(color) {
        const m = String(color || '').match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
        if (!m) return null;
        return 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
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

    // -------------------------------------------------------------------------
    // Field Config Panel detection & row visibility classification
    // -------------------------------------------------------------------------

    const FIELD_BATCH_ACTION_RE = /^(全部隐藏|隐藏全部|隐藏所有|隐藏所有字段|全部显示|显示全部|显示所有|显示所有字段|Hide all|Show all)$/i;
    const FIELD_PANEL_TEXT_RE = /(全部隐藏|隐藏全部|隐藏所有|隐藏所有字段|全部显示|显示全部|显示所有|显示所有字段|Hide all|Show all)/i;
    const FIELD_ADD_TEXT_RE = /^(新增字段|新建字段|添加字段|Add field)$/i;
    const FIELD_SEARCH_PLACEHOLDER_RE = /(搜索字段|查找字段|搜索列名|搜索|Search)/i;
    const FIELD_PANEL_CLASS_RE = /field[-_]?config|fieldConfig|field[-_]?manage|fieldManage|field[-_]?setting|fieldSetting|field[-_]?panel|fieldPanel|column[-_]?config|columnConfig/i;

    /**
     * Determine whether a field row inside Feishu Bitable's "字段配置" panel
     * is currently visible (true), hidden (false), or unknown (null).
     */
    function isFieldRowVisible(row, context = null) {
        if (!row || row.nodeType !== 1) return null;

        // 1. Explicit data attributes on row or descendants
        const dataHost = row.matches?.('[data-visible], [data-hidden], [data-checked]')
            ? row
            : row.querySelector?.('[data-visible], [data-hidden], [data-checked]');
        if (dataHost) {
            const dataHidden = dataHost.getAttribute('data-hidden');
            if (dataHidden === 'true' || dataHidden === '1') return false;
            if (dataHidden === 'false' || dataHidden === '0') return true;
            const dataVisible = dataHost.getAttribute('data-visible');
            if (dataVisible === 'true' || dataVisible === '1') return true;
            if (dataVisible === 'false' || dataVisible === '0') return false;
            const dataChecked = dataHost.getAttribute('data-checked');
            if (dataChecked === 'true' || dataChecked === '1') return true;
            if (dataChecked === 'false' || dataChecked === '0') return false;
        }

        // 2. Native checkbox input
        const checkbox = row.querySelector?.('input[type="checkbox"]');
        if (checkbox && typeof checkbox.checked === 'boolean') {
            if (checkbox.disabled && !checkbox.checked) {
                const wrap = checkbox.closest?.('[class*="switch"], [class*="checkbox"]');
                const wrapCls = getClassString(wrap);
                if (/checked|active/i.test(wrapCls) && !/unchecked/i.test(wrapCls)) return true;
            }
            return checkbox.checked;
        }

        // 3. ARIA switch / checkbox
        const ariaToggle = row.querySelector?.('[role="switch"], [role="checkbox"]');
        if (ariaToggle) {
            const checked = ariaToggle.getAttribute('aria-checked');
            if (checked === 'true') return true;
            if (checked === 'false') return false;
        }

        // 4. Feishu Universe Design / Semi / custom switch classes (plus background color fallback)
        const switchEl = row.querySelector?.('.ud__switch, .semi-switch, [class*="switch"]');
        if (switchEl) {
            const cls = getClassString(switchEl);
            if (/(?:^|[\s_-])unchecked(?:$|[\s_-])|(?:^|[\s_-])switch[-_]?off(?:$|[\s_-])/i.test(cls)) return false;
            if (/(?:^|[\s_-])checked(?:$|[\s_-])|(?:^|[\s_-])active(?:$|[\s_-])|(?:^|[\s_-])switch[-_]?on(?:$|[\s_-])/i.test(cls)) return true;
            if (typeof getComputedStyle === 'function') {
                const bg = getComputedStyle(switchEl).backgroundColor || '';
                const m = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
                if (m) {
                    const [, r, g, b] = m.map(Number);
                    if (b > r + 35 && b > 140) return true; // Feishu blue active switch
                    if (Math.abs(r - g) < 18 && Math.abs(g - b) < 18 && r > 150) return false; // Gray inactive switch
                }
            }
            if (switchEl.getAttribute('aria-disabled') === 'true' || /(?:^|[\s_-])disabled(?:$|[\s_-])/i.test(cls)) {
                return true;
            }
            return false;
        }

        // 5. Two-pass eye / visibility icon inspection (including Universe Design SVG data-icon & xlink:href)
        const iconCandidates = Array.from(row.querySelectorAll?.(
            'button, [role="button"], span, i, svg, use, [data-icon], [data-testid]'
        ) || []);

        const hiddenIconPattern = /invisible|unvisible|not[-_]?visible|eye[-_]?off|eye[-_]?close|eye[-_]?slash|eye[-_]?hide|hide[-_]?eye|icon[-_]?hide|hide[-_]?outlined|field[-_]?hide|hidden[-_]?icon|close[-_]?eye/i;
        const visibleIconPattern = /eye[-_]?open|eye[-_]?on|eye[-_]?show|visible[-_]?icon|visible[-_]?outlined|icon[-_]?show|icon[-_]?visible|open[-_]?eye/i;

        // Pass 1: action labels or explicit hidden icons always win over parent wrapper classes
        for (const el of iconCandidates) {
            const label = cleanText(el.getAttribute?.('aria-label') || el.getAttribute?.('title') || '');
            if (label) {
                if (/^(显示|显示字段|取消隐藏|show|unhide)/i.test(label)) return false;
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

        // Pass 2: explicit visible icons or aria-pressed state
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
        if (/(?:^|[\s_-])(is[-_]?hidden|field[-_]?hidden|hidden[-_]?field|row[-_]?hidden|item[-_]?hidden|invisible|unvisible|unchecked|dimmed|muted|disabled[-_]?row)(?:$|[\s_-])/i.test(rowCls)) {
            return false;
        }
        if (/(?:^|[\s_-])(is[-_]?visible|field[-_]?visible|visible[-_]?field|checked)(?:$|[\s_-])/i.test(rowCls)) {
            return true;
        }

        // 7. Computed visual style fallback (muted text / low opacity compared to sibling rows)
        if (typeof getComputedStyle === 'function') {
            const rowStyle = getComputedStyle(row);
            const rowOpacity = parseFloat(rowStyle.opacity);
            if (Number.isFinite(rowOpacity) && rowOpacity > 0 && rowOpacity <= 0.65) {
                return false;
            }
            if (context && context.hasDarkRow) {
                const lum = getRowTextLuminance(row);
                if (lum !== null && lum >= 120) return false;
                if (lum !== null && lum <= 85) return true;
            }
        }

        return null;
    }

    function getRowTextLuminance(row) {
        if (typeof getComputedStyle !== 'function' || !row) return null;
        const textNodeHost = row.querySelector?.('[class*="name"], [class*="title"], [class*="label"], [class*="text"], span') || row;
        return parseRgbLuminance(getComputedStyle(textNodeHost).color);
    }

    function buildRowVisibilityContext(rows) {
        let hasDarkRow = false;
        if (typeof getComputedStyle === 'function') {
            for (const row of rows) {
                const lum = getRowTextLuminance(row);
                if (lum !== null && lum <= 85) {
                    hasDarkRow = true;
                    break;
                }
            }
        }
        return { hasDarkRow };
    }

    function promoteSingleChildWrapper(el, panel) {
        const p = el.parentElement;
        if (
            p
            && p !== panel
            && p.children.length === 1
            && p.matches?.('[role="listitem"], [draggable="true"], [data-rbd-draggable-id], [data-index]')
        ) {
            return p;
        }
        return el;
    }

    /**
     * Find field item rows inside a "字段配置" panel container.
     * Supports explicit classes, switch/eye toggle grouping, AND generic list fallback.
     */
    function findFieldConfigRows(panel) {
        if (!panel || panel.nodeType !== 1) return [];

        const isExcluded = (el) => {
            if (!el || el.nodeType !== 1) return true;
            if (el.closest?.('[data-fbe-ui="1"]') || el.hasAttribute?.('data-fbe-ui')) return true;
            const text = cleanText(el.textContent);
            if (!text) return true;
            if (FIELD_BATCH_ACTION_RE.test(text) || FIELD_ADD_TEXT_RE.test(text)) return true;
            if (/^(字段配置|字段管理|管理字段|只看显示|固定列|冻结列)$/.test(text)) return true;
            return false;
        };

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
            '[class*="field-list-item"]',
            '[class*="fieldListItem"]',
            '[class*="field-item"]',
            '[class*="fieldItem"]',
            '[class*="column-item"]',
        ];
        for (const selector of explicitSelectors) {
            const matches = Array.from(panel.querySelectorAll(selector)).filter(el => !isExcluded(el));
            if (matches.length > 0) {
                const deduped = matches.filter(el => !matches.some(other => other !== el && other.contains(el)));
                return deduped.map(el => promoteSingleChildWrapper(el, panel));
            }
        }

        // Strategy 2: structural fallback from repeating switch / checkbox / eye / icon controls
        const toggles = Array.from(panel.querySelectorAll(
            'input[type="checkbox"], [role="switch"], .ud__switch, .semi-switch, [class*="switch"], [class*="eye"], [class*="visible"], [class*="invisible"], [data-icon*="Visible"], [data-icon*="Invisible"], [data-icon*="Eye"], [aria-label*="隐藏"], [aria-label*="显示"], [title*="隐藏"], [title*="显示"]'
        )).filter(el => !isExcluded(el));

        if (toggles.length > 0) {
            const leafToggles = toggles.filter(el => !toggles.some(other => other !== el && el.contains(other)));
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
                const rows = Array.from(rowSet).filter(row => !isExcluded(row));
                if (rows.length > bestRows.length) bestRows = rows;
            }
            if (bestRows.length > 0) return bestRows;
        }

        // Strategy 3: pure structural list container fallback (handles obfuscated class names)
        let bestContainerChildren = [];
        const containers = Array.from(panel.querySelectorAll('div, ul, ol'));
        for (const container of containers) {
            if (container.closest?.('[data-fbe-ui="1"]')) continue;
            const kids = Array.from(container.children).filter(child => {
                if (isExcluded(child)) return false;
                if (child.querySelector?.('input[type="text"], input[type="search"]')) return false;
                const hasControlOrIcon = Boolean(child.querySelector?.('svg, input, button, [role="switch"], [role="checkbox"], [class*="switch"]'));
                if (!hasControlOrIcon) return false;
                if (typeof child.getBoundingClientRect === 'function') {
                    const rect = child.getBoundingClientRect();
                    if (rect.height > 0 && (rect.height < 20 || rect.height > 72)) return false;
                }
                return true;
            });
            if (kids.length >= 2 && kids.length > bestContainerChildren.length) {
                bestContainerChildren = kids;
            }
        }
        return bestContainerChildren;
    }

    /**
     * Check whether an element is Feishu Bitable's "字段配置" popover panel.
     */
    function isFieldConfigPanel(el) {
        if (!el || el.nodeType !== 1) return false;
        if (el.id === UI_ROOT_ID || el.closest?.(`#${UI_ROOT_ID}`) || el.closest?.(`#${MODAL_OVERLAY_ID}`)) {
            return false;
        }

        // Reject full-screen / root layout containers
        if (typeof el.getBoundingClientRect === 'function' && typeof window !== 'undefined' && window.innerWidth) {
            const rect = el.getBoundingClientRect();
            if (rect.width < 150 || rect.height < 100) return false;
            if (rect.width > Math.max(720, window.innerWidth * 0.7)) return false;
        }

        const cls = getClassString(el);
        const testId = el.getAttribute?.('data-testid') || '';
        const hasExplicitClass = FIELD_PANEL_CLASS_RE.test(`${cls} ${testId}`);

        const text = cleanText(el.textContent);
        const hasBatchAction = FIELD_PANEL_TEXT_RE.test(text);
        const hasAddField = /(新增字段|新建字段|添加字段|Add field)/i.test(text);
        const hasTitle = /(字段配置|字段管理|管理字段|Field configuration|Manage fields)/i.test(text);
        const hasSearchInput = Boolean(Array.from(el.querySelectorAll?.('input') || []).some(
            input => FIELD_SEARCH_PLACEHOLDER_RE.test(input.getAttribute?.('placeholder') || '')
        ));

        const hasRows = findFieldConfigRows(el).length > 0;

        if (hasExplicitClass && (hasRows || (hasSearchInput && (hasBatchAction || hasAddField)))) {
            return true;
        }
        if (hasBatchAction && (hasRows || hasSearchInput)) {
            return true;
        }
        if (hasTitle && hasSearchInput && (hasRows || hasAddField)) {
            return true;
        }
        if (hasAddField && hasSearchInput && hasRows) {
            return true;
        }
        return false;
    }

    /**
     * Discover open "字段配置" panels anywhere in the document using
     * anchor-upward search (immune to obfuscated popover class names).
     */
    function findFieldConfigPanels(doc = document) {
        if (!doc) return [];
        const candidates = new Set();

        // 1. Anchor-upward search from batch action buttons ("全部隐藏"/"隐藏全部"/"全部显示"/"显示全部") or "新增字段"
        const anchorNodes = Array.from(doc.querySelectorAll(
            'button, [role="button"], span, div, a, input'
        ));
        for (const node of anchorNodes) {
            if (node.closest?.(`#${UI_ROOT_ID}, #${MODAL_OVERLAY_ID}`)) continue;
            let isAnchor = false;
            if (node.tagName === 'INPUT') {
                isAnchor = FIELD_SEARCH_PLACEHOLDER_RE.test(node.getAttribute?.('placeholder') || '');
            } else if (node.children.length <= 2) {
                const txt = cleanText(node.textContent);
                isAnchor = FIELD_BATCH_ACTION_RE.test(txt) || FIELD_ADD_TEXT_RE.test(txt);
            }
            if (!isAnchor) continue;
            if (!isElementVisible(node)) continue;

            // Walk upward to find the panel wrapper
            let cur = node.parentElement;
            let depth = 0;
            while (cur && cur !== doc.body && cur !== doc.documentElement && depth < 10) {
                if (isElementVisible(cur) && isFieldConfigPanel(cur)) {
                    candidates.add(cur);
                    break;
                }
                cur = cur.parentElement;
                depth += 1;
            }
        }

        // 2. Direct class-hint fallback
        const classHits = Array.from(doc.querySelectorAll(
            '[class*="field-config"], [class*="fieldConfig"], [class*="field-manage"], [class*="fieldManage"], [class*="field-setting"], [class*="fieldPanel"], [class*="field-panel"]'
        ));
        for (const el of classHits) {
            if (isElementVisible(el) && isFieldConfigPanel(el)) {
                candidates.add(el);
            }
        }

        const list = Array.from(candidates);
        // Keep only innermost panels to avoid duplicate injection on nested wrappers
        return list.filter(el => !list.some(other => other !== el && el.contains(other)));
    }

    // -------------------------------------------------------------------------
    // Public View Guard: only intercept/save-confirm the "清除 / 保存" bar
    // -------------------------------------------------------------------------

    function matchFieldConfigToolbarClick(target) {
        if (!target || target.nodeType !== 1) return false;
        if (target.closest?.(`#${UI_ROOT_ID}, #${MODAL_OVERLAY_ID}`)) return false;
        const control = target.closest?.('button, [role="button"], [class*="toolbar-item"], [class*="tool-item"], [class*="action-item"], span, div') || target;
        const label = cleanText(control.textContent);
        return /^(字段配置|字段管理|隐藏字段|字段)(?:\s*\d+)?$/i.test(label);
    }

    /**
     * Detect Feishu Bitable's temporary view-change bar (e.g. "你调整了排序 清除 保存")
     * when the user clicks the "保存" button.
     * Returns { summary, clickable } or null.
     */
    function classifyViewSaveClick(target) {
        if (!target || target.nodeType !== 1) return null;
        if (target.closest?.(`#${UI_ROOT_ID}, #${MODAL_OVERLAY_ID}`)) return null;

        // Find the clicked "保存" element
        let clickable = null;
        let cur = target;
        let depth = 0;
        while (cur && depth < 4) {
            const txt = cleanText(cur.textContent);
            if (/^(保存|保存视图|保存更改|保存修改|Save)$/i.test(txt)) {
                clickable = cur;
                break;
            }
            cur = cur.parentElement;
            depth += 1;
        }
        if (!clickable) return null;
        if (clickable.disabled || clickable.getAttribute?.('aria-disabled') === 'true') return null;

        // Walk up to check if this "保存" belongs to the "你调整了xxx 清除 保存" capsule bar
        let bar = clickable.parentElement;
        let up = 0;
        while (bar && up < 6) {
            const barText = cleanText(bar.textContent);
            if (barText.length > 140) break;

            const hasClear = /(?:^|\s)(清除|重置|恢复默认|取消修改|Clear|Discard)(?:\s|$)/i.test(barText)
                || Array.from(bar.querySelectorAll?.('button, [role="button"], span, a, div') || []).some(
                    el => el !== clickable && /^(清除|重置|Clear|Discard)$/i.test(cleanText(el.textContent))
                );

            const hasViewChangeText = /(你(调整|修改|更改|改变)了|已(调整|修改|更改)|排序|筛选|分组|字段配置|视图配置|行高|冻结|条件格式|视图)/i.test(barText);

            if (hasClear && hasViewChangeText) {
                const summary = cleanText(
                    barText
                        .replace(/清除/g, '')
                        .replace(/保存视图|保存更改|保存修改|保存/g, '')
                ) || '视图配置调整';
                return {
                    summary,
                    clickable,
                    bar,
                };
            }
            bar = bar.parentElement;
            up += 1;
        }
        return null;
    }

    // -------------------------------------------------------------------------
    // Column auto-fit helpers (pure functions, directly unit-tested)
    // -------------------------------------------------------------------------

    const COLUMN_WIDTH_MIN = 80;
    const COLUMN_WIDTH_MAX = 420;
    const COLUMN_WIDTH_SAMPLE_LIMIT = 500;
    const COLUMN_WIDTH_PADDING = 32;
    const COLUMN_HEADER_EXTRA = 16; // room for type / sort / filter indicator icons

    function estimateTextWidth(text) {
        let width = 0;
        for (const ch of String(text ?? '')) {
            const code = ch.codePointAt(0);
            if (code === 9) {
                width += 28;
            } else if (ch === ' ') {
                width += 4.5;
            } else if (
                (code >= 0x1100 && code <= 0x115f)
                || (code >= 0x2e80 && code <= 0xa4cf)
                || (code >= 0xac00 && code <= 0xd7a3)
                || (code >= 0xf900 && code <= 0xfaff)
                || (code >= 0xfe30 && code <= 0xfe6f)
                || (code >= 0xff00 && code <= 0xff60)
                || (code >= 0xffe0 && code <= 0xffe6)
                || (code >= 0x20000 && code <= 0x3fffd)
            ) {
                width += 14;
            } else if (/[A-Z0-9]/.test(ch)) {
                width += 8.4;
            } else if (/[ilI.,:;!'|]/.test(ch)) {
                width += 4;
            } else {
                width += 7.2;
            }
        }
        return width;
    }

    function extractCellDisplayText(value, depth = 0) {
        if (value == null) return '';
        if (depth > 4) return '';
        if (typeof value === 'string') return value;
        if (typeof value === 'number' || typeof value === 'boolean') return String(value);
        if (Array.isArray(value)) {
            return value
                .map(item => extractCellDisplayText(item, depth + 1))
                .filter(Boolean)
                .join(' ');
        }
        if (typeof value === 'object') {
            for (const key of ['text', 'name', 'en_name', 'value', 'link', 'title', 'label']) {
                if (typeof value[key] === 'string' || typeof value[key] === 'number') {
                    return String(value[key]);
                }
            }
            const parts = [];
            for (const key of ['text', 'name', 'en_name', 'value', 'link', 'title', 'label']) {
                if (value[key] && typeof value[key] === 'object') {
                    const nested = extractCellDisplayText(value[key], depth + 1);
                    if (nested) parts.push(nested);
                }
            }
            return parts.join(' ');
        }
        return '';
    }

    function computeColumnWidths(fields, cellTexts = {}, mode = 'content') {
        return (fields || []).map((field) => {
            const id = String(field?.id ?? field?.field_id ?? '').trim();
            const name = cleanText(field?.name ?? field?.field_name ?? id);
            let widest = estimateTextWidth(name);

            if (mode !== 'header') {
                const seen = new Set();
                const sources = [];
                if (id && cellTexts && Array.isArray(cellTexts[id])) sources.push(cellTexts[id]);
                if (name && cellTexts && Array.isArray(cellTexts[name])) sources.push(cellTexts[name]);
                if (id && cellTexts && Array.isArray(cellTexts[`id:${id}`])) sources.push(cellTexts[`id:${id}`]);
                let count = 0;
                for (const list of sources) {
                    for (const raw of list) {
                        if (count >= COLUMN_WIDTH_SAMPLE_LIMIT) break;
                        const text = cleanText(raw);
                        if (!text || seen.has(text)) continue;
                        seen.add(text);
                        count += 1;
                        // For long multi-line text only the widest single line matters
                        const lineMax = text.split(/\r?\n/).reduce(
                            (max, line) => Math.max(max, estimateTextWidth(line)),
                            0
                        );
                        if (lineMax > widest) widest = lineMax;
                    }
                }
            }

            const extra = mode === 'header' ? COLUMN_WIDTH_PADDING + COLUMN_HEADER_EXTRA : COLUMN_WIDTH_PADDING;
            const width = Math.round(Math.min(
                COLUMN_WIDTH_MAX,
                Math.max(COLUMN_WIDTH_MIN, widest + extra)
            ));
            return { id, name, width };
        });
    }

    function isColumnWidthKey(key) {
        const k = String(key ?? '');
        if (!/width/i.test(k)) return false;
        return !/(min|max|font|line|border|stroke|icon|image|img|avatar|button|scroll|window|screen|device|panel|drawer|modal|sidebar|tab|card|container|wrapper|toolbar|header)/i.test(k);
    }

    function findWidthBindings(payload) {
        const bindings = [];
        const visited = new WeakSet();
        const walk = (node, path, depth) => {
            if (!node || typeof node !== 'object' || depth > 14) return;
            if (visited.has(node)) return;
            visited.add(node);
            if (Array.isArray(node)) {
                node.forEach((item, index) => walk(item, `${path}[${index}]`, depth + 1));
                return;
            }
            const keys = Object.keys(node);
            for (const key of keys) {
                const val = node[key];
                if (isColumnWidthKey(key) && val && typeof val === 'object' && !Array.isArray(val)) {
                    const entries = Object.entries(val);
                    if (entries.length > 0 && entries.every(([, v]) => typeof v === 'number' && Number.isFinite(v))) {
                        for (const [entryKey, width] of entries) {
                            bindings.push({
                                kind: 'map-entry',
                                parent: node,
                                key,
                                fieldId: entryKey,
                                width,
                                path: `${path}.${key}.${entryKey}`,
                            });
                        }
                        continue;
                    }
                }
                if (isColumnWidthKey(key) && typeof val === 'number' && Number.isFinite(val)) {
                    let fieldId = '';
                    let fieldKey = '';
                    for (const [siblingKey, siblingVal] of Object.entries(node)) {
                        if (siblingKey === key) continue;
                        if (typeof siblingVal !== 'string' || !siblingVal) continue;
                        if (/^(field_?id|fieldId|field|id|column_?id|columnId)$/i.test(siblingKey) || /^fld/i.test(siblingVal)) {
                            fieldId = siblingVal;
                            fieldKey = siblingKey;
                            break;
                        }
                    }
                    bindings.push({
                        kind: 'leaf',
                        parent: node,
                        key,
                        fieldId,
                        fieldKey,
                        width: val,
                        path: `${path}.${key}`,
                    });
                } else if (val && typeof val === 'object') {
                    walk(val, `${path}.${key}`, depth + 1);
                }
            }
        };
        walk(payload, '$', 0);
        return bindings;
    }

    function replaceValueDeep(node, fromValue, toValue, visited = new WeakSet()) {
        if (!node || typeof node !== 'object' || !fromValue || fromValue === toValue) return;
        if (visited.has(node)) return;
        visited.add(node);
        if (Array.isArray(node)) {
            for (let i = 0; i < node.length; i += 1) {
                if (node[i] === fromValue) node[i] = toValue;
                else if (node[i] && typeof node[i] === 'object') replaceValueDeep(node[i], fromValue, toValue, visited);
            }
            return;
        }
        for (const key of Object.keys(node)) {
            if (node[key] === fromValue) {
                node[key] = toValue;
            } else if (node[key] && typeof node[key] === 'object') {
                if (key === fromValue) {
                    node[toValue] = node[key];
                    delete node[key];
                    replaceValueDeep(node[toValue], fromValue, toValue, visited);
                } else {
                    replaceValueDeep(node[key], fromValue, toValue, visited);
                }
            } else if (key === fromValue) {
                node[toValue] = node[key];
                delete node[key];
            }
        }
    }

    function resolveWidthTarget(targets, binding) {
        if (!binding) return null;
        const fid = String(binding.fieldId || '');
        if (fid) {
            const exact = targets.find(t => (t.fieldId && t.fieldId === fid) || (t.name && t.name === fid));
            if (exact) return exact;
        }
        if (binding.fieldKey && typeof binding.parent?.[binding.fieldKey] === 'string') {
            const name = binding.parent[binding.fieldKey];
            const byName = targets.find(t => t.name === name || t.fieldId === name);
            if (byName) return byName;
        }
        return null;
    }

    /**
     * Rewrite a captured column-width update request payload so that it applies
     * the computed column widths. Returns an array of payload clones (usually 1,
     * or one per column when the captured API only updates a single column).
     */
    function rewriteWidthPayload(payload, targets) {
        if (!payload || typeof payload !== 'object' || !Array.isArray(targets) || targets.length === 0) return [];
        const bindings = findWidthBindings(payload);
        if (bindings.length === 0) return [];

        const hasMapEntries = bindings.some(b => b.kind === 'map-entry');

        // Batch payload (multiple width fields, or a field-id -> width map)
        if (bindings.length > 1 || hasMapEntries) {
            const clone = JSON.parse(JSON.stringify(payload));
            const clonedBindings = findWidthBindings(clone);
            let changed = false;
            const mapTargets = new Map();
            for (const target of targets) {
                if (target.fieldId) mapTargets.set(target.fieldId, target);
                if (target.name) mapTargets.set(target.name, target);
            }
            let leafIndex = 0;
            const leafBindings = clonedBindings.filter(b => b.kind === 'leaf');
            for (const binding of clonedBindings) {
                if (binding.kind === 'map-entry') {
                    if (!binding.parent[binding.key] || typeof binding.parent[binding.key] !== 'object') continue;
                    const mapObj = binding.parent[binding.key];
                    // Map already has keys (field ids): update those known to us
                    for (const key of Object.keys(mapObj)) {
                        const target = mapTargets.get(key);
                        if (target) {
                            mapObj[key] = target.width;
                            changed = true;
                        }
                    }
                    // If map only carried a single placeholder entry, populate all targets
                    const existingKeys = Object.keys(mapObj);
                    if (existingKeys.length <= 1) {
                        const sole = existingKeys[0];
                        const matchedSole = sole && mapTargets.get(sole);
                        if (matchedSole) {
                            for (const target of targets) {
                                if (target.fieldId) mapObj[target.fieldId] = target.width;
                            }
                            changed = true;
                        }
                    }
                    continue;
                }
                let target = resolveWidthTarget(targets, binding);
                if (!target && leafBindings.length === targets.length) {
                    target = targets[leafIndex];
                }
                if (target) {
                    binding.parent[binding.key] = target.width;
                    changed = true;
                }
                leafIndex += 1;
            }
            return changed ? [clone] : [];
        }

        // Single-column update payload: clone once per target column
        const baseBinding = bindings[0];
        const results = [];
        for (const target of targets) {
            const clone = JSON.parse(JSON.stringify(payload));
            const currentBindings = findWidthBindings(clone);
            const binding = currentBindings[0];
            if (!binding) continue;
            if (binding.fieldId && target.fieldId && binding.fieldId !== target.fieldId) {
                replaceValueDeep(clone, binding.fieldId, target.fieldId);
            } else if (binding.fieldId && !target.fieldId && target.name && binding.fieldId !== target.name) {
                replaceValueDeep(clone, binding.fieldId, target.name);
            }
            const applied = findWidthBindings(clone)[0];
            if (applied) {
                applied.parent[applied.key] = target.width;
            } else if (baseBinding) {
                binding.parent[binding.key] = target.width;
            }
            results.push(clone);
        }
        return results;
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
            findFieldConfigPanels,
            matchFieldConfigToolbarClick,
            classifyViewSaveClick,
            getCurrentViewKey,
            estimateTextWidth,
            extractCellDisplayText,
            computeColumnWidths,
            isColumnWidthKey,
            findWidthBindings,
            rewriteWidthPayload,
            replaceValueDeep,
            DEFAULT_SETTINGS,
            FEATURE_LIST,
            FEATURE_CATEGORIES,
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

    const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

    let settings = normalizeSettings(readStorage(SETTINGS_KEY, null));
    let launcherPosition = readStorage(POSITION_KEY, null);
    let widthApplyScope = readStorage(WIDTH_SCOPE_KEY, 'current') === 'all' ? 'all' : 'current';

    function updateSettings(patch) {
        settings = normalizeSettings({ ...settings, ...patch });
        writeStorage(SETTINGS_KEY, settings);
        onSettingsChanged();
    }

    // =========================================================================
    // Network observation for column auto-fit
    // Captures field metadata / cell text / view ids from page responses, and
    // learns the real column-width update request shape when the user manually
    // drags a column border once. No credentials are persisted.
    // =========================================================================

    const netIntel = {
        fieldList: [],
        views: new Map(),
        cellTexts: new Map(),
        widthTemplate: null,
        lastResponseAt: 0,
    };
    let replayingWidthUpdate = false;

    function registerCapturedField(id, name) {
        const fid = String(id ?? '').trim();
        const fname = cleanText(name);
        if (!fid && !fname) return null;
        let field = netIntel.fieldList.find(f =>
            (fid && f.id === fid) || (fname && f.name === fname)
        );
        if (!field) {
            field = { id: fid, name: fname };
            netIntel.fieldList.push(field);
        } else {
            if (fid && !field.id) field.id = fid;
            if (fname && !field.name) field.name = fname;
        }
        return field;
    }

    function resolveCapturedField(key) {
        const raw = String(key ?? '').trim();
        if (!raw) return null;
        return netIntel.fieldList.find(f => f.id === raw || f.name === raw) || null;
    }

    function pushCellText(fieldKey, text) {
        const key = String(fieldKey ?? '').trim();
        const value = cleanText(text);
        if (!key || !value) return;
        const clipped = value.length > 120 ? value.slice(0, 120) : value;
        let list = netIntel.cellTexts.get(key);
        if (!list) {
            list = [];
            netIntel.cellTexts.set(key, list);
        }
        if (list.length < 800 && !list.includes(clipped)) {
            list.push(clipped);
        }
    }

    function ingestRecordMap(mapObj) {
        if (!mapObj || typeof mapObj !== 'object' || Array.isArray(mapObj)) return;
        for (const [key, value] of Object.entries(mapObj)) {
            if (/^(record_id|recordId|id|fields|rev|version|row_id|rowId|index|parent_id|created_time|last_modified_time)$/i.test(key)) continue;
            const text = extractCellDisplayText(value);
            if (!text || !text.trim()) continue;
            const field = resolveCapturedField(key);
            pushCellText(field?.id || field?.name || key, text);
        }
    }

    function collectFieldsFromPayload(payload) {
        const stack = [{ node: payload, depth: 0 }];
        const seen = new WeakSet();
        let guard = 0;
        while (stack.length && guard < 200000) {
            guard += 1;
            const { node, depth } = stack.pop();
            if (!node || typeof node !== 'object' || depth > 16) continue;
            if (seen.has(node)) continue;
            seen.add(node);
            if (Array.isArray(node)) {
                for (const item of node) {
                    if (item && typeof item === 'object') stack.push({ node: item, depth: depth + 1 });
                }
                continue;
            }
            const id = node.field_id ?? node.fieldId ?? (typeof node.id === 'string' && /^fld/i.test(node.id) ? node.id : '');
            const name = node.field_name ?? node.fieldName ?? (id ? (node.name ?? node.title ?? node.field_title) : '');
            if (id && typeof name === 'string' && name.trim()) {
                registerCapturedField(id, name);
            } else if (typeof node.field_name === 'string' && node.field_name.trim() && typeof node.field_id === 'string') {
                registerCapturedField(node.field_id, node.field_name);
            }
            if (typeof id === 'string' && /^fld/i.test(id) && !name) {
                const fallbackName = node.name ?? node.title ?? '';
                if (typeof fallbackName === 'string' && fallbackName.trim()) registerCapturedField(id, fallbackName);
            }
            const viewId = node.view_id ?? (typeof node.id === 'string' && /^vew/i.test(node.id) ? node.id : '');
            if (typeof viewId === 'string' && /^vew/i.test(viewId)) {
                const viewName = node.view_name ?? node.viewName ?? node.name ?? node.title ?? '';
                netIntel.views.set(viewId, typeof viewName === 'string' ? cleanText(viewName) : '');
            }
            for (const value of Object.values(node)) {
                if (value && typeof value === 'object') stack.push({ node: value, depth: depth + 1 });
            }
        }
    }

    function collectRecordsFromPayload(payload) {
        const stack = [{ node: payload, depth: 0 }];
        const seen = new WeakSet();
        let guard = 0;
        while (stack.length && guard < 200000) {
            guard += 1;
            const { node, depth } = stack.pop();
            if (!node || typeof node !== 'object' || depth > 16) continue;
            if (seen.has(node)) continue;
            seen.add(node);
            if (Array.isArray(node)) {
                for (const item of node) {
                    if (item && typeof item === 'object') stack.push({ node: item, depth: depth + 1 });
                }
                continue;
            }

            // Matrix shape: { field_id_list/fields: [...], data/rows: [[...], ...] }
            const fieldKeys = Array.isArray(node.field_id_list)
                ? node.field_id_list
                : (Array.isArray(node.field_ids) ? node.field_ids
                    : (Array.isArray(node.fields) && node.fields.every(f => typeof f === 'string') ? node.fields : null));
            const matrix = Array.isArray(node.data) ? node.data
                : (Array.isArray(node.rows) ? node.rows
                    : (Array.isArray(node.records) && node.records.every(r => Array.isArray(r)) ? node.records : null));
            if (fieldKeys && matrix && fieldKeys.length > 0 && matrix.length > 0 && Array.isArray(matrix[0])) {
                for (const row of matrix) {
                    if (!Array.isArray(row)) continue;
                    for (let i = 0; i < fieldKeys.length && i < row.length; i += 1) {
                        const text = extractCellDisplayText(row[i]);
                        if (!text) continue;
                        const field = resolveCapturedField(fieldKeys[i]);
                        pushCellText(field?.id || field?.name || fieldKeys[i], text);
                    }
                }
            }

            // Standard record object: { record_id, fields: { ... } }
            if (node.fields && typeof node.fields === 'object' && !Array.isArray(node.fields)) {
                const looksLikeRecord = typeof node.record_id === 'string'
                    || typeof node.recordId === 'string'
                    || /^rec/i.test(String(node.id ?? ''));
                if (looksLikeRecord) {
                    ingestRecordMap(node.fields);
                } else {
                    // Could still be a bare field map keyed by field name/id
                    const keys = Object.keys(node.fields);
                    const known = keys.filter(k => resolveCapturedField(k) || /^fld/i.test(k));
                    if (known.length > 0 && known.length >= Math.min(1, keys.length)) ingestRecordMap(node.fields);
                }
            }

            // Loose record object keyed directly by field ids/names
            const idStr = String(node.record_id ?? node.recordId ?? node.id ?? '');
            if (/^rec/i.test(idStr)) {
                const flat = {};
                for (const [key, value] of Object.entries(node)) {
                    if (/^(record_id|recordId|id|rev|version|row_id|rowId|fields|created_time|last_modified_time)$/i.test(key)) continue;
                    flat[key] = value;
                }
                if (Object.keys(flat).length > 0) ingestRecordMap(flat);
            }

            for (const value of Object.values(node)) {
                if (value && typeof value === 'object') stack.push({ node: value, depth: depth + 1 });
            }
        }
    }

    function detectViewIdInData(url, payload) {
        try {
            const parsed = new URL(url, location.href);
            const view = parsed.searchParams.get('view') || parsed.searchParams.get('view_id') || parsed.searchParams.get('viewId');
            if (view && /^vew/i.test(view)) return view;
        } catch { /* ignore */ }
        if (payload && typeof payload === 'object') {
            const stack = [payload];
            const seen = new WeakSet();
            let guard = 0;
            while (stack.length && guard < 50000) {
                guard += 1;
                const node = stack.pop();
                if (!node || typeof node !== 'object' || seen.has(node)) continue;
                seen.add(node);
                for (const value of Object.values(node)) {
                    if (typeof value === 'string' && /^vew[A-Za-z0-9_-]{3,}$/.test(value)) return value;
                    if (value && typeof value === 'object') stack.push(value);
                }
            }
        }
        return '';
    }

    function sanitizeRequestHeaders(headers) {
        const safe = {};
        if (!headers) return safe;
        for (const [key, value] of Object.entries(headers)) {
            if (!key) continue;
            if (/^(content-length|host|cookie|connection|accept-encoding|origin|referer|user-agent)$/i.test(key)) continue;
            if (/^(sec-|proxy-|:)/i.test(key)) continue;
            if (value == null) continue;
            safe[key] = String(value);
        }
        return safe;
    }

    function isJsonLikeBody(body) {
        if (typeof body !== 'string') return false;
        const trimmed = body.trim();
        return trimmed.startsWith('{') || trimmed.startsWith('[');
    }

    function parseJsonBody(body) {
        if (!isJsonLikeBody(body)) return null;
        if (body.length > 2_000_000) return null;
        try {
            return JSON.parse(body);
        } catch {
            return null;
        }
    }

    function captureWidthUpdateCandidate(method, url, headers, body) {
        if (replayingWidthUpdate) return;
        const upperMethod = String(method || 'GET').toUpperCase();
        if (upperMethod === 'GET' || upperMethod === 'HEAD' || upperMethod === 'OPTIONS') return;
        const parsed = parseJsonBody(typeof body === 'string' ? body : '');
        if (!parsed) return;
        const bindings = findWidthBindings(parsed);
        if (bindings.length === 0) return;
        netIntel.widthTemplate = {
            method: upperMethod,
            url: (() => {
                try { return new URL(url, location.href).href; } catch { return String(url); }
            })(),
            headers: sanitizeRequestHeaders(headers),
            jsonBody: parsed,
            viewId: detectViewIdInData(url, parsed),
            capturedAt: Date.now(),
        };
        if (pendingWidthFit && Date.now() < pendingWidthFit.expiresAt) {
            const pending = pendingWidthFit;
            pendingWidthFit = null;
            setTimeout(() => {
                applyAutoFitColumns(pending.mode, pending.ui);
            }, 350);
        }
    }

    function ingestNetworkResponse(url, text) {
        if (!text || typeof text !== 'string' || text.length > 8_000_000) return;
        const trimmed = text.trim();
        if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return;
        let json;
        try { json = JSON.parse(trimmed); } catch { return; }
        try {
            collectFieldsFromPayload(json);
            collectRecordsFromPayload(json);
            netIntel.lastResponseAt = Date.now();
        } catch { /* keep page unaffected */ }
    }

    function installNetworkHooks() {
        if (!pageWindow || pageWindow.__fbeNetworkHooksInstalled) return;
        try {
            Object.defineProperty(pageWindow, '__fbeNetworkHooksInstalled', {
                value: true,
                configurable: true,
                enumerable: false,
            });
        } catch {
            pageWindow.__fbeNetworkHooksInstalled = true;
        }

        // Hook fetch
        try {
            const originalFetch = pageWindow.fetch;
            if (typeof originalFetch === 'function') {
                pageWindow.fetch = function patchedFetch(input, init) {
                    let url = '';
                    let method = 'GET';
                    let body = null;
                    let headers = {};
                    try {
                        if (typeof input === 'string' || input instanceof pageWindow.URL) {
                            url = String(input);
                        } else if (input && typeof input === 'object') {
                            url = String(input.url || '');
                            method = input.method || method;
                            if (input.headers) {
                                if (typeof input.headers.forEach === 'function') {
                                    input.headers.forEach((v, k) => { headers[k] = v; });
                                } else {
                                    Object.assign(headers, input.headers);
                                }
                            }
                        }
                        if (init && typeof init === 'object') {
                            if (init.method) method = init.method;
                            if (init.body != null) body = typeof init.body === 'string' ? init.body : null;
                            if (init.headers) {
                                if (typeof init.headers.forEach === 'function') {
                                    init.headers.forEach((v, k) => { headers[k] = v; });
                                } else {
                                    Object.assign(headers, init.headers);
                                }
                            }
                        }
                    } catch { /* ignore */ }

                    const promise = originalFetch.apply(this, arguments);
                    try {
                        if (promise && typeof promise.then === 'function') {
                            promise.then((response) => {
                                try {
                                    if (!response || !response.ok) return;
                                    if (!replayingWidthUpdate) {
                                        captureWidthUpdateCandidate(method, url, headers, body);
                                    }
                                    const contentType = response.headers?.get?.('content-type') || '';
                                    const contentLength = Number(response.headers?.get?.('content-length') || 0);
                                    if (contentLength && contentLength > 8_000_000) return;
                                    if (contentType && !/json|text\/plain/i.test(contentType)) return;
                                    response.clone().text().then((text) => {
                                        ingestNetworkResponse(url, text);
                                    }).catch(() => {});
                                } catch { /* ignore */ }
                            }).catch(() => {});
                        }
                    } catch { /* ignore */ }
                    return promise;
                };
            }
        } catch { /* ignore */ }

        // Hook XMLHttpRequest
        try {
            const XHR = pageWindow.XMLHttpRequest;
            if (XHR && XHR.prototype && !XHR.prototype.__fbePatched) {
                const metaMap = new WeakMap();
                const originalOpen = XHR.prototype.open;
                const originalSend = XHR.prototype.send;
                const originalSetHeader = XHR.prototype.setRequestHeader;
                XHR.prototype.open = function patchedOpen(method, url) {
                    metaMap.set(this, {
                        method: String(method || 'GET'),
                        url: String(url || ''),
                        headers: {},
                        body: null,
                    });
                    return originalOpen.apply(this, arguments);
                };
                XHR.prototype.setRequestHeader = function patchedSetHeader(name, value) {
                    const meta = metaMap.get(this);
                    if (meta && name) meta.headers[name] = value;
                    return originalSetHeader.apply(this, arguments);
                };
                XHR.prototype.send = function patchedSend(body) {
                    const meta = metaMap.get(this);
                    if (meta) meta.body = typeof body === 'string' ? body : null;
                    try {
                        this.addEventListener('load', () => {
                            try {
                                if (replayingWidthUpdate) return;
                                const status = Number(this.status || 0);
                                if (status >= 200 && status < 400) {
                                    if (meta) captureWidthUpdateCandidate(meta.method, meta.url, meta.headers, meta.body);
                                    let text = '';
                                    if (this.responseType === '' || this.responseType === 'text') {
                                        text = this.responseText || '';
                                    } else if (this.responseType === 'json') {
                                        try { text = JSON.stringify(this.response); } catch { text = ''; }
                                    }
                                    if (text && meta) ingestNetworkResponse(meta.url, text);
                                }
                            } catch { /* ignore */ }
                        });
                    } catch { /* ignore */ }
                    return originalSend.apply(this, arguments);
                };
                try { XHR.prototype.__fbePatched = true; } catch { /* ignore */ }
            }
        } catch { /* ignore */ }
    }

    function getCurrentViewIdFromUrl() {
        try {
            const url = new URL(location.href);
            const view = url.searchParams.get('view') || url.searchParams.get('view_id') || '';
            return /^vew/i.test(view) ? view : '';
        } catch {
            return '';
        }
    }

    function collectFieldsFromConfigPanels() {
        const fields = [];
        try {
            for (const panel of findFieldConfigPanels(document)) {
                for (const row of findFieldConfigRows(panel)) {
                    const labelHost = row.querySelector?.('[class*="name"], [class*="title"], [class*="label"], [class*="text"]') || row;
                    let text = cleanText(labelHost.textContent || '');
                    if (!text) continue;
                    text = text
                        .replace(/(显示|隐藏|冻结|取消冻结|删除|复制|编辑|更多|字段|列)+$/g, '')
                        .replace(/\s+/g, ' ')
                        .trim();
                    if (!text) continue;
                    fields.push({ id: '', name: text.slice(0, 80) });
                }
            }
        } catch { /* ignore */ }
        return fields;
    }

    function getFieldsForAutoFit() {
        const captured = netIntel.fieldList.filter(f => f.name || f.id);
        if (captured.length > 0) return captured;
        const fromPanels = collectFieldsFromConfigPanels();
        for (const field of fromPanels) {
            registerCapturedField(field.id, field.name);
        }
        return netIntel.fieldList.filter(f => f.name || f.id);
    }

    function buildWidthUpdateRequests(template, computedWidths, viewIds) {
        if (!template || !template.jsonBody) return [];
        const targets = computedWidths.map(item => ({
            fieldId: item.id || '',
            name: item.name || '',
            width: item.width,
        }));
        const requests = [];
        for (const viewId of viewIds) {
            const payload = JSON.parse(JSON.stringify(template.jsonBody));
            if (template.viewId && viewId && template.viewId !== viewId) {
                replaceValueDeep(payload, template.viewId, viewId);
            }
            const payloads = rewriteWidthPayload(payload, targets);
            for (const bodyPayload of payloads) {
                let url = template.url;
                if (template.viewId && viewId && template.viewId !== viewId) {
                    url = url.split(template.viewId).join(viewId);
                }
                requests.push({
                    method: template.method,
                    url,
                    headers: template.headers,
                    body: JSON.stringify(bodyPayload),
                });
            }
        }
        return requests;
    }

    async function replayWidthRequest(request) {
        const fetchFn = pageWindow.fetch || window.fetch;
        if (typeof fetchFn !== 'function') throw new Error('页面不支持 fetch');
        let url = request.url;
        try { url = new URL(request.url, location.href).href; } catch { /* keep relative */ }
        const init = {
            method: request.method || 'POST',
            headers: { ...(request.headers || {}) },
            credentials: 'include',
            body: request.body,
        };
        const response = await fetchFn.call(pageWindow, url, init);
        if (response && response.ok === false) {
            throw new Error(`HTTP ${response.status}`);
        }
        return response;
    }

    let widthFitRunning = false;
    let pendingWidthFit = null;
    async function applyAutoFitColumns(mode, ui = {}) {
        if (widthFitRunning) return;
        const setCardStatus = typeof ui.setStatus === 'function' ? ui.setStatus : () => {};
        const setBusy = typeof ui.setBusy === 'function' ? ui.setBusy : () => {};

        const fields = getFieldsForAutoFit();
        if (fields.length === 0) {
            setCardStatus('未获取到字段信息');
            showModalDialog({
                title: '未获取到字段信息',
                body: '请确认当前位于表格视图并已加载数据后重试；也可以先打开一次「字段配置」面板，脚本会从面板中读取字段列表。',
                buttons: [{ label: '知道了', variant: 'primary', autoFocus: true }],
            });
            return;
        }

        if (!netIntel.widthTemplate) {
            pendingWidthFit = {
                mode,
                ui,
                expiresAt: Date.now() + 120000,
            };
            setCardStatus('等待学习列宽接口：请手动拖动任意一列宽度一次，随后会自动继续');
            showModalDialog({
                title: '首次使用需要学习一次列宽接口',
                body: '飞书多维表格的列宽没有公开接口，脚本需要先记录一次当前版本的列宽更新请求。请关闭此提示后，在表格中手动拖动任意一列的分隔线调整宽度一次（只需一次），脚本会在 2 分钟内自动继续完成本次「' + (mode === 'header' ? '按照表头调整列宽' : '按照内容调整列宽') + '」。学习结果仅在当前页面会话内有效。',
                buttons: [{ label: '知道了', variant: 'primary', autoFocus: true }],
            });
            return;
        }

        const cellTexts = {};
        for (const [key, list] of netIntel.cellTexts.entries()) {
            cellTexts[key] = list;
        }
        const computed = computeColumnWidths(fields, cellTexts, mode);
        const currentViewId = getCurrentViewIdFromUrl() || netIntel.widthTemplate.viewId || '';
        let viewIds = [currentViewId];
        if (widthApplyScope === 'all') {
            const ids = new Set(Array.from(netIntel.views.keys()));
            if (currentViewId) ids.add(currentViewId);
            if (ids.size > 0) viewIds = Array.from(ids);
        }

        const requests = buildWidthUpdateRequests(netIntel.widthTemplate, computed, viewIds);
        if (requests.length === 0) {
            setCardStatus('未能解析列宽更新请求，请手动拖动一次列宽后重试');
            return;
        }

        widthFitRunning = true;
        setBusy(true);
        setCardStatus(`正在适配 ${computed.length} 列列宽…`);
        let successCount = 0;
        let lastError = '';
        try {
            for (const request of requests) {
                try {
                    replayingWidthUpdate = true;
                    await replayWidthRequest(request);
                    successCount += 1;
                } catch (error) {
                    lastError = error?.message || String(error);
                } finally {
                    replayingWidthUpdate = false;
                }
                await new Promise(resolve => setTimeout(resolve, 40));
            }
        } finally {
            widthFitRunning = false;
            setBusy(false);
        }

        const modeLabel = mode === 'header' ? '按表头' : '按内容';
        const scopeLabel = widthApplyScope === 'all' ? `${viewIds.length} 个视图` : '当前视图';
        if (successCount > 0 && successCount === requests.length) {
            setCardStatus(`已完成${modeLabel}适配 ${computed.length} 列（${scopeLabel}）`);
        } else if (successCount > 0) {
            setCardStatus(`部分完成：成功 ${successCount}/${requests.length} 次请求${lastError ? `（${lastError}）` : ''}`);
        } else {
            setCardStatus(`适配失败${lastError ? `：${lastError}` : ''}`);
        }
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
                width: min(320px, calc(100vw - 16px));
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
            #${UI_ROOT_ID} .fbe-tabs {
                display: flex;
                gap: 4px;
                margin-bottom: 9px;
                padding: 3px;
                border-radius: 8px;
                background: #f2f3f5;
            }
            #${UI_ROOT_ID} .fbe-tab {
                flex: 1;
                padding: 6px 8px;
                border: 0;
                border-radius: 6px;
                background: transparent;
                color: #646a73;
                font: 500 12px/1.4 inherit;
                cursor: pointer;
                transition: background-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
            }
            #${UI_ROOT_ID} .fbe-tab:hover {
                color: #1f2329;
            }
            #${UI_ROOT_ID} .fbe-tab.is-active {
                background: #ffffff;
                color: #245bdb;
                font-weight: 600;
                box-shadow: 0 1px 3px rgba(31, 35, 41, 0.12);
            }
            #${UI_ROOT_ID} .fbe-tab-panel {
                display: grid;
                gap: 6px;
            }
            #${UI_ROOT_ID} .fbe-tab-panel[hidden] {
                display: none !important;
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
            #${UI_ROOT_ID} .fbe-beauty-card {
                display: grid;
                gap: 9px;
                padding: 11px 12px;
                border: 1px solid #dee0e3;
                border-radius: 9px;
                background: #fafbfc;
            }
            #${UI_ROOT_ID} .fbe-beauty-card[hidden] {
                display: none !important;
            }
            #${UI_ROOT_ID} .fbe-beauty-title {
                font-size: 14px;
                font-weight: 600;
                color: #1f2329;
                letter-spacing: 0.2px;
            }
            #${UI_ROOT_ID} .fbe-radio-row {
                display: flex;
                align-items: center;
                flex-wrap: wrap;
                gap: 10px 14px;
                font-size: 12px;
                color: #1f2329;
            }
            #${UI_ROOT_ID} .fbe-radio {
                display: inline-flex;
                align-items: center;
                gap: 5px;
                cursor: pointer;
            }
            #${UI_ROOT_ID} .fbe-radio input[type="radio"] {
                width: 14px;
                height: 14px;
                margin: 0;
                accent-color: #3370ff;
                cursor: pointer;
            }
            #${UI_ROOT_ID} .fbe-beauty-actions {
                display: grid;
                gap: 7px;
            }
            #${UI_ROOT_ID} .fbe-beauty-btn {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 6px;
                width: 100%;
                padding: 8px 12px;
                border: 1px solid #3370ff;
                border-radius: 6px;
                background: #3370ff;
                color: #ffffff;
                font: 500 13px/1.4 inherit;
                cursor: pointer;
                transition: background-color 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
            }
            #${UI_ROOT_ID} .fbe-beauty-btn:hover:not(:disabled) {
                background: #245bdb;
                border-color: #245bdb;
            }
            #${UI_ROOT_ID} .fbe-beauty-btn:disabled {
                opacity: 0.6;
                cursor: wait;
            }
            #${UI_ROOT_ID} .fbe-beauty-icon {
                font-size: 14px;
                line-height: 1;
            }
            #${UI_ROOT_ID} .fbe-beauty-status {
                min-height: 0;
                color: #646a73;
                font-size: 11px;
                line-height: 1.4;
                overflow-wrap: anywhere;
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
                padding: 3px 10px;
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

            /* Shared modal overlay for view guard & save confirmation */
            #${MODAL_OVERLAY_ID} {
                position: fixed;
                inset: 0;
                z-index: 2147483005;
                display: grid;
                place-items: center;
                padding: 16px;
                background: rgba(31, 35, 41, 0.45);
                font: 13px/1.5 -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
            }
            #${MODAL_OVERLAY_ID} .fbe-modal-card {
                width: min(410px, 100%);
                padding: 18px 20px;
                border-radius: 10px;
                background: #ffffff;
                color: #1f2329;
                box-shadow: 0 12px 32px rgba(31, 35, 41, 0.24);
            }
            #${MODAL_OVERLAY_ID} .fbe-modal-title {
                margin: 0 0 8px;
                font-size: 15px;
                font-weight: 600;
                color: #d46b08;
            }
            #${MODAL_OVERLAY_ID} .fbe-modal-title.is-danger {
                color: #d83931;
            }
            #${MODAL_OVERLAY_ID} .fbe-modal-body {
                margin: 0 0 16px;
                font-size: 13px;
                color: #4e5969;
                word-break: break-word;
            }
            #${MODAL_OVERLAY_ID} .fbe-modal-actions {
                display: flex;
                justify-content: flex-end;
                gap: 8px;
                flex-wrap: wrap;
            }
            #${MODAL_OVERLAY_ID} .fbe-btn-secondary {
                padding: 6px 14px;
                border: 1px solid #dee0e3;
                border-radius: 6px;
                background: #ffffff;
                color: #1f2329;
                font: 500 13px/1.4 inherit;
                cursor: pointer;
            }
            #${MODAL_OVERLAY_ID} .fbe-btn-secondary:hover {
                background: #f5f6f7;
            }
            #${MODAL_OVERLAY_ID} .fbe-btn-primary {
                padding: 6px 14px;
                border: 1px solid #3370ff;
                border-radius: 6px;
                background: #3370ff;
                color: #ffffff;
                font: 500 13px/1.4 inherit;
                cursor: pointer;
            }
            #${MODAL_OVERLAY_ID} .fbe-btn-primary:hover {
                background: #245bdb;
                border-color: #245bdb;
            }
            #${MODAL_OVERLAY_ID} .fbe-btn-danger {
                padding: 6px 14px;
                border: 1px solid #f54a45;
                border-radius: 6px;
                background: #f54a45;
                color: #ffffff;
                font: 500 13px/1.4 inherit;
                cursor: pointer;
            }
            #${MODAL_OVERLAY_ID} .fbe-btn-danger:hover {
                background: #d83931;
                border-color: #d83931;
            }
        `;
        (document.head || document.documentElement).append(style);
    }

    // =========================================================================
    // Feature 1: 人员字段默认不通知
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
    // Feature 2: 公共视图防乱改（仅在点击「保存」时弹窗提醒确认）
    // =========================================================================

    let activeModalCleanup = null;
    let bypassSaveTarget = null;
    let saveGraceUntil = 0;

    function closeActiveModal() {
        if (typeof activeModalCleanup === 'function') {
            activeModalCleanup();
            activeModalCleanup = null;
        }
    }

    function showModalDialog({ title, body, danger = false, buttons = [] }) {
        closeActiveModal();
        ensureStyles();

        const overlay = document.createElement('div');
        overlay.id = MODAL_OVERLAY_ID;
        overlay.setAttribute('role', 'alertdialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('data-fbe-ui', '1');

        const card = document.createElement('div');
        card.className = 'fbe-modal-card';

        const titleEl = document.createElement('h3');
        titleEl.className = danger ? 'fbe-modal-title is-danger' : 'fbe-modal-title';
        titleEl.textContent = title;

        const bodyEl = document.createElement('p');
        bodyEl.className = 'fbe-modal-body';
        bodyEl.textContent = body;

        const actions = document.createElement('div');
        actions.className = 'fbe-modal-actions';

        const close = () => {
            document.removeEventListener('keydown', onKeyDown, true);
            overlay.remove();
            if (activeModalCleanup === close) activeModalCleanup = null;
        };

        const onKeyDown = (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                close();
            }
        };

        let focusTarget = null;
        for (const cfg of buttons) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = cfg.variant === 'danger'
                ? 'fbe-btn-danger'
                : (cfg.variant === 'primary' ? 'fbe-btn-primary' : 'fbe-btn-secondary');
            btn.textContent = cfg.label;
            btn.addEventListener('click', () => {
                close();
                if (typeof cfg.onClick === 'function') cfg.onClick();
            });
            actions.append(btn);
            if (cfg.autoFocus) focusTarget = btn;
        }

        overlay.addEventListener('click', (event) => {
            if (event.target === overlay) close();
        });

        card.append(titleEl, bodyEl, actions);
        overlay.append(card);
        document.body.append(overlay);
        document.addEventListener('keydown', onKeyDown, true);
        activeModalCleanup = close;
        (focusTarget || actions.firstElementChild)?.focus?.({ preventScroll: true });
    }

    function showViewSaveConfirmModal(info) {
        showModalDialog({
            title: '⚠️ 公共视图防乱改提醒',
            body: `检测到您正在保存视图变更「${info.summary}」。点击「确认保存」后，本次修改将覆盖当前公共视图并同步给所有协作者；如只是个人临时查看，请点击「取消，不保存」。`,
            danger: true,
            buttons: [
                {
                    label: '取消，不保存',
                    variant: 'secondary',
                    autoFocus: true,
                },
                {
                    label: '确认保存',
                    variant: 'danger',
                    onClick: () => {
                        saveGraceUntil = Date.now() + 3000;
                        if (info.clickable && info.clickable.isConnected) {
                            bypassSaveTarget = info.clickable;
                            try {
                                info.clickable.click();
                            } finally {
                                setTimeout(() => {
                                    if (bypassSaveTarget === info.clickable) bypassSaveTarget = null;
                                }, 50);
                            }
                        }
                    },
                },
            ],
        });
    }

    let lastSeenViewKey = getCurrentViewKey(location.href);
    function checkViewChanged() {
        const nextKey = getCurrentViewKey(location.href);
        if (nextKey !== lastSeenViewKey) {
            lastSeenViewKey = nextKey;
            closeActiveModal();
        }
    }

    // =========================================================================
    // Feature 3: 字段配置「只看显示」按钮
    // =========================================================================

    const panelFilterState = new WeakMap();
    const enhancedPanels = new Set();

    function applyFieldConfigFilter(panel) {
        const state = panelFilterState.get(panel);
        if (!state || !panel.isConnected) return;

        const rows = findFieldConfigRows(panel);
        const ctx = buildRowVisibilityContext(rows);
        let visibleCount = 0;
        let hiddenCount = 0;

        for (const row of rows) {
            const visible = isFieldRowVisible(row, ctx);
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
            if (rows.length === 0) {
                stat.textContent = '未检测到字段项';
            } else {
                stat.textContent = state.onlyVisible
                    ? `显示 ${visibleCount} 项（已藏 ${hiddenCount} 项）`
                    : `显示 ${visibleCount} / 隐藏 ${hiddenCount}`;
            }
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

        // Insert right after the search box container if found, otherwise at the top of the panel
        const searchInput = Array.from(panel.querySelectorAll('input')).find(
            input => FIELD_SEARCH_PLACEHOLDER_RE.test(input.getAttribute('placeholder') || '')
        );
        let inserted = false;
        if (searchInput) {
            let anchor = searchInput;
            while (anchor.parentElement && anchor.parentElement !== panel) {
                const parent = anchor.parentElement;
                if (parent.children.length > 1 && parent.contains(searchInput)) {
                    // Check if anchor is the direct child of a vertical stack inside panel
                    const pStyle = typeof getComputedStyle === 'function' ? getComputedStyle(parent) : null;
                    if (!pStyle || pStyle.display !== 'flex' || pStyle.flexDirection.startsWith('column')) {
                        anchor.insertAdjacentElement('afterend', bar);
                        inserted = true;
                        break;
                    }
                }
                anchor = parent;
            }
            if (!inserted && anchor.parentElement === panel) {
                anchor.insertAdjacentElement('afterend', bar);
                inserted = true;
            }
        }
        if (!inserted) {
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
            attributeFilter: ['class', 'style', 'aria-checked', 'aria-pressed', 'aria-label', 'title', 'checked', 'data-visible', 'data-hidden', 'data-icon'],
        });
        state.observer = panelObserver;

        panelFilterState.set(panel, state);
        enhancedPanels.add(panel);
        applyFieldConfigFilter(panel);
    }

    function scanFieldConfigPanels() {
        if (!settings.fieldConfigOnlyVisible) return;

        for (const panel of Array.from(enhancedPanels)) {
            if (!panel.isConnected) teardownFieldConfigPanel(panel);
        }

        const panels = findFieldConfigPanels(document);
        for (const panel of panels) {
            if (panelFilterState.has(panel)) {
                applyFieldConfigFilter(panel);
            } else {
                mountFieldConfigFilterBar(panel);
            }
        }
    }

    // =========================================================================
    // Feature 4: 迷你浮动入口 + 独立开关 + 一键检查更新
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

        const tabBar = document.createElement('div');
        tabBar.className = 'fbe-tabs';
        tabBar.setAttribute('role', 'tablist');
        tabBar.setAttribute('aria-label', '功能分类');

        const featureButtons = new Map();
        const tabButtons = new Map();
        const tabPanels = new Map();
        let beautyCard = null;
        let beautyButtons = [];
        let beautyStatusEl = null;
        let activeTabKey = FEATURE_CATEGORIES[0]?.key || 'view';

        function createFeatureButton(item) {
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

            featureButtons.set(item.key, { btn, pill });
            return btn;
        }

        function setBeautyStatus(message) {
            if (!beautyStatusEl) return;
            beautyStatusEl.textContent = message || '';
        }

        function setBeautyBusy(busy) {
            for (const button of beautyButtons) {
                button.disabled = Boolean(busy);
            }
        }

        function createBeautyCard() {
            const card = document.createElement('div');
            card.className = 'fbe-beauty-card';

            const cardTitle = document.createElement('div');
            cardTitle.className = 'fbe-beauty-title';
            cardTitle.textContent = '✨ 一键美化视图';

            const radioRow = document.createElement('div');
            radioRow.className = 'fbe-radio-row';

            const scopeOptions = [
                { value: 'current', label: '仅当前视图生效' },
                { value: 'all', label: '对所有视图生效' },
            ];
            for (const option of scopeOptions) {
                const label = document.createElement('label');
                label.className = 'fbe-radio';
                const input = document.createElement('input');
                input.type = 'radio';
                input.name = 'fbe-width-scope';
                input.value = option.value;
                input.checked = widthApplyScope === option.value;
                input.addEventListener('change', () => {
                    if (!input.checked) return;
                    widthApplyScope = option.value === 'all' ? 'all' : 'current';
                    writeStorage(WIDTH_SCOPE_KEY, widthApplyScope);
                });
                const textSpan = document.createElement('span');
                textSpan.textContent = option.label;
                label.append(input, textSpan);
                radioRow.append(label);
            }

            const actions = document.createElement('div');
            actions.className = 'fbe-beauty-actions';
            const modes = [
                { mode: 'content', icon: '⇿', label: '按照内容调整列宽' },
                { mode: 'header', icon: '☰', label: '按照表头调整列宽' },
            ];
            for (const modeCfg of modes) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'fbe-beauty-btn';
                button.dataset.fitMode = modeCfg.mode;
                const iconSpan = document.createElement('span');
                iconSpan.className = 'fbe-beauty-icon';
                iconSpan.textContent = modeCfg.icon;
                const labelSpan = document.createElement('span');
                labelSpan.textContent = modeCfg.label;
                button.append(iconSpan, labelSpan);
                button.addEventListener('click', (event) => {
                    event.stopPropagation();
                    applyAutoFitColumns(modeCfg.mode, {
                        setStatus: setBeautyStatus,
                        setBusy: setBeautyBusy,
                    });
                });
                actions.append(button);
                beautyButtons.push(button);
            }

            beautyStatusEl = document.createElement('div');
            beautyStatusEl.className = 'fbe-beauty-status';
            beautyStatusEl.setAttribute('role', 'status');

            card.append(cardTitle, radioRow, actions, beautyStatusEl);
            return card;
        }

        for (const category of FEATURE_CATEGORIES) {
            const tabBtn = document.createElement('button');
            tabBtn.type = 'button';
            tabBtn.className = 'fbe-tab';
            tabBtn.dataset.tabKey = category.key;
            tabBtn.setAttribute('role', 'tab');
            tabBtn.textContent = category.label;
            tabBtn.addEventListener('click', () => setActiveTab(category.key));
            tabBar.append(tabBtn);
            tabButtons.set(category.key, tabBtn);

            const panel = document.createElement('div');
            panel.className = 'fbe-tab-panel';
            panel.dataset.tabKey = category.key;
            panel.setAttribute('role', 'tabpanel');
            const list = document.createElement('div');
            list.className = 'fbe-feature-list';

            for (const item of FEATURE_LIST.filter(f => f.category === category.key)) {
                list.append(createFeatureButton(item));
                if (item.key === 'columnAutoFit') {
                    beautyCard = createBeautyCard();
                    list.append(beautyCard);
                }
            }
            panel.append(list);
            tabPanels.set(category.key, panel);
        }

        function setActiveTab(key) {
            if (!tabPanels.has(key)) key = FEATURE_CATEGORIES[0]?.key || 'view';
            activeTabKey = key;
            for (const [tabKey, tabBtn] of tabButtons) {
                const active = tabKey === key;
                tabBtn.classList.toggle('is-active', active);
                tabBtn.setAttribute('aria-selected', String(active));
                tabBtn.tabIndex = active ? 0 : -1;
            }
            for (const [tabKey, panel] of tabPanels) {
                panel.hidden = tabKey !== key;
            }
        }
        setActiveTab(activeTabKey);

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

        menu.append(header, tabBar, ...tabPanels.values(), footer, statusEl);
        root.append(launcher, menu);
        document.body.append(root);

        function setStatus(message) {
            statusEl.textContent = message || '';
            statusEl.hidden = !message;
        }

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
            if (beautyCard) {
                beautyCard.hidden = settings.columnAutoFit !== true;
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
            closeActiveModal();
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

    function scheduleBurstFieldScan() {
        if (!settings.fieldConfigOnlyVisible) return;
        for (const delay of [60, 180, 400, 800]) {
            setTimeout(scheduleFieldConfigScan, delay);
        }
    }

    function installObserversAndListeners() {
        ensureStyles();
        mountLauncherUI();

        const bodyObserver = new MutationObserver((mutations) => {
            let needFieldScan = false;
            for (const mutation of mutations) {
                if (mutation.type !== 'childList') continue;
                for (const node of mutation.addedNodes) {
                    if (node.nodeType !== 1) continue;
                    if (node.id === UI_ROOT_ID || node.id === MODAL_OVERLAY_ID) continue;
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

        scanMentionWrappers(document.body);
        scanFieldConfigPanels();

        // Capture-phase click handler for view guard & "保存" secondary confirmation
        document.addEventListener('click', (event) => {
            checkViewChanged();
            const target = event.target;
            if (!target || target.nodeType !== 1) return;

            if (settings.viewGuard) {
                // Only intercept "保存" on the "你调整了xxx 清除 保存" bar; never pop up at any other time
                if (bypassSaveTarget && (target === bypassSaveTarget || bypassSaveTarget.contains(target))) {
                    return;
                }
                const saveClick = classifyViewSaveClick(target);
                if (saveClick && Date.now() > saveGraceUntil) {
                    event.preventDefault();
                    event.stopPropagation();
                    event.stopImmediatePropagation();
                    showViewSaveConfirmModal(saveClick);
                    return;
                }
            }

            // 3. Burst scan right after clicking "字段配置" or other toolbar buttons
            if (settings.fieldConfigOnlyVisible) {
                if (matchFieldConfigToolbarClick(target)) {
                    scheduleBurstFieldScan();
                } else {
                    setTimeout(scheduleFieldConfigScan, 150);
                }
            }
        }, true);

        window.addEventListener('popstate', checkViewChanged);
        window.addEventListener('hashchange', checkViewChanged);
        setInterval(checkViewChanged, 1500);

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

    installNetworkHooks();

    if (document.body) {
        installObserversAndListeners();
    } else {
        document.addEventListener('DOMContentLoaded', installObserversAndListeners, { once: true });
    }
})();
