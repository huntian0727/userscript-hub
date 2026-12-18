// ==UserScript==
// @name         飞书多维表格增强助手
// @namespace    feishu-bitable-enhance.local
// @version      0.6.1
// @description  飞书多维表格增强脚本：人员字段默认不通知、公共视图防乱改（仅在点击「保存」时弹窗提醒确认）、字段配置「只看显示」过滤隐藏字段、个人插件快捷栏（本地常驻图标栏 1 键直达常用插件、从「最近使用」一键导入、不改动文档共享设置），以及分页签的可拖动迷你开关面板与一键检查更新。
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
        : '0.6.1';

    const SETTINGS_KEY = 'fbe_settings_v1';
    const POSITION_KEY = 'fbe_launcher_position_v1';
    const DOCK_POSITION_KEY = 'fbe_plugin_dock_position_v1';
    const DOCK_COLLAPSED_KEY = 'fbe_plugin_dock_collapsed_v1';
    const PLUGIN_FAVORITES_KEY = 'fbe_plugin_favorites_v1';
    const UI_ROOT_ID = 'fbe-launcher-root';
    const DOCK_ROOT_ID = 'fbe-plugin-dock';
    const MODAL_OVERLAY_ID = 'fbe-modal-overlay';
    const STYLE_ID = 'fbe-enhance-style';

    const DEFAULT_SETTINGS = Object.freeze({
        disableMentionNotify: true,
        viewGuard: true,
        fieldConfigOnlyVisible: true,
        pluginFavorites: true,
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
            key: 'pluginFavorites',
            label: '个人插件快捷栏',
            hint: '右侧常驻个人常用插件图标栏，1 键直达不改共享设置',
            category: 'plugins',
        },
    ];

    const FEATURE_CATEGORIES = [
        { key: 'view', label: '视图防护' },
        { key: 'field', label: '字段效率' },
        { key: 'plugins', label: '插件快捷' },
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
    const FIELD_ADD_TEXT_RE = /^(新增字段|新建字段|添加字段|New field|Add field)$/i;
    const FIELD_SEARCH_PLACEHOLDER_RE = /(搜索字段|查找字段|搜索列名|搜索|Search)/i;
    const FIELD_PANEL_CLASS_RE = /bitable-field-panel-v2-container|field[-_]?config|fieldConfig|field[-_]?manage|fieldManage|field[-_]?setting|fieldSetting|field[-_]?panel|fieldPanel|column[-_]?config|columnConfig/i;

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
            '.bitable-field-panel-list-field-item',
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
        const hasAddField = /(新增字段|新建字段|添加字段|New field|Add field)/i.test(text);
        const hasTitle = /(字段配置|字段管理|管理字段|Customize Field|Field configuration|Manage fields)/i.test(text);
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

        // 0. Exact Feishu Bitable v2 field panel container
        for (const el of doc.querySelectorAll('.bitable-field-panel-v2-container')) {
            if (isElementVisible(el)) candidates.add(el);
        }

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
        if (target.closest?.('.toolbar-field-wrapper')) return true;
        const control = target.closest?.('button, [role="button"], [class*="toolbar-item"], [class*="tool-item"], [class*="action-item"], span, div') || target;
        const label = cleanText(control.textContent);
        return /^(字段配置|字段管理|隐藏字段|字段|Customize Field|Fields?)(?:\s*\d+)?$/i.test(label);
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

            const hasViewChangeText = /(你(调整|修改|更改|改变)了|已(调整|修改|更改)|排序|筛选|分组|字段配置|视图配置|行高|冻结|条件格式|视图|adjusted|changed|sort|filter|group|field|view)/i.test(barText);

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
    // Plugin favorites helpers (pure functions, directly unit-tested)
    // -------------------------------------------------------------------------

    function normalizePluginFavorites(raw) {
        const result = [];
        const seen = new Set();
        const list = Array.isArray(raw) ? raw : [];
        for (const item of list) {
            let name = '';
            let id = '';
            let iconUrl = '';
            if (typeof item === 'string') {
                name = cleanText(item);
            } else if (item && typeof item === 'object') {
                name = cleanText(item.name ?? item.pluginName ?? item.title ?? '');
                id = cleanText(item.id ?? '');
                iconUrl = cleanText(item.iconUrl ?? '');
            }
            if (!name) continue;
            name = name.slice(0, 80);
            const key = normalizePluginMatchKey(name);
            if (seen.has(key)) continue;
            seen.add(key);
            const entry = {
                id: (id || name).slice(0, 120),
                name,
            };
            if (iconUrl && /^https?:\/\//i.test(iconUrl)) {
                entry.iconUrl = iconUrl.slice(0, 500);
            }
            result.push(entry);
        }
        return result;
    }

    function togglePluginFavorite(rawList, pluginName, extra = null) {
        const name = cleanText(pluginName).slice(0, 80);
        const list = normalizePluginFavorites(rawList);
        if (!name) return { list, added: false, favorite: null };
        const key = normalizePluginMatchKey(name);
        const existingIndex = list.findIndex(item => normalizePluginMatchKey(item.name) === key);
        if (existingIndex >= 0) {
            const [removed] = list.splice(existingIndex, 1);
            return { list, added: false, favorite: removed };
        }
        const favorite = { id: name, name };
        const iconUrl = cleanText(extra?.iconUrl ?? '');
        if (iconUrl && /^https?:\/\//i.test(iconUrl)) {
            favorite.iconUrl = iconUrl.slice(0, 500);
        }
        list.push(favorite);
        return { list, added: true, favorite };
    }

    function movePluginFavorite(rawList, pluginName, delta) {
        const list = normalizePluginFavorites(rawList);
        const key = normalizePluginMatchKey(pluginName);
        if (!key || !Number.isFinite(delta) || delta === 0) return { list, moved: false };
        const index = list.findIndex(item => normalizePluginMatchKey(item.name) === key);
        if (index < 0) return { list, moved: false };
        const nextIndex = Math.max(0, Math.min(list.length - 1, index + (delta > 0 ? 1 : -1)));
        if (nextIndex === index) return { list, moved: false };
        const [item] = list.splice(index, 1);
        list.splice(nextIndex, 0, item);
        return { list, moved: true };
    }

    function mergePluginFavorites(existingRaw, incomingRaw) {
        const list = normalizePluginFavorites(existingRaw);
        const incoming = normalizePluginFavorites(incomingRaw);
        const indexByKey = new Map();
        list.forEach((item, idx) => indexByKey.set(normalizePluginMatchKey(item.name), idx));
        let addedCount = 0;
        let updatedCount = 0;
        for (const item of incoming) {
            const key = normalizePluginMatchKey(item.name);
            if (!key) continue;
            if (indexByKey.has(key)) {
                const idx = indexByKey.get(key);
                if (item.iconUrl && list[idx].iconUrl !== item.iconUrl) {
                    list[idx] = { ...list[idx], iconUrl: item.iconUrl };
                    updatedCount += 1;
                }
            } else {
                indexByKey.set(key, list.length);
                list.push(item);
                addedCount += 1;
            }
        }
        return { list, addedCount, updatedCount };
    }

    function deriveBitableContextKey(href) {
        try {
            const url = new URL(href || location.href);
            const match = url.pathname.match(/\/(?:base|wiki|bitable)\/([^/?#]+)/i);
            const token = match ? match[1] : url.pathname;
            const table = url.searchParams.get('table') || '';
            return `${token}|${table}`;
        } catch {
            return String(href || '');
        }
    }

    function normalizePluginMatchKey(name) {
        return cleanText(name)
            .replace(/[｜|]/g, '|')
            .replace(/\s*\|\s*/g, '|')
            .replace(/\s+/g, ' ')
            .toLowerCase();
    }

    function deriveBitableBaseKey(href) {
        try {
            const url = new URL(href || location.href);
            const match = url.pathname.match(/\/(?:base|wiki|bitable)\/([^/?#]+)/i);
            return match ? match[1] : url.pathname;
        } catch {
            return String(href || '');
        }
    }

    function getElementMetaString(el) {
        if (!el || el.nodeType !== 1) return '';
        const parts = [
            getClassString(el),
            el.getAttribute?.('aria-label') || '',
            el.getAttribute?.('title') || '',
            el.getAttribute?.('data-testid') || '',
            el.getAttribute?.('data-icon') || '',
        ];
        for (const child of el.querySelectorAll?.('svg, use, span, i, path') || []) {
            parts.push(
                getClassString(child),
                child.getAttribute?.('data-icon') || '',
                child.getAttribute?.('data-testid') || '',
                child.getAttribute?.('xlink:href') || '',
                child.getAttribute?.('href') || '',
                child.getAttribute?.('aria-label') || '',
                child.getAttribute?.('title') || '',
            );
        }
        return parts.filter(Boolean).join(' ');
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
            normalizePluginFavorites,
            togglePluginFavorite,
            movePluginFavorite,
            mergePluginFavorites,
            normalizePluginMatchKey,
            deriveBitableContextKey,
            deriveBitableBaseKey,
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

    let settings = normalizeSettings(readStorage(SETTINGS_KEY, null));
    let launcherPosition = readStorage(POSITION_KEY, null);
    let dockPosition = readStorage(DOCK_POSITION_KEY, null);
    let dockCollapsed = Boolean(readStorage(DOCK_COLLAPSED_KEY, false));

    function updateSettings(patch) {
        settings = normalizeSettings({ ...settings, ...patch });
        writeStorage(SETTINGS_KEY, settings);
        onSettingsChanged();
    }

    // =========================================================================
    // Feature: 个人插件快捷栏（本地常驻图标栏，1 键直达常用插件，不改动文档共享设置）
    // =========================================================================

    const PLUGIN_SECTION_HEADING_RE = /^(最近使用|为你推荐|已安装|已添加|插件市场|探索插件市场|推荐插件|全部插件|Recently used|Recommended|Installed|All extensions|Explore Extensions)$/i;
    const RECENT_SECTION_HEADING_RE = /^(最近使用|Recently used)$/i;
    let pluginFavorites = normalizePluginFavorites(readStorage(PLUGIN_FAVORITES_KEY, []));
    let pluginUIHandles = null;
    let pluginDockHandles = null;
    let activeOpeningPluginKey = '';
    let pluginImportRunning = false;

    function savePluginFavorites(nextList) {
        pluginFavorites = normalizePluginFavorites(nextList);
        writeStorage(PLUGIN_FAVORITES_KEY, pluginFavorites);
        pluginUIHandles?.render?.();
        pluginDockHandles?.render?.();
        updateInjectedPluginStars();
    }

    function waitMs(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    function isFbeUiElement(el) {
        if (!el || el.nodeType !== 1) return false;
        return Boolean(el.closest?.(`#${UI_ROOT_ID}, #${DOCK_ROOT_ID}, #${MODAL_OVERLAY_ID}`)) || el.hasAttribute?.('data-fbe-ui');
    }

    function findPluginPanelRoots() {
        if (!document.body) return [];
        const roots = new Set();
        const explicitSelectors = [
            '[class*="plugin"]', '[class*="Plugin"]',
            '[class*="extension"]', '[class*="Extension"]',
            '[data-testid*="plugin"]', '[data-testid*="extension"]',
        ];
        for (const el of document.querySelectorAll(explicitSelectors.join(','))) {
            if (isFbeUiElement(el) || !isElementVisible(el)) continue;
            const text = cleanText(el.textContent);
            if (text.length < 4 || text.length > 30000) continue;
            roots.add(el);
        }

        // Text-anchor detection for obfuscated class names: climb from visible plugin headings
        const anchors = document.querySelectorAll('button, [role="button"], [class*="title"], [class*="Title"], span, div');
        let scanned = 0;
        for (const el of anchors) {
            scanned += 1;
            if (scanned > 6000) break;
            if (isFbeUiElement(el) || !isElementVisible(el)) continue;
            const directText = cleanText(Array.from(el.childNodes || []).filter(n => n.nodeType === 3).map(n => n.textContent).join(' '));
            const text = directText || cleanText(el.textContent);
            if (text.length > 24) continue;
            if (!/(探索插件市场|插件市场|为你推荐|多维表格插件|添加插件|使用插件|查找插件)/.test(text)) continue;
            let cur = el;
            for (let depth = 0; cur && cur !== document.body && depth < 6; depth += 1) {
                cur = cur.parentElement;
                if (!cur || cur === document.body || isFbeUiElement(cur)) break;
                const rect = cur.getBoundingClientRect?.();
                if (rect && rect.width >= 140 && rect.height >= 100) {
                    const rootText = cleanText(cur.textContent);
                    if (rootText.length >= 4 && rootText.length <= 30000) roots.add(cur);
                }
            }
        }

        // Generic side panel fallback (only when it talks about plugins)
        for (const el of document.querySelectorAll('[role="dialog"], [class*="drawer"], [class*="Drawer"], [class*="sidebar"], [class*="Sidebar"], [class*="panel"], [class*="Panel"]')) {
            if (isFbeUiElement(el) || !isElementVisible(el)) continue;
            const text = cleanText(el.textContent);
            if (text.length > 30000) continue;
            if (/(插件市场|探索插件市场|为你推荐|使用插件|已添加插件|添加插件)/.test(text)) roots.add(el);
        }

        return Array.from(roots);
    }

    function findPluginActionLabel(el) {
        if (!el || el.nodeType !== 1) return '';
        const text = cleanText(el.textContent);
        if (/^(使用|立即使用|添加|打开|安装|启用|已添加|已安装|Use|Add|Open|Install)$/i.test(text)) return text;
        const aria = cleanText(el.getAttribute?.('aria-label') || el.getAttribute?.('title') || '');
        if (/^(使用|立即使用|添加|打开|安装|启用|Use|Add|Open|Install)$/i.test(aria)) return aria;
        return '';
    }

    function getOwnText(el) {
        if (!el) return '';
        return cleanText(
            Array.from(el.childNodes || [])
                .filter(node => node.nodeType === 3)
                .map(node => node.textContent)
                .join(' ')
        );
    }

    function looksLikePluginDescription(text) {
        const value = cleanText(text);
        if (value.length > 28) return true;
        if (/[,，。;；、…]|\.\.|可批量|支持|提供|用于|帮助|轻松|快速|一键/.test(value)) {
            // Do not filter real plugin names containing "一键" unless they also read like a sentence
            if (/[,，。;；、…]|\.\.|可批量|提供|用于|帮助|轻松|快速/.test(value)) return true;
        }
        return false;
    }

    function extractPluginNameFromCard(card, actionEl = null) {
        if (!card) return '';
        const isAction = (el) => el === actionEl
            || actionEl?.contains?.(el)
            || Boolean(findPluginActionLabel(el))
            || Boolean(el.closest?.('.fbe-plugin-star-wrap'))
            || el.classList?.contains('fbe-plugin-star');
        const titleSelectors = [
            '[class*="name"]', '[class*="Name"]', '[class*="title"]', '[class*="Title"]',
            '[class*="label"]', '[class*="Label"]', 'h3', 'h4', 'h5', 'strong',
        ];
        for (const selector of titleSelectors) {
            for (const el of card.querySelectorAll(selector)) {
                if (isAction(el) || isFbeUiElement(el) || el.querySelector?.('button, [role="button"]')) continue;
                if (el.querySelector?.('.fbe-plugin-star, .fbe-plugin-star-wrap')) continue;
                let text = cleanText(el.textContent);
                if (text.length < 2 || text.length > 40) continue;
                if (looksLikePluginDescription(text)) continue;
                text = text.replace(/\s*(使用|立即使用|添加|打开|安装|已添加|已安装|Use|Add|Open)$/i, '').trim();
                if (text.length >= 2) return text.slice(0, 80);
            }
        }
        // Leaf text fallback: first short leaf text is usually the plugin title
        const leaves = card.querySelectorAll('span, div, p, a, button');
        for (const el of leaves) {
            if (isAction(el) || isFbeUiElement(el)) continue;
            if (Array.from(el.children || []).some(child => cleanText(child.textContent))) continue;
            let text = cleanText(el.textContent);
            if (text.length < 2 || text.length > 28) continue;
            if (/^(官方|免费|推荐|热门|新品|已添加|已安装|使用|添加|打开|查看详情|插件市场|探索插件市场|最近使用|为你推荐)$/i.test(text)) continue;
            if (looksLikePluginDescription(text)) continue;
            text = text.replace(/\s*(使用|立即使用|添加|打开|安装|已添加|已安装)$/i, '').trim();
            if (text.length >= 2) return text.slice(0, 80);
        }
        return '';
    }

    function findPluginSectionHeadings() {
        if (!document.body) return [];
        const headings = [];
        const candidates = document.querySelectorAll('div, span, p, h1, h2, h3, h4, h5, h6, dt, li');
        let scanned = 0;
        for (const el of candidates) {
            scanned += 1;
            if (scanned > 12000 || headings.length > 20) break;
            if (isFbeUiElement(el) || !isElementVisible(el)) continue;
            const own = getOwnText(el);
            const full = cleanText(el.textContent);
            const text = own || full;
            if (!text || text.length > 12 || !PLUGIN_SECTION_HEADING_RE.test(text)) continue;
            if (own && Array.from(el.children || []).some(child => cleanText(child.textContent) === text)) continue;
            headings.push({ el, text });
        }
        return headings;
    }

    function extractRepeatedPluginItems(container) {
        if (!container) return [];
        let best = null;
        const nodes = [container, ...Array.from(container.querySelectorAll('div, ul, ol, section'))];
        let scanned = 0;
        for (const node of nodes) {
            scanned += 1;
            if (scanned > 2500) break;
            if (isFbeUiElement(node) || !isElementVisible(node)) continue;
            const kids = Array.from(node.children || []).filter((kid) => {
                if (!kid || kid.nodeType !== 1 || isFbeUiElement(kid) || !isElementVisible(kid)) return false;
                if (kid.classList?.contains('fbe-plugin-star-wrap') || kid.classList?.contains('fbe-plugin-star')) return false;
                const text = cleanText(kid.textContent);
                return text.length >= 2 && text.length <= 220;
            });
            if (kids.length === 0) continue;
            const itemKids = kids.filter((kid) => {
                const cls = getClassString(kid);
                const hasIcon = Boolean(kid.querySelector?.('img, svg, [class*="icon"], [class*="Icon"]'));
                const hasAction = Boolean(kid.querySelector?.('button, [role="button"], a'));
                return hasIcon || hasAction || /item|card|row|plugin|extension|entry/i.test(cls);
            });
            if (itemKids.length === 0) continue;
            // Rows must have a title-like text, not just a single long paragraph
            const usable = itemKids.every(kid => {
                const t = cleanText(kid.textContent);
                return t.length >= 2 && t.length <= 220;
            });
            if (!usable) continue;
            const multiBonus = itemKids.length >= 2 ? 100 : 0;
            const score = multiBonus + itemKids.length * 12 + (itemKids.length === kids.length ? 4 : 0);
            if (!best || score > best.score || (score === best.score && node.contains(best.listNode))) {
                best = { score, listNode: node, items: itemKids };
            }
        }
        return best?.items || [];
    }

    function findPluginSections() {
        const headings = findPluginSectionHeadings();
        if (headings.length === 0) return [];
        const sections = [];
        const seenRoots = new Set();
        const headingEls = new Set(headings.map(h => h.el));

        for (const heading of headings) {
            let cur = heading.el.parentElement;
            let found = null;
            for (let depth = 0; cur && cur !== document.body && depth < 6; depth += 1) {
                if (isFbeUiElement(cur)) break;
                // Stop if this ancestor already covers another section heading
                const containsOtherHeading = headings.some(other => other.el !== heading.el && other.el !== cur && cur.contains(other.el));
                if (containsOtherHeading) break;
                const items = extractRepeatedPluginItems(cur);
                if (items.length > 0) {
                    found = { sectionRoot: cur, sectionAnchor: cur, headingEl: heading.el, headingText: heading.text, items };
                    break;
                }
                cur = cur.parentElement;
            }

            // Flat layout fallback: heading and list are siblings under the same scroll container
            if (!found) {
                let block = heading.el;
                for (let depth = 0; depth < 3 && block.parentElement && block.parentElement !== document.body; depth += 1) {
                    const parent = block.parentElement;
                    const parentText = cleanText(parent.textContent);
                    if (!parentText || parentText.length > 40) break;
                    if (Array.from(parent.children || []).some(child => child !== block && cleanText(child.textContent).length > 30)) break;
                    if (isFbeUiElement(parent)) break;
                    block = parent;
                }
                const collected = [];
                let sibling = block.nextElementSibling;
                let steps = 0;
                while (sibling && steps < 10) {
                    steps += 1;
                    if (sibling.nodeType === 1) {
                        if (headingEls.has(sibling) || Array.from(headingEls).some(h => sibling.contains(h))) break;
                        const items = extractRepeatedPluginItems(sibling);
                        if (items.length > 0) {
                            collected.push(...items);
                            break;
                        }
                    }
                    sibling = sibling.nextElementSibling;
                }
                if (collected.length > 0) {
                    found = {
                        sectionRoot: sibling || block,
                        sectionAnchor: block,
                        headingEl: heading.el,
                        headingText: heading.text,
                        items: collected,
                    };
                }
            }

            if (found && !seenRoots.has(found.sectionAnchor)) {
                seenRoots.add(found.sectionAnchor);
                sections.push(found);
            }
        }
        sections.sort((a, b) => {
            const pos = a.sectionAnchor.compareDocumentPosition?.(b.sectionAnchor);
            if (pos & 4) return -1;
            if (pos & 2) return 1;
            return 0;
        });
        return sections;
    }

    function findPluginRowClickable(row, nameEl = null) {
        if (!row) return null;
        for (const el of row.querySelectorAll('button, [role="button"], a, span, div')) {
            if (isFbeUiElement(el) || !isElementVisible(el)) continue;
            if (el.closest?.('.fbe-plugin-star-wrap')) continue;
            if (el.querySelector?.('button, [role="button"]')) continue;
            if (findPluginActionLabel(el)) return el;
        }
        return nameEl?.closest?.('button, [role="button"], a') || nameEl || row;
    }

    function countPluginActionsIn(container) {
        if (!container?.querySelectorAll) return 0;
        let count = 0;
        for (const el of container.querySelectorAll('button, [role="button"], a')) {
            if (findPluginActionLabel(el)) count += 1;
        }
        return count;
    }

    function findPluginCardAncestor(el) {
        let cur = el;
        let card = null;
        for (let depth = 0; cur && cur !== document.body && depth < 7; depth += 1) {
            const parent = cur.parentElement;
            if (!parent || parent === document.body) break;
            const text = cleanText(parent.textContent);
            if (text.length > 180) break;
            // Do not cross into a list container that holds multiple plugin actions
            if (parent !== el && countPluginActionsIn(parent) > 1) break;
            if (text.length >= 4) card = parent;
            cur = parent;
        }
        return card || el;
    }

    function extractPluginIconUrl(row) {
        if (!row) return '';
        const img = row.querySelector?.('img[src]');
        if (img?.src && /^https?:\/\//i.test(img.src)) return img.src;
        const bgEl = row.querySelector?.('.extension-market-grid-list-flex-container-v4-item-container-img-v4, [style*="background-image"]');
        const bg = bgEl?.style?.backgroundImage || '';
        const m = bg.match(/url\(["']?(https?:\/\/[^"')]+)["']?\)/i);
        return m ? m[1] : '';
    }

    function unwrapPluginInteractiveRow(row) {
        if (!row || row.nodeType !== 1) return row;
        const inner = row.matches?.('.extension-market-grid-list-flex-container-v4-item-v4')
            ? row
            : row.querySelector?.('.extension-market-grid-list-flex-container-v4-item-v4');
        return inner || row;
    }

    function createPluginStarButton(pluginName, ownerRow = null) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fbe-plugin-star';
        btn.setAttribute('data-fbe-ui', '1');
        btn.dataset.pluginName = pluginName;
        btn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            const rawRow = ownerRow && ownerRow.isConnected ? ownerRow : btn.closest?.('[data-fbe-plugin-row="1"]') || btn.parentElement?.parentElement;
            const row = unwrapPluginInteractiveRow(rawRow);
            const iconUrl = extractPluginIconUrl(row);
            const result = togglePluginFavorite(pluginFavorites, pluginName, { iconUrl });
            savePluginFavorites(result.list);
            if (result.added) {
                pluginUIHandles?.setStatus?.(`已加入个人插件快捷栏「${result.favorite.name}」`);
            } else {
                pluginUIHandles?.setStatus?.(`已从个人插件快捷栏移除「${result.favorite.name}」`);
            }
        });
        updatePluginStarButtonState(btn, pluginName);
        return btn;
    }

    function isFavoritePluginName(name) {
        const key = normalizePluginMatchKey(name);
        return Boolean(key) && pluginFavorites.some(item => normalizePluginMatchKey(item.name) === key);
    }

    function updatePluginStarButtonState(btn, pluginName) {
        if (!btn) return;
        const active = isFavoritePluginName(pluginName);
        btn.classList.toggle('is-favorite', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.title = active ? '取消收藏此插件' : '收藏此插件';
        btn.textContent = active ? '★ 已收藏' : '☆ 收藏';
    }

    function updateInjectedPluginStars() {
        for (const btn of document.querySelectorAll('.fbe-plugin-star')) {
            updatePluginStarButtonState(btn, btn.dataset.pluginName || '');
        }
    }

    function insertStarIntoPluginRow(rawRow, pluginName, actionEl = null) {
        const row = unwrapPluginInteractiveRow(rawRow);
        if (!row || !pluginName) return;
        if (row.querySelector?.('.fbe-plugin-star')) return;
        row.dataset.fbePluginRow = '1';
        const star = createPluginStarButton(pluginName, row);
        const wrapper = document.createElement('span');
        wrapper.className = 'fbe-plugin-star-wrap';
        wrapper.setAttribute('data-fbe-ui', '1');
        wrapper.append(star);

        const nativeBtnContainer = row.querySelector?.('.extension-market-grid-list-flex-container-v4-item-btn-container');
        if (nativeBtnContainer && nativeBtnContainer.parentElement) {
            nativeBtnContainer.parentElement.insertBefore(wrapper, nativeBtnContainer);
            return;
        }

        let anchor = actionEl;
        if (!anchor) {
            const actionButtons = Array.from(row.querySelectorAll('button, [role="button"], a')).filter(el =>
                !isFbeUiElement(el)
                && !el.closest?.('.fbe-plugin-star-wrap')
                && isElementVisible(el)
                && !findPluginActionLabel(el)
            );
            anchor = actionButtons.length > 0 ? actionButtons[0] : null;
        }
        if (anchor && anchor.parentElement) {
            anchor.parentElement.insertBefore(wrapper, anchor);
        } else {
            wrapper.style.marginLeft = 'auto';
            row.append(wrapper);
        }
    }

    function findPluginEntryRows() {
        const entries = [];
        const seenRows = new Set();

        // Direct v4 Feishu extension market rows (exact interactive element carrying React onMouseOver)
        const v4Items = document.querySelectorAll('.extension-market-grid-list-flex-container-v4-item-v4');
        for (const item of v4Items) {
            if (!item || seenRows.has(item) || isFbeUiElement(item) || !isElementVisible(item)) continue;
            seenRows.add(item);
            const titleEl = item.querySelector?.('.extension-market-grid-list-flex-container-v4-item-content-title-recommend');
            const name = cleanText(titleEl?.textContent || '') || extractPluginNameFromCard(item, null);
            if (!name) continue;
            entries.push({
                name,
                row: item,
                iconUrl: extractPluginIconUrl(item),
                section: '',
            });
        }
        if (entries.length > 0) return entries;

        const sections = findPluginSections();
        for (const section of sections) {
            for (const rawRow of section.items) {
                const row = unwrapPluginInteractiveRow(rawRow);
                if (!row || seenRows.has(row) || isFbeUiElement(row)) continue;
                seenRows.add(row);
                const name = extractPluginNameFromCard(row, null);
                if (!name) continue;
                entries.push({
                    name,
                    row,
                    iconUrl: extractPluginIconUrl(row),
                    section: section.headingText,
                });
            }
        }
        return entries;
    }

    function scanAndInjectPluginStars() {
        if (!settings.pluginFavorites || !document.body) return;
        const entryRows = findPluginEntryRows();
        const processedRows = new Set();

        // 1. Direct & section-based scan: handles both "最近使用 / Recently used" and "为你推荐 / Recommended"
        for (const entry of entryRows) {
            const row = entry.row;
            if (!row || processedRows.has(row) || isFbeUiElement(row)) continue;
            processedRows.add(row);
            if (row.querySelector?.('.fbe-plugin-star')) continue;
            if (!entry.name) continue;
            insertStarIntoPluginRow(row, entry.name, null);
            row.dataset.fbePluginName = entry.name;
        }
        if (entryRows.length > 0) return;

        // 2. Fallback scan for market/search panels that do not have section headings
        const roots = findPluginPanelRoots();
        if (roots.length === 0) return;
        const processedCards = new Set();
        for (const root of roots) {
            const actionEls = root.querySelectorAll('button, [role="button"], a, span, div');
            let checked = 0;
            for (const el of actionEls) {
                checked += 1;
                if (checked > 8000) break;
                if (isFbeUiElement(el) || el.closest?.('.fbe-plugin-star')) continue;
                const actionLabel = findPluginActionLabel(el);
                if (!actionLabel) continue;
                if (el.querySelector?.('button, [role="button"]')) continue;
                const card = findPluginCardAncestor(el);
                if (!card || processedCards.has(card)) continue;
                processedCards.add(card);
                if (card.querySelector?.('.fbe-plugin-star')) continue;
                const pluginName = extractPluginNameFromCard(card, el);
                if (!pluginName) continue;
                insertStarIntoPluginRow(card, pluginName, el);
            }
        }
    }

    let pluginStarScanScheduled = false;

    function schedulePluginStarScan() {
        if (!settings.pluginFavorites || pluginStarScanScheduled) return;
        pluginStarScanScheduled = true;
        requestAnimationFrame(() => {
            pluginStarScanScheduled = false;
            scanAndInjectPluginStars();
            pluginDockHandles?.syncRunningState?.();
        });
    }

    function findPluginPanelTrigger() {
        // 1. Exact Feishu Bitable Extensions button (works identically in Chinese & English UI)
        const basePluginSvg = document.querySelector('svg[data-icon="BasePlugInOutlined"], svg[data-icon*="PlugIn" i], svg[data-icon*="Plugin" i]');
        if (basePluginSvg) {
            const btn = basePluginSvg.closest('button, [role="button"]');
            if (btn && !isFbeUiElement(btn) && isElementVisible(btn)) return btn;
        }

        const candidates = [];
        const pluginSections = findPluginSections();
        const isInsidePluginList = (el) => pluginSections.some(s =>
            s.sectionRoot?.contains?.(el) || s.sectionAnchor?.contains?.(el)
        );
        const selector = [
            'button', '[role="button"]', 'a',
            '[aria-label*="插件"]', '[title*="插件"]',
            '[data-testid*="plugin"]', '[data-testid*="extension"]',
            '[data-icon*="PlugIn"]', '[data-icon*="Plugin"]', '[data-icon*="Extension"]', '[data-icon*="Puzzle"]', '[data-icon*="Appstore"]',
            '[class*="plugin"]', '[class*="Plugin"]',
            '[class*="extension"]', '[class*="Extension"]',
        ].join(', ');

        for (const el of document.querySelectorAll(selector)) {
            if (isFbeUiElement(el) || !isElementVisible(el) || isInsidePluginList(el)) continue;
            if (el.closest?.('.extension-market-v4, [class*="plugin-panel"], [class*="pluginPanel"], [class*="plugin-market"], [class*="pluginMarket"]')) continue;
            const rect = el.getBoundingClientRect?.() || { top: 0, left: 0, width: 0, height: 0, right: 0 };
            if (rect.width < 16 || rect.height < 16 || rect.width > 180 || rect.height > 72) continue;

            const label = cleanText(
                el.getAttribute?.('aria-label')
                || el.getAttribute?.('title')
                || el.textContent
                || ''
            );
            const meta = getElementMetaString(el);
            const hasChineseLabel = Boolean(label) && label.length <= 24 && /插件|Extensions?/i.test(label);
            const hasExplicitMeta = /(?:^|[\s_-])(?:plugin|extension|puzzle)(?:[-_]?(?:btn|button|entry|trigger|icon|tab|bar|rail|outlined|filled))?(?:$|[\s_-])|BasePlugInOutlined|PluginOutlined|ExtensionOutlined|AppstoreOutlined|PuzzleOutlined/i.test(meta);
            if (!hasChineseLabel && !hasExplicitMeta) continue;

            const inTopBar = rect.top <= 160;
            const inRightRail = typeof window !== 'undefined' && rect.left >= window.innerWidth - 96;
            if (!inTopBar && !inRightRail && !hasChineseLabel) continue;

            let score = 0;
            if (/^(多维表格)?插件(市场|中心)?$|^Extensions?$/i.test(label)) score += 180;
            else if (hasChineseLabel) score += 120;
            if (/插件|Extension/i.test(el.getAttribute?.('aria-label') || el.getAttribute?.('title') || '')) score += 60;
            if (hasExplicitMeta) score += 70;
            if (inRightRail) score += 90;
            if (inTopBar) score += Math.max(0, 120 - rect.top * 0.5);
            if (el.tagName === 'BUTTON' || el.getAttribute?.('role') === 'button') score += 20;
            if (el.querySelector?.('svg')) score += 15;
            candidates.push({ el, score });
        }
        candidates.sort((a, b) => b.score - a.score);
        return candidates[0]?.el || null;
    }

    function closePluginPanelIfOpen() {
        const closeBtn = document.querySelector('.extension-market-ui-v4-com-right button:has([data-icon="CloseOutlined"]), .extension-running-v4-close-btn button');
        if (closeBtn && isElementVisible(closeBtn)) {
            try { closeBtn.click(); return; } catch { /* ignore */ }
        }
        const trigger = findPluginPanelTrigger();
        if (trigger && isPluginPanelOpen()) {
            try { trigger.click(); } catch { /* ignore */ }
        }
    }

    function findPluginEntryByName(pluginName) {
        const targetKey = normalizePluginMatchKey(pluginName);
        if (!targetKey) return null;

        // Prefer section rows: covers both "最近使用" rows and recommended cards
        const sectionEntries = findPluginEntryRows();
        let rowEntry = sectionEntries.find(entry => normalizePluginMatchKey(entry.name) === targetKey);
        if (!rowEntry) {
            rowEntry = sectionEntries.find(entry => {
                const n = normalizePluginMatchKey(entry.name);
                return (n.startsWith(targetKey) && n.length <= targetKey.length + 10)
                    || (targetKey.startsWith(n) && targetKey.length <= n.length + 10);
            });
        }
        if (rowEntry) {
            const row = rowEntry.row;
            const rowNameKey = normalizePluginMatchKey(rowEntry.name);
            let leaf = null;
            let bestLen = Infinity;
            for (const el of row.querySelectorAll('span, div, p, strong, [class*="name"], [class*="title"]')) {
                if (isFbeUiElement(el)) continue;
                if (normalizePluginMatchKey(el.textContent) === rowNameKey) {
                    const len = cleanText(el.textContent).length;
                    if (len < bestLen) {
                        bestLen = len;
                        leaf = el;
                    }
                }
            }
            const clickable = findPluginRowClickable(row, leaf) || row;
            return { clickable, card: row, leaf: leaf || row };
        }

        const roots = findPluginPanelRoots();
        if (roots.length === 0) return null;
        let matchedEl = null;
        let prefixCandidate = null;
        for (const root of roots) {
            const rect = root.getBoundingClientRect?.();
            if (rect && rect.width > 720) continue;
            const nodes = root.querySelectorAll('button, [role="button"], a, span, div, p, h3, h4, h5');
            let checked = 0;
            for (const el of nodes) {
                checked += 1;
                if (checked > 12000) break;
                if (isFbeUiElement(el) || !isElementVisible(el)) continue;
                const text = cleanText(el.textContent);
                if (!text || text.length > 80) continue;
                const stripped = text.replace(/\s*(使用|立即使用|添加|打开|安装|已添加|已安装|Use|Add|Open|Install)$/i, '').trim();
                const normalized = normalizePluginMatchKey(stripped);
                if (normalized === targetKey) {
                    matchedEl = el;
                    break;
                }
                if (!prefixCandidate && ((normalized.startsWith(targetKey) && normalized.length <= targetKey.length + 8)
                    || (targetKey.startsWith(normalized) && normalized.length >= 3 && targetKey.length <= normalized.length + 8))) {
                    prefixCandidate = el;
                }
            }
            if (matchedEl) break;
        }
        if (!matchedEl) matchedEl = prefixCandidate;
        if (!matchedEl) return null;

        let leaf = matchedEl;
        for (const child of matchedEl.querySelectorAll('*')) {
            if (isFbeUiElement(child)) continue;
            if (normalizePluginMatchKey(child.textContent) === targetKey) leaf = child;
        }
        const card = findPluginCardAncestor(leaf);
        let clickable = null;
        for (const el of card.querySelectorAll('button, [role="button"], a, span, div')) {
            if (isFbeUiElement(el) || !isElementVisible(el)) continue;
            if (el.querySelector?.('button, [role="button"]')) continue;
            if (findPluginActionLabel(el)) {
                clickable = el;
                break;
            }
        }
        if (!clickable) {
            clickable = leaf.closest?.('button, [role="button"], a') || leaf;
        }
        return { clickable, card, leaf };
    }

    function setNativeInputValue(input, value, pressEnter = false) {
        if (!input) return;
        try { input.focus?.(); } catch { /* ignore */ }
        const proto = Object.getPrototypeOf(input);
        const descriptor = Object.getOwnPropertyDescriptor(proto, 'value')
            || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        if (descriptor && typeof descriptor.set === 'function') {
            descriptor.set.call(input, value);
        } else {
            input.value = value;
        }
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        if (pressEnter) {
            for (const type of ['keydown', 'keypress', 'keyup']) {
                try {
                    input.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
                } catch { /* ignore */ }
            }
        }
    }

    async function waitUntil(predicate, timeout = 1800, interval = 100) {
        const start = Date.now();
        while (Date.now() - start < timeout) {
            if (predicate()) return true;
            await waitMs(interval);
        }
        return Boolean(predicate());
    }

    function isPluginPanelOpen() {
        const v4Panel = document.querySelector('.extension-market-ui-v4-com');
        if (v4Panel && isElementVisible(v4Panel)) {
            const rect = v4Panel.getBoundingClientRect?.();
            if (rect && rect.width >= 200 && rect.height >= 200) return true;
        }
        if (findPluginSections().length > 0) return true;
        for (const root of findPluginPanelRoots()) {
            const rect = root.getBoundingClientRect?.();
            if (!rect || rect.width < 200 || rect.height < 200 || rect.width > 720) continue;
            const text = cleanText(root.textContent);
            if (/(最近使用|为你推荐|探索插件市场|插件市场|全部插件|添加插件|Recently used|Recommended|Explore Extensions)/i.test(text)) {
                return true;
            }
        }
        return false;
    }

    function findPluginSearchInput() {
        const roots = [];
        for (const sec of findPluginSections()) {
            let cur = sec.sectionAnchor?.parentElement;
            for (let d = 0; cur && cur !== document.body && d < 5; d += 1) {
                roots.push(cur);
                cur = cur.parentElement;
            }
        }
        roots.push(...findPluginPanelRoots());
        const seen = new Set();
        const searchRe = /(搜索插件|查找插件|搜索|Search)/i;
        for (const root of roots) {
            if (!root || seen.has(root)) continue;
            seen.add(root);
            const rect = root.getBoundingClientRect?.();
            if (rect && rect.width > 720) continue;
            for (const input of root.querySelectorAll('input')) {
                if (isFbeUiElement(input) || !isElementVisible(input)) continue;
                const ph = input.getAttribute?.('placeholder') || '';
                const aria = input.getAttribute?.('aria-label') || '';
                if (searchRe.test(`${ph} ${aria}`) || input.type === 'search' || input.type === 'text') {
                    return input;
                }
            }
        }
        return null;
    }

    async function scrollAndFindPluginEntry(name) {
        let entry = findPluginEntryByName(name);
        if (entry) return entry;
        const scrollers = new Set();
        for (const sec of findPluginSections()) {
            let cur = sec.sectionAnchor?.parentElement;
            for (let d = 0; cur && cur !== document.body && d < 5; d += 1) {
                if (cur.scrollHeight > cur.clientHeight + 40) scrollers.add(cur);
                cur = cur.parentElement;
            }
        }
        for (const scroller of scrollers) {
            const origTop = scroller.scrollTop;
            const maxTop = scroller.scrollHeight - scroller.clientHeight;
            for (let pos = 240; pos <= maxTop + 240; pos += 320) {
                scroller.scrollTop = Math.min(pos, maxTop);
                await waitMs(120);
                entry = findPluginEntryByName(name);
                if (entry) return entry;
            }
            scroller.scrollTop = origTop;
        }
        return null;
    }

    function getRunningPluginName() {
        const container = document.querySelector('.extension-running-v4-running-container');
        if (!container || !isElementVisible(container)) return '';
        const titleEl = container.querySelector('.extension-running-v4-extension-name-ellipsis, [class*="extension-name"]');
        return cleanText(titleEl?.textContent || '');
    }

    function closeRunningPlugin() {
        const container = document.querySelector('.extension-running-v4-running-container');
        if (!container || !isElementVisible(container)) return false;
        const closeBtn = container.querySelector('.extension-running-v4-close-btn button, button:has([data-icon="CloseOutlined"])');
        if (closeBtn && isElementVisible(closeBtn)) {
            try {
                closeBtn.click();
                return true;
            } catch { /* ignore */ }
        }
        return false;
    }

    function updateFavoriteIconUrl(pluginName, iconUrl) {
        if (!pluginName || !iconUrl || !/^https?:\/\//i.test(iconUrl)) return;
        const key = normalizePluginMatchKey(pluginName);
        const idx = pluginFavorites.findIndex(item => normalizePluginMatchKey(item.name) === key);
        if (idx >= 0 && pluginFavorites[idx].iconUrl !== iconUrl) {
            const next = pluginFavorites.map((item, i) => i === idx ? { ...item, iconUrl } : item);
            savePluginFavorites(next);
        }
    }

    async function ensurePluginPanelOpen(openDelay = 650) {
        const waitForListReady = async () => {
            if (findPluginEntryRows().length > 0) return true;
            return waitUntil(() => findPluginEntryRows().length > 0, 2800, 120);
        };
        if (isPluginPanelOpen()) {
            await waitForListReady();
            return { open: true, openedByScript: false };
        }
        // If a plugin is currently running in the right panel, go back to the list first
        const backBtn = document.querySelector('.extension-running-v4-header-back button');
        if (backBtn && isElementVisible(backBtn)) {
            try { backBtn.click(); } catch { /* ignore */ }
            const backOk = await waitUntil(isPluginPanelOpen, 1200, 100);
            if (backOk) {
                await waitForListReady();
                return { open: true, openedByScript: false };
            }
        }
        const trigger = findPluginPanelTrigger();
        if (!trigger) return { open: false, openedByScript: false };
        try { trigger.click(); } catch { return { open: false, openedByScript: false }; }
        const opened = await waitUntil(isPluginPanelOpen, Math.max(1800, openDelay + 900), 100);
        if (opened) {
            await waitForListReady();
        }
        return { open: opened, openedByScript: opened };
    }

    function findRecentPluginEntries() {
        const results = [];
        const seen = new Set();
        const pushRow = (row) => {
            const interactive = unwrapPluginInteractiveRow(row);
            if (!interactive || isFbeUiElement(interactive) || !isElementVisible(interactive)) return;
            const titleEl = interactive.querySelector?.('.extension-market-grid-list-flex-container-v4-item-content-title-recommend');
            const name = cleanText(titleEl?.textContent || '') || extractPluginNameFromCard(interactive, null);
            const key = normalizePluginMatchKey(name);
            if (!name || !key || seen.has(key)) return;
            seen.add(key);
            const iconUrl = extractPluginIconUrl(interactive);
            results.push(iconUrl ? { name, iconUrl } : { name });
        };

        // Strategy 1: exact v4 heading ("最近使用" / "Recently used") and its sibling/parent list
        const v4Titles = Array.from(document.querySelectorAll('.extension-market-grid-list-list-title-v4'));
        const recentHeading = v4Titles.find(el => isElementVisible(el) && RECENT_SECTION_HEADING_RE.test(cleanText(el.textContent)));
        if (recentHeading) {
            let sectionRoot = recentHeading.parentElement;
            for (let depth = 0; sectionRoot && depth < 4; depth += 1) {
                const titlesInside = sectionRoot.querySelectorAll('.extension-market-grid-list-list-title-v4');
                const itemsInside = sectionRoot.querySelectorAll('.extension-market-grid-list-flex-container-v4-item-v4');
                if (titlesInside.length === 1 && itemsInside.length > 0) {
                    for (const item of itemsInside) pushRow(item);
                    if (results.length > 0) return results;
                }
                if (titlesInside.length > 1) break;
                sectionRoot = sectionRoot.parentElement;
            }
            // Sibling walk between "Recently used" heading and next heading
            let sib = recentHeading.nextElementSibling;
            let steps = 0;
            while (sib && steps < 8) {
                steps += 1;
                if (sib.matches?.('.extension-market-grid-list-list-title-v4') || sib.querySelector?.('.extension-market-grid-list-list-title-v4')) break;
                for (const item of sib.querySelectorAll?.('.extension-market-grid-list-flex-container-v4-item-v4') || []) {
                    pushRow(item);
                }
                sib = sib.nextElementSibling;
            }
            if (results.length > 0) return results;
        }

        // Strategy 2: generic section detection
        for (const sec of findPluginSections()) {
            if (RECENT_SECTION_HEADING_RE.test(sec.headingText)) {
                for (const row of sec.items) pushRow(row);
            }
        }
        if (results.length > 0) return results;

        // Strategy 3: v4 rows without an explicit "Use / 使用" button are "Recently used" rows
        for (const entry of findPluginEntryRows()) {
            const hasUseBtn = Boolean(entry.row?.querySelector?.('.extension-market-grid-list-flex-container-v4-item-btn-text'));
            if (!hasUseBtn) pushRow(entry.row);
        }
        return results;
    }

    /**
     * Launch (or close if already running) a plugin from the personal quick-launch dock.
     * Never touches Feishu's native shared sidebar pin state.
     * Returns 'opened' | 'closed' | 'busy' | 'panel-closed' | 'missing'.
     */
    async function openFavoritePlugin(favorite, options = {}) {
        const name = cleanText(typeof favorite === 'string' ? favorite : favorite?.name);
        const targetKey = normalizePluginMatchKey(name);
        if (!name || !targetKey) return 'missing';
        if (activeOpeningPluginKey) return 'busy';

        // Clicking an already-running plugin toggles it closed cleanly
        const runningKey = normalizePluginMatchKey(getRunningPluginName());
        if (runningKey && runningKey === targetKey) {
            closeRunningPlugin();
            await waitUntil(() => !getRunningPluginName(), 1200, 80);
            pluginDockHandles?.syncRunningState?.();
            return 'closed';
        }

        activeOpeningPluginKey = targetKey;
        pluginDockHandles?.syncRunningState?.();

        let usedSearchInput = null;
        let openedByScript = false;
        try {
            const ensureRes = await ensurePluginPanelOpen(options.openDelay ?? 650);
            openedByScript = ensureRes.openedByScript;
            if (!ensureRes.open) return 'panel-closed';

            let entry = await scrollAndFindPluginEntry(name);
            if (!entry) {
                const searchInput = findPluginSearchInput();
                if (searchInput) {
                    usedSearchInput = searchInput;
                    setNativeInputValue(searchInput, name, true);
                    await waitUntil(() => Boolean(findPluginEntryByName(name)), options.searchDelay ?? 1200, 120);
                    entry = findPluginEntryByName(name);
                }
            }

            if (!entry) {
                if (usedSearchInput) {
                    setNativeInputValue(usedSearchInput, '', false);
                    await waitMs(120);
                }
                if (openedByScript && isPluginPanelOpen()) closePluginPanelIfOpen();
                return 'missing';
            }

            const interactiveRow = unwrapPluginInteractiveRow(entry.card);
            const iconUrl = extractPluginIconUrl(interactiveRow);
            if (iconUrl) updateFavoriteIconUrl(name, iconUrl);

            try { interactiveRow.scrollIntoView?.({ block: 'nearest' }); } catch { /* ignore */ }

            // In Feishu v4, "Recommended" rows have a "Use / 使用" action button; "Recently used" rows launch on row click
            const explicitActionBtn = interactiveRow.querySelector?.('.extension-market-grid-list-flex-container-v4-item-btn-text')?.closest?.('button, [role="button"]')
                || (findPluginActionLabel(entry.clickable) ? entry.clickable : null);
            const clickTarget = explicitActionBtn || interactiveRow;

            try {
                clickTarget.click();
            } catch {
                return 'missing';
            }

            let launched = await waitUntil(() => Boolean(getRunningPluginName()), 1800, 100);
            if (!launched && clickTarget !== entry.clickable && entry.clickable) {
                try { entry.clickable.click(); } catch { /* ignore */ }
                launched = await waitUntil(() => Boolean(getRunningPluginName()), 1200, 100);
            }

            if (!launched && usedSearchInput && usedSearchInput.isConnected) {
                setNativeInputValue(usedSearchInput, '', false);
            }
            return (launched || !isPluginPanelOpen()) ? 'opened' : 'missing';
        } finally {
            activeOpeningPluginKey = '';
            pluginDockHandles?.syncRunningState?.();
        }
    }

    async function importRecentPluginsToFavorites() {
        if (pluginImportRunning) return { ok: false, reason: 'busy', addedCount: 0, updatedCount: 0, totalCount: 0 };
        pluginImportRunning = true;
        pluginUIHandles?.render?.();
        let openedByScript = false;
        try {
            const ensureRes = await ensurePluginPanelOpen(650);
            openedByScript = ensureRes.openedByScript;
            if (!ensureRes.open) {
                return { ok: false, reason: 'panel-closed', addedCount: 0, updatedCount: 0, totalCount: 0 };
            }
            const recentEntries = findRecentPluginEntries();
            if (recentEntries.length === 0) {
                return { ok: true, reason: 'empty', addedCount: 0, updatedCount: 0, totalCount: 0 };
            }
            const merged = mergePluginFavorites(pluginFavorites, recentEntries);
            savePluginFavorites(merged.list);
            return {
                ok: true,
                reason: 'ok',
                addedCount: merged.addedCount,
                updatedCount: merged.updatedCount,
                totalCount: recentEntries.length,
            };
        } finally {
            if (openedByScript && isPluginPanelOpen()) {
                closePluginPanelIfOpen();
            }
            pluginImportRunning = false;
            pluginUIHandles?.render?.();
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
            #${UI_ROOT_ID} .fbe-plugin-card {
                display: grid;
                gap: 8px;
                padding: 10px 11px;
                border: 1px solid #dee0e3;
                border-radius: 9px;
                background: #fafbfc;
            }
            #${UI_ROOT_ID} .fbe-plugin-card[hidden] {
                display: none !important;
            }
            #${UI_ROOT_ID} .fbe-plugin-card-title {
                font-size: 13px;
                font-weight: 600;
                color: #1f2329;
            }
            #${UI_ROOT_ID} .fbe-plugin-import-btn {
                width: 100%;
                padding: 7px 10px;
                border: 1px solid #3370ff;
                border-radius: 6px;
                background: #3370ff;
                color: #ffffff;
                font: 500 12px/1.4 inherit;
                cursor: pointer;
                white-space: nowrap;
            }
            #${UI_ROOT_ID} .fbe-plugin-import-btn:hover:not(:disabled) {
                background: #245bdb;
                border-color: #245bdb;
            }
            #${UI_ROOT_ID} .fbe-plugin-import-btn:disabled {
                opacity: 0.6;
                cursor: wait;
            }
            #${UI_ROOT_ID} .fbe-plugin-list {
                display: grid;
                gap: 5px;
                max-height: 180px;
                overflow: auto;
            }
            #${UI_ROOT_ID} .fbe-plugin-item {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 6px;
                padding: 5px 7px;
                border: 1px solid #e5e6eb;
                border-radius: 6px;
                background: #ffffff;
            }
            #${UI_ROOT_ID} .fbe-plugin-item-main {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                min-width: 0;
                flex: 1;
            }
            #${UI_ROOT_ID} .fbe-plugin-item-icon {
                width: 18px;
                height: 18px;
                border-radius: 4px;
                object-fit: cover;
                flex-shrink: 0;
            }
            #${UI_ROOT_ID} .fbe-plugin-item-mono {
                display: inline-grid;
                place-items: center;
                width: 18px;
                height: 18px;
                border-radius: 4px;
                color: #ffffff;
                font-size: 10px;
                font-weight: 600;
                flex-shrink: 0;
            }
            #${UI_ROOT_ID} .fbe-plugin-name {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                font-size: 12px;
                color: #1f2329;
            }
            #${UI_ROOT_ID} .fbe-plugin-item-actions {
                display: inline-flex;
                align-items: center;
                gap: 3px;
                flex-shrink: 0;
            }
            #${UI_ROOT_ID} .fbe-plugin-mini-btn {
                padding: 2px 6px;
                border: 1px solid #dee0e3;
                border-radius: 5px;
                background: #ffffff;
                color: #3370ff;
                font: 500 11px/1.5 inherit;
                cursor: pointer;
            }
            #${UI_ROOT_ID} .fbe-plugin-mini-btn:hover:not(:disabled) {
                border-color: #3370ff;
                background: #f5f8ff;
            }
            #${UI_ROOT_ID} .fbe-plugin-mini-btn:disabled {
                opacity: 0.35;
                cursor: default;
            }
            #${UI_ROOT_ID} .fbe-plugin-mini-btn.is-order {
                padding: 2px 5px;
                color: #646a73;
            }
            #${UI_ROOT_ID} .fbe-plugin-mini-btn.is-remove {
                color: #646a73;
            }
            #${UI_ROOT_ID} .fbe-plugin-mini-btn.is-remove:hover {
                border-color: #f54a45;
                color: #d83931;
                background: #fff5f5;
            }
            #${UI_ROOT_ID} .fbe-plugin-empty,
            #${UI_ROOT_ID} .fbe-plugin-hint,
            #${UI_ROOT_ID} .fbe-plugin-status {
                font-size: 11px;
                line-height: 1.4;
                color: #646a73;
                overflow-wrap: anywhere;
            }
            #${UI_ROOT_ID} .fbe-plugin-empty {
                padding: 8px 6px;
                border: 1px dashed #dee0e3;
                border-radius: 6px;
                text-align: center;
                background: #ffffff;
            }
            #${UI_ROOT_ID} .fbe-plugin-status {
                color: #245bdb;
            }

            /* Personal floating plugin quick-launch dock */
            #${DOCK_ROOT_ID} {
                position: fixed;
                left: 0;
                top: 0;
                z-index: 2147482990;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 4px;
                padding: 5px 4px;
                border: 1px solid #dee0e3;
                border-radius: 12px;
                background: rgba(255, 255, 255, 0.96);
                box-shadow: 0 4px 16px rgba(31, 35, 41, 0.14);
                backdrop-filter: blur(8px);
                font: 12px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                touch-action: none;
                user-select: none;
            }
            #${DOCK_ROOT_ID}[hidden] {
                display: none !important;
            }
            #${DOCK_ROOT_ID}.is-collapsed {
                padding: 3px;
                border-radius: 10px;
            }
            #${DOCK_ROOT_ID} .fbe-dock-handle {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 2px;
                width: 34px;
                height: 22px;
                padding: 0;
                border: 0;
                border-radius: 7px;
                background: transparent;
                color: #8f959e;
                font-size: 11px;
                font-weight: 600;
                cursor: grab;
                transition: background-color 0.15s ease, color 0.15s ease;
            }
            #${DOCK_ROOT_ID}.is-collapsed .fbe-dock-handle {
                width: 32px;
                height: 32px;
                font-size: 13px;
                color: #1f2329;
            }
            #${DOCK_ROOT_ID} .fbe-dock-handle:hover {
                background: #f2f3f5;
                color: #1f2329;
            }
            #${DOCK_ROOT_ID} .fbe-dock-items {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 4px;
                max-height: calc(100vh - 180px);
                overflow-y: auto;
                scrollbar-width: none;
            }
            #${DOCK_ROOT_ID} .fbe-dock-items[hidden] {
                display: none !important;
            }
            #${DOCK_ROOT_ID} .fbe-dock-items::-webkit-scrollbar {
                display: none;
            }
            #${DOCK_ROOT_ID} .fbe-dock-item {
                position: relative;
                display: grid;
                place-items: center;
                width: 34px;
                height: 34px;
                padding: 0;
                border: 1px solid transparent;
                border-radius: 8px;
                background: transparent;
                cursor: pointer;
                transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
            }
            #${DOCK_ROOT_ID} .fbe-dock-item:hover {
                background: #f2f3f5;
                border-color: #dee0e3;
            }
            #${DOCK_ROOT_ID} .fbe-dock-item.is-running {
                background: #eaf0ff;
                border-color: #3370ff;
                box-shadow: 0 0 0 1px rgba(51, 112, 255, 0.16);
            }
            #${DOCK_ROOT_ID} .fbe-dock-item.is-loading {
                opacity: 0.65;
                cursor: wait;
            }
            #${DOCK_ROOT_ID} .fbe-dock-icon {
                width: 22px;
                height: 22px;
                border-radius: 5px;
                object-fit: cover;
                pointer-events: none;
            }
            #${DOCK_ROOT_ID} .fbe-dock-mono {
                display: grid;
                place-items: center;
                width: 22px;
                height: 22px;
                border-radius: 5px;
                color: #ffffff;
                font-size: 12px;
                font-weight: 600;
                pointer-events: none;
            }
            #${DOCK_ROOT_ID} .fbe-dock-tooltip {
                position: absolute;
                top: 0;
                right: calc(100% + 8px);
                transform: translateY(-50%);
                padding: 4px 8px;
                border-radius: 6px;
                background: #1f2329;
                color: #ffffff;
                font-size: 11px;
                line-height: 1.35;
                white-space: nowrap;
                box-shadow: 0 4px 12px rgba(31, 35, 41, 0.22);
                opacity: 0;
                pointer-events: none;
                transition: opacity 0.12s ease;
                z-index: 2;
            }
            #${DOCK_ROOT_ID} .fbe-dock-tooltip.is-visible {
                opacity: 1;
            }
            #${DOCK_ROOT_ID}.is-left-edge .fbe-dock-tooltip {
                right: auto;
                left: calc(100% + 8px);
            }

            /* Injected favorite star on Feishu plugin cards */
            .fbe-plugin-star-wrap {
                display: inline-flex;
                align-items: center;
                margin-left: 4px;
                vertical-align: middle;
            }
            .fbe-plugin-star {
                display: inline-flex;
                align-items: center;
                padding: 1px 6px;
                border: 1px solid #dee0e3;
                border-radius: 5px;
                background: #ffffff;
                color: #646a73;
                font: 500 11px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
                white-space: nowrap;
                cursor: pointer;
                transition: all 0.15s ease;
            }
            .fbe-plugin-star:hover {
                border-color: #f5a623;
                color: #d48806;
                background: #fffbe6;
            }
            .fbe-plugin-star.is-favorite {
                border-color: #f5a623;
                color: #b37400;
                background: #fff7e6;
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
            pluginDockHandles?.syncRunningState?.();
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

        // Insert right after Feishu's search box wrapper if found, otherwise at the top of the panel
        const exactSearchWrap = panel.querySelector('.bitable-field-panel-search');
        let inserted = false;
        if (exactSearchWrap && exactSearchWrap.parentElement) {
            exactSearchWrap.insertAdjacentElement('afterend', bar);
            inserted = true;
        }
        const searchInput = !inserted && Array.from(panel.querySelectorAll('input')).find(
            input => FIELD_SEARCH_PLACEHOLDER_RE.test(input.getAttribute('placeholder') || '')
        );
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
    // Feature 4: 个人插件快捷栏（本地常驻可拖动图标栏）
    // =========================================================================

    const DOCK_MONO_COLORS = ['#3370ff', '#00b42a', '#ff7d00', '#722ed1', '#0fc6c2', '#f53f3f', '#165dff', '#3491fa'];

    function getPluginMonogram(name) {
        const cleaned = cleanText(name);
        const match = cleaned.match(/[\u4e00-\u9fa5A-Za-z0-9]/);
        return match ? match[0].toUpperCase() : '插';
    }

    function getPluginMonoColor(name) {
        let hash = 0;
        const text = String(name || '');
        for (let i = 0; i < text.length; i += 1) {
            hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
        }
        return DOCK_MONO_COLORS[Math.abs(hash) % DOCK_MONO_COLORS.length];
    }

    function createPluginIconVisual(favorite, classPrefix = 'fbe-dock') {
        const makeMono = () => {
            const mono = document.createElement('span');
            mono.className = `${classPrefix}-mono`;
            mono.style.backgroundColor = getPluginMonoColor(favorite.name);
            mono.textContent = getPluginMonogram(favorite.name);
            return mono;
        };
        if (favorite.iconUrl) {
            const img = document.createElement('img');
            img.className = `${classPrefix}-icon`;
            img.src = favorite.iconUrl;
            img.alt = favorite.name;
            img.draggable = false;
            img.addEventListener('error', () => {
                if (img.parentElement) img.replaceWith(makeMono());
            }, { once: true });
            return img;
        }
        return makeMono();
    }

    function mountPluginDock() {
        if (window.top !== window.self) return;
        if (document.getElementById(DOCK_ROOT_ID)) return;
        ensureStyles();

        const dock = document.createElement('div');
        dock.id = DOCK_ROOT_ID;
        dock.setAttribute('data-fbe-ui', '1');
        dock.setAttribute('role', 'toolbar');
        dock.setAttribute('aria-label', '个人插件快捷栏');

        const handle = document.createElement('button');
        handle.type = 'button';
        handle.className = 'fbe-dock-handle';

        const itemsWrap = document.createElement('div');
        itemsWrap.className = 'fbe-dock-items';

        const tooltipEl = document.createElement('div');
        tooltipEl.className = 'fbe-dock-tooltip';

        dock.append(handle, itemsWrap, tooltipEl);
        document.body.append(dock);

        let dockDrag = null;
        let suppressHandleClick = false;
        let hoveredKey = '';
        const itemButtons = new Map();

        function hideDockTooltip() {
            hoveredKey = '';
            tooltipEl.classList.remove('is-visible');
        }

        function showDockTooltip(btn, key, name) {
            hoveredKey = key;
            const runningKey = normalizePluginMatchKey(getRunningPluginName());
            const isRunning = Boolean(runningKey) && runningKey === key;
            tooltipEl.textContent = isRunning ? `${name}（点击关闭）` : name;
            const dockRect = dock.getBoundingClientRect();
            const btnRect = btn.getBoundingClientRect();
            tooltipEl.style.top = `${Math.round(btnRect.top - dockRect.top + btnRect.height / 2)}px`;
            tooltipEl.classList.add('is-visible');
        }

        function dockBounds() {
            return {
                maxLeft: Math.max(0, document.documentElement.clientWidth - dock.offsetWidth),
                maxTop: Math.max(0, document.documentElement.clientHeight - dock.offsetHeight),
            };
        }

        function updateTooltipSide() {
            const rect = dock.getBoundingClientRect();
            const isLeftEdge = rect.left + rect.width / 2 < (window.innerWidth || 1280) / 2;
            dock.classList.toggle('is-left-edge', isLeftEdge);
        }

        function moveDock(left, top, b = dockBounds()) {
            dock.style.left = `${clamp(left, b.maxLeft)}px`;
            dock.style.top = `${clamp(top, b.maxTop)}px`;
            updateTooltipSide();
        }

        function restoreDockPosition() {
            if (dockDrag || dock.hidden) return;
            const b = dockBounds();
            const hasSaved = dockPosition
                && typeof dockPosition.x === 'number'
                && typeof dockPosition.y === 'number';
            let left;
            let top;
            if (hasSaved) {
                left = b.maxLeft * dockPosition.x;
                top = b.maxTop * dockPosition.y;
            } else {
                const nativeRail = document.querySelector('.extension-market-v4-sidebar');
                const nativeRailVisible = nativeRail && isElementVisible(nativeRail) && nativeRail.getBoundingClientRect().width >= 20;
                const rightOffset = nativeRailVisible ? 62 : 14;
                left = Math.max(8, b.maxLeft - rightOffset);
                top = clamp(180, b.maxTop);
            }
            moveDock(left, top, b);
        }

        handle.addEventListener('pointerdown', (event) => {
            if (!event.isPrimary || event.button !== 0) return;
            suppressHandleClick = false;
            dockDrag = {
                pointerId: event.pointerId,
                x: event.clientX,
                y: event.clientY,
                left: dock.offsetLeft,
                top: dock.offsetTop,
                moved: false,
            };
            handle.setPointerCapture(event.pointerId);
        });

        handle.addEventListener('pointermove', (event) => {
            if (dockDrag?.pointerId !== event.pointerId) return;
            const dx = event.clientX - dockDrag.x;
            const dy = event.clientY - dockDrag.y;
            if (!dockDrag.moved && Math.hypot(dx, dy) < 5) return;
            dockDrag.moved = true;
            handle.style.cursor = 'grabbing';
            moveDock(dockDrag.left + dx, dockDrag.top + dy);
        });

        function finishDockDrag(event) {
            if (dockDrag?.pointerId !== event.pointerId) return;
            const { moved } = dockDrag;
            dockDrag = null;
            handle.style.cursor = 'grab';
            if (!moved) return;
            suppressHandleClick = true;
            if (event.type === 'pointerup') {
                const b = dockBounds();
                dockPosition = {
                    x: b.maxLeft ? dock.offsetLeft / b.maxLeft : 1,
                    y: b.maxTop ? dock.offsetTop / b.maxTop : 0.3,
                };
                writeStorage(DOCK_POSITION_KEY, dockPosition);
            }
            restoreDockPosition();
        }

        for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            handle.addEventListener(eventName, finishDockDrag);
        }

        handle.addEventListener('click', () => {
            if (suppressHandleClick) {
                suppressHandleClick = false;
                return;
            }
            dockCollapsed = !dockCollapsed;
            writeStorage(DOCK_COLLAPSED_KEY, dockCollapsed);
            renderDock();
        });

        function syncRunningState() {
            if (dock.hidden) return;
            const runningKey = normalizePluginMatchKey(getRunningPluginName());
            for (const [key, entry] of itemButtons) {
                const isRunning = Boolean(runningKey) && runningKey === key;
                const isLoading = Boolean(activeOpeningPluginKey) && activeOpeningPluginKey === key;
                entry.btn.classList.toggle('is-running', isRunning);
                entry.btn.classList.toggle('is-loading', isLoading);
                entry.btn.setAttribute('aria-pressed', String(isRunning));
                if (hoveredKey === key && tooltipEl.classList.contains('is-visible')) {
                    tooltipEl.textContent = isRunning ? `${entry.name}（点击关闭）` : entry.name;
                }
            }
        }

        function renderDock() {
            const visible = settings.pluginFavorites === true && pluginFavorites.length > 0;
            dock.hidden = !visible;
            if (!visible) {
                hideDockTooltip();
                return;
            }

            dock.classList.toggle('is-collapsed', dockCollapsed);
            itemsWrap.hidden = dockCollapsed;
            if (dockCollapsed) {
                hideDockTooltip();
                handle.textContent = `🧩${pluginFavorites.length}`;
                handle.title = `展开个人插件快捷栏（共 ${pluginFavorites.length} 个常用插件，可拖动）`;
                handle.setAttribute('aria-expanded', 'false');
            } else {
                handle.textContent = '⋮⋮';
                handle.title = '拖动可移动个人插件快捷栏，点击收起';
                handle.setAttribute('aria-expanded', 'true');
            }

            itemsWrap.innerHTML = '';
            itemButtons.clear();
            const runningKey = normalizePluginMatchKey(getRunningPluginName());

            for (const favorite of pluginFavorites) {
                const key = normalizePluginMatchKey(favorite.name);
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'fbe-dock-item';
                btn.dataset.pluginName = favorite.name;
                btn.setAttribute('aria-label', favorite.name);

                const visual = createPluginIconVisual(favorite, 'fbe-dock');
                const isRunning = Boolean(runningKey) && runningKey === key;

                btn.classList.toggle('is-running', isRunning);
                btn.classList.toggle('is-loading', activeOpeningPluginKey === key);
                btn.setAttribute('aria-pressed', String(isRunning));

                btn.append(visual);
                btn.addEventListener('pointerenter', () => showDockTooltip(btn, key, favorite.name));
                btn.addEventListener('pointerleave', hideDockTooltip);
                btn.addEventListener('focus', () => showDockTooltip(btn, key, favorite.name));
                btn.addEventListener('blur', hideDockTooltip);
                btn.addEventListener('click', async (event) => {
                    event.stopPropagation();
                    const res = await openFavoritePlugin(favorite);
                    if (res === 'opened') {
                        pluginUIHandles?.setStatus?.(`已打开插件「${favorite.name}」`);
                    } else if (res === 'closed') {
                        pluginUIHandles?.setStatus?.(`已关闭插件「${favorite.name}」`);
                    } else if (res === 'panel-closed') {
                        pluginUIHandles?.setStatus?.('未能自动展开飞书插件面板，请确认当前处于多维表格页面');
                    } else if (res === 'missing') {
                        pluginUIHandles?.setStatus?.(`未在飞书插件面板中找到「${favorite.name}」`);
                    }
                    syncRunningState();
                });

                itemsWrap.append(btn);
                itemButtons.set(key, { btn, name: favorite.name });
            }

            restoreDockPosition();
        }

        window.addEventListener('resize', restoreDockPosition);
        pluginDockHandles = {
            render: renderDock,
            restorePosition: restoreDockPosition,
            syncRunningState,
        };
        renderDock();
    }

    // =========================================================================
    // Feature 5: 迷你浮动入口 + 独立开关 + 一键检查更新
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
        let pluginCard = null;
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

        function createPluginFavoritesCard() {
            const card = document.createElement('div');
            card.className = 'fbe-plugin-card';

            const cardTitle = document.createElement('div');
            cardTitle.className = 'fbe-plugin-card-title';
            cardTitle.textContent = '🧩 个人插件快捷栏';

            const importBtn = document.createElement('button');
            importBtn.type = 'button';
            importBtn.className = 'fbe-plugin-import-btn';
            importBtn.textContent = '从「最近使用」一键导入';

            const listEl = document.createElement('div');
            listEl.className = 'fbe-plugin-list';

            const hintEl = document.createElement('div');
            hintEl.className = 'fbe-plugin-hint';
            hintEl.textContent = '仅保存在本地浏览器，不修改文档共享侧边栏，任意多维表（含他人/只读表）均可 1 键直达；也可在飞书插件面板点「☆ 收藏」加入。';

            const pluginStatusEl = document.createElement('div');
            pluginStatusEl.className = 'fbe-plugin-status';
            pluginStatusEl.setAttribute('role', 'status');

            function setPluginStatus(message) {
                pluginStatusEl.textContent = message || '';
            }

            importBtn.addEventListener('click', async (event) => {
                event.stopPropagation();
                setPluginStatus('正在读取飞书「最近使用」插件列表…');
                const res = await importRecentPluginsToFavorites();
                if (!res.ok) {
                    if (res.reason === 'panel-closed') {
                        setPluginStatus('未能自动展开飞书插件面板，请先手动点开右侧「插件」面板后再重试');
                    }
                    return;
                }
                if (res.totalCount === 0) {
                    setPluginStatus('当前「最近使用」列表为空，可在飞书插件面板点「☆ 收藏」添加');
                    return;
                }
                if (res.addedCount > 0) {
                    setPluginStatus(`已导入 ${res.addedCount} 个插件（共检测到 ${res.totalCount} 个），已在右侧快捷栏就绪`);
                } else if (res.updatedCount > 0) {
                    setPluginStatus(`已同步更新 ${res.updatedCount} 个插件图标，快捷栏已是最新`);
                } else {
                    setPluginStatus(`「最近使用」中的 ${res.totalCount} 个插件均已在快捷栏中`);
                }
            });

            function renderPluginFavorites() {
                importBtn.disabled = pluginImportRunning;
                importBtn.textContent = pluginImportRunning ? '正在读取最近使用…' : '从「最近使用」一键导入';
                listEl.innerHTML = '';
                if (pluginFavorites.length === 0) {
                    const empty = document.createElement('div');
                    empty.className = 'fbe-plugin-empty';
                    empty.textContent = '还没有常用插件，点上方按钮一键导入';
                    listEl.append(empty);
                    return;
                }
                pluginFavorites.forEach((favorite, index) => {
                    const row = document.createElement('div');
                    row.className = 'fbe-plugin-item';
                    row.dataset.pluginName = favorite.name;

                    const main = document.createElement('span');
                    main.className = 'fbe-plugin-item-main';
                    const iconEl = createPluginIconVisual(favorite, 'fbe-plugin-item');
                    const nameEl = document.createElement('span');
                    nameEl.className = 'fbe-plugin-name';
                    nameEl.textContent = favorite.name;
                    nameEl.title = favorite.name;
                    main.append(iconEl, nameEl);

                    const actions = document.createElement('span');
                    actions.className = 'fbe-plugin-item-actions';

                    const upBtn = document.createElement('button');
                    upBtn.type = 'button';
                    upBtn.className = 'fbe-plugin-mini-btn is-order';
                    upBtn.textContent = '↑';
                    upBtn.title = '上移';
                    upBtn.disabled = index === 0;
                    upBtn.addEventListener('click', (event) => {
                        event.stopPropagation();
                        const res = movePluginFavorite(pluginFavorites, favorite.name, -1);
                        if (res.moved) savePluginFavorites(res.list);
                    });

                    const downBtn = document.createElement('button');
                    downBtn.type = 'button';
                    downBtn.className = 'fbe-plugin-mini-btn is-order';
                    downBtn.textContent = '↓';
                    downBtn.title = '下移';
                    downBtn.disabled = index === pluginFavorites.length - 1;
                    downBtn.addEventListener('click', (event) => {
                        event.stopPropagation();
                        const res = movePluginFavorite(pluginFavorites, favorite.name, 1);
                        if (res.moved) savePluginFavorites(res.list);
                    });

                    const openActionBtn = document.createElement('button');
                    openActionBtn.type = 'button';
                    openActionBtn.className = 'fbe-plugin-mini-btn';
                    openActionBtn.textContent = '打开';
                    openActionBtn.title = '1 键打开或关闭该插件';
                    openActionBtn.addEventListener('click', async (event) => {
                        event.stopPropagation();
                        setPluginStatus(`正在打开「${favorite.name}」…`);
                        const res = await openFavoritePlugin(favorite);
                        if (res === 'opened') setPluginStatus(`已打开插件「${favorite.name}」`);
                        else if (res === 'closed') setPluginStatus(`已关闭插件「${favorite.name}」`);
                        else if (res === 'panel-closed') setPluginStatus('未能自动展开飞书插件面板，请先手动点开右侧「插件」面板后再重试');
                        else if (res === 'busy') setPluginStatus('正在切换插件，请稍候…');
                        else setPluginStatus(`未在插件面板中找到「${favorite.name}」`);
                    });

                    const removeBtn = document.createElement('button');
                    removeBtn.type = 'button';
                    removeBtn.className = 'fbe-plugin-mini-btn is-remove';
                    removeBtn.textContent = '移除';
                    removeBtn.addEventListener('click', (event) => {
                        event.stopPropagation();
                        const result = togglePluginFavorite(pluginFavorites, favorite.name);
                        savePluginFavorites(result.list);
                        setPluginStatus(`已移除插件「${favorite.name}」`);
                    });

                    actions.append(upBtn, downBtn, openActionBtn, removeBtn);
                    row.append(main, actions);
                    listEl.append(row);
                });
            }

            card.append(cardTitle, importBtn, listEl, hintEl, pluginStatusEl);
            pluginUIHandles = { render: renderPluginFavorites, setStatus: setPluginStatus };
            renderPluginFavorites();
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
                if (item.key === 'pluginFavorites') {
                    pluginCard = createPluginFavoritesCard();
                    list.append(pluginCard);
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
            if (pluginCard) {
                pluginCard.hidden = settings.pluginFavorites !== true;
            }
            pluginUIHandles?.render?.();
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
        if (settings.pluginFavorites) {
            schedulePluginStarScan();
            pluginDockHandles?.render?.();
        } else {
            document.querySelectorAll('.fbe-plugin-star-wrap, .fbe-plugin-star').forEach(el => el.remove());
            pluginDockHandles?.render?.();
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
        mountPluginDock();

        const bodyObserver = new MutationObserver((mutations) => {
            let needFieldScan = false;
            for (const mutation of mutations) {
                if (mutation.type !== 'childList') continue;
                for (const node of mutation.addedNodes) {
                    if (node.nodeType !== 1) continue;
                    if (node.id === UI_ROOT_ID || node.id === DOCK_ROOT_ID || node.id === MODAL_OVERLAY_ID) continue;
                    if (node.hasAttribute?.('data-fbe-ui')) continue;

                    if (settings.disableMentionNotify) {
                        scanMentionWrappers(node);
                    }
                    if (settings.pluginFavorites) {
                        schedulePluginStarScan();
                    }
                    needFieldScan = true;
                }
                if (mutation.removedNodes.length > 0 && enhancedPanels.size > 0) {
                    needFieldScan = true;
                }
                if (mutation.removedNodes.length > 0 && settings.pluginFavorites) {
                    schedulePluginStarScan();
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
        scanAndInjectPluginStars();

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
        setInterval(() => {
            checkViewChanged();
            pluginDockHandles?.syncRunningState?.();
        }, 1500);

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
            GM_addValueChangeListener(DOCK_POSITION_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                dockPosition = newVal;
                pluginDockHandles?.restorePosition?.();
            });
            GM_addValueChangeListener(DOCK_COLLAPSED_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                dockCollapsed = Boolean(newVal);
                pluginDockHandles?.render?.();
            });
            GM_addValueChangeListener(PLUGIN_FAVORITES_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                pluginFavorites = normalizePluginFavorites(newVal);
                pluginUIHandles?.render?.();
                pluginDockHandles?.render?.();
                updateInjectedPluginStars();
            });
        }
    }


    if (document.body) {
        installObserversAndListeners();
    } else {
        document.addEventListener('DOMContentLoaded', installObserversAndListeners, { once: true });
    }
})();
