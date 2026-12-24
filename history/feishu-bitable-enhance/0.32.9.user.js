// ==UserScript==
// @name         飞书多维表格增强助手
// @namespace    feishu-bitable-enhance.local
// @version      0.32.9
// @description  按整份多维表独立设置增强助手，所有子表与视图共用开关。支持新表默认设置，停用保留个人配置；新增「切页默认个人保存」开关（默认关闭），弹窗勾选需二次确认。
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
// @connect      10.11.0.40
// @updateURL   http://10.11.0.40:8123/userscripts/feishu-bitable-enhance.meta.js
// @downloadURL http://10.11.0.40:8123/userscripts/feishu-bitable-enhance.user.js
// ==/UserScript==

(() => {
    'use strict';

    const SCRIPT_ID = 'feishu-bitable-enhance';
    const SCRIPT_META_URL = `http://10.11.0.40:8123/userscripts/${SCRIPT_ID}.meta.js`;
    const SCRIPT_DOWNLOAD_URL = `http://10.11.0.40:8123/userscripts/${SCRIPT_ID}.user.js`;
    const FEEDBACK_FORM_URL = 'https://baili-pharm.feishu.cn/share/base/form/shrcncyDA1FxSkGkFMUfbES2N6b';
    const LOCAL_VERSION = typeof GM_info !== 'undefined' && GM_info?.script?.version
        ? String(GM_info.script.version)
        : '0.32.9';

    const SETTINGS_KEY = 'fbe_settings_v1'; // Keep the legacy backup field and leave the old installation untouched.
    const BASE_PREFERENCES_KEY = 'fbe_base_preferences_v2';
    const POSITION_KEY = 'fbe_launcher_position_v2';
    const PLUGIN_FAVORITES_KEY = 'fbe_plugin_favorites_v1';
    const FILTER_SNAPSHOTS_KEY = 'fbe_filter_snapshots_v1';
    const FILTER_CACHE_KEY = 'fbe_filter_cache_v1';
    const FILTER_HIDE_HIDDEN_FIELDS_KEY = 'fbe_filter_hide_hidden_fields_v1';
    const UPDATE_CHECK_STORAGE_KEY = 'fbe_update_check_v1';
    const PEOPLE_USAGE_KEY = 'fbe_recent_people_v1';
    const SHORTCUT_PLATFORM_KEY = 'fbe_shortcut_platform_v1';
    const FIELD_HELPER_EXPANDED_KEY = 'fbe_field_helper_expanded_v1';
    const RECORD_DRAWER_WIDTH_KEY = 'fbe_record_drawer_width_v1';
    const RECORD_PINNED_FIELDS_KEY = 'fbe_record_pinned_fields_v1';
    const RECORD_MARKS_KEY = 'fbe_record_marks_v1';
    const CELL_COLOR_MARKS_KEY = 'fbe_cell_color_marks_v1';
    const WORK_STATE_SNAPSHOTS_KEY = 'fbe_work_state_snapshots_v1';
    const SCHEMA_SNAPSHOTS_KEY = 'fbe_schema_snapshots_v1';
    const GROUP_COLLAPSE_KEY = 'fbe_group_collapse_v1';
    const UI_ROOT_ID = 'fbe-launcher-root';
    const MODAL_OVERLAY_ID = 'fbe-modal-overlay';
    const SCHEMA_DIFF_OVERLAY_ID = 'fbe-schema-diff-overlay';
    const CMD_OVERLAY_ID = 'fbe-cmd-overlay';
    const BACKUP_OVERLAY_ID = 'fbe-backup-overlay';
    const STYLE_ID = 'fbe-enhance-style';

    const DEFAULT_SETTINGS = Object.freeze({
        disableMentionNotify: true,
        viewGuard: true,
        autoSavePersonalViewOnLeave: false,
        fieldConfigOnlyVisible: true,
        pluginFavorites: true,
        textHoverPreview: true,
        recentPeopleFirst: true,
        filterSnapshots: true,
        filterOnlyVisibleFields: true,
        shortcutCheatSheet: true,
        excelMappingGuide: true,
        impactScopeHints: true,
        fieldTypeAssistant: true,
        recordDetailEnhance: true,
        recordMarks: true,
        cellColorMarks: true,
        workStateSnapshots: true,
        schemaExport: true,
        schemaDiff: true,
        globalCommandSearch: true,
        configBackup: true,
    });

    const FEATURE_LIST = [
        {
            key: 'disableMentionNotify',
            label: '人员默认不通知',
            hint: '自动取消人员字段下拉菜单的默认通知勾选',
            category: 'field',
            group: 'field-people',
        },
        {
            key: 'viewGuard',
            label: '公共视图防乱改',
            hint: '拦截公共视图保存确认；在「视图设置未保存」弹窗中隐藏「不保存」，提供绿色「个人保存」与红色「全局保存」',
            category: 'view',
            group: 'view-manage',
        },
        {
            key: 'autoSavePersonalViewOnLeave',
            label: '切页默认个人保存',
            hint: '切换页面遇到「视图设置未保存」时，自动保存为个人视图并放行切换，不再弹窗提醒（默认关闭）',
            category: 'view',
            group: 'view-manage',
        },
        {
            key: 'fieldConfigOnlyVisible',
            label: '字段配置只看显示',
            hint: '在字段配置弹窗中增加「只看显示字段」滑块开关',
            category: 'field',
            group: 'field-config',
            alwaysOn: true,
        },
        {
            key: 'pluginFavorites',
            label: '插件收藏置顶',
            hint: '收藏的插件置顶显示在插件面板「最近使用」最上方，不改共享侧边栏',
            category: 'personal',
            group: 'personal-plugins',
            iconTone: 'plugins',
        },
        {
            key: 'filterSnapshots',
            label: '我的筛选',
            hint: '仅保存筛选条件（留在飞书筛选面板内，不改动排序/分组或公共视图）',
            category: 'view',
            group: 'view-filter',
        },
        {
            key: 'filterOnlyVisibleFields',
            label: '筛选字段只看显示',
            hint: '筛选条件选择字段时，下拉仅列出当前视图可见字段（支持搜索）',
            category: 'view',
            group: 'view-filter',
            alwaysOn: true,
        },
        {
            key: 'textHoverPreview',
            label: '长文本悬停预览',
            hint: '鼠标悬停在被截断的文字上时，浮窗显示完整内容',
            category: 'view',
            group: 'view-reading',
        },
        {
            key: 'recentPeopleFirst',
            label: '人员常用置顶',
            hint: '置顶常用姓名，点击填入搜索，再核对部门并选择本人',
            category: 'field',
            group: 'field-people',
        },
        {
            key: 'shortcutCheatSheet',
            label: '快捷键速查',
            hint: '菜单标题右侧 ⌨ 按钮或 Alt + / 呼出多维表格快捷键速查面板',
            category: 'tools',
            group: 'tools-guide',
        },
        {
            key: 'excelMappingGuide',
            label: 'Excel 功能对照',
            hint: '在 ⌨ 速查面板中提供 Excel → 多维表格对照与入口定位',
            category: 'tools',
            group: 'tools-guide',
        },
        {
            key: 'impactScopeHints',
            label: '操作影响范围提示',
            hint: '在菜单项旁用轻量徽标提示影响整表、共享视图还是仅自己可见',
            category: 'tools',
            group: 'tools-guide',
        },
        {
            key: 'fieldTypeAssistant',
            label: '字段类型选择助手',
            hint: '在新增字段弹窗中按用途本地推荐合适字段类型',
            category: 'field',
            group: 'field-config',
        },
        {
            key: 'recordDetailEnhance',
            label: '记录详情增强',
            hint: '记录抽屉支持隐藏空字段、常用字段置顶、搜索、记住宽度与上下翻条',
            category: 'view',
            group: 'view-reading',
        },
        {
            key: 'recordMarks',
            label: '记录个人标记',
            hint: '在表格行上右键即可直接打 ⭐/🚩/❓/📝 标记（也支持在详情顶部标记），行左侧实时显示徽标',
            category: 'personal',
            group: 'personal-marks',
        },
        {
            key: 'cellColorMarks',
            label: '表格颜色标记',
            hint: '类似 Excel：右键单元格/行号/列头即可给单元格、整行或整列填色（仅本地半透明高亮，不改原数据）',
            category: 'personal',
            group: 'personal-marks',
        },
        {
            key: 'workStateSnapshots',
            label: '视图设置',
            hint: '在工具栏「视图设置」按钮中保存/应用/删除保存视图，支持应用到全局与撤销',
            category: 'view',
            group: 'view-manage',
        },
        {
            key: 'schemaExport',
            label: '表头复制',
            hint: '复制表头到多维表（带完整字段结构，可粘贴导入）或 Excel（尝试携带格式）',
            category: 'tools',
            group: 'tools-schema',
            iconTone: 'pro',
        },
        {
            key: 'schemaDiff',
            label: '结构变更记录',
            hint: '仅对比字段结构变更（自动留最近 10 次 + 手动基线长期保留，不恢复视图筛选）',
            category: 'tools',
            group: 'tools-schema',
            iconTone: 'pro',
        },
        {
            key: 'globalCommandSearch',
            label: '全局命令搜索',
            hint: '按 Alt + K 或点入口统一搜索功能、数据表、视图、字段与个人标记',
            category: 'tools',
            group: 'tools-guide',
        },
        {
            key: 'configBackup',
            label: '配置导入导出',
            hint: '导出/导入本地全部开关、收藏、标记、别名、快照与历史（JSON 文件）',
            category: 'tools',
            group: 'tools-backup',
            alwaysOn: true,
        },
    ];

    const FEATURE_CATEGORIES = [
        { key: 'view', label: '视图' },
        { key: 'field', label: '字段' },
        { key: 'personal', label: '个人' },
        { key: 'tools', label: '工具' },
    ];

    const FEATURE_GROUPS = Object.freeze([
        { key: 'view-manage', category: 'view', label: '视图与保护' },
        { key: 'view-filter', category: 'view', label: '筛选增强' },
        { key: 'view-reading', category: 'view', label: '阅读与详情' },
        { key: 'field-config', category: 'field', label: '字段管理' },
        { key: 'field-people', category: 'field', label: '人员字段' },
        { key: 'personal-marks', category: 'personal', label: '标记与填色' },
        { key: 'personal-plugins', category: 'personal', label: '我的插件' },
        { key: 'tools-guide', category: 'tools', label: '检索与速查' },
        { key: 'tools-schema', category: 'tools', label: '表结构' },
        { key: 'tools-backup', category: 'tools', label: '备份与迁移', alwaysOn: true },
    ]);

    const FEATURE_PRESETS = Object.freeze([
        {
            key: 'lite',
            label: '精简模式',
            shortLabel: '精简',
            audience: 'Excel 迁移者 / 新员工',
            keys: Object.freeze([
                'viewGuard',
                'filterOnlyVisibleFields',
                'textHoverPreview',
                'shortcutCheatSheet',
                'excelMappingGuide',
                'impactScopeHints',
                'fieldTypeAssistant',
                'recordDetailEnhance',
                'recordMarks',
            ]),
        },
        {
            key: 'standard',
            label: '标准模式',
            shortLabel: '标准',
            audience: '日常业务人员（新用户默认）',
            keys: Object.freeze([
                'viewGuard',
                'filterSnapshots',
                'filterOnlyVisibleFields',
                'textHoverPreview',
                'shortcutCheatSheet',
                'impactScopeHints',
                'recordDetailEnhance',
                'recordMarks',
                'workStateSnapshots',
                'globalCommandSearch',
            ]),
        },
        {
            key: 'pro',
            label: '专业模式',
            shortLabel: '专业',
            audience: '多维表搭建者 / 管理员',
            keys: Object.freeze([
                'viewGuard',
                'fieldConfigOnlyVisible',
                'filterSnapshots',
                'filterOnlyVisibleFields',
                'textHoverPreview',
                'shortcutCheatSheet',
                'impactScopeHints',
                'recordDetailEnhance',
                'recordMarks',
                'workStateSnapshots',
                'schemaExport',
                'schemaDiff',
                'globalCommandSearch',
            ]),
        },
    ]);

    const NEW_USER_DEFAULT_PRESET = 'standard';

    function buildPresetSettings(presetKey) {
        const preset = FEATURE_PRESETS.find(p => p.key === presetKey) || FEATURE_PRESETS.find(p => p.key === NEW_USER_DEFAULT_PRESET);
        const onSet = new Set(preset ? preset.keys : []);
        const out = {};
        for (const key of Object.keys(DEFAULT_SETTINGS)) {
            out[key] = onSet.has(key);
        }
        return out;
    }

    function detectActivePreset(currentSettings) {
        const norm = normalizeSettings(currentSettings);
        for (const preset of FEATURE_PRESETS) {
            const target = buildPresetSettings(preset.key);
            let same = true;
            for (const key of Object.keys(DEFAULT_SETTINGS)) {
                if (norm[key] !== target[key]) {
                    same = false;
                    break;
                }
            }
            if (same) return preset.key;
        }
        return 'custom';
    }

    function diffPresetSettings(currentSettings, presetKey) {
        const preset = FEATURE_PRESETS.find(p => p.key === presetKey);
        if (!preset) return null;
        const cur = normalizeSettings(currentSettings);
        const next = buildPresetSettings(preset.key);
        const toEnable = [];
        const toDisable = [];
        let unchangedCount = 0;
        for (const item of FEATURE_LIST) {
            if (!cur[item.key] && next[item.key]) toEnable.push(item);
            else if (cur[item.key] && !next[item.key]) toDisable.push(item);
            else unchangedCount += 1;
        }
        return { preset, nextSettings: next, toEnable, toDisable, unchangedCount };
    }

    function resolveInitialSettings(storedRaw) {
        if (storedRaw && typeof storedRaw === 'object' && !Array.isArray(storedRaw)) {
            return normalizeSettings(storedRaw);
        }
        return buildPresetSettings(NEW_USER_DEFAULT_PRESET);
    }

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

    function getLocalDateKey(input = new Date()) {
        const date = input instanceof Date ? input : new Date(input);
        if (!date || Number.isNaN(date.getTime())) return '';
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    function resolveUpdateCheckStatus(remoteVersion, localVersion) {
        const remote = cleanText(remoteVersion || '');
        if (!remote) return { status: 'error', remoteVersion: '' };
        if (!localVersion || compareScriptVersions(remote, localVersion) > 0) {
            return { status: 'update', remoteVersion: remote };
        }
        return { status: 'latest', remoteVersion: remote };
    }

    function normalizeUpdateCheckCache(raw) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        const status = raw.status === 'update' || raw.status === 'latest' || raw.status === 'error'
            ? raw.status
            : '';
        if (!status) return null;
        const date = typeof raw.date === 'string' ? raw.date : '';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
        return {
            date,
            status,
            remoteVersion: cleanText(raw.remoteVersion || '').slice(0, 40),
            checkedAt: Number(raw.checkedAt) || 0,
        };
    }

    function resolveCachedUpdateBadgeStatus(cached, localVersion) {
        const normalized = normalizeUpdateCheckCache(cached);
        if (!normalized || normalized.status === 'error' || !normalized.remoteVersion) return null;
        return resolveUpdateCheckStatus(normalized.remoteVersion, localVersion);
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

    // Legacy flat feature flags become the template. Each Base takes a copy once.
    function normalizeBaseProfile(raw) {
        const flags = resolveInitialSettings(raw?.flags);
        for (const item of FEATURE_LIST) if (item.alwaysOn) flags[item.key] = true;
        return { enabled: raw?.enabled !== false, flags };
    }

    function normalizeBasePreferences(raw) {
        const defaults = normalizeBaseProfile(raw?.defaults || { flags: raw });
        const bases = Object.create(null);
        if (isPlainObject(raw?.bases)) {
            for (const [key, profile] of Object.entries(raw.bases)) {
                if (/^base:[a-zA-Z0-9_-]+$/.test(key) && isPlainObject(profile)) {
                    bases[key] = normalizeBaseProfile(profile);
                }
            }
        }
        return { defaults, bases };
    }

    function effectiveBaseFlags(profile) {
        if (profile.enabled) return { ...profile.flags };
        return Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map(key => [key, false]));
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

    function parseColorLuminanceWithAlpha(color) {
        const raw = String(color || '').trim().toLowerCase();
        if (!raw || raw === 'transparent') return null;
        const rgba = raw.match(/rgba\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d*(?:\.\d+)?)\s*\)/i);
        if (rgba) {
            const alpha = Number(rgba[4]);
            if (!Number.isFinite(alpha) || alpha <= 0.05) return null;
            return 0.299 * Number(rgba[1]) + 0.587 * Number(rgba[2]) + 0.114 * Number(rgba[3]);
        }
        const rgb = raw.match(/rgb\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)/i);
        if (rgb) {
            return 0.299 * Number(rgb[1]) + 0.587 * Number(rgb[2]) + 0.114 * Number(rgb[3]);
        }
        const hex = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
        if (hex) {
            const h = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1];
            const r = parseInt(h.slice(0, 2), 16);
            const g = parseInt(h.slice(2, 4), 16);
            const b = parseInt(h.slice(4, 6), 16);
            return 0.299 * r + 0.587 * g + 0.114 * b;
        }
        return null;
    }

    const FEISHU_THEME_ATTRS = ['data-theme', 'data-lark-theme', 'theme-mode', 'data-color-mode', 'data-dark-mode', 'data-semi-theme'];
    const FEISHU_DARK_CLASS_RE = /(?:^|\s)(?:dark|theme-dark|lark-dark|ud__theme--dark|semi-always-dark|is-dark|dark-mode)(?:\s|$)/i;
    const FEISHU_LIGHT_CLASS_RE = /(?:^|\s)(?:light|theme-light|lark-light|ud__theme--light|semi-always-light|is-light|light-mode)(?:\s|$)/i;

    function resolveThemeFromSignals({ attrs = [], classes = [], bgColors = [] } = {}) {
        for (const raw of attrs) {
            const v = String(raw || '').trim().toLowerCase();
            if (!v) continue;
            if (v === 'dark' || (v.includes('dark') && !v.includes('light'))) return 'dark';
            if (v === 'light' || (v.includes('light') && !v.includes('dark'))) return 'light';
        }
        for (const cls of classes) {
            const s = String(cls || '');
            if (FEISHU_DARK_CLASS_RE.test(s)) return 'dark';
            if (FEISHU_LIGHT_CLASS_RE.test(s)) return 'light';
        }
        for (const bg of bgColors) {
            const lum = parseColorLuminanceWithAlpha(bg);
            if (lum === null) continue;
            if (lum < 115) return 'dark';
            if (lum > 165) return 'light';
        }
        return 'light';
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
            if (/^(字段配置|字段管理|管理字段|只看显示(?:字段)?|固定列|冻结列|Customize Field|Field configuration|Manage fields|Freeze)$/i.test(text)) return true;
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

    const FIELD_PANEL_EXCLUDE_SELECTOR = '.bitable-drawer-card, .card-modal-body-wrap, .bitable-user-editor-selector, .ud-user-panel-container, .larkw-data-panel, .bitable-field-value-editor-wrapper';

    /**
     * Check whether an element is Feishu Bitable's "字段配置" popover panel.
     */
    function isFieldConfigPanel(el) {
        if (!el || el.nodeType !== 1) return false;
        if (el.id === UI_ROOT_ID || el.closest?.(`#${UI_ROOT_ID}`) || el.closest?.(`#${MODAL_OVERLAY_ID}`)) {
            return false;
        }
        if (el.matches?.(FIELD_PANEL_EXCLUDE_SELECTOR) || el.closest?.(FIELD_PANEL_EXCLUDE_SELECTOR)) {
            return false;
        }
        if (el.querySelector?.('.ud-user-panel-container, .larkw-data-panel')) {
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
            if (el.closest?.(FIELD_PANEL_EXCLUDE_SELECTOR) || el.querySelector?.('.ud-user-panel-container, .larkw-data-panel')) continue;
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

            const hasClear = /(?:^|\s)(清除|重置|恢复默认|取消修改|Clear|Discard|Reset)(?:\s|$)/i.test(barText)
                || Array.from(bar.querySelectorAll?.('button, [role="button"], span, a, div') || []).some(
                    el => el !== clickable && /^(清除|重置|Clear|Discard|Reset)$/i.test(cleanText(el.textContent))
                );

            const hasViewChangeText = /(你(调整|修改|更改|改变)了|已(调整|修改|更改)|排序|筛选|分组|字段配置|视图配置|行高|冻结|条件格式|视图|adjusted|changed|modified|updated|sort|filter|group|field|view)/i.test(barText);

            if (hasClear && hasViewChangeText) {
                const summary = cleanText(
                    barText
                        .replace(/清除/g, '')
                        .replace(/保存视图|保存更改|保存修改|保存/g, '')
                        .replace(/(?:Clear|Discard|Reset)/gi, '')
                        .replace(/(?:Save View|Save Changes|Save)/gi, '')
                        .replace(/^(?:Configured|Adjusted|Changed)\s*[:：]\s*/i, '')
                ) || '视图配置调整';
            return {
                summary,
                clickable,
                bar,
                isFilter: /筛选|Filter/i.test(barText),
            };
        }
        bar = bar.parentElement;
        up += 1;
    }
    return null;
}

    const UNSAVED_VIEW_DIALOG_ATTR = 'data-fbe-unsaved-view-dialog';
    const UNSAVED_DISCARD_HIDDEN_ATTR = 'data-fbe-unsaved-discard-hidden';
    const UNSAVED_SAVE_DANGER_ATTR = 'data-fbe-unsaved-save-danger';
    const UNSAVED_AUTO_HANDLED_ATTR = 'data-fbe-unsaved-auto-handled';
    const UNSAVED_AUTO_HIDING_ATTR = 'data-fbe-unsaved-auto-hiding';
    const UNSAVED_VIEW_SAVE_TITLE = '保存后会同步覆盖当前公共视图并影响全员，请慎重操作';

    function isUnsavedViewSettingsDialog(dialogEl) {
        if (!dialogEl || dialogEl.nodeType !== 1) return false;
        if (dialogEl.id === UI_ROOT_ID || dialogEl.id === MODAL_OVERLAY_ID) return false;
        if (dialogEl.closest?.(`#${UI_ROOT_ID}, #${MODAL_OVERLAY_ID}, [data-fbe-ui="1"]`)) return false;
        const text = cleanText(dialogEl.textContent || '');
        if (!text || text.length > 600) return false;
        const hasTitle = /(视图设置未保存|Unsaved\s+view\s+settings|View\s+settings\s+not\s+saved)/i.test(text);
        const hasBody = /(未保存的视图设置|存在未保存的视图|是否保存|unsaved\s+view\s+settings)/i.test(text);
        if (!hasTitle || !hasBody) return false;
        const { saveBtn } = findUnsavedViewDialogButtons(dialogEl);
        return Boolean(saveBtn);
    }

    function findUnsavedViewDialogButtons(dialogEl) {
        if (!dialogEl || typeof dialogEl.querySelectorAll !== 'function') {
            return { discardBtn: null, saveBtn: null };
        }
        let discardBtn = null;
        let saveBtn = null;
        const buttons = dialogEl.querySelectorAll('button, [role="button"]');
        for (const btn of buttons) {
            if (!btn || btn.closest?.('[data-fbe-ui="1"]')) continue;
            const label = cleanText(btn.textContent || '');
            if (!discardBtn && /^(不保存|Don['’]t\s*save|Discard)$/i.test(label)) {
                discardBtn = btn;
            } else if (!saveBtn && (btn.hasAttribute?.(UNSAVED_SAVE_DANGER_ATTR) || /^(保存|全局保存|保存视图|保存更改|保存修改|Save)$/i.test(label))) {
                saveBtn = btn;
            }
            if (discardBtn && saveBtn) break;
        }
        return { discardBtn, saveBtn };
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

    // -------------------------------------------------------------------------
    // Hover preview, recent people and filter snapshot helpers (pure, unit-tested)
    // -------------------------------------------------------------------------

    function estimatePreviewTextWidth(text) {
        let width = 0;
        for (const ch of String(text ?? '')) {
            const code = ch.codePointAt(0);
            if (ch === '\t') width += 28;
            else if (ch === ' ') width += 4.5;
            else if (
                (code >= 0x1100 && code <= 0x115f)
                || (code >= 0x2e80 && code <= 0xa4cf)
                || (code >= 0xac00 && code <= 0xd7a3)
                || (code >= 0xf900 && code <= 0xfaff)
                || (code >= 0xfe30 && code <= 0xfe6f)
                || (code >= 0xff00 && code <= 0xff60)
                || (code >= 0xffe0 && code <= 0xffe6)
            ) width += 14;
            else if (/[A-Z0-9]/.test(ch)) width += 8.4;
            else if (/[ilI.,:;!'|]/.test(ch)) width += 4;
            else width += 7.2;
        }
        return width;
    }

    function shouldShowHoverPreview(text, cellWidth) {
        const raw = String(text ?? '');
        if (!raw.trim()) return false;
        if (raw.includes('\n')) return true;
        const cleaned = cleanText(raw);
        if (!cleaned) return false;
        if (cleaned.length > 80) return true;
        const available = Math.max(40, (Number(cellWidth) || 180) - 18);
        return estimatePreviewTextWidth(cleaned) > available;
    }

    function normalizePeopleUsage(raw) {
        const result = {};
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
        for (const [rawKey, rawValue] of Object.entries(raw)) {
            const value = rawValue && typeof rawValue === 'object' ? rawValue : {};
            const name = cleanText(value.name ?? rawKey).slice(0, 80);
            if (!name) continue;
            const key = normalizePluginMatchKey(name);
            if (!key) continue;
            const count = Math.max(0, Math.min(9999, Number(value.count) || 0));
            const lastUsed = Number.isFinite(Number(value.lastUsed)) ? Number(value.lastUsed) : 0;
            const avatar = cleanText(value.avatar ?? '');
            const existing = result[key];
            if (existing) {
                existing.count = Math.min(9999, existing.count + count);
                if (lastUsed > existing.lastUsed) existing.lastUsed = lastUsed;
                if (avatar && !existing.avatar) existing.avatar = avatar;
            } else {
                result[key] = {
                    name,
                    avatar: /^https?:\/\//i.test(avatar) ? avatar.slice(0, 500) : '',
                    count,
                    lastUsed,
                };
            }
        }
        return result;
    }

    function recordPersonUsage(raw, person, now = Date.now()) {
        const usage = normalizePeopleUsage(raw);
        const name = cleanText(person?.name).slice(0, 80);
        if (!name) return usage;
        const key = normalizePluginMatchKey(name);
        const existing = usage[key];
        const avatarRaw = cleanText(person?.avatar ?? '');
        const avatar = /^https?:\/\//i.test(avatarRaw) ? avatarRaw.slice(0, 500) : '';
        if (existing) {
            existing.name = name;
            existing.count = Math.min(9999, existing.count + 1);
            existing.lastUsed = now;
            if (avatar) existing.avatar = avatar;
        } else {
            usage[key] = { name, avatar, count: 1, lastUsed: now };
        }
        const entries = Object.entries(usage);
        if (entries.length > 200) {
            entries.sort((a, b) => (b[1].count - a[1].count) || (b[1].lastUsed - a[1].lastUsed));
            return Object.fromEntries(entries.slice(0, 200));
        }
        return usage;
    }

    function getTopRecentPeople(raw, limit = 5) {
        const usage = normalizePeopleUsage(raw);
        return Object.values(usage)
            .filter(item => item.name && item.count > 0)
            .sort((a, b) => (b.count - a.count) || (b.lastUsed - a.lastUsed) || a.name.localeCompare(b.name))
            .slice(0, Math.max(0, Number(limit) || 5));
    }

    const FILTER_OPERATOR_LABELS = Object.freeze({
        is: '等于',
        isNot: '不等于',
        contains: '包含',
        doesNotContain: '不包含',
        isEmpty: '为空',
        isNotEmpty: '不为空',
        isGreater: '大于',
        isGreaterEqual: '大于等于',
        isLess: '小于',
        isLessEqual: '小于等于',
        intersects: '包含任一',
        doesNotIntersect: '不包含任一',
    });

    // 日期筛选条件的取值在内部是英文关键字（如 Today / TheLastWeek），界面上实际显示中文。
    const DATE_KEYWORD_LABELS = Object.freeze({
        ExactDate: '具体日期',
        Today: '今天',
        Tomorrow: '明天',
        Yesterday: '昨天',
        CurrentWeek: '本周',
        LastWeek: '上周',
        CurrentMonth: '本月',
        LastMonth: '上个月',
        TheLastWeek: '过去七天内',
        TheNextWeek: '未来七天内',
        TheLastMonth: '过去三十天内',
        TheNextMonth: '未来三十天内',
    });

    function formatExactDateValue(raw) {
        const ms = Number(raw);
        if (!Number.isFinite(ms)) return '';
        const date = new Date(ms);
        if (Number.isNaN(date.getTime())) return '';
        const pad = (n) => String(n).padStart(2, '0');
        return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
    }

    // 单选 / 多选字段的筛选条件里存的是选项 ID（如 optXXXX），展示时需要映射回选项名称；
    // 快照本身仍保留原始 ID，确保套用时能正确还原筛选条件。
    function getFilterOptionLabelMap(fieldMeta) {
        const map = new Map();
        if (!fieldMeta || typeof fieldMeta !== 'object') return map;
        const property = fieldMeta.property || fieldMeta._property || {};
        const optionLists = [property.options, fieldMeta.options];
        for (const options of optionLists) {
            if (!Array.isArray(options)) continue;
            for (const opt of options) {
                if (!opt || typeof opt !== 'object') continue;
                const id = cleanText(opt.id ?? opt.optionId ?? opt.option_id ?? '');
                const name = cleanText(opt.name ?? opt.text ?? opt.label ?? opt.title ?? '');
                if (id && name) map.set(id, name);
            }
        }
        return map;
    }

    function resolveFilterOptionLabel(value, optionMap) {
        if (value == null) return '';
        if (typeof value === 'string') {
            const key = value.trim();
            return optionMap.get(key) || key;
        }
        if (typeof value === 'number') {
            const key = String(value);
            return optionMap.get(key) || key;
        }
        if (typeof value === 'object') {
            for (const key of ['text', 'name', 'title']) {
                if (typeof value[key] === 'string') {
                    const text = cleanText(value[key]);
                    return optionMap.get(text) || text;
                }
            }
            const idCandidates = [value.id, value.optionId, value.option_id, value.value];
            for (const candidate of idCandidates) {
                if (candidate == null) continue;
                const key = cleanText(candidate);
                if (key && optionMap.has(key)) return optionMap.get(key);
            }
            if (value.value != null) return cleanText(value.value);
            return '';
        }
        return cleanText(value);
    }

    function describeFilterConditionValue(cond, joiner = '、', fieldMeta = null) {
        const rawValue = cond?.value;
        const optionMap = getFilterOptionLabelMap(fieldMeta);
        const keyword = Array.isArray(rawValue) ? cleanText(rawValue[0]) : cleanText(rawValue);
        const label = DATE_KEYWORD_LABELS[keyword];
        if (label) {
            if (keyword === 'ExactDate') {
                const exact = Array.isArray(rawValue) ? formatExactDateValue(rawValue[1]) : '';
                return exact ? `${label}（${exact}）` : label;
            }
            return label;
        }
        if (Array.isArray(rawValue)) {
            return rawValue.map(v => {
                if (v == null) return '';
                if (typeof v === 'object') {
                    const resolved = resolveFilterOptionLabel(v, optionMap);
                    if (resolved) return resolved;
                    try { return JSON.stringify(v); } catch { return ''; }
                }
                return resolveFilterOptionLabel(v, optionMap);
            }).filter(Boolean).join(joiner);
        }
        if (rawValue && typeof rawValue === 'object') {
            return resolveFilterOptionLabel(rawValue, optionMap);
        }
        if (rawValue != null) return resolveFilterOptionLabel(rawValue, optionMap);
        return '';
    }

    function sanitizeFilterInfoSnapshot(filterInfo) {
        if (!filterInfo || typeof filterInfo !== 'object') {
            return { conjunction: 'and', conditions: [] };
        }
        const conditions = [];
        for (const cond of Array.isArray(filterInfo.conditions) ? filterInfo.conditions : []) {
            if (!cond || typeof cond !== 'object' || !cond.fieldId) continue;
            let copy;
            try { copy = JSON.parse(JSON.stringify(cond)); } catch { continue; }
            delete copy.conditionId;
            conditions.push(copy);
        }
        return {
            conjunction: filterInfo.conjunction === 'or' ? 'or' : 'and',
            conditions,
        };
    }

    function filterConditionLines(conditions, fieldNameById = {}, fieldMetaById = null) {
        const parts = [];
        for (const cond of Array.isArray(conditions) ? conditions : []) {
            if (!cond || typeof cond !== 'object') continue;
            const fieldName = cleanText(fieldNameById?.[cond.fieldId] || cond.fieldId || '');
            const opLabel = FILTER_OPERATOR_LABELS[cond.operator] || cleanText(cond.operator || '');
            const fieldMeta = fieldMetaById && typeof fieldMetaById === 'object'
                ? fieldMetaById[cond.fieldId] || null
                : null;
            const valueText = describeFilterConditionValue(cond, ',', fieldMeta);
            const piece = [fieldName, opLabel, valueText].filter(Boolean).join(' ');
            if (piece) parts.push(piece);
        }
        return parts;
    }

    // Structured condition parts for rendering: field / operator / value are styled separately.
    function filterConditionParts(conditions, fieldNameById = {}, deletedFieldIds = null, fieldMetaById = null) {
        const parts = [];
        for (const cond of Array.isArray(conditions) ? conditions : []) {
            if (!cond || typeof cond !== 'object') continue;
            const field = cleanText(fieldNameById?.[cond.fieldId] || cond.fieldId || '');
            const operator = FILTER_OPERATOR_LABELS[cond.operator] || cleanText(cond.operator || '');
            const fieldMeta = fieldMetaById && typeof fieldMetaById === 'object'
                ? fieldMetaById[cond.fieldId] || null
                : null;
            const value = describeFilterConditionValue(cond, '、', fieldMeta);
            if (!field && !operator && !value) continue;
            parts.push({
                fieldId: cleanText(cond.fieldId || ''),
                field,
                operator,
                value,
                deleted: Boolean(deletedFieldIds && deletedFieldIds.has(cond.fieldId)),
            });
        }
        return parts;
    }

    function summarizeFilterSnapshot(conditions, fieldNameById = {}, fieldMetaById = null) {
        const summary = filterConditionLines(conditions, fieldNameById, fieldMetaById).join(' · ');
        if (!summary) return '筛选快照';
        return summary.length > 60 ? `${summary.slice(0, 57)}…` : summary;
    }

    // 老快照没有存字段名，但名称本身就是「字段 运算符 取值 · …」拼出来的，
    // 字段被删除后可以从名称里把当时的字段名还原出来。
    function parseSnapshotFieldNames(name, conditions) {
        const text = cleanText(name || '');
        const list = Array.isArray(conditions) ? conditions : [];
        if (!text || list.length === 0) return null;
        const segments = text.split(' · ');
        // 取值里含有分隔符时无法安全对齐，整体放弃。
        if (segments.length > list.length) return null;
        const out = {};
        for (let index = 0; index < segments.length; index += 1) {
            const fieldId = list[index]?.fieldId;
            if (!fieldId) return null;
            const segment = segments[index];
            let cut = -1;
            for (const label of Object.values(FILTER_OPERATOR_LABELS)) {
                const pos = segment.indexOf(` ${label} `);
                if (pos > 0 && (cut < 0 || pos < cut)) cut = pos;
            }
            // 被截断或格式不符：剩余条件不再猜测。
            if (cut < 0) break;
            const fieldName = cleanText(segment.slice(0, cut));
            if (!fieldName) break;
            out[fieldId] = fieldName;
        }
        return Object.keys(out).length > 0 ? out : null;
    }

    function resolveSnapshotFieldNames(snapshot) {
        const conditions = Array.isArray(snapshot?.filterInfo?.conditions) ? snapshot.filterInfo.conditions : [];
        const stored = snapshot?.fieldNames && typeof snapshot.fieldNames === 'object' && !Array.isArray(snapshot.fieldNames)
            ? snapshot.fieldNames
            : {};
        const parsed = parseSnapshotFieldNames(snapshot?.name, conditions) || {};
        const out = {};
        for (const cond of conditions) {
            const fieldId = cond?.fieldId;
            if (!fieldId) continue;
            const fieldName = cleanText(stored[fieldId] || parsed[fieldId] || '');
            if (fieldName) out[fieldId] = fieldName;
        }
        return out;
    }

    function normalizeFilterSnapshots(raw) {
        const result = [];
        const seenIds = new Set();
        for (const item of Array.isArray(raw) ? raw : []) {
            if (!item || typeof item !== 'object') continue;
            const filterInfo = sanitizeFilterInfoSnapshot(item.filterInfo);
            if (filterInfo.conditions.length === 0) continue;
            let id = cleanText(item.id || '') || `fs_${result.length + 1}`;
            while (seenIds.has(id)) id = `${id}_${result.length + 1}`;
            seenIds.add(id);
            const name = cleanText(item.name || '').slice(0, 80) || summarizeFilterSnapshot(filterInfo.conditions);
            const tableKey = cleanText(item.tableKey || '').slice(0, 160);
            const tableId = cleanText(item.tableId || '').slice(0, 80);
            const tableName = cleanText(item.tableName || '').slice(0, 80);
            const accountKey = cleanText(item.accountKey || '').slice(0, 80);
            const fieldNames = {};
            if (item.fieldNames && typeof item.fieldNames === 'object' && !Array.isArray(item.fieldNames)) {
                for (const [key, value] of Object.entries(item.fieldNames)) {
                    const fieldId = cleanText(key);
                    const fieldName = cleanText(value).slice(0, 80);
                    if (!fieldId || !fieldName) continue;
                    fieldNames[fieldId] = fieldName;
                    if (Object.keys(fieldNames).length >= 60) break;
                }
            }
            const entry = {
                id: id.slice(0, 120),
                name,
                createdAt: Number.isFinite(Number(item.createdAt)) ? Number(item.createdAt) : 0,
                filterInfo,
            };
            if (tableKey) entry.tableKey = tableKey;
            if (tableId) entry.tableId = tableId;
            if (tableName) entry.tableName = tableName;
            if (accountKey) entry.accountKey = accountKey;
            if (Object.keys(fieldNames).length > 0) entry.fieldNames = fieldNames;
            result.push(entry);
            if (result.length >= 30) break;
        }
        return result;
    }

    function isBitableCommandSuccess(res) {
        return Boolean(res && res.result === 2 && !res.failInfo);
    }

    function doesFilterSnapshotBelongToTable(snapshot, currentTableKey = '', currentTableId = '') {
        if (!snapshot || typeof snapshot !== 'object') return false;
        const snapKey = cleanText(snapshot.tableKey || '');
        const snapId = cleanText(snapshot.tableId || '');
        const curKey = cleanText(currentTableKey || '');
        const curId = cleanText(currentTableId || '');
        if (snapId && curId && snapId === curId) return true;
        if (snapKey && curKey && snapKey === curKey) return true;
        return false;
    }

    function validateFilterSnapshotForTable(snapshot, currentTableKey, currentTableId, fieldsMap = null, currentAccountKey = '') {
        if (!snapshot || typeof snapshot !== 'object') {
            return { ok: false, reason: 'missing', message: '筛选快照不存在' };
        }
        if (currentAccountKey && snapshot.accountKey && snapshot.accountKey !== currentAccountKey) {
            return { ok: false, reason: 'cross-account', message: '套用已取消：该筛选快照属于其他账号' };
        }
        if ((currentTableKey || currentTableId)
            && !doesFilterSnapshotBelongToTable(snapshot, currentTableKey, currentTableId)) {
            return { ok: false, reason: 'cross-table', message: '套用已取消：该筛选快照属于其他数据表，不能跨表套用' };
        }
        const filterInfo = sanitizeFilterInfoSnapshot(snapshot.filterInfo);
        if (filterInfo.conditions.length === 0) {
            return { ok: false, reason: 'empty', message: '套用已取消：该筛选快照没有有效条件' };
        }
        if (fieldsMap && typeof fieldsMap === 'object') {
            const availableIds = new Set(Object.keys(fieldsMap));
            if (availableIds.size > 0) {
                const missingFieldIds = [];
                for (const cond of filterInfo.conditions) {
                    if (!cond.fieldId || !availableIds.has(cond.fieldId)) {
                        missingFieldIds.push(cond.fieldId || '(空字段)');
                    }
                }
                if (missingFieldIds.length > 0) {
                    return {
                        ok: false,
                        reason: 'missing-fields',
                        missingFieldIds,
                        message: `套用已取消：当前数据表缺少快照引用的 ${missingFieldIds.length} 个字段`,
                    };
                }
            }
        }
        return { ok: true, filterInfo };
    }

    function canonicalJsonValue(value) {
        if (value == null || typeof value !== 'object') return JSON.stringify(value ?? null);
        if (Array.isArray(value)) return `[${value.map(canonicalJsonValue).join(',')}]`;
        return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJsonValue(value[key])}`).join(',')}}`;
    }

    function canonicalFilterCondition(condition) {
        if (!condition || typeof condition !== 'object') return '';
        const copy = { ...condition };
        delete copy.conditionId;
        return canonicalJsonValue(copy);
    }

    function areFilterInfosEquivalent(a, b) {
        const left = sanitizeFilterInfoSnapshot(a);
        const right = sanitizeFilterInfoSnapshot(b);
        if (left.conjunction !== right.conjunction) return false;
        if (left.conditions.length !== right.conditions.length) return false;
        if (left.conditions.length === 0) return true;
        const leftKeys = left.conditions.map(canonicalFilterCondition).sort();
        const rightKeys = right.conditions.map(canonicalFilterCondition).sort();
        return leftKeys.every((key, index) => key === rightKeys[index]);
    }

    function normalizeFilterCache(raw) {
        const result = {};
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
        for (const [key, entry] of Object.entries(raw)) {
            if (!key || !entry || typeof entry !== 'object') continue;
            const filterInfo = sanitizeFilterInfoSnapshot(entry.filterInfo);
            if (filterInfo.conditions.length === 0) continue;
            result[key] = {
                filterInfo,
                snapshotId: cleanText(entry.snapshotId || '').slice(0, 120),
                updatedAt: Number.isFinite(Number(entry.updatedAt)) ? Number(entry.updatedAt) : 0,
            };
        }
        return result;
    }

    function setFilterCacheEntry(raw, viewKey, filterInfo, snapshotId = '', now = Date.now()) {
        const cache = normalizeFilterCache(raw);
        const key = cleanText(viewKey);
        const sanitized = sanitizeFilterInfoSnapshot(filterInfo);
        if (!key || sanitized.conditions.length === 0) {
            if (key) delete cache[key];
            return cache;
        }
        cache[key] = {
            filterInfo: sanitized,
            snapshotId: cleanText(snapshotId || '').slice(0, 120),
            updatedAt: now,
        };
        return cache;
    }

    function clearFilterCacheEntry(raw, viewKey) {
        const cache = normalizeFilterCache(raw);
        const key = cleanText(viewKey);
        if (key) delete cache[key];
        return cache;
    }

    function clearFilterCacheBySnapshotId(raw, snapshotId) {
        const cache = normalizeFilterCache(raw);
        const target = cleanText(snapshotId || '');
        if (!target) return cache;
        for (const [key, entry] of Object.entries(cache)) {
            if (entry.snapshotId === target) delete cache[key];
        }
        return cache;
    }

    // -------------------------------------------------------------------------
    // Bitable keyboard shortcuts cheat sheet data & helpers
    // -------------------------------------------------------------------------

    const SHORTCUT_CATEGORIES = Object.freeze([
        { key: 'edit', label: '编辑与剪贴板' },
        { key: 'select', label: '查找与选择' },
        { key: 'record', label: '记录操作' },
        { key: 'view', label: '视图与导航' },
    ]);

    const BITABLE_SHORTCUTS = Object.freeze([
        { id: 'undo', action: '撤销', category: 'edit', mac: [['⌘', 'Z']], windows: [['Ctrl', 'Z']] },
        { id: 'redo', action: '重做', category: 'edit', mac: [['⌘', 'Y'], ['⌘', 'Shift', 'Z']], windows: [['Ctrl', 'Y'], ['Ctrl', 'Shift', 'Z']] },
        { id: 'copy', action: '复制', category: 'edit', mac: [['⌘', 'C']], windows: [['Ctrl', 'C']] },
        { id: 'cut', action: '剪切', category: 'edit', mac: [['⌘', 'X']], windows: [['Ctrl', 'X']] },
        { id: 'paste', action: '粘贴', category: 'edit', mac: [['⌘', 'V']], windows: [['Ctrl', 'V']] },
        { id: 'fill-down', action: '向下填充内容', note: '先选中单元格及其下方空白单元格', category: 'edit', mac: [['⌘', 'D']], windows: [['Ctrl', 'D']] },
        { id: 'find-table', action: '在数据表中查找', category: 'select', mac: [['⌘', 'F']], windows: [['Ctrl', 'F']] },
        { id: 'find-all', action: '在全部文件中查找', category: 'select', mac: [['⌘', 'Shift', 'F']], windows: [['Ctrl', 'Shift', 'F']] },
        { id: 'select-all', action: '全选', category: 'select', mac: [['⌘', 'A']], windows: [['Ctrl', 'A']] },
        { id: 'select-record', action: '选中一条记录（选中一行）', category: 'select', mac: [['Shift', 'Space']], windows: [['Shift', 'Space']] },
        { id: 'horizontal-scroll', action: '水平滑动表格', note: '按住 Shift 滚动鼠标滚轮', category: 'select', mac: [['Shift', '滑动鼠标滚轮']], windows: [['Shift', '滑动鼠标滚轮']] },
        { id: 'insert-above', action: '向上新增一条记录（新增一行）', category: 'record', mac: [['⌘', 'Shift', 'Enter']], windows: [['Ctrl', 'Shift', 'Enter']] },
        { id: 'insert-below', action: '向下新增一条记录（新增一行）', category: 'record', mac: [['Shift', 'Enter']], windows: [['Shift', 'Enter']] },
        { id: 'expand-record', action: '展开记录详情', category: 'record', mac: [['⌘', 'E']], windows: [['Ctrl', 'E']] },
        { id: 'save-view', action: '保存视图配置', category: 'view', mac: [['⌘', 'S']], windows: [['Ctrl', 'S']] },
        { id: 'sort-panel', action: '打开排序面板', category: 'view', mac: [['⌘', 'Shift', 'S']], windows: [['Ctrl', 'Shift', 'S']] },
        { id: 'prev-table', action: '移至上一个数据表', category: 'view', mac: [['⌘', 'Fn', '↑']], windows: [['Ctrl', 'Fn', '↑']] },
        { id: 'next-table', action: '移至下一个数据表', category: 'view', mac: [['⌘', 'Fn', '↓']], windows: [['Ctrl', 'Fn', '↓']] },
        { id: 'toggle-sidebar', action: '展开/折叠左侧的侧边栏', category: 'view', mac: [['⌘', '\\']], windows: [['Ctrl', '\\']] },
    ]);

    function detectShortcutPlatform(platform = '', userAgent = '') {
        const source = `${platform || ''} ${userAgent || ''}`;
        return /mac|iphone|ipad|ipod/i.test(source) ? 'mac' : 'windows';
    }

    function getShortcutCombos(item, platform = 'windows') {
        if (!item) return [];
        return platform === 'mac' ? (item.mac || []) : (item.windows || []);
    }

    function filterBitableShortcuts(query = '', categoryKey = 'all', platform = 'windows') {
        const q = cleanText(query).toLowerCase();
        return BITABLE_SHORTCUTS.filter((item) => {
            if (categoryKey && categoryKey !== 'all' && item.category !== categoryKey) return false;
            if (!q) return true;
            const combos = getShortcutCombos(item, platform)
                .map(combo => `${combo.join(' ')} ${combo.join(' + ')}`)
                .join(' ');
            const haystack = `${item.action} ${item.note || ''} ${combos}`.toLowerCase();
            return haystack.includes(q);
        });
    }

    // -------------------------------------------------------------------------
    // Phase 1 (#1): Excel -> Bitable feature mapping guide data & helpers
    // -------------------------------------------------------------------------

    const EXCEL_GUIDE_CATEGORIES = Object.freeze([
        { key: 'model', label: '数据建模' },
        { key: 'formula', label: '公式计算' },
        { key: 'view', label: '视图筛选' },
        { key: 'collab', label: '协作权限' },
    ]);

    const EXCEL_TO_BITABLE_GUIDE = Object.freeze([
        {
            id: 'sheet-to-table',
            category: 'model',
            excel: '新建工作表 Sheet',
            keywords: 'sheet 工作表 标签页 分表 新表',
            bitable: '新建数据表',
            path: '左侧边栏「+」→ 新建数据表',
            tip: '不同业务对象（如客户、订单）分开建表；同一份数据的不同查看方式请建「视图」',
            docUrl: 'https://www.feishu.cn/hc/zh-CN/articles/472603853615',
        },
        {
            id: 'copy-sheet-filter',
            category: 'view',
            excel: '复制一份表分别筛选',
            keywords: '复制表 副本 不同视角 分别看',
            bitable: '新建视图',
            path: '视图标签栏「+」→ 表格 / 看板 / 甘特视图',
            tip: '多个视图共享同一份数据，在任一视图修改或删除记录都会同步影响其他视图',
            locateKey: 'viewAdd',
            docUrl: 'https://www.feishu.cn/hc/zh-CN/articles/472603853615',
        },
        {
            id: 'vlookup',
            category: 'formula',
            excel: 'VLOOKUP / XLOOKUP',
            keywords: 'vlookup xlookup 跨表查找 匹配 引用',
            bitable: '查找引用 / 关联字段',
            path: '新增字段 → 查找引用 → 选择数据表 → 设置匹配条件',
            tip: '若两张表需长期双向绑定，优先用「双向关联」字段',
            locateKey: 'addField',
            docUrl: 'https://www.feishu.cn/hc/zh-CN/articles/398396737655',
        },
        {
            id: 'dropdown',
            category: 'model',
            excel: '下拉菜单 / 数据有效性',
            keywords: '下拉 选择 枚举 数据验证 有效性',
            bitable: '单选 / 多选字段',
            path: '新增字段 → 单选 或 多选',
            tip: '规范状态值后更方便做分组、筛选与仪表盘统计',
            locateKey: 'addField',
        },
        {
            id: 'formula-fill',
            category: 'formula',
            excel: '公式下拉填充整列',
            keywords: '公式 函数 下拉填充 自动计算',
            bitable: '公式字段',
            path: '新增字段 → 公式 → 输入表达式',
            tip: '多维表公式作用于整列，新增行会自动计算，无需手动下拉',
            locateKey: 'addField',
        },
        {
            id: 'sumif-pivot',
            category: 'formula',
            excel: '数据透视表 / SUMIF',
            keywords: '透视表 pivot sumif countif 汇总 统计 报表',
            bitable: '分组统计 / 仪表盘',
            path: '工具栏「分组」或左侧新建「仪表盘」',
            tip: '临时分组看汇总用工具栏「分组」，做长期可视化图表用「仪表盘」',
            locateKey: 'group',
        },
        {
            id: 'freeze-panes',
            category: 'view',
            excel: '冻结窗格 / 冻结首列',
            keywords: '冻结 锁定列 固定列 首列',
            bitable: '冻结字段',
            path: '表头右键或「字段配置」拖动左侧冻结线',
            tip: '索引列默认固定；其他列可通过拖拽列头冻结线快速固定',
            locateKey: 'field',
        },
        {
            id: 'conditional-format',
            category: 'view',
            excel: '条件格式 / 高亮标记',
            keywords: '条件格式 变色 着色 高亮 标红',
            bitable: '字段配置 / 填色规则',
            path: '工具栏「视图配置」→ 填色',
            tip: '可根据状态、日期逾期等条件自动给整行或单元格着色',
            locateKey: 'viewSettings',
        },
        {
            id: 'auto-number',
            category: 'model',
            excel: 'ROW() 自动生成序号',
            keywords: '序号 编号 自增 row id 流水号',
            bitable: '自动编号字段',
            path: '新增字段 → 自动编号',
            tip: '支持自定义前缀和日期规则，新增记录自动递增',
            locateKey: 'addField',
        },
        {
            id: 'personal-filter',
            category: 'collab',
            excel: '临时筛选不影响他人',
            keywords: '筛选 个人 只看自己 不影响别人 协同',
            bitable: '个人筛选快照 / 临时筛选',
            path: '工具栏「筛选」→ 设置条件（不点全局保存）',
            tip: '本脚本支持「个人保存」，刷新后仍保留个人筛选且不改公共视图',
            locateKey: 'filter',
            docUrl: 'https://www.feishu.cn/hc/zh-CN/articles/360049067931',
        },
        {
            id: 'split-by-owner',
            category: 'collab',
            excel: '按负责人拆分多个文件',
            keywords: '拆分 权限 分给不同人 只能看自己',
            bitable: '视图筛选 或 高级权限',
            path: '新建视图按人员筛选，或右上角设置「高级权限」',
            tip: '单纯隐藏字段或筛选不能防查看，敏感数据隔离必须开「高级权限」',
        },
        {
            id: 'dedupe',
            category: 'model',
            excel: '删除重复项',
            keywords: '去重 重复 数据清理 查重',
            bitable: '插件「查找重复」/ 筛选',
            path: '右侧「插件」面板搜索重复记录处理插件',
            tip: '批量去重前建议先备份或筛选确认',
        },
        {
            id: 'phone-leading-zero',
            category: 'model',
            excel: '保留编号前导零 / 防科学计数法',
            keywords: '前导零 科学计数法 订单号 工号 身份证 手机号',
            bitable: '文本字段',
            path: '新增字段 → 文本',
            tip: '工号、订单号、身份证号不要选「数字」，选「文本」才不会丢 0',
            locateKey: 'addField',
        },
        {
            id: 'format-painter',
            category: 'view',
            excel: '隐藏不需要的列',
            keywords: '隐藏列 收起 字段太多 只看常用',
            bitable: '字段配置',
            path: '工具栏「字段配置」→ 关闭眼睛图标',
            tip: '隐藏字段只改变当前视图的展示，不会删除数据也不影响其他视图',
            locateKey: 'field',
        },
    ]);

    function filterExcelGuide(query = '', categoryKey = 'all') {
        const q = cleanText(query).toLowerCase();
        return EXCEL_TO_BITABLE_GUIDE.filter((item) => {
            if (categoryKey && categoryKey !== 'all' && item.category !== categoryKey) return false;
            if (!q) return true;
            const haystack = `${item.excel} ${item.keywords || ''} ${item.bitable} ${item.path} ${item.tip || ''}`.toLowerCase();
            return haystack.includes(q);
        });
    }

    // -------------------------------------------------------------------------
    // Phase 1 (#2): Contextual action impact scope hints
    // -------------------------------------------------------------------------

    function classifyActionImpact(label, context = {}) {
        const text = cleanText(label);
        if (!text || text.length > 48) return null;
        const menuKind = context?.menuKind || '';

        // Explicit destructive / high-impact actions
        if (/^(删除字段|Delete\s*field)$/i.test(text) || (menuKind === 'field' && /^(删除|Delete)$/i.test(text))) {
            return { level: 'danger', badge: '影响整表', title: '删除字段会永久移除整张数据表中该列数据，并影响所有视图、公式和引用' };
        }
        if (/^(删除数据表|Delete\s*table)$/i.test(text) || (menuKind === 'table' && /^(删除|Delete)$/i.test(text))) {
            return { level: 'danger', badge: '影响整表', title: '删除数据表会移除该表内全部记录、视图及被其他表引用的数据' };
        }
        if (/^(删除记录|Delete\s*record|删除所选记录|Delete\s*selected)/i.test(text) || (menuKind === 'record' && /^(删除|Delete)$/i.test(text))) {
            return { level: 'danger', badge: '同步所有视图', title: '所有视图共用同一份源数据，删除记录会同步影响其他视图' };
        }
        if (/^(删除视图|Delete\s*view)$/i.test(text) || (menuKind === 'view' && /^(删除|Delete)$/i.test(text))) {
            return { level: 'warn', badge: '移除此视图', title: '删除视图仅移除查看方式，不会删除数据表中的记录' };
        }

        // Shared / table-level edits
        if (/^(编辑字段|修改字段|Edit\s*field|字段配置|配置字段)$/i.test(text) || (menuKind === 'field' && /^(编辑|Edit)$/i.test(text))) {
            return { level: 'warn', badge: '同步整表', title: '修改字段名称、类型或选项会同步影响整张数据表及所有视图' };
        }
        if (/^(转化为|更改字段类型|Change\s*field\s*type)/i.test(text)) {
            return { level: 'danger', badge: '慎改类型', title: '变更字段类型可能导致已有数据格式转换异常或关联公式失效' };
        }
        if (/^(保存到公共视图|保存视图|Save\s*(?:as\s*)?(?:default|view)|覆盖视图)/i.test(text)) {
            return { level: 'warn', badge: '影响协作者', title: '保存到公共视图会同步给所有能看到此视图的协作者' };
        }
        if (/^(全部隐藏|隐藏全部|隐藏所有字段|Hide\s*all)$/i.test(text) || /^(全部显示|显示全部|显示所有字段|Show\s*all)$/i.test(text)) {
            return { level: 'info', badge: '仅当前视图', title: '批量隐藏或显示字段仅改变当前视图展示，不删除数据' };
        }
        if (/^(锁定视图|Lock\s*view|重命名视图|Rename\s*view)$/i.test(text)) {
            return { level: 'warn', badge: '影响协作者', title: '此更改会影响当前视图的协作者' };
        }

        // View-only layout actions
        if (/^(隐藏字段|隐藏此字段|隐藏|Hide\s*field|Hide)$/i.test(text)) {
            return { level: 'info', badge: '仅展示变化', title: '隐藏字段仅改变当前视图的展示，不能替代权限控制，数据仍存在于源表' };
        }
        if (/^(冻结至此列|冻结列|取消冻结|Freeze)/i.test(text)) {
            return { level: 'info', badge: '当前视图', title: '冻结列仅调整视图横向滚动时的显示效果' };
        }
        if (/^(添加到分组|Add\s*Field\s*To\s*Group|创建编组)/i.test(text)) {
            return { level: 'info', badge: '仅整理外观', title: '仅对表头进行视觉分组，不影响数据结构或公式引用' };
        }

        // Safe / personal actions
        if (/^(创建个人视图|新建个人视图|Create\s*personal\s*view|Personal\s*view)$/i.test(text)) {
            return { level: 'safe', badge: '仅自己可见', title: '个人视图的筛选、排序和字段显隐仅对自己生效，不影响他人' };
        }
        if (/^(复制链接|Copy\s*link|复制记录链接|导出|Export)/i.test(text)) {
            return { level: 'safe', badge: '安全只读', title: '仅读取或复制内容，不会修改表格数据' };
        }

        return null;
    }

    // -------------------------------------------------------------------------
    // Phase 1 (#3): Field type selection assistant data & matching helper
    // -------------------------------------------------------------------------

    const FIELD_TYPE_RECOMMENDATIONS = Object.freeze([
        {
            id: 'phone',
            chip: '手机号',
            cnType: '电话号码',
            enType: 'Phone Number',
            altCn: '文本',
            altEn: 'Text',
            keywords: '手机号 电话 手机 联系电话 座机 phone mobile tel',
            reason: '纯记录或带区号/分机号也可用「文本」；需要拨号校验可选「电话号码」',
        },
        {
            id: 'code-id',
            chip: '工号/订单号',
            cnType: '文本',
            enType: 'Text',
            keywords: '工号 订单号 单号 编号 身份证 邮编 银行卡 账号 学号 前导零 id code order sku',
            reason: '不要选「数字」，用「文本」才能避免丢失前导零或变成科学计数法',
        },
        {
            id: 'auto-no',
            chip: '自动序号',
            cnType: '自动编号',
            enType: 'Numbering',
            keywords: '序号 流水号 自增 自动编号 编号规则 row serial',
            reason: '新增记录自动生成递增编号，支持自定义前缀和日期规则',
        },
        {
            id: 'money',
            chip: '金额/单价',
            cnType: '货币',
            enType: 'Currency',
            altCn: '数字',
            altEn: 'Number',
            keywords: '金额 价格 单价 总价 预算 费用 收入 成本 工资 薪资 money price cost amount',
            reason: '需要货币符号和小数格式选「货币」，纯数值计算也可选「数字」',
        },
        {
            id: 'number',
            chip: '数量/评分',
            cnType: '数字',
            enType: 'Number',
            keywords: '数量 次数 人数 天数 工时 权重 分数 百分比 比例 qty count num percent',
            reason: '方便直接参与求和、平均、公式计算及图表统计',
        },
        {
            id: 'person',
            chip: '负责人',
            cnType: '人员',
            enType: 'Person',
            keywords: '负责人 跟进人 经办人 创建人 审批人 成员 归属人 销售 员工 owner assignee user member',
            reason: '关联企业通讯录，方便按「当前用户」筛选与自动化 @ 提醒',
        },
        {
            id: 'single-select',
            chip: '状态/进度',
            cnType: '单选',
            enType: 'Single Option',
            keywords: '状态 进度 阶段 优先级 类别 类型 渠道 来源 部门 等级 status stage priority category',
            reason: '统一枚举值，避免手打错别字，方便分组、筛选和看板视图',
        },
        {
            id: 'multi-select',
            chip: '多标签',
            cnType: '多选',
            enType: 'Multiple Options',
            keywords: '标签 多选 技能 兴趣 涉及部门 适用范围 tag tags label',
            reason: '一条记录需要同时拥有多个分类标签时使用',
        },
        {
            id: 'checkbox',
            chip: '是否完成',
            cnType: '复选框',
            enType: 'Checkbox',
            keywords: '是否 完成 已读 已确认 启用 归档 勾选 done flag bool check',
            reason: '二元「是/否」状态，勾选比填文字快，且方便筛选与计数',
        },
        {
            id: 'date',
            chip: '日期/截止时间',
            cnType: '日期',
            enType: 'Date',
            keywords: '日期 时间 截止 开始 结束 生日 计划 预计 交付 date time deadline due',
            reason: '支持日历/甘特图视图与逾期提醒，不要手填成文本',
        },
        {
            id: 'created-time',
            chip: '自动时间',
            cnType: '创建时间',
            enType: 'Date Created',
            keywords: '创建时间 录入时间 提交时间 最后更新时间 修改时间 created updated',
            reason: '系统自动记录，无需人工填写且防篡改',
        },
        {
            id: 'link',
            chip: '关联表',
            cnType: '双向关联',
            enType: 'Two-way Link',
            altCn: '查找引用',
            altEn: 'Lookup',
            keywords: '关联 跨表 客户信息 关联订单 关联项目 外键 vlookup lookup link relation',
            reason: '两表建立关系用「关联」；基于关系自动带出字段值用「查找引用」',
        },
        {
            id: 'formula',
            chip: '自动计算',
            cnType: '公式',
            enType: 'Formula',
            keywords: '公式 计算 自动算 求和 差值 拼接 if sum formula calc',
            reason: '整列自动计算，适合金额汇总、状态判定、文本拼接等规则',
        },
        {
            id: 'attachment',
            chip: '文件/截图',
            cnType: '附件',
            enType: 'Attachment',
            keywords: '附件 文件 图片 截图 合同 发票 pdf excel doc image file',
            reason: '直接上传图片与文档，支持预览与下载',
        },
        {
            id: 'url',
            chip: '网址链接',
            cnType: '超链接',
            enType: 'Link',
            keywords: '链接 网址 url 官网 地址 网页 link http',
            reason: '可点击直接跳转，比纯文本更易访问',
        },
        {
            id: 'email',
            chip: '邮箱',
            cnType: '邮箱',
            enType: 'Email',
            keywords: '邮箱 邮件 email mail',
            reason: '内置格式校验，点击可直接发起邮件',
        },
        {
            id: 'rating',
            chip: '星级/打分',
            cnType: '评分',
            enType: 'Rating',
            keywords: '星级 打分 满意度 rating star',
            reason: '直观展示 1–5 星或 1–10 分评价',
        },
        {
            id: 'progress',
            chip: '完成比例',
            cnType: '进度',
            enType: 'Progress',
            keywords: '完成率 百分比 达成率 进度条 progress',
            reason: '可视化显示完成百分比',
        },
    ]);

    function recommendFieldTypes(query = '', limit = 4) {
        const q = cleanText(query).toLowerCase();
        if (!q) {
            return FIELD_TYPE_RECOMMENDATIONS.filter(item =>
                ['phone', 'code-id', 'money', 'person', 'single-select', 'link'].includes(item.id)
            ).slice(0, limit);
        }
        const tokens = q.split(/\s+/).filter(Boolean);
        const scored = [];
        for (const item of FIELD_TYPE_RECOMMENDATIONS) {
            const haystack = `${item.chip} ${item.cnType} ${item.enType} ${item.altCn || ''} ${item.altEn || ''} ${item.keywords} ${item.reason}`.toLowerCase();
            let score = 0;
            if (item.keywords.toLowerCase().includes(q) || item.chip.toLowerCase().includes(q)) score += 6;
            if (item.cnType.toLowerCase().includes(q) || item.enType.toLowerCase().includes(q)) score += 5;
            for (const tk of tokens) {
                if (item.chip.toLowerCase().includes(tk)) score += 4;
                else if (item.keywords.toLowerCase().split(/\s+/).some(k => k === tk || k.includes(tk) || tk.includes(k))) score += 3;
                else if (haystack.includes(tk)) score += 1;
            }
            if (score > 0) scored.push({ item, score });
        }
        scored.sort((a, b) => b.score - a.score);
        return scored.slice(0, limit).map(s => s.item);
    }

    // -------------------------------------------------------------------------
    // Phase 2 (#7, #11): Record detail helpers and personal marks
    // -------------------------------------------------------------------------

    function isRecordFieldValueEmpty(rawValue, fieldType = null) {
        // Explicit meaningful falsy values: number 0 and boolean false (e.g., unchecked checkbox)
        if (rawValue === 0 || rawValue === false) return false;
        if (rawValue === null || rawValue === undefined) return true;
        if (typeof rawValue === 'string') return rawValue.trim() === '';
        if (typeof rawValue === 'number') return Number.isNaN(rawValue);
        if (typeof rawValue === 'boolean') return false;
        if (Array.isArray(rawValue)) {
            if (rawValue.length === 0) return true;
            return rawValue.every((item) => {
                if (item === 0 || item === false) return false;
                if (item === null || item === undefined) return true;
                if (typeof item === 'string') return item.trim() === '';
                if (typeof item === 'object') {
                    if (item.type === 'text' && typeof item.text === 'string') return item.text.trim() === '';
                    if ('token' in item || 'attachmentToken' in item || 'url' in item || 'link' in item || 'id' in item || 'userId' in item || 'recordIds' in item) {
                        return false;
                    }
                    if ('text' in item && typeof item.text === 'string') return item.text.trim() === '';
                    if ('value' in item) return isRecordFieldValueEmpty(item.value, fieldType);
                    return Object.keys(item).length === 0;
                }
                return false;
            });
        }
        if (typeof rawValue === 'object') {
            if ('value' in rawValue) return isRecordFieldValueEmpty(rawValue.value, fieldType);
            if ('text' in rawValue && typeof rawValue.text === 'string') {
                return rawValue.text.trim() === '' && !rawValue.link && !rawValue.url;
            }
            if ('recordIds' in rawValue && Array.isArray(rawValue.recordIds)) return rawValue.recordIds.length === 0;
            if ('users' in rawValue && Array.isArray(rawValue.users)) return rawValue.users.length === 0;
            return Object.keys(rawValue).length === 0;
        }
        return false;
    }

    function formatRecordValueForDisplay(rawValue, fieldMeta = null) {
        if (rawValue === 0) return '0';
        if (rawValue === false) return fieldMeta?.type === 7 ? '未勾选' : 'false';
        if (rawValue === true) return fieldMeta?.type === 7 ? '已勾选' : 'true';
        if (rawValue === null || rawValue === undefined) return '';
        if (typeof rawValue === 'string') return rawValue.trim();
        if (typeof rawValue === 'number') {
            if (fieldMeta?.type === 5 && rawValue > 100000000) {
                try {
                    const d = new Date(rawValue);
                    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
                } catch { /* fallback below */ }
            }
            return String(rawValue);
        }
        if (Array.isArray(rawValue)) {
            const optionMap = new Map();
            const opts = fieldMeta?.property?.options;
            if (Array.isArray(opts)) {
                for (const opt of opts) {
                    if (opt?.id) optionMap.set(opt.id, cleanText(opt.name || opt.id));
                }
            }
            return rawValue.map((item) => {
                if (item === 0) return '0';
                if (item === false) return 'false';
                if (item == null) return '';
                if (typeof item === 'string') return optionMap.get(item) || item.trim();
                if (typeof item === 'number') return String(item);
                if (typeof item === 'object') {
                    if (typeof item.text === 'string') return item.text;
                    if (typeof item.name === 'string') return item.name;
                    if (typeof item.title === 'string') return item.title;
                    if (typeof item.fullName === 'string') return item.fullName;
                    if (item.id && optionMap.has(item.id)) return optionMap.get(item.id);
                    if (typeof item.link === 'string') return item.link;
                    return '';
                }
                return '';
            }).filter(Boolean).join(', ').trim();
        }
        if (typeof rawValue === 'object') {
            if (typeof rawValue.value !== 'undefined') return formatRecordValueForDisplay(rawValue.value, fieldMeta);
            if (typeof rawValue.text === 'string') return rawValue.text.trim();
            if (typeof rawValue.name === 'string') return rawValue.name.trim();
            if (typeof rawValue.title === 'string') return rawValue.title.trim();
            if (typeof rawValue.link === 'string') return rawValue.link.trim();
            if (Array.isArray(rawValue.recordIds)) return rawValue.recordIds.join(', ');
            try { return JSON.stringify(rawValue); } catch { return ''; }
        }
        return String(rawValue);
    }

    function togglePinnedRecordField(rawList, fieldId) {
        const id = cleanText(fieldId);
        const list = Array.isArray(rawList) ? rawList.map(cleanText).filter(Boolean) : [];
        if (!id) return { list, pinned: false };
        const idx = list.indexOf(id);
        if (idx >= 0) {
            const next = list.slice();
            next.splice(idx, 1);
            return { list: next, pinned: false };
        }
        return { list: [...list, id], pinned: true };
    }

    const RECORD_MARK_TAGS = Object.freeze([
        { key: 'important', label: '⭐ 重要' },
        { key: 'todo', label: '🚩 待处理' },
        { key: 'question', label: '❓ 有疑问' },
        { key: 'note', label: '📝 备注' },
    ]);

    const VALID_RECORD_MARK_KEYS = new Set(RECORD_MARK_TAGS.map(t => t.key));

    function normalizeRecordMarks(raw) {
        const out = {};
        if (!raw || typeof raw !== 'object') return out;
        for (const [tableKey, list] of Object.entries(raw)) {
            if (!tableKey || !Array.isArray(list)) continue;
            const seen = new Set();
            const cleaned = [];
            for (const item of list) {
                if (!item || typeof item !== 'object') continue;
                const recordId = cleanText(item.recordId);
                if (!recordId || seen.has(recordId)) continue;
                seen.add(recordId);
                const tag = VALID_RECORD_MARK_KEYS.has(item.tag) ? item.tag : 'todo';
                cleaned.push({
                    recordId: recordId.slice(0, 80),
                    tag,
                    title: cleanText(item.title || recordId).slice(0, 80),
                    note: cleanText(item.note || '').slice(0, 200),
                    updatedAt: Number.isFinite(Number(item.updatedAt)) ? Number(item.updatedAt) : 0,
                });
                if (cleaned.length >= 200) break;
            }
            if (cleaned.length > 0) out[tableKey] = cleaned;
        }
        return out;
    }

    function upsertRecordMark(rawMap, tableKey, entry, now = Date.now()) {
        const key = cleanText(tableKey);
        const map = normalizeRecordMarks(rawMap);
        if (!key || !entry?.recordId) return map;
        const recordId = cleanText(entry.recordId).slice(0, 80);
        const tag = VALID_RECORD_MARK_KEYS.has(entry.tag) ? entry.tag : 'todo';
        const list = (map[key] || []).filter(item => item.recordId !== recordId);
        list.unshift({
            recordId,
            tag,
            title: cleanText(entry.title || recordId).slice(0, 80),
            note: cleanText(entry.note || '').slice(0, 200),
            updatedAt: now,
        });
        map[key] = list.slice(0, 200);
        return map;
    }

    function removeRecordMark(rawMap, tableKey, recordId) {
        const key = cleanText(tableKey);
        const rid = cleanText(recordId);
        const map = normalizeRecordMarks(rawMap);
        if (!key || !map[key]) return map;
        const next = map[key].filter(item => item.recordId !== rid);
        if (next.length > 0) map[key] = next;
        else delete map[key];
        return map;
    }

    // -------------------------------------------------------------------------
    // Phase 3 (#6): Work state snapshots
    // -------------------------------------------------------------------------

    function sanitizeWorkStateSnapshot(rawState) {
        if (!rawState || typeof rawState !== 'object') {
            return {
                filterInfo: { conjunction: 'and', conditions: [] },
                sortInfo: [],
                autoSort: true,
                group: [],
                hiddenFieldIds: [],
                rowHeightLevel: null,
                frozenColCount: null,
            };
        }
        const filterInfo = sanitizeFilterInfoSnapshot(rawState.filterInfo);
        const sortInfo = Array.isArray(rawState.sortInfo)
            ? rawState.sortInfo
                .filter(s => s && typeof s === 'object' && s.fieldId)
                .map(s => ({ fieldId: String(s.fieldId), desc: Boolean(s.desc) }))
            : [];
        const group = Array.isArray(rawState.group)
            ? rawState.group
                .filter(g => g && typeof g === 'object' && g.fieldId)
                .map(g => {
                    try { return JSON.parse(JSON.stringify(g)); } catch { return null; }
                })
                .filter(Boolean)
            : [];
        const hiddenFieldIds = Array.isArray(rawState.hiddenFieldIds)
            ? Array.from(new Set(rawState.hiddenFieldIds.map(String).filter(Boolean)))
            : [];
        const rowHeightLevel = Number.isInteger(rawState.rowHeightLevel) ? rawState.rowHeightLevel : null;
        const frozenColCount = Number.isInteger(rawState.frozenColCount) ? rawState.frozenColCount : null;
        return {
            filterInfo,
            sortInfo,
            autoSort: rawState.autoSort !== false,
            group,
            hiddenFieldIds,
            rowHeightLevel,
            frozenColCount,
        };
    }

    function summarizeWorkStateBadges(state) {
        const s = sanitizeWorkStateSnapshot(state);
        const badges = [];
        if (s.filterInfo.conditions.length > 0) badges.push(`筛选 ${s.filterInfo.conditions.length}`);
        if (s.sortInfo.length > 0) badges.push(`排序 ${s.sortInfo.length}`);
        if (s.group.length > 0) badges.push(`分组 ${s.group.length}`);
        if (s.hiddenFieldIds.length > 0) badges.push(`隐藏 ${s.hiddenFieldIds.length}`);
        return badges.length > 0 ? badges : ['默认无调整'];
    }

    function describeViewField(fieldId, fieldNameById = {}) {
        return cleanText(fieldNameById?.[fieldId] || fieldId || '') || String(fieldId || '');
    }

    function formatFilterValueText(rawValue) {
        if (rawValue == null) return '';
        if (Array.isArray(rawValue)) {
            return rawValue.map(v => formatFilterValueText(v)).filter(Boolean).join('、');
        }
        if (typeof rawValue === 'object') {
            return cleanText(rawValue.text ?? rawValue.name ?? rawValue.value ?? '');
        }
        return cleanText(rawValue);
    }

    function buildViewStateDetail(state, fieldNameById = {}) {
        const s = sanitizeWorkStateSnapshot(state);
        const filterLines = s.filterInfo.conditions.map(cond => {
            const field = describeViewField(cond.fieldId, fieldNameById);
            const op = FILTER_OPERATOR_LABELS[cond.operator] || cleanText(cond.operator || '');
            const value = formatFilterValueText(cond.value);
            return [field, op, value].filter(Boolean).join(' ');
        }).filter(Boolean);
        const sortLines = s.sortInfo.map(item => {
            const field = describeViewField(item.fieldId, fieldNameById);
            return `${field} ${item.desc ? '降序' : '升序'}`;
        }).filter(Boolean);
        const groupLines = s.group.map(item => {
            const field = describeViewField(item.fieldId || item.id, fieldNameById);
            const dir = item.desc == null ? '' : (item.desc ? '降序' : '升序');
            return [field, dir].filter(Boolean).join(' ');
        }).filter(Boolean);
        const hiddenFields = s.hiddenFieldIds.map(id => describeViewField(id, fieldNameById)).filter(Boolean);
        return {
            filterLines,
            sortLines,
            groupLines,
            rowHeightLevel: s.rowHeightLevel,
            frozenColCount: s.frozenColCount,
            hiddenFields,
        };
    }

    function appendViewDetailLine(container, label, value) {
        const line = document.createElement('div');
        line.className = 'fbe-ws-detail-line';
        const lbl = document.createElement('span');
        lbl.className = 'fbe-ws-detail-label';
        lbl.textContent = label;
        const val = document.createElement('span');
        val.className = 'fbe-ws-detail-value';
        val.textContent = value || '无';
        line.append(lbl, val);
        container.append(line);
    }

    function normalizeWorkStateSnapshots(raw) {
        const out = {};
        if (!raw || typeof raw !== 'object') return out;
        for (const [tableKey, list] of Object.entries(raw)) {
            if (!tableKey || !Array.isArray(list)) continue;
            const seen = new Set();
            const cleaned = [];
            for (const item of list) {
                if (!item || typeof item !== 'object') continue;
                const state = sanitizeWorkStateSnapshot(item.state || item);
                const id = cleanText(item.id || `ws_${cleaned.length + 1}`).slice(0, 64);
                if (!id || seen.has(id)) continue;
                seen.add(id);
                const entry = {
                    id,
                    name: cleanText(item.name || summarizeWorkStateBadges(state).join(' / ')).slice(0, 60),
                    state,
                    createdAt: Number.isFinite(Number(item.createdAt)) ? Number(item.createdAt) : 0,
                };
                if (item.fieldNames && typeof item.fieldNames === 'object') {
                    const fieldNames = {};
                    for (const [fid, fname] of Object.entries(item.fieldNames)) {
                        const cleaned = cleanText(fname);
                        if (cleaned) fieldNames[String(fid)] = cleaned;
                    }
                    if (Object.keys(fieldNames).length > 0) entry.fieldNames = fieldNames;
                }
                cleaned.push(entry);
                if (cleaned.length >= 30) break;
            }
            if (cleaned.length > 0) out[tableKey] = cleaned;
        }
        return out;
    }

    // -------------------------------------------------------------------------
    // Phase 4 (#16, #13, #14): Read-only schema helpers, export & diff
    // -------------------------------------------------------------------------

    const BITABLE_FIELD_TYPE_LABELS = Object.freeze({
        1: '文本',
        2: '数字',
        3: '单选',
        4: '多选',
        5: '日期',
        7: '复选框',
        11: '人员',
        13: '电话号码',
        15: '超链接',
        17: '附件',
        18: '单向关联',
        19: '查找引用',
        20: '公式',
        21: '双向关联',
        22: '地理位置',
        23: '群组',
        24: '流程',
        25: '条码',
        99001: '二维码',
        99002: '进度',
        99003: '货币',
        99004: '评分',
        99005: '邮箱',
        1001: '创建时间',
        1002: '最后更新时间',
        1003: '创建人',
        1004: '修改人',
        1005: '自动编号',
        3001: '按钮',
    });

    function getFieldTypeLabel(type) {
        return BITABLE_FIELD_TYPE_LABELS[type] || `类型 ${type ?? '未知'}`;
    }

    function extractFieldDescriptionText(desc) {
        if (!desc) return '';
        if (typeof desc === 'string') return cleanText(desc);
        if (typeof desc === 'object') {
            if (typeof desc.content === 'string') return cleanText(desc.content);
            if (Array.isArray(desc.content)) {
                return cleanText(desc.content.map(c => (typeof c === 'string' ? c : (c?.text || ''))).join(''));
            }
            if (typeof desc.text === 'string') return cleanText(desc.text);
        }
        return '';
    }

    function formatSchemaDetailCell(field) {
        const parts = [];
        if (Array.isArray(field.options) && field.options.length > 0) {
            parts.push(`选项：${field.options.join(' / ')}`);
        }
        if (field.formula) {
            parts.push(`公式：${cleanText(field.formula).slice(0, 120)}`);
        }
        if (field.linkTableId) {
            parts.push(`关联表：${field.linkTableId}`);
        }
        if (field.targetField) {
            parts.push(`引用字段：${field.targetField}`);
        }
        return parts.join('；');
    }

    function formatSchemaAsMarkdown(schema) {
        if (!schema || !Array.isArray(schema.fields)) return '';
        const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
        const lines = [
            `# ${schema.tableName || schema.tableId || '数据表'} — 字段字典`,
            '',
            `- App Token: \`${schema.baseToken || ''}\``,
            `- Table ID: \`${schema.tableId || ''}\``,
            `- 当前视图: ${schema.viewName || ''} (\`${schema.viewId || ''}\`)`,
            `- 字段数量: ${schema.fields.length}`,
            '',
            '| 字段名称 | 个人别名 | 类型 | 字段 ID | 视图状态 | 选项 / 公式 / 关联 | 说明 |',
            '|---|---|---|---|---|---|---|',
        ];
        for (const f of schema.fields) {
            lines.push(
                `| ${esc(f.name)} | ${esc(f.alias || '')} | ${esc(f.typeLabel || getFieldTypeLabel(f.type))} | \`${esc(f.fieldId)}\` | ${f.visibleInView ? '显示' : '隐藏'} | ${esc(formatSchemaDetailCell(f))} | ${esc(f.description || f.personalNote || '')} |`
            );
        }
        if (Array.isArray(schema.views) && schema.views.length > 0) {
            lines.push('', '## 视图清单', '', '| 视图名称 | 视图 ID | 筛选数 | 排序数 | 分组数 |', '|---|---|---|---|---|');
            for (const v of schema.views) {
                lines.push(`| ${esc(v.name)} | \`${esc(v.viewId)}\` | ${v.filterCount || 0} | ${v.sortCount || 0} | ${v.groupCount || 0} |`);
            }
        }
        return lines.join('\n');
    }

    function formatSchemaAsTsv(schema) {
        if (!schema || !Array.isArray(schema.fields)) return '';
        const esc = (s) => String(s ?? '').replace(/[\t\r\n]+/g, ' ').trim();
        const rows = [['字段名称', '个人别名', '类型', '字段ID', '视图状态', '选项/公式/关联', '说明']];
        for (const f of schema.fields) {
            rows.push([
                esc(f.name),
                esc(f.alias || ''),
                esc(f.typeLabel || getFieldTypeLabel(f.type)),
                esc(f.fieldId),
                f.visibleInView ? '显示' : '隐藏',
                esc(formatSchemaDetailCell(f)),
                esc(f.description || f.personalNote || ''),
            ]);
        }
        return rows.map(r => r.join('\t')).join('\n');
    }

    function normalizeSchemaFieldForCompare(f) {
        if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
        return {
            fieldId: String(f.fieldId || f.id || ''),
            name: cleanText(f.name || ''),
            type: f.type ?? '',
            options: Array.isArray(f.options) ? f.options.map(o => cleanText(o)).filter(Boolean) : [],
            formula: typeof f.formula === 'string' ? f.formula : '',
            linkTableId: typeof f.linkTableId === 'string' ? f.linkTableId : '',
            targetField: typeof f.targetField === 'string' ? f.targetField : '',
            description: cleanText(f.description || ''),
        };
    }

    function diffTableSchemas(oldSchema, newSchema) {
        const oldFields = new Map();
        for (const raw of Array.isArray(oldSchema?.fields) ? oldSchema.fields : []) {
            const nf = normalizeSchemaFieldForCompare(raw);
            if (nf && nf.fieldId) oldFields.set(nf.fieldId, nf);
        }
        const newFields = new Map();
        for (const raw of Array.isArray(newSchema?.fields) ? newSchema.fields : []) {
            const nf = normalizeSchemaFieldForCompare(raw);
            if (nf && nf.fieldId) newFields.set(nf.fieldId, nf);
        }
        const added = [];
        const missing = [];
        const changed = [];

        for (const [id, nf] of newFields) {
            if (!oldFields.has(id)) {
                added.push(nf);
                continue;
            }
            const of = oldFields.get(id);
            const diffs = [];
            if (of.name !== nf.name) diffs.push(`名称：「${of.name}」→「${nf.name}」`);
            if (of.type !== nf.type) diffs.push(`类型：${getFieldTypeLabel(of.type)} → ${getFieldTypeLabel(nf.type)}`);
            const addedOpts = nf.options.filter(o => !of.options.includes(o));
            const removedOpts = of.options.filter(o => !nf.options.includes(o));
            if (addedOpts.length > 0) diffs.push(`新增选项：${addedOpts.join('、')}`);
            if (removedOpts.length > 0) diffs.push(`移除选项：${removedOpts.join('、')}`);
            if (of.formula !== nf.formula) diffs.push(`公式：「${of.formula || '无'}」→「${nf.formula || '无'}」`);
            if (of.linkTableId !== nf.linkTableId) diffs.push(`关联表：${of.linkTableId || '无'} → ${nf.linkTableId || '无'}`);
            if (of.targetField !== nf.targetField) diffs.push(`引用目标：${of.targetField || '无'} → ${nf.targetField || '无'}`);
            if (of.description !== nf.description) diffs.push(`字段说明：「${of.description || '无'}」→「${nf.description || '无'}」`);
            if (diffs.length > 0) {
                changed.push({ fieldId: id, name: nf.name, diffs });
            }
        }
        for (const [id, of] of oldFields) {
            if (!newFields.has(id)) missing.push(of);
        }
        return { added, missing, changed };
    }

    // =========================================================================
    // Test hook export (for Node unit tests only, no effect in browser)
    // =========================================================================
    function resolveCanvasScrolledRow(y, headerHeight, visibleRowCount, defaultRowHeight, getRowRect) {
        if (!Number.isFinite(y) || y < headerHeight || visibleRowCount <= 0) return -1;
        const safeRowHeight = Math.max(12, Number(defaultRowHeight) || 32);
        let y0 = headerHeight;
        if (typeof getRowRect === 'function') {
            try {
                const r0 = getRowRect(0);
                if (r0 && Number.isFinite(r0.y)) y0 = r0.y;
            } catch { /* ignore */ }
        }
        let row = Math.max(0, Math.min(visibleRowCount - 1, Math.floor((y - y0) / safeRowHeight)));
        if (typeof getRowRect !== 'function') return row;
        // Adjust for variable row heights or non-zero scroll rounding
        for (let step = 0; step < 40; step += 1) {
            let rect = null;
            try { rect = getRowRect(row); } catch { break; }
            if (!rect || !Number.isFinite(rect.y) || !Number.isFinite(rect.height)) break;
            if (y < rect.y) {
                if (row <= 0) return -1;
                row -= 1;
            } else if (y >= rect.y + rect.height) {
                if (row >= visibleRowCount - 1) return -1;
                row += 1;
            } else {
                return row;
            }
        }
        return row;
    }

    function filterGlobalCommands(items, query, limit = 40) {
        if (!Array.isArray(items)) return [];
        const q = cleanText(query || '').toLowerCase();
        const scored = [];
        for (let i = 0; i < items.length; i += 1) {
            const it = items[i];
            if (!it || !it.label) continue;
            if (!q) {
                scored.push({ it, score: 0, idx: i });
                continue;
            }
            const label = String(it.label).toLowerCase();
            const sub = String(it.subtitle || '').toLowerCase();
            const kw = String(it.keywords || '').toLowerCase();
            const cat = String(it.categoryLabel || '').toLowerCase();
            let score = -1;
            if (label === q) score = 100;
            else if (label.startsWith(q)) score = 80;
            else if (label.includes(q)) score = 60;
            else if (kw.includes(q)) score = 45;
            else if (sub.includes(q)) score = 35;
            else if (cat.includes(q)) score = 20;
            if (score >= 0) scored.push({ it, score, idx: i });
        }
        if (q) {
            scored.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
        }
        return scored.slice(0, Math.max(1, limit)).map(x => x.it);
    }

    const BACKUP_STORAGE_KEYS = Object.freeze([
        { key: SETTINGS_KEY, label: '功能开关设置', scope: 'preferences' },
        { key: POSITION_KEY, label: '入口位置记忆', scope: 'preferences' },
        { key: PLUGIN_FAVORITES_KEY, label: '插件收藏', scope: 'preferences' },
        { key: FILTER_SNAPSHOTS_KEY, label: '我的筛选 · 快照', scope: 'business' },
        { key: FILTER_CACHE_KEY, label: '我的筛选 · 缓存', scope: 'business' },
        { key: FILTER_HIDE_HIDDEN_FIELDS_KEY, label: '筛选只看显示偏好', scope: 'preferences' },
        { key: PEOPLE_USAGE_KEY, label: '常用人员记录', scope: 'business' },
        { key: SHORTCUT_PLATFORM_KEY, label: '快捷键平台偏好', scope: 'preferences' },
        { key: FIELD_HELPER_EXPANDED_KEY, label: '字段助手展开态', scope: 'preferences' },
        { key: RECORD_DRAWER_WIDTH_KEY, label: '抽屉宽度记忆', scope: 'preferences' },
        { key: RECORD_PINNED_FIELDS_KEY, label: '记录置顶字段', scope: 'preferences' },
        { key: RECORD_MARKS_KEY, label: '记录个人标记', scope: 'business' },
        { key: CELL_COLOR_MARKS_KEY, label: '表格颜色标记', scope: 'business' },
        { key: WORK_STATE_SNAPSHOTS_KEY, label: '视图设置快照', scope: 'business' },
        { key: SCHEMA_SNAPSHOTS_KEY, label: '表结构快照', scope: 'business' },
        { key: GROUP_COLLAPSE_KEY, label: '分组折叠偏好', scope: 'preferences' },
    ]);

    const BACKUP_KEY_SET = new Set(BACKUP_STORAGE_KEYS.map(item => item.key));
    const BACKUP_PREFERENCE_KEY_SET = new Set(BACKUP_STORAGE_KEYS.filter(item => item.scope === 'preferences').map(item => item.key));
    const BACKUP_BUSINESS_KEY_SET = new Set(BACKUP_STORAGE_KEYS.filter(item => item.scope === 'business').map(item => item.key));
    const SUPPORTED_BACKUP_SCHEMA_VERSION = 1;

    function isPlainObject(val) {
        return Boolean(val && typeof val === 'object' && !Array.isArray(val));
    }

    function validateBackupKeyValue(key, val) {
        if (val === undefined || val === null) return { ok: false, error: '空值无效' };
        switch (key) {
            case SETTINGS_KEY:
                if (!isPlainObject(val)) return { ok: false, error: '功能开关设置必须是对象' };
                if ('bases' in val || 'defaults' in val) {
                    const validProfile = p => isPlainObject(p) && typeof p.enabled === 'boolean' && isPlainObject(p.flags)
                        && Object.values(p.flags).every(flag => typeof flag === 'boolean');
                    if (!validProfile(val.defaults) || !isPlainObject(val.bases)
                        || Object.entries(val.bases).some(([key, p]) => !/^base:[a-zA-Z0-9_-]+$/.test(key) || !validProfile(p))) {
                        return { ok: false, error: '多维表独立开关配置无效' };
                    }
                    return { ok: true, value: normalizeBasePreferences(val) };
                }
                return { ok: true, value: normalizeSettings(val) };
            case POSITION_KEY:
                if (!isPlainObject(val) || !Number.isFinite(Number(val.x)) || !Number.isFinite(Number(val.y))) {
                    return { ok: false, error: '入口位置记忆格式无效' };
                }
                return { ok: true, value: { x: Number(val.x), y: Number(val.y) } };
            case PLUGIN_FAVORITES_KEY:
                if (!Array.isArray(val) || val.some(item => !isPlainObject(item) || !cleanText(item.name || ''))) {
                    return { ok: false, error: '插件收藏必须是包含名称的数组' };
                }
                return { ok: true, value: normalizePluginFavorites(val) };
            case FILTER_SNAPSHOTS_KEY:
                if (!Array.isArray(val) || val.some(item => !isPlainObject(item) || !isPlainObject(item.filterInfo))) {
                    return { ok: false, error: '个人筛选快照格式无效' };
                }
                return { ok: true, value: normalizeFilterSnapshots(val) };
            case FILTER_CACHE_KEY:
                if (!isPlainObject(val)) return { ok: false, error: '个人筛选缓存必须是对象' };
                for (const entry of Object.values(val)) {
                    if (!isPlainObject(entry) || !isPlainObject(entry.filterInfo)) {
                        return { ok: false, error: '个人筛选缓存条目格式无效' };
                    }
                }
                return { ok: true, value: normalizeFilterCache(val) };
            case FILTER_HIDE_HIDDEN_FIELDS_KEY:
                if (typeof val !== 'boolean') return { ok: false, error: '筛选只看显示偏好必须是布尔值' };
                return { ok: true, value: val };
            case PEOPLE_USAGE_KEY:
                if (!isPlainObject(val)) return { ok: false, error: '常用人员记录必须是对象' };
                return { ok: true, value: normalizePeopleUsage(val) };
            case SHORTCUT_PLATFORM_KEY:
                if (val !== 'mac' && val !== 'windows') return { ok: false, error: '快捷键平台偏好必须是 mac 或 windows' };
                return { ok: true, value: val };
            case FIELD_HELPER_EXPANDED_KEY:
                if (typeof val !== 'boolean') return { ok: false, error: '字段助手展开态必须是布尔值' };
                return { ok: true, value: val };
            case RECORD_DRAWER_WIDTH_KEY:
                if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 4000) {
                    return { ok: false, error: '抽屉宽度记忆必须是有效数值' };
                }
                return { ok: true, value: val };
            case RECORD_PINNED_FIELDS_KEY:
                if (!isPlainObject(val)) return { ok: false, error: '记录置顶字段必须是对象' };
                for (const arr of Object.values(val)) {
                    if (!Array.isArray(arr) || arr.some(fid => typeof fid !== 'string')) {
                        return { ok: false, error: '记录置顶字段列表必须是字符串数组' };
                    }
                }
                return { ok: true, value: val };
            case RECORD_MARKS_KEY:
                if (!isPlainObject(val)) return { ok: false, error: '记录个人标记必须是对象' };
                for (const list of Object.values(val)) {
                    if (!Array.isArray(list) || list.some(item => !isPlainObject(item) || !item.recordId)) {
                        return { ok: false, error: '记录个人标记条目格式无效' };
                    }
                }
                return { ok: true, value: normalizeRecordMarks(val) };
            case CELL_COLOR_MARKS_KEY:
                if (!isPlainObject(val)) return { ok: false, error: '表格颜色标记必须是对象' };
                for (const bucket of Object.values(val)) {
                    if (!isPlainObject(bucket)) return { ok: false, error: '表格颜色标记分组格式无效' };
                }
                return { ok: true, value: normalizeCellColorMarks(val) };
            case WORK_STATE_SNAPSHOTS_KEY:
                if (!isPlainObject(val)) return { ok: false, error: '工作状态快照必须是对象' };
                for (const list of Object.values(val)) {
                    if (!Array.isArray(list) || list.some(item => !isPlainObject(item))) {
                        return { ok: false, error: '工作状态快照条目格式无效' };
                    }
                }
                return { ok: true, value: normalizeWorkStateSnapshots(val) };
            case SCHEMA_SNAPSHOTS_KEY:
                if (!isPlainObject(val)) return { ok: false, error: '表结构快照必须是对象' };
                for (const list of Object.values(val)) {
                    if (!Array.isArray(list)) return { ok: false, error: '表结构快照列表必须是数组' };
                    for (const entry of list) {
                        if (!isPlainObject(entry) || !isPlainObject(entry.schema) || !Array.isArray(entry.schema.fields)) {
                            return { ok: false, error: '表结构快照条目缺少有效 fields 数组' };
                        }
                        if (entry.schema.fields.some(f => !isPlainObject(f))) {
                            return { ok: false, error: '表结构快照包含无效或空的字段项，已拒绝导入' };
                        }
                    }
                }
                return { ok: true, value: normalizeSchemaSnapshotsV2(val) };
            case GROUP_COLLAPSE_KEY:
                if (!isPlainObject(val)) return { ok: false, error: '分组折叠偏好必须是对象' };
                return { ok: true, value: val };
            default:
                return { ok: false, error: '未识别的配置项' };
        }
    }

    function buildConfigBackupPayload(readKeyFn, version = '0.28.0', nowIso = new Date().toISOString(), options = {}) {
        const includeBusinessData = options && typeof options.includeBusinessData === 'boolean'
            ? options.includeBusinessData
            : true;
        const data = {};
        for (const item of BACKUP_STORAGE_KEYS) {
            if (!includeBusinessData && item.scope !== 'preferences') continue;
            const val = typeof readKeyFn === 'function' ? readKeyFn(item.key) : undefined;
            if (val !== undefined && val !== null) data[item.key] = val;
        }
        return {
            schemaVersion: SUPPORTED_BACKUP_SCHEMA_VERSION,
            scriptId: SCRIPT_ID,
            scriptVersion: String(version || ''),
            scope: includeBusinessData ? 'full' : 'preferences',
            includesBusinessData: includeBusinessData,
            exportedAt: String(nowIso || ''),
            data,
        };
    }

    function parseConfigBackupPayload(rawText) {
        let parsed = null;
        try {
            parsed = JSON.parse(String(rawText || ''));
        } catch {
            return { ok: false, error: 'JSON 格式无效，请确认粘贴或选择的是脚本导出的备份文件' };
        }
        if (!isPlainObject(parsed)) {
            return { ok: false, error: '备份内容必须是 JSON 对象' };
        }
        if (parsed.scriptId !== SCRIPT_ID) {
            return { ok: false, error: `备份来源不匹配（需要 scriptId="${SCRIPT_ID}"，实际为 "${String(parsed.scriptId ?? '')}"）` };
        }
        const versionNum = Number(parsed.schemaVersion);
        if (!Number.isInteger(versionNum) || versionNum !== SUPPORTED_BACKUP_SCHEMA_VERSION) {
            return { ok: false, error: `不支持的备份格式版本（schemaVersion=${String(parsed.schemaVersion ?? '')}，当前仅支持 v${SUPPORTED_BACKUP_SCHEMA_VERSION}）` };
        }
        const sourceData = isPlainObject(parsed.data) ? parsed.data : null;
        if (!sourceData) {
            return { ok: false, error: '缺少 data 字段，请使用本脚本导出的备份 JSON' };
        }
        const filteredData = {};
        const invalidKeys = [];
        let keyCount = 0;
        let hasBusinessData = false;
        for (const [k, v] of Object.entries(sourceData)) {
            if (!BACKUP_KEY_SET.has(k)) continue;
            if (v === undefined || v === null) continue;
            const checked = validateBackupKeyValue(k, v);
            if (!checked.ok) {
                invalidKeys.push(`${k}: ${checked.error}`);
                continue;
            }
            filteredData[k] = checked.value;
            keyCount += 1;
            if (BACKUP_BUSINESS_KEY_SET.has(k)) hasBusinessData = true;
        }
        if (invalidKeys.length > 0) {
            return {
                ok: false,
                invalidKeys,
                error: `备份包含不兼容或损坏的数据，已拒绝导入（${invalidKeys[0]}）`,
            };
        }
        if (keyCount === 0) {
            return { ok: false, error: '备份文件中未检测到可识别的配置项' };
        }
        return {
            ok: true,
            payload: {
                schemaVersion: versionNum,
                scriptId: SCRIPT_ID,
                scriptVersion: String(parsed.scriptVersion || ''),
                scope: hasBusinessData ? 'full' : 'preferences',
                includesBusinessData: hasBusinessData,
                exportedAt: String(parsed.exportedAt || ''),
                data: filteredData,
            },
        };
    }

    function countBackupEntryItems(val) {
        if (Array.isArray(val)) return val.length;
        if (val && typeof val === 'object') {
            const vals = Object.values(val);
            if (vals.length === 0) return 0;
            if (vals.every(v => Array.isArray(v))) return vals.reduce((sum, arr) => sum + arr.length, 0);
            if (vals.every(v => v && typeof v === 'object' && !Array.isArray(v))) return vals.length;
            return vals.length;
        }
        return val === undefined || val === null ? 0 : 1;
    }

    function summarizeConfigBackup(payload) {
        const data = payload?.data || {};
        const sections = [];
        for (const meta of BACKUP_STORAGE_KEYS) {
            if (!Object.prototype.hasOwnProperty.call(data, meta.key)) continue;
            sections.push({
                key: meta.key,
                label: meta.label,
                count: countBackupEntryItems(data[meta.key]),
            });
        }
        return sections;
    }

    function mergeConfigBackupValue(key, currentVal, incomingVal) {
        if (incomingVal === undefined || incomingVal === null) return currentVal;
        if (currentVal === undefined || currentVal === null) return incomingVal;
        if (key === SETTINGS_KEY && typeof currentVal === 'object' && typeof incomingVal === 'object') {
            if (currentVal.bases || incomingVal.bases) {
                const current = normalizeBasePreferences(currentVal);
                const incoming = normalizeBasePreferences(incomingVal);
                return { defaults: incoming.defaults, bases: { ...current.bases, ...incoming.bases } };
            }
            return normalizeSettings({ ...currentVal, ...incomingVal });
        }
        // Flat arrays (plugin favorites, formula favorites)
        if (Array.isArray(currentVal) && Array.isArray(incomingVal)) {
            const seen = new Set();
            const out = [];
            for (const item of [...currentVal, ...incomingVal]) {
                const idKey = item && typeof item === 'object'
                    ? String(item.id || item.recordId || item.name || item.formula || JSON.stringify(item))
                    : String(item);
                if (seen.has(idKey)) continue;
                seen.add(idKey);
                out.push(item);
            }
            return out;
        }
        // Nested row/col/cell color marks map per tableKey
        if (key === CELL_COLOR_MARKS_KEY && typeof currentVal === 'object' && typeof incomingVal === 'object' && !Array.isArray(currentVal) && !Array.isArray(incomingVal)) {
            const out = { ...currentVal };
            for (const [tk, bucket] of Object.entries(incomingVal)) {
                if (!bucket || typeof bucket !== 'object') continue;
                const cur = out[tk] && typeof out[tk] === 'object' ? out[tk] : { rows: {}, cols: {}, cells: {} };
                out[tk] = {
                    rows: { ...(cur.rows || {}), ...(bucket.rows || {}) },
                    cols: { ...(cur.cols || {}), ...(bucket.cols || {}) },
                    cells: { ...(cur.cells || {}), ...(bucket.cells || {}) },
                };
            }
            return normalizeCellColorMarks(out);
        }
        // Maps of arrays or maps of objects (marks, workState, schemaSnapshots, peopleUsage, pinnedFields)
        if (typeof currentVal === 'object' && typeof incomingVal === 'object' && !Array.isArray(currentVal) && !Array.isArray(incomingVal)) {
            const out = { ...currentVal };
            for (const [k, v] of Object.entries(incomingVal)) {
                if (!Object.prototype.hasOwnProperty.call(out, k)) {
                    out[k] = v;
                } else if (Array.isArray(out[k]) && Array.isArray(v)) {
                    out[k] = mergeConfigBackupValue('', out[k], v);
                } else if (out[k] && typeof out[k] === 'object' && v && typeof v === 'object' && !Array.isArray(out[k]) && !Array.isArray(v)) {
                    out[k] = { ...out[k], ...v };
                } else {
                    out[k] = v;
                }
            }
            return out;
        }
        return incomingVal;
    }

    // v0.21.0 pure helpers: Excel-style local row / col / cell color highlights
    const EXCEL_COLOR_PALETTE = Object.freeze([
        { key: 'yellow', label: '柔黄', swatch: '#ffe042', fillRow: 'rgba(255, 224, 66, 0.24)', fillCol: 'rgba(255, 224, 66, 0.18)', fillCell: 'rgba(255, 224, 66, 0.38)', border: '#e0b400' },
        { key: 'green', label: '浅绿', swatch: '#73d13d', fillRow: 'rgba(82, 196, 26, 0.18)', fillCol: 'rgba(82, 196, 26, 0.13)', fillCell: 'rgba(82, 196, 26, 0.30)', border: '#52c41a' },
        { key: 'blue', label: '浅蓝', swatch: '#69a7ff', fillRow: 'rgba(51, 112, 255, 0.16)', fillCol: 'rgba(51, 112, 255, 0.12)', fillCell: 'rgba(51, 112, 255, 0.28)', border: '#3370ff' },
        { key: 'red', label: '浅红', swatch: '#ff7875', fillRow: 'rgba(245, 74, 69, 0.17)', fillCol: 'rgba(245, 74, 69, 0.12)', fillCell: 'rgba(245, 74, 69, 0.29)', border: '#f54a45' },
        { key: 'purple', label: '浅紫', swatch: '#b37feb', fillRow: 'rgba(146, 84, 222, 0.17)', fillCol: 'rgba(146, 84, 222, 0.12)', fillCell: 'rgba(146, 84, 222, 0.29)', border: '#9254de' },
        { key: 'orange', label: '浅橙', swatch: '#ffc069', fillRow: 'rgba(250, 140, 22, 0.19)', fillCol: 'rgba(250, 140, 22, 0.14)', fillCell: 'rgba(250, 140, 22, 0.32)', border: '#fa8c16' },
    ]);
    const EXCEL_COLOR_MAP = new Map(EXCEL_COLOR_PALETTE.map(c => [c.key, c]));

    function normalizeCellColorMarks(raw) {
        const out = {};
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
        const sanitizeBucket = (obj) => {
            const clean = {};
            if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return clean;
            for (const [k, v] of Object.entries(obj)) {
                if (!k) continue;
                const colorKey = String(v || '');
                if (EXCEL_COLOR_MAP.has(colorKey)) clean[k] = colorKey;
            }
            return clean;
        };
        for (const [tk, bucket] of Object.entries(raw)) {
            if (!tk || !bucket || typeof bucket !== 'object' || Array.isArray(bucket)) continue;
            const rows = sanitizeBucket(bucket.rows);
            const cols = sanitizeBucket(bucket.cols);
            const cells = sanitizeBucket(bucket.cells);
            if (Object.keys(rows).length || Object.keys(cols).length || Object.keys(cells).length) {
                out[tk] = { rows, cols, cells };
            }
        }
        return out;
    }

    function setCellColorMark(rawMap, tableKey, scope, targetKey, colorKey) {
        const next = normalizeCellColorMarks(rawMap);
        if (!tableKey || !targetKey) return next;
        const field = scope === 'row' ? 'rows' : scope === 'col' ? 'cols' : scope === 'cell' ? 'cells' : '';
        if (!field) return next;
        const cur = next[tableKey]
            ? { rows: { ...next[tableKey].rows }, cols: { ...next[tableKey].cols }, cells: { ...next[tableKey].cells } }
            : { rows: {}, cols: {}, cells: {} };
        if (colorKey && EXCEL_COLOR_MAP.has(colorKey)) {
            cur[field][targetKey] = colorKey;
        } else {
            delete cur[field][targetKey];
        }
        if (Object.keys(cur.rows).length || Object.keys(cur.cols).length || Object.keys(cur.cells).length) {
            next[tableKey] = cur;
        } else {
            delete next[tableKey];
        }
        return next;
    }

    function clearTableColorMarks(rawMap, tableKey) {
        const next = normalizeCellColorMarks(rawMap);
        if (tableKey) delete next[tableKey];
        return next;
    }

    function countTableColorMarks(rawMap, tableKey) {
        const bucket = rawMap && tableKey ? rawMap[tableKey] : null;
        if (!bucket || typeof bucket !== 'object') return { rows: 0, cols: 0, cells: 0, total: 0 };
        const rows = bucket.rows ? Object.keys(bucket.rows).length : 0;
        const cols = bucket.cols ? Object.keys(bucket.cols).length : 0;
        const cells = bucket.cells ? Object.keys(bucket.cells).length : 0;
        return { rows, cols, cells, total: rows + cols + cells };
    }

    function computeClippedHorizontalSpan(cellX, cellWidth, colIndex, frozenCount, rowHeaderWidth, frozenRight, canvasWidth) {
        if (!Number.isFinite(cellX) || !Number.isFinite(cellWidth) || cellWidth <= 0) return null;
        let left = cellX;
        let right = cellX + cellWidth;
        if (colIndex < frozenCount) {
            left = Math.max(left, rowHeaderWidth);
            right = Math.min(right, frozenRight, canvasWidth);
        } else {
            if (right <= frozenRight) return null;
            left = Math.max(left, frozenRight);
            right = Math.min(right, canvasWidth);
        }
        if (right <= left) return null;
        return { left, width: right - left };
    }

    function computeGridDataBounds({
        headerHeight = 36,
        canvasWidth = 0,
        canvasHeight = 0,
        rowHeaderWidth = 0,
        fallbackFrozenRight = 0,
        leftTableRect = null,
        rightTableRect = null,
        lastRowRect = null,
        lastColRect = null,
        hasRows = true,
        hasCols = true,
    } = {}) {
        const dataTop = Number.isFinite(rightTableRect?.y)
            ? Math.max(0, rightTableRect.y)
            : Number.isFinite(leftTableRect?.y)
                ? Math.max(0, leftTableRect.y)
                : Math.max(0, headerHeight);
        const viewportBottom = Number.isFinite(rightTableRect?.h) && rightTableRect.h > 0
            ? Math.min(canvasHeight, dataTop + rightTableRect.h)
            : Number.isFinite(leftTableRect?.h) && leftTableRect.h > 0
                ? Math.min(canvasHeight, dataTop + leftTableRect.h)
                : canvasHeight;
        const viewportRight = Number.isFinite(rightTableRect?.x) && Number.isFinite(rightTableRect?.w) && rightTableRect.w > 0
            ? Math.min(canvasWidth, rightTableRect.x + rightTableRect.w)
            : canvasWidth;
        const frozenRight = Number.isFinite(leftTableRect?.x) && Number.isFinite(leftTableRect?.w) && leftTableRect.w >= 0
            ? leftTableRect.x + leftTableRect.w
            : fallbackFrozenRight;
        const dataBottom = !hasRows
            ? dataTop
            : lastRowRect && Number.isFinite(lastRowRect.y) && Number.isFinite(lastRowRect.height)
                ? Math.max(dataTop, Math.min(viewportBottom, lastRowRect.y + lastRowRect.height))
                : viewportBottom;
        const dataRight = !hasCols
            ? rowHeaderWidth
            : lastColRect && Number.isFinite(lastColRect.x) && Number.isFinite(lastColRect.width)
                ? Math.max(rowHeaderWidth, Math.min(viewportRight, lastColRect.x + lastColRect.width))
                : viewportRight;
        return {
            dataTop,
            dataBottom,
            dataRight,
            viewportBottom,
            viewportRight,
            frozenRight: Math.max(rowHeaderWidth, Math.min(dataRight, frozenRight)),
        };
    }

    // v0.18.0 pure helpers: 表头复制 & 表结构变更自动 10 + 手动长期快照
    function escapeHtmlCellText(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function buildBitableHeaderClipboardPayload(schema, onlyVisible = false) {
        const fields = (schema?.fields || [])
            .filter(f => f && typeof f === 'object' && (!onlyVisible || f.visibleInView !== false))
            .map(f => ({
                name: cleanText(f.name || ''),
                type: f.type,
                typeLabel: f.typeLabel || getFieldTypeLabel(f.type),
                options: Array.isArray(f.options) ? f.options.map(o => cleanText(o)).filter(Boolean) : [],
                description: cleanText(f.description || ''),
                formula: typeof f.formula === 'string' ? f.formula : '',
                linkTableId: typeof f.linkTableId === 'string' ? f.linkTableId : '',
                targetField: typeof f.targetField === 'string' ? f.targetField : '',
                visibleInView: f.visibleInView !== false,
            }))
            .filter(f => f.name);
        return {
            format: 'fbe-bitable-schema-v1',
            sourceTable: cleanText(schema?.tableName || ''),
            exportedAt: new Date().toISOString(),
            fields,
        };
    }

    function parseBitableHeaderClipboardPayload(rawText) {
        let parsed = null;
        try { parsed = JSON.parse(String(rawText || '')); } catch {
            return { ok: false, error: '剪贴板内容不是有效的表头结构 JSON，请先在源表点「复制到多维表」' };
        }
        if (!parsed || parsed.format !== 'fbe-bitable-schema-v1' || !Array.isArray(parsed.fields)) {
            return { ok: false, error: '未识别到多维表表头结构格式（fbe-bitable-schema-v1）' };
        }
        const fields = parsed.fields
            .filter(f => f && typeof f === 'object' && cleanText(f.name))
            .map(f => ({
                name: cleanText(f.name).slice(0, 80),
                type: Number.isFinite(Number(f.type)) ? Number(f.type) : 1,
                typeLabel: cleanText(f.typeLabel || '') || getFieldTypeLabel(Number(f.type) || 1),
                options: Array.isArray(f.options) ? f.options.map(o => cleanText(o)).filter(Boolean) : [],
                description: cleanText(f.description || ''),
                formula: typeof f.formula === 'string' ? f.formula : '',
                linkTableId: typeof f.linkTableId === 'string' ? f.linkTableId : '',
                targetField: typeof f.targetField === 'string' ? f.targetField : '',
            }));
        if (fields.length === 0) return { ok: false, error: '结构中没有可导入的字段' };
        return { ok: true, sourceTable: cleanText(parsed.sourceTable || ''), fields };
    }

    function planBitableHeaderImport(fields, existingFieldNames = []) {
        const existingSet = new Set(Array.from(existingFieldNames || []).map(n => cleanText(n)).filter(Boolean));
        const seenPayloadNames = new Set();
        const creatable = [];
        const duplicates = [];
        const unsupported = [];
        for (const f of Array.isArray(fields) ? fields : []) {
            if (!f || typeof f !== 'object') continue;
            const name = cleanText(f.name || '');
            if (!name) continue;
            if (existingSet.has(name) || seenPayloadNames.has(name)) {
                duplicates.push({ field: f, reason: existingSet.has(name) ? '目标表已存在同名列' : '剪贴板内存在重复列名' });
                continue;
            }
            seenPayloadNames.add(name);
            const t = Number(f.type);
            if (t === 20 || (typeof f.formula === 'string' && f.formula.trim())) {
                unsupported.push({ field: f, reason: '公式字段依赖源表字段 ID，自动建列会丢失公式表达式，请手动复制配置' });
                continue;
            }
            if (t === 18 || t === 21 || (typeof f.linkTableId === 'string' && f.linkTableId.trim())) {
                unsupported.push({ field: f, reason: '单向/双向关联字段依赖跨表链接关系，无法仅靠表头安全还原，请手动关联' });
                continue;
            }
            if (t === 19 || (typeof f.targetField === 'string' && f.targetField.trim())) {
                unsupported.push({ field: f, reason: '查找引用字段依赖关联字段与目标字段，无法单独还原，请手动配置' });
                continue;
            }
            if (t === 1005) {
                unsupported.push({ field: f, reason: '自动编号字段含自定义编号规则，需在目标表手动配置' });
                continue;
            }
            creatable.push(f);
        }
        return { creatable, duplicates, unsupported };
    }

    function buildExcelHeaderClipboardData(schema, onlyVisible = true) {
        const fields = (schema?.fields || []).filter(f => f && typeof f === 'object' && (!onlyVisible || f.visibleInView !== false));
        const names = fields.map(f => cleanText(f.name || '')).filter(Boolean);
        const tsv = names.join('\t');
        const cells = names
            .map(n => `<th style="background-color:#eef3ff;color:#1f2329;font-weight:bold;border:1px solid #d0d7de;padding:6px 10px;text-align:left;">${escapeHtmlCellText(n)}</th>`)
            .join('');
        const html = `<table><thead><tr>${cells}</tr></thead></table>`;
        return { html, tsv, fieldCount: names.length };
    }

    function computeSchemaFingerprint(schema) {
        const rawFields = Array.isArray(schema?.fields) ? schema.fields : [];
        const fields = rawFields
            .map(normalizeSchemaFieldForCompare)
            .filter(Boolean)
            .map(f => ({
                id: f.fieldId,
                n: f.name,
                t: f.type,
                o: f.options,
                fm: f.formula,
                lk: f.linkTableId,
                tf: f.targetField,
                d: f.description,
            }))
            .sort((a, b) => a.id.localeCompare(b.id) || a.n.localeCompare(b.n));
        return JSON.stringify(fields);
    }

    function normalizeSchemaSnapshotsV2(raw) {
        const out = {};
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
        for (const [tk, list] of Object.entries(raw)) {
            if (!Array.isArray(list)) continue;
            const cleaned = [];
            for (const e of list) {
                if (!e || typeof e !== 'object' || !e.schema || typeof e.schema !== 'object' || !Array.isArray(e.schema.fields)) continue;
                const validFields = e.schema.fields.filter(f => f && typeof f === 'object' && !Array.isArray(f));
                const safeSchema = { ...e.schema, fields: validFields };
                cleaned.push({
                    id: String(e.id || `sc_${e.createdAt || Date.now()}`),
                    kind: e.kind === 'manual' ? 'manual' : 'auto',
                    label: cleanText(e.label || ''),
                    createdAt: Number(e.createdAt) || 0,
                    fingerprint: typeof e.fingerprint === 'string' && e.fingerprint ? e.fingerprint : computeSchemaFingerprint(safeSchema),
                    schema: safeSchema,
                });
            }
            if (cleaned.length > 0) out[tk] = cleaned;
        }
        return out;
    }

    function recordSchemaSnapshotEntry(rawMap, tableKey, schema, kind = 'auto', customLabel = '', maxAuto = 10, nowMs = Date.now()) {
        const map = normalizeSchemaSnapshotsV2(rawMap);
        if (!tableKey || !schema || !Array.isArray(schema.fields)) return { map, saved: false, entry: null };
        const list = Array.isArray(map[tableKey]) ? map[tableKey] : [];
        const fingerprint = computeSchemaFingerprint(schema);
        const manualList = list.filter(i => i.kind === 'manual');
        const autoList = list.filter(i => i.kind !== 'manual');

        if (kind === 'auto') {
            // Skip duplicate if latest auto snapshot already matches current structure
            if (autoList.length > 0 && autoList[0].fingerprint === fingerprint) {
                return { map, saved: false, entry: null };
            }
            const d = new Date(nowMs);
            const ts = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
            const entry = {
                id: `sca_${nowMs.toString(36)}`,
                kind: 'auto',
                label: customLabel || `自动记录 ${ts}`,
                createdAt: nowMs,
                fingerprint,
                schema,
            };
            const nextAuto = [entry, ...autoList].slice(0, Math.max(1, maxAuto));
            map[tableKey] = [...manualList, ...nextAuto];
            return { map, saved: true, entry };
        }

        const d = new Date(nowMs);
        const ts = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        const entry = {
            id: `scm_${nowMs.toString(36)}`,
            kind: 'manual',
            label: cleanText(customLabel || '') || `手动基线 ${ts}`,
            createdAt: nowMs,
            fingerprint,
            schema,
        };
        map[tableKey] = [entry, ...manualList, ...autoList];
        return { map, saved: true, entry };
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            compareScriptVersions,
            feedbackEnvironment,
            buildFeedbackUrl,
            getLocalDateKey,
            resolveUpdateCheckStatus,
            normalizeUpdateCheckCache,
            resolveCachedUpdateBadgeStatus,
            normalizeSettings,
            isFieldRowVisible,
            findFieldConfigRows,
            isFieldConfigPanel,
            findFieldConfigPanels,
            matchFieldConfigToolbarClick,
            classifyViewSaveClick,
            isUnsavedViewSettingsDialog,
            findUnsavedViewDialogButtons,
            enhanceUnsavedViewSettingsDialog,
            teardownUnsavedViewDialogEnhancements,
            getCurrentViewKey,
            normalizePluginFavorites,
            togglePluginFavorite,
            movePluginFavorite,
            mergePluginFavorites,
            normalizePluginMatchKey,
            deriveBitableContextKey,
            deriveBitableBaseKey,
            estimatePreviewTextWidth,
            shouldShowHoverPreview,
            normalizePeopleUsage,
            recordPersonUsage,
            getTopRecentPeople,
            sanitizeFilterInfoSnapshot,
            filterConditionLines,
            filterConditionParts,
            parseSnapshotFieldNames,
            resolveSnapshotFieldNames,
            normalizeRoleOrg,
            roleLayout,
            syncRoleOrg,
            insertRoleIntoOrg,
            createRoleFolder,
            renameRoleFolder,
            removeRoleFolder,
            moveRoleFolder,
            toggleRoleFolder,
            summarizeFilterSnapshot,
            normalizeFilterSnapshots,
            canonicalFilterCondition,
            areFilterInfosEquivalent,
            normalizeFilterCache,
            setFilterCacheEntry,
            clearFilterCacheEntry,
            clearFilterCacheBySnapshotId,
            SHORTCUT_CATEGORIES,
            BITABLE_SHORTCUTS,
            detectShortcutPlatform,
            getShortcutCombos,
            filterBitableShortcuts,
            EXCEL_GUIDE_CATEGORIES,
            EXCEL_TO_BITABLE_GUIDE,
            filterExcelGuide,
            classifyActionImpact,
            FIELD_TYPE_RECOMMENDATIONS,
            recommendFieldTypes,
            isRecordFieldValueEmpty,
            formatRecordValueForDisplay,
            togglePinnedRecordField,
            RECORD_MARK_TAGS,
            normalizeRecordMarks,
            upsertRecordMark,
            removeRecordMark,
            sanitizeWorkStateSnapshot,
            summarizeWorkStateBadges,
            normalizeWorkStateSnapshots,
            BITABLE_FIELD_TYPE_LABELS,
            getFieldTypeLabel,
            extractFieldDescriptionText,
            formatSchemaAsMarkdown,
            formatSchemaAsTsv,
            normalizeSchemaFieldForCompare,
            diffTableSchemas,
            resolveCanvasScrolledRow,
            readGridRowRect,
            safeReadGridRowRect,
            isGroupedGridSource,
            resolveRenderedRowRecordId,
            getRenderedRowUpperBound,
            findFirstRowAtOrBelow,
            findRowAtY,
            collectVisibleRows,
            findFirstRecordRow,
            filterGlobalCommands,
            BACKUP_STORAGE_KEYS,
            BACKUP_PREFERENCE_KEY_SET,
            BACKUP_BUSINESS_KEY_SET,
            SUPPORTED_BACKUP_SCHEMA_VERSION,
            isBitableCommandSuccess,
            validateFilterSnapshotForTable,
            validateBackupKeyValue,
            buildConfigBackupPayload,
            parseConfigBackupPayload,
            summarizeConfigBackup,
            mergeConfigBackupValue,
            buildBitableHeaderClipboardPayload,
            parseBitableHeaderClipboardPayload,
            planBitableHeaderImport,
            buildExcelHeaderClipboardData,
            computeSchemaFingerprint,
            normalizeSchemaSnapshotsV2,
            recordSchemaSnapshotEntry,
            EXCEL_COLOR_PALETTE,
            normalizeCellColorMarks,
            setCellColorMark,
            clearTableColorMarks,
            countTableColorMarks,
            computeClippedHorizontalSpan,
            computeGridDataBounds,
            doesFilterSnapshotBelongToTable,
            buildViewStateDetail,
            parseColorLuminanceWithAlpha,
            resolveThemeFromSignals,
            FILTER_OPERATOR_LABELS,
            buildFilterFieldPickerOptions,
            DEFAULT_SETTINGS,
            FEATURE_LIST,
            FEATURE_CATEGORIES,
            FEATURE_GROUPS,
            FEATURE_PRESETS,
            NEW_USER_DEFAULT_PRESET,
            buildPresetSettings,
            detectActivePreset,
            diffPresetSettings,
            resolveInitialSettings, normalizeBasePreferences, effectiveBaseFlags,
        };
        return;
    }

    // =========================================================================
    // Runtime state & GM storage helpers
    // =========================================================================

    const STORAGE_MISS = Symbol('fbe_storage_miss');
    let lastStorageWriteError = '';

    function readStorage(key, fallback) {
        if (key === SETTINGS_KEY) {
            // A failed GM write can leave an older GM copy. Successful writes remove this fallback.
            try {
                const local = localStorage.getItem(BASE_PREFERENCES_KEY);
                if (local !== null && local !== undefined) return JSON.parse(local);
            } catch { /* continue with GM storage */ }
            const scoped = readStorage(BASE_PREFERENCES_KEY, STORAGE_MISS);
            if (scoped !== STORAGE_MISS) return scoped;
        }
        try {
            if (typeof GM_getValue === 'function') {
                const gmVal = GM_getValue(key, STORAGE_MISS);
                if (gmVal !== STORAGE_MISS && gmVal !== undefined) return gmVal;
            }
        } catch { /* fallback below */ }
        try {
            if (typeof localStorage !== 'undefined' && localStorage) {
                const raw = localStorage.getItem(key);
                if (raw !== null) return JSON.parse(raw);
            }
        } catch { /* ignore */ }
        return fallback;
    }

    function writeStorage(key, value) {
        if (key === SETTINGS_KEY) key = BASE_PREFERENCES_KEY;
        let gmErr = null;
        if (typeof GM_setValue === 'function') {
            try {
                GM_setValue(key, value);
                lastStorageWriteError = '';
                try {
                    if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.removeItem === 'function') {
                        localStorage.removeItem(key);
                    }
                } catch { /* ignore fallback cleanup errors */ }
                return { ok: true, backend: 'gm', error: '' };
            } catch (err) {
                gmErr = err;
            }
        }
        try {
            if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.setItem === 'function') {
                localStorage.setItem(key, JSON.stringify(value));
                lastStorageWriteError = '';
                return { ok: true, backend: 'localStorage', error: '' };
            }
        } catch (lsErr) {
            const msg = String(lsErr?.message || gmErr?.message || '存储写入失败');
            lastStorageWriteError = msg;
            return { ok: false, backend: 'memory', error: msg };
        }
        const msg = String(gmErr?.message || '无可用持久化存储');
        lastStorageWriteError = msg;
        return { ok: false, backend: 'memory', error: msg };
    }

    let baseKey = '';
    let basePreferences, currentProfile, settings;
    let syncRoleOrganizer = null;
    let launcherPosition = readStorage(POSITION_KEY, null);
    let lastBasePath = '';
    let sessionOnly = false;

    function persistPreferences() {
        const result = writeStorage(SETTINGS_KEY, basePreferences);
        sessionOnly = !result.ok;
        if (sessionOnly && document.getElementById(UI_ROOT_ID)) showFbeToast('开关仅在本次页面生效，本地存储写入失败');
        return result;
    }

    function loadBasePreferences(raw = readStorage(SETTINGS_KEY, null)) {
        basePreferences = normalizeBasePreferences(raw);
        lastBasePath = location.pathname;
        const token = deriveBitableBaseKey(location.href);
        baseKey = /^[a-zA-Z0-9_-]+$/.test(token) ? 'base:' + token : '';
        if (baseKey && !basePreferences.bases[baseKey]) {
            basePreferences.bases[baseKey] = normalizeBaseProfile(basePreferences.defaults);
            persistPreferences();
        }
        currentProfile = basePreferences.bases[baseKey] || normalizeBaseProfile({ enabled: false });
        settings = effectiveBaseFlags(currentProfile);
    }
    loadBasePreferences();

    function changeProfile(useDefaults, patch) {
        if (!baseKey || location.pathname !== lastBasePath) return;
        // Read the latest map before editing so another tab's Base stays intact.
        if (!sessionOnly) basePreferences = normalizeBasePreferences(readStorage(SETTINGS_KEY, basePreferences));
        const profile = useDefaults ? basePreferences.defaults : basePreferences.bases[baseKey] || currentProfile;
        const next = normalizeBaseProfile({
            enabled: patch.enabled ?? profile.enabled,
            flags: { ...profile.flags, ...patch.flags },
        });
        if (useDefaults) basePreferences.defaults = next;
        else basePreferences.bases[baseKey] = currentProfile = next;
        const res = persistPreferences();
        if (useDefaults) uiHandles?.renderMenu();
        else {
            settings = effectiveBaseFlags(currentProfile);
            onSettingsChanged();
        }
        return res;
    }

    function updateSettings(patch) {
        return changeProfile(false, { flags: patch });
    }

    // =========================================================================
    // Feature: 插件收藏置顶（收藏的插件置顶显示在插件面板「最近使用」最上方，仅本地生效）
    // =========================================================================

    const PLUGIN_SECTION_HEADING_RE = /^(最近使用|为你推荐|已安装|已添加|插件市场|探索插件市场|推荐插件|全部插件|Recently used|Recommended|Installed|All extensions|Explore Extensions)$/i;
    const RECENT_SECTION_HEADING_RE = /^(最近使用|Recently used)$/i;
    let pluginFavorites = normalizePluginFavorites(readStorage(PLUGIN_FAVORITES_KEY, []));
    let pluginUIHandles = null;
    let activeOpeningPluginKey = '';

    function savePluginFavorites(nextList) {
        pluginFavorites = normalizePluginFavorites(nextList);
        const res = writeStorage(PLUGIN_FAVORITES_KEY, pluginFavorites);
        pluginUIHandles?.render?.();
        updateInjectedPluginStars();
        applyPinnedFavoritesInRecentSection();
        if (!res.ok) showFbeToast('插件收藏仅在本次页面生效，本地存储写入失败（可导出备份恢复）');
        return res;
    }

    function waitMs(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    function isFbeUiElement(el) {
        if (!el || el.nodeType !== 1) return false;
        return Boolean(el.closest?.(`#${UI_ROOT_ID}, #${MODAL_OVERLAY_ID}`)) || el.hasAttribute?.('data-fbe-ui');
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
                if (!kid || kid.nodeType !== 1 || isFbeUiElement(kid)) return false;
                if (!isElementVisible(kid) && kid.dataset?.fbePinnedHidden !== '1') return false;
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
                pluginUIHandles?.setStatus?.(`已收藏「${result.favorite.name}」并置顶到最近使用`);
            } else {
                pluginUIHandles?.setStatus?.(`已取消收藏「${result.favorite.name}」`);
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
        btn.title = active ? '取消收藏（从最近使用最上方移除）' : '收藏到「最近使用」最上方';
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
            if (!item || seenRows.has(item) || isFbeUiElement(item)) continue;
            if (!isElementVisible(item) && item.dataset?.fbePinnedHidden !== '1') continue;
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
                if (!isElementVisible(row) && row.dataset?.fbePinnedHidden !== '1') continue;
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

    const PLUGIN_PANEL_HINT = '[class*="extension-market"], [class*="plugin-panel" i], [class*="extension-panel" i], [data-testid*="plugin" i], [data-testid*="extension" i]';

    function mayAffectPluginPanel(node) {
        if (node.closest?.(PLUGIN_PANEL_HINT) || node.querySelector?.(PLUGIN_PANEL_HINT)) return true;
        // Retain detection for older, obfuscated market panels without scanning the full document.
        return /探索插件市场|插件市场|为你推荐|添加插件|Explore Extensions|Recommended/i.test(node.textContent || '');
    }

    let pluginStarScanScheduled = false;

    function schedulePluginStarScan() {
        if (!settings.pluginFavorites || pluginStarScanScheduled) return;
        pluginStarScanScheduled = true;
        requestAnimationFrame(() => {
            pluginStarScanScheduled = false;
            scanAndInjectPluginStars();
            applyPinnedFavoritesInRecentSection();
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

    /**
     * Launch (or close if already running) a pinned plugin from the "最近使用" list.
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
            return 'closed';
        }

        activeOpeningPluginKey = targetKey;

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
        }
    }

    // =========================================================================
    // Pinned favorites at the top of Feishu's "Recently used" section
    // =========================================================================

    function findRecentSectionContext() {
        const v4Titles = Array.from(document.querySelectorAll('.extension-market-grid-list-list-title-v4'))
            .filter(el => isElementVisible(el) && RECENT_SECTION_HEADING_RE.test(cleanText(el.textContent)));
        const recentHeading = v4Titles[0];
        if (recentHeading) {
            const collectFromContainer = (container, firstItem) => {
                const items = Array.from(container.querySelectorAll('.extension-market-grid-list-flex-container-v4-item-v4'))
                    .filter(item => !isFbeUiElement(item));
                const rows = [];
                for (const item of items) {
                    const row = unwrapPluginInteractiveRow(item);
                    const titleEl = row.querySelector?.('.extension-market-grid-list-flex-container-v4-item-content-title-recommend');
                    const name = cleanText(titleEl?.textContent || '') || extractPluginNameFromCard(row, null);
                    if (!name) continue;
                    rows.push({ row, outer: item, name, iconUrl: extractPluginIconUrl(row) });
                }
                if (rows.length > 0 && firstItem?.parentElement) {
                    return { listContainer: firstItem.parentElement, firstRow: firstItem, rows };
                }
                return null;
            };

            let sectionRoot = recentHeading.parentElement;
            for (let depth = 0; sectionRoot && sectionRoot !== document.body && depth < 5; depth += 1) {
                const titlesInside = sectionRoot.querySelectorAll('.extension-market-grid-list-list-title-v4');
                if (titlesInside.length > 1) break;
                const firstItem = sectionRoot.querySelector('.extension-market-grid-list-flex-container-v4-item-v4');
                if (titlesInside.length === 1 && firstItem) {
                    const ctx = collectFromContainer(sectionRoot, firstItem);
                    if (ctx) return ctx;
                }
                sectionRoot = sectionRoot.parentElement;
            }

            let sib = recentHeading.nextElementSibling;
            let steps = 0;
            while (sib && steps < 8) {
                steps += 1;
                if (sib.matches?.('.extension-market-grid-list-list-title-v4') || sib.querySelector?.('.extension-market-grid-list-list-title-v4')) break;
                const firstItem = sib.querySelector?.('.extension-market-grid-list-flex-container-v4-item-v4');
                if (firstItem) {
                    const ctx = collectFromContainer(sib, firstItem);
                    if (ctx) return ctx;
                }
                sib = sib.nextElementSibling;
            }
        }

        for (const sec of findPluginSections()) {
            if (!RECENT_SECTION_HEADING_RE.test(sec.headingText)) continue;
            const rows = [];
            let firstRaw = null;
            for (const rawRow of sec.items) {
                const row = unwrapPluginInteractiveRow(rawRow);
                const name = extractPluginNameFromCard(row, null);
                if (!name) continue;
                if (!firstRaw) firstRaw = rawRow;
                rows.push({ row, outer: rawRow, name, iconUrl: extractPluginIconUrl(row) });
            }
            if (rows.length > 0 && firstRaw?.parentElement) {
                return { listContainer: firstRaw.parentElement, firstRow: firstRaw, rows };
            }
        }
        return null;
    }

    function findPinnedBlockFallbackContext() {
        const v4Titles = Array.from(document.querySelectorAll('.extension-market-grid-list-list-title-v4'))
            .filter(el => isElementVisible(el));
        if (v4Titles.length > 0) {
            const firstTitle = v4Titles[0];
            const parent = firstTitle.parentElement;
            if (parent) return { listContainer: parent, firstRow: firstTitle, rows: [] };
        }
        const sections = findPluginSections();
        if (sections.length > 0) {
            const anchor = sections[0].sectionAnchor || sections[0].sectionRoot;
            if (anchor?.parentElement) return { listContainer: anchor.parentElement, firstRow: anchor, rows: [] };
        }
        return null;
    }

    function hidePinnedNativeRow(row, pluginName) {
        if (!row || !row.dataset) return;
        if (row.dataset.fbePinnedHidden === '1') {
            row.dataset.fbePinnedName = pluginName;
            return;
        }
        row.dataset.fbePinnedPrevDisplay = row.style.display || '';
        row.dataset.fbePinnedHidden = '1';
        row.dataset.fbePinnedName = pluginName;
        row.style.setProperty('display', 'none', 'important');
    }

    function restorePinnedNativeRow(row) {
        if (!row || !row.dataset) return;
        if (row.dataset.fbePinnedHidden !== '1') return;
        row.style.display = row.dataset.fbePinnedPrevDisplay || '';
        delete row.dataset.fbePinnedHidden;
        delete row.dataset.fbePinnedPrevDisplay;
        delete row.dataset.fbePinnedName;
    }

    function restoreAllPinnedNativeRows(keepKeys = null) {
        for (const row of document.querySelectorAll('[data-fbe-pinned-hidden="1"]')) {
            if (keepKeys) {
                const key = normalizePluginMatchKey(row.dataset.fbePinnedName || '');
                if (key && keepKeys.has(key)) continue;
            }
            restorePinnedNativeRow(row);
        }
    }

    function createPinnedRecentBlock() {
        const block = document.createElement('div');
        block.className = 'fbe-recent-pinned-block';
        block.setAttribute('data-fbe-ui', '1');

        for (const favorite of pluginFavorites) {
            const row = document.createElement('div');
            row.className = 'fbe-pinned-recent-row';
            row.dataset.pluginName = favorite.name;

            const main = document.createElement('button');
            main.type = 'button';
            main.className = 'fbe-pinned-recent-main';
            main.title = `打开插件：${favorite.name}`;

            const visual = createPluginIconVisual(favorite, 'fbe-pinned-recent');
            const nameEl = document.createElement('span');
            nameEl.className = 'fbe-pinned-recent-name';
            nameEl.textContent = favorite.name;
            const badge = document.createElement('span');
            badge.className = 'fbe-pinned-recent-badge';
            badge.textContent = '收藏';
            main.append(visual, nameEl, badge);
            main.addEventListener('click', async (event) => {
                event.preventDefault();
                event.stopPropagation();
                pluginUIHandles?.setStatus?.(`正在打开「${favorite.name}」…`);
                const res = await openFavoritePlugin(favorite);
                if (res === 'opened') pluginUIHandles?.setStatus?.(`已打开插件「${favorite.name}」`);
                else if (res === 'closed') pluginUIHandles?.setStatus?.(`已关闭插件「${favorite.name}」`);
                else if (res === 'busy') pluginUIHandles?.setStatus?.('正在切换插件，请稍候…');
                else if (res === 'panel-closed') pluginUIHandles?.setStatus?.('未能自动展开飞书插件面板，请手动点开右侧「插件」面板');
                else pluginUIHandles?.setStatus?.(`未在插件面板中找到「${favorite.name}」`);
            });

            const unpinBtn = document.createElement('button');
            unpinBtn.type = 'button';
            unpinBtn.className = 'fbe-pinned-recent-unpin';
            unpinBtn.textContent = '★ 已收藏';
            unpinBtn.title = '取消收藏';
            unpinBtn.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                const result = togglePluginFavorite(pluginFavorites, favorite.name);
                savePluginFavorites(result.list);
                pluginUIHandles?.setStatus?.(`已取消收藏「${favorite.name}」`);
            });

            row.append(main, unpinBtn);
            block.append(row);
        }
        return block;
    }

    function applyPinnedFavoritesInRecentSection() {
        if (!settings.pluginFavorites || !document.body) return;
        const existingBlock = document.querySelector('.fbe-recent-pinned-block');
        if (pluginFavorites.length === 0) {
            existingBlock?.remove();
            restoreAllPinnedNativeRows();
            return;
        }

        const ctx = findRecentSectionContext() || findPinnedBlockFallbackContext();
        if (!ctx || !ctx.listContainer) return;
        const favoriteKeys = new Set(pluginFavorites.map(item => normalizePluginMatchKey(item.name)));

        restoreAllPinnedNativeRows(favoriteKeys);

        for (const entry of ctx.rows) {
            const key = normalizePluginMatchKey(entry.name);
            if (!favoriteKeys.has(key)) {
                restorePinnedNativeRow(entry.row);
                if (entry.outer && entry.outer !== entry.row) restorePinnedNativeRow(entry.outer);
                continue;
            }
            hidePinnedNativeRow(entry.row, entry.name);
            if (entry.outer && entry.outer !== entry.row) hidePinnedNativeRow(entry.outer, entry.name);
        }

        const signature = JSON.stringify(pluginFavorites.map(item => [item.name, item.iconUrl || '']));
        let block = existingBlock && existingBlock.isConnected ? existingBlock : null;
        if (!block || block.parentElement !== ctx.listContainer || block.dataset.signature !== signature) {
            if (block) block.remove();
            block = createPinnedRecentBlock();
            block.dataset.signature = signature;
            const anchor = ctx.firstRow && ctx.firstRow.parentElement === ctx.listContainer
                ? ctx.firstRow
                : ctx.listContainer.firstChild;
            ctx.listContainer.insertBefore(block, anchor || null);
        } else {
            const anchor = ctx.firstRow && ctx.firstRow.parentElement === ctx.listContainer ? ctx.firstRow : null;
            if (anchor && block.nextElementSibling !== anchor) {
                ctx.listContainer.insertBefore(block, anchor);
            }
        }
    }

    // =========================================================================
    // Internal Bitable state access (React fiber -> active table/view store)
    // Used for accurate canvas hover previews and local filter snapshots.
    // =========================================================================

    let cachedInternalFaster = null;

    function isInternalBitableFasterNode(node) {
        return Boolean(
            node
            && typeof node === 'object'
            && node.activeModuleStore?.activeView
            && typeof node.getActiveTableAndView === 'function'
        );
    }

    function getInternalBitableFaster() {
        if (isInternalBitableFasterNode(cachedInternalFaster)) {
            return cachedInternalFaster;
        }
        cachedInternalFaster = null;
        const canvas = document.querySelector('.faster-view canvas, canvas[faster="1"], #bitable-container canvas');
        if (!canvas) return null;
        let fiber = null;
        const host = canvas.parentElement;
        if (host) {
            const fk = Object.keys(host).find(k => k.startsWith('__reactFiber'));
            if (fk) fiber = host[fk];
        }
        if (!fiber) {
            const ck = Object.keys(canvas).find(k => k.startsWith('__reactFiber'));
            if (ck) fiber = canvas[ck];
        }
        if (!fiber) return null;
        // Fast path: in large bases the sidebar tree can contain thousands of fibers before the
        // active store, so inspect the canvas ancestor chain first instead of traversing everything.
        let ancestor = fiber;
        for (let depth = 0; ancestor && depth < 400; depth += 1, ancestor = ancestor.return) {
            if (isInternalBitableFasterNode(ancestor.stateNode)) {
                cachedInternalFaster = ancestor.stateNode;
                return cachedInternalFaster;
            }
        }
        let root = fiber;
        while (root.return) root = root.return;
        const stack = [root];
        const seen = new Set();
        let guard = 0;
        while (stack.length && guard < 50000) {
            guard += 1;
            const f = stack.pop();
            if (!f || seen.has(f)) continue;
            seen.add(f);
            if (isInternalBitableFasterNode(f.stateNode)) {
                cachedInternalFaster = f.stateNode;
                return cachedInternalFaster;
            }
            if (f.sibling) stack.push(f.sibling);
            if (f.child) stack.push(f.child);
        }
        return null;
    }

    function getInternalBitableSnapshot() {
        const faster = getInternalBitableFaster();
        if (!faster) return null;
        try {
            const ams = faster.activeModuleStore;
            if (!ams?.activeTable || !ams?.activeView) return null;
            const renderer = ams.renderer;
            const widget = renderer?.getActiveWidget?.();
            const grid = widget && widget.source && typeof widget.getCellRect === 'function' ? widget : null;
            return {
                faster,
                ams,
                activeTable: ams.activeTable,
                activeView: ams.activeView,
                property: ams.activeView.property || {},
                fields: ams.activeTableFields || {},
                commandManager: renderer?.commandManager || null,
                grid,
            };
        } catch {
            return null;
        }
    }

    function getFieldNameMap(fields) {
        const map = {};
        if (!fields || typeof fields !== 'object') return map;
        for (const [id, field] of Object.entries(fields)) {
            if (field && typeof field === 'object') map[id] = cleanText(field.name || field._name || id);
        }
        return map;
    }

    function extractDisplayTextFromRawValue(value) {
        if (value == null) return '';
        if (typeof value === 'string') return value;
        if (typeof value === 'number' || typeof value === 'boolean') return String(value);
        if (Array.isArray(value)) {
            return value.map(item => {
                if (item == null) return '';
                if (typeof item === 'string' || typeof item === 'number') return String(item);
                if (typeof item === 'object') {
                    if (typeof item.text === 'string') return item.text;
                    if (typeof item.name === 'string') return item.name;
                    if (typeof item.en_name === 'string') return item.en_name;
                    if (typeof item.link === 'string') return item.text || item.link;
                }
                return '';
            }).filter(Boolean).join('');
        }
        if (typeof value === 'object') {
            for (const key of ['text', 'name', 'value', 'link']) {
                if (typeof value[key] === 'string' || typeof value[key] === 'number') return String(value[key]);
            }
        }
        return '';
    }

    // =========================================================================
    // Feature: 长文本悬停预览
    // =========================================================================

    const HOVER_TOOLTIP_ID = 'fbe-text-hover-tooltip';
    let hoverPreviewTimer = 0;
    function isEditableKeyboardTarget(target) {
        if (!target || target.nodeType !== 1) return false;
        const tag = String(target.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
        if (target.isContentEditable) return true;
        if (typeof target.closest === 'function' && target.closest('[contenteditable="true"], [role="textbox"]')) return true;
        return false;
    }

    let hoverPreviewPending = null;
    let hoverPreviewCurrentKey = '';
    let hoverPreviewPinned = false;
    let hoverPreviewCurrentText = '';

    function isInsideHoverPreview(node) {
        if (!node) return false;
        const tip = document.getElementById(HOVER_TOOLTIP_ID);
        if (!tip) return false;
        return node === tip || (typeof tip.contains === 'function' && tip.contains(node));
    }

    function ensureHoverPreviewTooltip() {
        let tip = document.getElementById(HOVER_TOOLTIP_ID);
        if (tip) return tip;
        tip = document.createElement('div');
        tip.id = HOVER_TOOLTIP_ID;
        tip.setAttribute('data-fbe-ui', '1');
        tip.setAttribute('role', 'tooltip');

        const bar = document.createElement('div');
        bar.className = 'fbe-hover-bar';
        const pinBtn = document.createElement('button');
        pinBtn.type = 'button';
        pinBtn.className = 'fbe-hover-btn fbe-hover-pin';
        pinBtn.textContent = '📌 固定阅读';
        pinBtn.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            hoverPreviewPinned = !hoverPreviewPinned;
            tip.classList.toggle('is-pinned', hoverPreviewPinned);
            pinBtn.textContent = hoverPreviewPinned ? '📌 已固定' : '📌 固定阅读';
        });
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'fbe-hover-btn fbe-hover-copy';
        copyBtn.textContent = '复制';
        copyBtn.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            copyTextToClipboard(hoverPreviewCurrentText, '已复制预览内容');
        });
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'fbe-hover-btn fbe-hover-close';
        closeBtn.textContent = '×';
        closeBtn.title = '关闭（Esc）';
        closeBtn.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            hideTextHoverPreview(true);
        });
        bar.append(pinBtn, copyBtn, closeBtn);

        const body = document.createElement('div');
        body.className = 'fbe-hover-body';

        tip.append(bar, body);
        document.body.append(tip);
        return tip;
    }

    function hideTextHoverPreview(force = false) {
        if (!force && hoverPreviewPinned) return;
        if (hoverPreviewTimer) {
            clearTimeout(hoverPreviewTimer);
            hoverPreviewTimer = 0;
        }
        hoverPreviewPending = null;
        hoverPreviewCurrentKey = '';
        hoverPreviewPinned = false;
        hoverPreviewCurrentText = '';
        const tip = document.getElementById(HOVER_TOOLTIP_ID);
        if (tip) {
            tip.classList.remove('is-visible', 'is-pinned', 'is-interactive');
            const pinBtn = tip.querySelector?.('.fbe-hover-pin');
            if (pinBtn) pinBtn.textContent = '📌 固定阅读';
        }
    }

    function positionHoverPreview(tip, clientX, clientY) {
        const margin = 12;
        const vw = window.innerWidth || 1280;
        const vh = window.innerHeight || 800;
        const rect = tip.getBoundingClientRect();
        let left = clientX + 14;
        let top = clientY + 18;
        if (left + rect.width > vw - margin) left = Math.max(margin, clientX - rect.width - 14);
        if (top + rect.height > vh - margin) top = Math.max(margin, clientY - rect.height - 14);
        tip.style.left = `${Math.round(left)}px`;
        tip.style.top = `${Math.round(top)}px`;
    }

    function showTextHoverPreview(text, clientX, clientY, key) {
        if (!settings.textHoverPreview) return;
        if (hoverPreviewPinned) return;
        const value = String(text ?? '');
        if (!value.trim()) return;
        const tip = ensureHoverPreviewTooltip();
        hoverPreviewCurrentText = value;
        hoverPreviewCurrentKey = key || '';
        const body = tip.querySelector?.('.fbe-hover-body') || tip;
        body.textContent = value;
        if (typeof body.scrollTop === 'number') body.scrollTop = 0;
        tip.classList.add('is-visible');
        const isLong = value.length > 120 || value.includes('\n') || (body.scrollHeight > body.clientHeight + 4);
        tip.classList.toggle('is-interactive', isLong);
        const bar = tip.querySelector?.('.fbe-hover-bar');
        if (bar) bar.hidden = !isLong;
        positionHoverPreview(tip, clientX, clientY);
    }

    function getCanvasHoverCellPreview(canvas, clientX, clientY) {
        const snap = getInternalBitableSnapshot();
        if (!snap?.grid) return null;
        const grid = snap.grid;
        const src = grid.source;
        if (!src) return null;
        const rect = canvas.getBoundingClientRect();
        const x = clientX - rect.left;
        const y = clientY - rect.top;
        const headerHeight = Number(grid.getColHeaderHeight?.() || 36);
        if (y < headerHeight || x < 0 || y > rect.height) return null;
        const visibleRecords = snap.activeView.getVisibleRecords?.() || [];
        const grouped = isGroupedGridSource(src);
        const row = findRowAtY(grid, y, getRenderedRowUpperBound(visibleRecords.length));
        if (row < 0) return null;
        const recordId = resolveRenderedRowRecordId(src, visibleRecords, row, grouped);
        if (!recordId) return null;

        const visibleFields = snap.activeView.getVisibleFields?.() || [];
        if (!visibleFields.length) return null;
        const rowHeaderWidth = Number(grid.rowHeaderWidth || grid.getRowHeaderWidth?.() || 0);
        const frozenCount = Math.max(0, Number(
            src.visibleFrozenCount
            ?? snap.activeView.getVisibleFrozenColumnCount?.()
            ?? 0
        ));
        let frozenWidth = 0;
        for (let i = 0; i < frozenCount && i < visibleFields.length; i += 1) {
            frozenWidth += Number(snap.activeView.getColumnWidth?.(visibleFields[i]) || 0);
        }
        const frozenRight = rowHeaderWidth + frozenWidth;

        let matchedCol = -1;
        let matchedRect = null;
        for (let col = 0; col < visibleFields.length; col += 1) {
            let cellRect;
            try { cellRect = grid.getCellRect({ row, col }); } catch { continue; }
            if (!cellRect || !Number.isFinite(cellRect.x)) continue;
            let left = cellRect.x;
            let right = cellRect.x + cellRect.width;
            if (col < frozenCount) {
                right = Math.min(right, frozenRight);
            } else {
                if (right <= frozenRight) continue;
                left = Math.max(left, frozenRight);
            }
            if (right <= left) continue;
            if (x >= left && x < right) {
                matchedCol = col;
                matchedRect = { width: cellRect.width };
                break;
            }
        }
        if (matchedCol < 0 || !matchedRect) return null;
        const fieldId = visibleFields[matchedCol];
        const field = snap.fields[fieldId];
        const record = snap.activeTable.records?.[recordId];
        const raw = record?.[fieldId];
        if (!raw) return null;
        const val = raw.value ?? raw;
        if (val == null) return null;
        let text = '';
        try {
            if (field && typeof field.cellValueToString === 'function') {
                text = field.cellValueToString(val);
            }
        } catch { /* fallback below */ }
        if (!text || text === 'null') {
            text = extractDisplayTextFromRawValue(val);
        }
        text = String(text ?? '');
        if (!text || text === 'null' || text === '[object Object]') return null;
        if (!shouldShowHoverPreview(text, matchedRect.width)) return null;
        return {
            text,
            key: `canvas:${recordId}:${fieldId}:${Math.round(x / 4)}:${row}`,
        };
    }

    function findTruncatedDomPreviewElement(target) {
        if (!target || target.nodeType !== 1) return null;
        if (isFbeUiElement(target)) return null;
        if (!target.closest?.('#bitable-container, .bitable-drawer-card, [class*="drawer"], [class*="Drawer"]')) return null;
        if (target.closest?.('button, [role="button"], [role="toolbar"], [role="menu"], [role="menubar"], [role="tablist"], [class*="toolbar" i], [class*="tool-bar" i]')) return null;
        if (target.closest?.('input, textarea, select, canvas, [contenteditable="true"]')) return null;
        let cur = target;
        for (let depth = 0; cur && depth < 5; depth += 1, cur = cur.parentElement) {
            if (isFbeUiElement(cur)) return null;
            if (cur.matches?.('button, [role="button"], [role="toolbar"], [role="menu"], [role="menubar"], [role="tablist"], [role="combobox"], input, textarea, select')) return null;
            if (cur.querySelector?.('button, [role="button"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="switch"], [role="combobox"], input, textarea, select, [contenteditable="true"]')) return null;
            const text = cleanText(cur.textContent || '');
            if (text.length < 6) continue;
            const childTexts = Array.from(cur.children || [])
                .map(child => cleanText(child.textContent || ''))
                .filter(Boolean);
            if (Array.from(cur.children || []).some(child => cleanText(child.textContent) === text)) continue;
            // 工具栏/操作条会把多个短标签拼成一大段文字，不能当作一条被截断的长文本。
            if (childTexts.length >= 2 && childTexts.every(item => item.length <= 12)) return null;
            let truncated = false;
            try {
                if (cur.scrollWidth > cur.clientWidth + 2 && cur.clientWidth > 0) truncated = true;
                if (cur.scrollHeight > cur.clientHeight + 2 && cur.clientHeight > 0 && cur.children.length === 0) truncated = true;
                const style = getComputedStyle(cur);
                if (style.textOverflow === 'ellipsis' && style.overflow !== 'visible' && cur.clientWidth > 0) {
                    if (cur.scrollWidth > cur.clientWidth + 1) truncated = true;
                }
            } catch { /* ignore */ }
            if (truncated && cur.textContent) {
                return {
                    text: cur.textContent,
                    width: cur.clientWidth || cur.getBoundingClientRect().width || 180,
                    key: `dom:${text.slice(0, 40)}:${cur.clientWidth}`,
                };
            }
        }
        return null;
    }

    function scheduleHoverPreview(event) {
        if (!settings.textHoverPreview) return;
        if (hoverPreviewPinned) return;
        const target = event.target;
        if (!target || target.nodeType !== 1) {
            hideTextHoverPreview();
            return;
        }
        if (isInsideHoverPreview(target)) {
            if (hoverPreviewTimer) {
                clearTimeout(hoverPreviewTimer);
                hoverPreviewTimer = 0;
            }
            return;
        }
        if (isFbeUiElement(target)) {
            hideTextHoverPreview();
            return;
        }
        if (target.closest?.('button, [role="button"], [role="toolbar"], [role="menu"], [role="menubar"], [role="tablist"], [class*="toolbar" i], [class*="tool-bar" i]')) {
            if (hoverPreviewCurrentKey) hideTextHoverPreview();
            return;
        }
        const canvas = target.matches?.('canvas') ? target : target.closest?.('.faster-view canvas, #bitable-container canvas');
        if (!canvas) {
            // Non-canvas DOM truncation preview (record drawer / cards etc.)
            const domPreview = findTruncatedDomPreviewElement(target);
            if (!domPreview) {
                if (hoverPreviewCurrentKey) hideTextHoverPreview();
                return;
            }
            hoverPreviewPending = { kind: 'dom', clientX: event.clientX, clientY: event.clientY, domPreview };
        } else {
            hoverPreviewPending = { kind: 'canvas', clientX: event.clientX, clientY: event.clientY, canvas };
        }
        if (hoverPreviewTimer) clearTimeout(hoverPreviewTimer);
        const pendingRef = hoverPreviewPending;
        hoverPreviewTimer = setTimeout(() => {
            hoverPreviewTimer = 0;
            if (!settings.textHoverPreview || hoverPreviewPending !== pendingRef) return;
            const pending = pendingRef;
            if (pending.kind === 'dom') {
                const preview = pending.domPreview;
                if (!preview) return;
                if (!shouldShowHoverPreview(preview.text, preview.width) && cleanText(preview.text).length < 6) return;
                showTextHoverPreview(preview.text, pending.clientX, pending.clientY, preview.key);
                return;
            }
            const preview = getCanvasHoverCellPreview(pending.canvas, pending.clientX, pending.clientY);
            if (!preview) {
                hideTextHoverPreview();
                return;
            }
            showTextHoverPreview(preview.text, pending.clientX, pending.clientY, preview.key);
        }, 260);
    }

    // =========================================================================
    // Feature: 人员常用置顶
    // =========================================================================

    let peopleUsage = normalizePeopleUsage(readStorage(PEOPLE_USAGE_KEY, {}));
    let peopleScanScheduled = false;

    function savePeopleUsage(nextUsage) {
        peopleUsage = normalizePeopleUsage(nextUsage);
        writeStorage(PEOPLE_USAGE_KEY, peopleUsage);
        schedulePeopleScan();
    }

    // 旧历史只按姓名聚合，无法确认对应人员。只填搜索，最终选择留给飞书原生列表。
    function searchRecentPerson(name, contentRoot) {
        if (!settings.recentPeopleFirst || !contentRoot?.isConnected) return;
        const input = contentRoot.querySelector('input.b-select-search, input[placeholder*="Search" i], input[placeholder*="搜索"]');
        if (!input || input.disabled || input.readOnly) {
            showFbeToast('未找到可用的搜索框，请在飞书列表中手动选择人员');
            return;
        }
        setNativeInputValue(input, name, false);
    }

    function renderRecentPeopleBlock(contentRoot) {
        if (!contentRoot || !settings.recentPeopleFirst) return;
        const topPeople = getTopRecentPeople(peopleUsage, 5);
        let block = contentRoot.querySelector(':scope > .fbe-recent-people-block');
        if (topPeople.length === 0) {
            block?.remove();
            return;
        }
        const signature = JSON.stringify(topPeople.map(p => p.name));
        if (!block) {
            block = document.createElement('div');
            block.className = 'fbe-recent-people-block';
            block.setAttribute('data-fbe-ui', '1');
            const anchor = contentRoot.querySelector('.ud-user-panel-container');
            if (anchor && anchor.parentElement === contentRoot) {
                contentRoot.insertBefore(block, anchor);
            } else {
                contentRoot.append(block);
            }
        }
        if (block.dataset.signature === signature) return;
        block.dataset.signature = signature;
        block.innerHTML = '';

        const header = document.createElement('div');
        header.className = 'fbe-recent-people-header';
        header.textContent = '常用姓名 · 搜索后请核对部门';
        block.append(header);

        for (const person of topPeople) {
            const row = document.createElement('button');
            row.type = 'button';
            row.className = 'fbe-recent-person-row';
            row.dataset.personName = person.name;
            row.title = `搜索 ${person.name}，请在下方列表确认`;
            row.textContent = person.name;
            row.addEventListener('mousedown', event => event.preventDefault());
            row.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                searchRecentPerson(person.name, contentRoot);
            });
            block.append(row);
        }
    }

    function scanAndInjectRecentPeople() {
        if (!settings.recentPeopleFirst || !document.body) return;
        // Feishu's dropdown wrapper may be zero-height even though the panel is visible.
        for (const panel of document.querySelectorAll('.b-select-dropdown-content .ud-user-panel-container')) {
            if (!isElementVisible(panel)) continue;
            const content = panel.closest('.b-select-dropdown-content');
            if (content && !isFbeUiElement(content)) renderRecentPeopleBlock(content);
        }
    }

    function schedulePeopleScan() {
        if (!settings.recentPeopleFirst || peopleScanScheduled) return;
        peopleScanScheduled = true;
        requestAnimationFrame(() => {
            peopleScanScheduled = false;
            scanAndInjectRecentPeople();
        });
    }

    // =========================================================================
    // Feature: 个人筛选快照
    // =========================================================================

    let filterSnapshots = normalizeFilterSnapshots(readStorage(FILTER_SNAPSHOTS_KEY, []));
    let filterCache = normalizeFilterCache(readStorage(FILTER_CACHE_KEY, {}));
    let lastFilterCacheRestoreKey = '';
    let filterCacheRestoreRetries = new Map();
    let filterCacheRestoreLastError = '';
    let suppressFilterCacheSyncUntil = 0;
    let filterSnapshotPanelScanScheduled = false;
    let fbeToastTimer = 0;

    function getCurrentAccountScopeKey() {
        try {
            const host = typeof location !== 'undefined' && location?.hostname ? location.hostname : '';
            const uid = window?.User?.user_id || window?.__INITIAL_STATE__?.user?.id || '';
            return uid ? `${host}|${uid}` : host;
        } catch {
            return '';
        }
    }

    let lastUndoDeleteAction = null;

    function undoLastSnapshotDelete() {
        if (!lastUndoDeleteAction || typeof lastUndoDeleteAction.restore !== 'function') {
            return { ok: false, message: '没有可撤销的删除记录' };
        }
        const action = lastUndoDeleteAction;
        lastUndoDeleteAction = null;
        action.restore();
        showFbeToast(`已恢复「${action.label}」`);
        return { ok: true, label: action.label };
    }

    function showFbeToast(message, duration = 3000, undoAction = null) {
        if (!document.body) return;
        let toast = document.getElementById('fbe-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'fbe-toast';
            toast.setAttribute('data-fbe-ui', '1');
            toast.setAttribute('role', 'status');
            document.body.append(toast);
        }
        if (undoAction && typeof undoAction.restore === 'function') {
            lastUndoDeleteAction = undoAction;
            toast.innerHTML = '';
            toast.style.pointerEvents = 'auto';
            const textSpan = document.createElement('span');
            textSpan.textContent = message || '';
            const undoBtn = document.createElement('button');
            undoBtn.type = 'button';
            undoBtn.className = 'fbe-toast-undo';
            undoBtn.textContent = '撤销';
            undoBtn.style.cssText = 'margin-left:8px;padding:1px 7px;border:1px solid rgba(255,255,255,0.45);border-radius:4px;background:rgba(255,255,255,0.16);color:#fff;font-size:11px;cursor:pointer;';
            undoBtn.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                undoLastSnapshotDelete();
            });
            toast.append(textSpan, undoBtn);
            duration = Math.max(duration, 6500);
        } else {
            toast.textContent = message || '';
            toast.style.pointerEvents = 'none';
        }
        toast.classList.add('is-visible');
        if (fbeToastTimer) clearTimeout(fbeToastTimer);
        fbeToastTimer = setTimeout(() => {
            fbeToastTimer = 0;
            const current = document.getElementById('fbe-toast');
            if (current) {
                current.classList.remove('is-visible');
                current.style.pointerEvents = 'none';
            }
        }, duration);
    }

    function saveFilterSnapshots(nextList) {
        filterSnapshots = normalizeFilterSnapshots(nextList);
        const res = writeStorage(FILTER_SNAPSHOTS_KEY, filterSnapshots);
        scheduleFilterSnapshotPanelScan();
        renderFilterSnapshotPanelBlock();
        return res;
    }

    function saveFilterCache(nextCache) {
        filterCache = normalizeFilterCache(nextCache);
        return writeStorage(FILTER_CACHE_KEY, filterCache);
    }

    function getFilterCacheViewKey(snap = null) {
        const current = snap || getInternalBitableSnapshot();
        if (!current) return '';
        const baseKey = deriveBitableBaseKey(location.href);
        const tableId = current.ams.activeTableId || current.activeTable?.id || '';
        const viewId = current.ams.activeViewId || current.activeView?.id || '';
        if (!baseKey || !tableId || !viewId) return '';
        return `${baseKey}|${tableId}|${viewId}`;
    }

    function cacheFilterForCurrentView(filterInfo, snapshotId = '') {
        const key = getFilterCacheViewKey();
        if (!key) return { ok: false, backend: 'memory', error: '未识别当前视图' };
        const sanitized = sanitizeFilterInfoSnapshot(filterInfo);
        if (sanitized.conditions.length === 0) {
            return saveFilterCache(clearFilterCacheEntry(filterCache, key));
        }
        return saveFilterCache(setFilterCacheEntry(filterCache, key, sanitized, snapshotId));
    }

    function clearFilterCacheForCurrentView(expectedKey = '', expectedUpdatedAt = '') {
        const key = expectedKey || getFilterCacheViewKey();
        if (!key) return { ok: true, backend: 'noop', error: '' };
        if (expectedUpdatedAt) {
            const cur = filterCache[key];
            if (!cur || String(cur.updatedAt || '') !== String(expectedUpdatedAt)) {
                return { ok: true, backend: 'noop', error: '' };
            }
        }
        return saveFilterCache(clearFilterCacheEntry(filterCache, key));
    }

    function captureCurrentFilterSnapshot() {
        const snap = getInternalBitableSnapshot();
        if (!snap) return { ok: false, message: '未检测到当前多维表格视图，请刷新页面后重试' };
        const filterInfo = sanitizeFilterInfoSnapshot(snap.activeView.property?.filterInfo);
        if (filterInfo.conditions.length === 0) {
            return { ok: false, message: '当前视图没有筛选条件，请先在「筛选」面板中设置条件再保存' };
        }
        const fieldNames = getFieldNameMap(snap.fields);
        let name = summarizeFilterSnapshot(filterInfo.conditions, fieldNames, snap.fields);
        // 记录保存时的字段名，字段被删除后仍能显示原名并标记「已删除」。
        const conditionFieldNames = {};
        for (const cond of filterInfo.conditions) {
            const fieldName = cleanText(fieldNames?.[cond.fieldId] || '');
            if (cond.fieldId && fieldName) conditionFieldNames[cond.fieldId] = fieldName;
        }
        const tableKey = getActiveRecordTableKey(snap);
        const tableId = snap.ams.activeTableId || snap.activeTable?.id || '';
        const tableName = cleanText(snap.activeTable?.name || '');
        const accountKey = getCurrentAccountScopeKey();

        const existingIndex = filterSnapshots.findIndex(item =>
            doesFilterSnapshotBelongToTable(item, tableKey, tableId)
            && areFilterInfosEquivalent(item.filterInfo, filterInfo)
        );
        if (existingIndex >= 0) {
            const existing = filterSnapshots[existingIndex];
            const updated = {
                ...existing,
                name: name || existing.name,
                tableKey: tableKey || existing.tableKey || '',
                tableId: tableId || existing.tableId || '',
                tableName: tableName || existing.tableName || '',
                accountKey: accountKey || existing.accountKey || '',
                createdAt: Date.now(),
                filterInfo,
                fieldNames: conditionFieldNames,
            };
            const nextList = filterSnapshots
                .map((item, index) => index === existingIndex ? updated : item)
                .filter((item, index) => index === existingIndex || !(
                    doesFilterSnapshotBelongToTable(item, tableKey, tableId)
                    && areFilterInfosEquivalent(item.filterInfo, filterInfo)
                ));
            const persistRes = saveFilterSnapshots(nextList);
            cacheFilterForCurrentView(filterInfo, updated.id);
            if (!persistRes.ok) {
                return {
                    ok: false,
                    persisted: false,
                    transient: true,
                    snapshot: updated,
                    message: `「${updated.name}」仅在本次页面生效，本地存储写入失败（建议在「配置导入导出」导出备份）`,
                };
            }
            return {
                ok: true,
                persisted: true,
                snapshot: updated,
                overwritten: true,
                message: `已覆盖个人快照「${updated.name}」`,
            };
        }

        const existingNames = new Set(
            filterSnapshots
                .filter(item => doesFilterSnapshotBelongToTable(item, tableKey, tableId))
                .map(item => item.name)
        );
        if (existingNames.has(name)) {
            let idx = 2;
            while (existingNames.has(`${name} (${idx})`)) idx += 1;
            name = `${name} (${idx})`;
        }
        const snapshot = {
            id: `fs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name,
            tableKey,
            tableId,
            tableName,
            accountKey,
            createdAt: Date.now(),
            filterInfo,
            fieldNames: conditionFieldNames,
        };
        const persistRes = saveFilterSnapshots([snapshot, ...filterSnapshots]);
        cacheFilterForCurrentView(filterInfo, snapshot.id);
        if (!persistRes.ok) {
            return {
                ok: false,
                persisted: false,
                transient: true,
                snapshot,
                message: `「${name}」仅在本次页面生效，本地存储写入失败（建议在「配置导入导出」导出备份）`,
            };
        }
        return { ok: true, persisted: true, snapshot, message: `已保存筛选快照「${name}」` };
    }

    function applyFilterSnapshotById(snapshotId) {
        const snapshot = filterSnapshots.find(item => item.id === snapshotId);
        if (!snapshot) return { ok: false, message: '筛选快照不存在' };
        const snap = getInternalBitableSnapshot();
        if (!snap?.commandManager) return { ok: false, message: '未检测到当前视图状态，请刷新页面后重试' };
        const tableId = snap.ams.activeTableId || snap.activeTable?.id || '';
        const viewId = snap.ams.activeViewId || snap.activeView?.id || '';
        if (!tableId || !viewId) return { ok: false, message: '无法获取当前数据表或视图 ID' };
        const currentTableKey = getActiveRecordTableKey(snap);
        const check = validateFilterSnapshotForTable(
            snapshot,
            currentTableKey,
            tableId,
            snap.fields,
            getCurrentAccountScopeKey()
        );
        if (!check.ok) {
            return { ok: false, reason: check.reason, message: check.message };
        }
        const filterInfo = check.filterInfo;
        try {
            const result = snap.commandManager.execute({
                cmd: 'SetFilterInfo',
                tableId,
                viewId,
                filterInfo,
            });
            if (!isBitableCommandSuccess(result)) {
                return { ok: false, message: `套用失败：飞书拒绝了该筛选条件${result?.failInfo ? `（${String(result.failInfo)}）` : ''}` };
            }
        } catch (error) {
            return { ok: false, message: `套用失败：${error?.message || error}` };
        }
        const cacheRes = cacheFilterForCurrentView(filterInfo, snapshot.id);
        if (!cacheRes.ok) {
            return {
                ok: true,
                persisted: false,
                message: `已套用「${snapshot.name}」（仅本次生效，本地缓存写入失败）`,
            };
        }
        return {
            ok: true,
            persisted: true,
            message: `已套用筛选快照「${snapshot.name}」，已缓存个人筛选状态（刷新或切回本视图仍会保留）`,
        };
    }

    function maybeRestoreFilterCache(forceRetry = false) {
        if (!settings.filterSnapshots) return { ok: false, skipped: true };
        const snap = getInternalBitableSnapshot();
        if (!snap?.commandManager) return { ok: false, skipped: true };
        const key = getFilterCacheViewKey(snap);
        if (!key) return { ok: false, skipped: true };
        if (!forceRetry && key === lastFilterCacheRestoreKey) return { ok: true, skipped: true };
        const entry = filterCache[key];
        if (!entry) {
            lastFilterCacheRestoreKey = key;
            filterCacheRestoreRetries.delete(key);
            filterCacheRestoreLastError = '';
            return { ok: true, skipped: true };
        }
        const target = sanitizeFilterInfoSnapshot(entry.filterInfo);
        if (target.conditions.length === 0) {
            lastFilterCacheRestoreKey = key;
            return { ok: true, skipped: true };
        }
        const tableId = snap.ams.activeTableId || snap.activeTable?.id || '';
        const viewId = snap.ams.activeViewId || snap.activeView?.id || '';
        if (!tableId || !viewId) return { ok: false, skipped: true };
        const fieldCheck = validateFilterSnapshotForTable(
            { filterInfo: target },
            '',
            '',
            snap.fields,
            ''
        );
        if (!fieldCheck.ok) {
            filterCacheRestoreLastError = fieldCheck.message;
            return { ok: false, preservedCache: true, message: fieldCheck.message };
        }
        const current = sanitizeFilterInfoSnapshot(snap.activeView.property?.filterInfo);
        if (areFilterInfosEquivalent(current, target)) {
            lastFilterCacheRestoreKey = key;
            filterCacheRestoreRetries.delete(key);
            filterCacheRestoreLastError = '';
            return { ok: true, alreadyMatched: true };
        }
        const prevAttempts = filterCacheRestoreRetries.get(key) || 0;
        if (!forceRetry && prevAttempts >= 3) {
            return { ok: false, exhausted: true, preservedCache: true, message: filterCacheRestoreLastError || '个人筛选缓存自动恢复失败，可手动重试' };
        }
        try {
            const res = snap.commandManager.execute({
                cmd: 'SetFilterInfo',
                tableId,
                viewId,
                filterInfo: JSON.parse(JSON.stringify(target)),
            });
            if (!isBitableCommandSuccess(res)) {
                filterCacheRestoreRetries.set(key, prevAttempts + 1);
                filterCacheRestoreLastError = `未能恢复个人筛选缓存（${res?.failInfo ? String(res.failInfo) : '命令被拒绝'}），已保留缓存`;
                showFbeToast(filterCacheRestoreLastError, 3000);
                renderFilterSnapshotPanelBlock();
                return { ok: false, preservedCache: true, message: filterCacheRestoreLastError };
            }
            lastFilterCacheRestoreKey = key;
            filterCacheRestoreRetries.delete(key);
            filterCacheRestoreLastError = '';
            showFbeToast('已恢复个人筛选缓存（未保存到公共视图）', 3000);
            renderFilterSnapshotPanelBlock();
            return { ok: true };
        } catch (err) {
            filterCacheRestoreRetries.set(key, prevAttempts + 1);
            filterCacheRestoreLastError = `未能恢复个人筛选缓存（${err?.message || '执行异常'}），已保留缓存`;
            showFbeToast(filterCacheRestoreLastError, 3000);
            renderFilterSnapshotPanelBlock();
            return { ok: false, preservedCache: true, message: filterCacheRestoreLastError };
        }
    }

    function findLocalFilterBarInfo() {
        const contents = Array.from(document.querySelectorAll('.local-operation-notice-tag-content'))
            .filter(el => {
                if (isFbeUiElement(el)) return false;
                const text = cleanText(el.textContent || '');
                if (!/筛选|Filter/i.test(text)) return false;
                if (!/(?:Clear|Save|清除|保存)/i.test(text)) return false;
                return isElementVisible(el) || el.dataset.fbeCollapsed === '1' || el.closest?.('[data-fbe-collapsed="1"]');
            });
        const content = contents[0];
        if (!content) return null;
        const parentTag = content.closest?.('.local-operation-notice-tag');
        const hideTargets = [content];
        if (parentTag && parentTag !== content) hideTargets.push(parentTag);
        const buttons = Array.from(content.querySelectorAll('button, [role="button"]')).filter(el => !isFbeUiElement(el));
        const findButton = (re) => buttons.find(btn => re.test(cleanText(btn.textContent || '')) || re.test(btn.getAttribute?.('aria-label') || ''));
        return {
            content,
            hideTargets,
            clearBtn: findButton(/^(Clear|Discard|Reset|清除|重置|恢复默认|取消修改)$/i),
            saveBtn: findButton(/^(Save|Save View|Save Changes|保存|保存视图|保存更改)$/i),
        };
    }

    function findAllViewSaveBarInfos() {
        const contents = Array.from(document.querySelectorAll('.local-operation-notice-tag-content'))
            .filter(el => {
                if (isFbeUiElement(el)) return false;
                const text = cleanText(el.textContent || '');
                if (!/(?:Clear|Save|清除|保存)/i.test(text)) return false;
                const hasViewChangeText = /(调整|修改|更改|排序|筛选|分组|字段配置|视图配置|视图|行高|条件格式|adjusted|changed|modified|updated|sort|filter|group|view)/i.test(text);
                if (!hasViewChangeText) return false;
                return isElementVisible(el) || el.dataset.fbeCollapsed === '1' || el.closest?.('[data-fbe-collapsed="1"]');
            });
        return contents.map(content => {
            const parentTag = content.closest?.('.local-operation-notice-tag');
            const hideTargets = [content];
            if (parentTag && parentTag !== content) hideTargets.push(parentTag);
            const buttons = Array.from(content.querySelectorAll('button, [role="button"]')).filter(el => !isFbeUiElement(el));
            const findButton = (re) => buttons.find(btn => re.test(cleanText(btn.textContent || '')) || re.test(btn.getAttribute?.('aria-label') || ''));
            return {
                content,
                hideTargets,
                saveBtn: findButton(/^(Save|Save View|Save Changes|保存|保存视图|保存更改)$/i),
                clearBtn: findButton(/^(Clear|Discard|Reset|清除|重置|恢复默认|取消修改)$/i),
            };
        });
    }

    function findViewSaveBarInfo() {
        return findAllViewSaveBarInfos()[0] || null;
    }

    function restoreCollapsedFilterBars() {
        for (const el of document.querySelectorAll('[data-fbe-collapsed="1"]')) {
            if (!el || !el.dataset) continue;
            el.style.display = el.dataset.fbePrevDisplay || '';
            delete el.dataset.fbeCollapsed;
            delete el.dataset.fbePrevDisplay;
        }
    }

    function collapseFilterBar(barInfo) {
        if (!barInfo) return;
        for (const el of barInfo.hideTargets) {
            if (!el || !el.dataset) continue;
            if (el.dataset.fbeCollapsed !== '1') {
                el.dataset.fbePrevDisplay = el.style.display || '';
                el.dataset.fbeCollapsed = '1';
            }
            el.style.setProperty('display', 'none', 'important');
        }
    }

    function removePersonalFilterChip() {
        const chip = document.getElementById('fbe-personal-filter-chip');
        if (chip) chip.remove();
        const wsBtn = dockedWorkStateButton || document.querySelector('.fbe-ws-fab-btn');
        if (wsBtn) mountWorkStateQuickButton(wsBtn);
    }

    let dockedWorkStateButton = null;
    let workStateButtonMountScheduled = false;

    function detectFeishuPageTheme() {
        if (typeof document === 'undefined') return 'light';
        const attrs = [];
        const classes = [];
        const shellNodes = [
            document.documentElement,
            document.body,
            ...Array.from(document.querySelectorAll?.('.bitable-container, .bitable-root, #root, #app, #bitable-app') || []).slice(0, 4),
        ].filter(Boolean);

        for (const el of shellNodes) {
            for (const attr of FEISHU_THEME_ATTRS) {
                const val = el.getAttribute?.(attr);
                if (!val) continue;
                if (attr === 'data-dark-mode') {
                    const lv = String(val).trim().toLowerCase();
                    if (lv === 'true' || lv === '1') attrs.push('dark');
                    else if (lv === 'false' || lv === '0') attrs.push('light');
                } else {
                    attrs.push(val);
                }
            }
            classes.push(getClassString(el));
        }

        const bgColors = [];
        if (typeof getComputedStyle === 'function') {
            const bgCandidates = [
                ...Array.from(document.querySelectorAll?.('.bitable-toolbar, .bitable-container, .bitable-content, .suite-content, #bitable-app, #root, #app') || []).slice(0, 6),
                document.body,
                document.documentElement,
            ].filter(Boolean);
            for (const el of bgCandidates) {
                try {
                    const bg = getComputedStyle(el)?.backgroundColor;
                    if (bg) bgColors.push(bg);
                } catch { /* ignore */ }
            }
        }
        return resolveThemeFromSignals({ attrs, classes, bgColors });
    }

    let feishuThemeObserver = null;

    function syncFeishuPageTheme() {
        if (typeof document === 'undefined') return 'light';
        const theme = detectFeishuPageTheme();
        const root = document.getElementById(UI_ROOT_ID);
        if (root && root.getAttribute('data-fbe-theme') !== theme) {
            root.setAttribute('data-fbe-theme', theme);
        }
        const wsBtns = new Set();
        if (dockedWorkStateButton) wsBtns.add(dockedWorkStateButton);
        for (const el of document.querySelectorAll?.('.fbe-ws-fab-btn') || []) wsBtns.add(el);
        for (const btn of wsBtns) {
            if (btn.getAttribute?.('data-fbe-theme') !== theme) {
                btn.setAttribute?.('data-fbe-theme', theme);
            }
        }
        for (const bar of document.querySelectorAll?.('.fbe-field-filter-bar') || []) {
            if (bar.getAttribute?.('data-fbe-theme') !== theme) {
                bar.setAttribute?.('data-fbe-theme', theme);
            }
        }
        return theme;
    }

    function ensureFeishuThemeObserver() {
        if (feishuThemeObserver || typeof MutationObserver !== 'function' || typeof document === 'undefined') return;
        const targets = [document.documentElement, document.body].filter(Boolean);
        if (!targets.length) return;
        let scheduled = false;
        feishuThemeObserver = new MutationObserver(() => {
            if (scheduled) return;
            scheduled = true;
            const run = () => {
                scheduled = false;
                syncFeishuPageTheme();
            };
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
            else setTimeout(run, 16);
        });
        const opts = { attributes: true, attributeFilter: ['class', 'style', ...FEISHU_THEME_ATTRS] };
        for (const target of targets) {
            try { feishuThemeObserver.observe(target, opts); } catch { /* ignore */ }
        }
    }

    function mountWorkStateQuickButton(btn) {
        if (!btn) return;
        syncFeishuPageTheme();
        // Deduplicate any orphaned view-settings triggers left behind by SPA re-mounts.
        if (typeof document.querySelectorAll === 'function') {
            for (const stale of document.querySelectorAll('.fbe-ws-fab-btn')) {
                if (stale !== btn) stale.remove();
            }
        }
        const chip = document.getElementById('fbe-personal-filter-chip');
        if (chip && chip.isConnected && chip.parentElement && chip.closest?.('.bitable-toolbar')) {
            delete btn.dataset.fbeMountPending;
            if (chip.nextElementSibling !== btn) chip.insertAdjacentElement('afterend', btn);
            return;
        }
        const colorCandidates = Array.from(document.querySelectorAll(
            '.bitable-toolbar .toolbar-color-wrapper, .bitable-toolbar #base_view_color_toolbar_entry'
        )).filter(el => !isFbeUiElement(el));
        const colorWrapper = colorCandidates.find(isElementVisible) || null;
        if (colorWrapper && colorWrapper.parentElement) {
            delete btn.dataset.fbeMountPending;
            if (colorWrapper.nextElementSibling !== btn) colorWrapper.insertAdjacentElement('afterend', btn);
            return;
        }
        const toolbarLeft = document.querySelector('.bitable-toolbar .toolbar-left-group');
        if (toolbarLeft) {
            delete btn.dataset.fbeMountPending;
            if (btn.parentElement !== toolbarLeft || toolbarLeft.lastElementChild !== btn) toolbarLeft.append(btn);
            return;
        }
        // Toolbar is still loading (skeleton state): keep hidden inside launcher root to avoid jumping into view tabs.
        btn.dataset.fbeMountPending = '1';
        const root = document.getElementById(UI_ROOT_ID);
        if (root && btn.parentElement !== root) root.append(btn);
    }

    function scheduleWorkStateQuickButtonMount() {
        if (workStateButtonMountScheduled || !dockedWorkStateButton) return;
        workStateButtonMountScheduled = true;
        requestAnimationFrame(() => {
            workStateButtonMountScheduled = false;
            if (!dockedWorkStateButton || dockedWorkStateButton.hidden) return;
            mountWorkStateQuickButton(dockedWorkStateButton);
        });
    }

    function mountPersonalFilterChip(wrap) {
        if (!wrap) return;
        const colorCandidates = Array.from(document.querySelectorAll(
            '.bitable-toolbar .toolbar-color-wrapper, .bitable-toolbar #base_view_color_toolbar_entry'
        )).filter(el => !isFbeUiElement(el));
        const colorWrapper = colorCandidates.find(isElementVisible) || null;
        if (colorWrapper && colorWrapper.parentElement) {
            if (wrap.parentElement !== colorWrapper.parentElement || colorWrapper.nextElementSibling !== wrap) {
                colorWrapper.insertAdjacentElement('afterend', wrap);
            }
            return;
        }
        // Fallback to the original view-tab-bar position when the toolbar fill entry is unavailable.
        const anchor = document.querySelector('.bitable-view-tab-bar')
            || document.querySelector('.bitable-view-head-wrapper')
            || document.querySelector('.bitable-table-container');
        if (anchor) {
            if (wrap.parentElement !== anchor) anchor.append(wrap);
        } else if (!wrap.isConnected) {
            document.body.append(wrap);
        }
    }

    function ensurePersonalFilterChip(statusText) {
        let wrap = document.getElementById('fbe-personal-filter-chip');
        if (!wrap || !wrap.isConnected) {
            wrap = document.createElement('div');
            wrap.id = 'fbe-personal-filter-chip';
            wrap.className = 'fbe-personal-filter-chip-wrap';
            wrap.setAttribute('data-fbe-ui', '1');

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'fbe-personal-filter-chip';
            btn.title = '个人筛选已生效（仅本地），点击展开操作';
            const dot = document.createElement('span');
            dot.className = 'fbe-personal-filter-dot';
            const label = document.createElement('span');
            label.className = 'fbe-personal-filter-label';
            label.textContent = '个人筛选';
            btn.append(dot, label);

            const menu = document.createElement('div');
            menu.className = 'fbe-personal-filter-menu';

            const status = document.createElement('div');
            status.className = 'fbe-personal-filter-status';
            const saveGlobalBtn = document.createElement('button');
            saveGlobalBtn.type = 'button';
            saveGlobalBtn.className = 'fbe-personal-filter-action';
            saveGlobalBtn.textContent = '保存到公共视图';
            saveGlobalBtn.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                wrap.classList.remove('is-open');
                savePersonalFilterGlobally();
            });
            const clearBtn = document.createElement('button');
            clearBtn.type = 'button';
            clearBtn.className = 'fbe-personal-filter-action is-remove';
            clearBtn.textContent = '清除个人筛选';
            clearBtn.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                wrap.classList.remove('is-open');
                clearPersonalFilterState();
            });
            const openBtn = document.createElement('button');
            openBtn.type = 'button';
            openBtn.className = 'fbe-personal-filter-action';
            openBtn.textContent = '打开我的筛选';
            openBtn.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                wrap.classList.remove('is-open');
                openFilterPanelFromChip();
            });
            menu.append(status, saveGlobalBtn, clearBtn, openBtn);

            btn.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                wrap.classList.toggle('is-open');
            });
            wrap.addEventListener('mouseenter', () => wrap.classList.add('is-hover'));
            wrap.addEventListener('mouseleave', () => wrap.classList.remove('is-hover', 'is-open'));

            wrap.append(btn, menu);
            mountPersonalFilterChip(wrap);
        }
        const statusEl = wrap.querySelector('.fbe-personal-filter-status');
        if (statusEl) statusEl.textContent = statusText || '个人筛选已生效（仅本地）';
        wrap.dataset.statusText = statusText || '';
        mountPersonalFilterChip(wrap);
        const wsBtn = dockedWorkStateButton || document.querySelector('.fbe-ws-fab-btn');
        if (wsBtn) mountWorkStateQuickButton(wsBtn);
    }

    function executeGlobalFilterSave(info = null, barInfo = null) {
        const resolvedBar = barInfo || findLocalFilterBarInfo();
        const saveTarget = info?.clickable || resolvedBar?.saveBtn || null;
        if (!saveTarget || !saveTarget.isConnected || saveTarget.disabled || saveTarget.getAttribute?.('aria-disabled') === 'true') {
            showFbeToast('保存按钮已失效或不可点击，未保存到公共视图（个人缓存已保留）');
            return false;
        }
        const sourceViewKey = getCurrentViewKey(location.href);
        const sourceCacheKey = getFilterCacheViewKey();
        const sourceCacheVersion = sourceCacheKey && filterCache[sourceCacheKey]
            ? String(filterCache[sourceCacheKey].updatedAt || '')
            : '';

        // Restore any collapsed bar first so Feishu's own click handler receives a visible click
        restoreCollapsedFilterBars();
        let clickRes = { ok: false, error: '' };
        if (info) {
            clickRes = performViewSaveClick(info);
        } else {
            const derivedInfo = classifyViewSaveClick(saveTarget);
            if (derivedInfo) {
                clickRes = performViewSaveClick(derivedInfo);
            } else {
                clickRes = performViewSaveClick({ clickable: saveTarget, summary: '筛选条件' });
            }
        }
        if (!clickRes.ok) {
            showFbeToast(clickRes.error || '未能触发原生保存按钮，未保存到公共视图（个人缓存已保留）');
            return false;
        }

        suppressFilterCacheSyncUntil = Date.now() + 5000;
        showFbeToast('正在保存到公共视图…', 3000);
        const started = Date.now();
        const finalize = () => {
            // Never clear cache or claim success if user switched away from the source view
            if (getCurrentViewKey(location.href) !== sourceViewKey || getFilterCacheViewKey() !== sourceCacheKey) {
                suppressFilterCacheSyncUntil = 0;
                return;
            }
            const stillLocal = findLocalFilterBarInfo();
            if (stillLocal) {
                if (Date.now() - started < 4500) {
                    setTimeout(finalize, 150);
                    return;
                }
                suppressFilterCacheSyncUntil = 0;
                showFbeToast('未能确认保存到公共视图，已保留个人筛选缓存');
                return;
            }
            if (sourceCacheKey) {
                clearFilterCacheForCurrentView(sourceCacheKey, sourceCacheVersion);
            }
            suppressFilterCacheSyncUntil = 0;
            showFbeToast('已保存到公共视图');
            applyPersonalFilterCollapse();
        };
        setTimeout(finalize, 300);
        return true;
    }

    function savePersonalFilterGlobally() {
        const barInfo = findLocalFilterBarInfo();
        if (!barInfo || !barInfo.saveBtn) {
            showFbeToast('未找到保存入口，请打开筛选面板后重试');
            return;
        }
        executeGlobalFilterSave(null, barInfo);
    }

    function applyGlobalSaveNow() {
        const sourceViewKey = getCurrentViewKey(location.href);
        restoreCollapsedFilterBars();
        const barInfo = findViewSaveBarInfo();
        if (barInfo?.saveBtn) {
            const res = performViewSaveClick({ clickable: barInfo.saveBtn, summary: '当前视图设置' });
            if (res.ok) {
                undoViewSnapshot = null;
                currentViewGlobalSaved = true;
                currentViewHasUnsavedOverride = false;
                globalSaveSuppressUntil = Date.now() + 3500;
                showFbeToast('已保存当前视图到公共视图（已同步给所有协作者）');
                setTimeout(() => {
                    applyPersonalFilterCollapse();
                }, 80);
                setTimeout(() => {
                    if (getCurrentViewKey(location.href) !== sourceViewKey) return;
                    if (!findViewSaveBarInfo()?.saveBtn) {
                        currentViewGlobalSaved = true;
                        currentViewHasUnsavedOverride = false;
                        workStateUIHandles?.render?.();
                        return;
                    }
                    if (Date.now() >= globalSaveSuppressUntil) {
                        currentViewGlobalSaved = false;
                        applyPersonalFilterCollapse();
                        workStateUIHandles?.render?.();
                    }
                }, 3600);
            } else {
                applyPersonalFilterCollapse();
                showFbeToast(res.error || '保存失败，请重试');
            }
            workStateUIHandles?.render?.();
            return;
        }
        applyPersonalFilterCollapse();
        showFbeToast('未检测到飞书「保存视图」入口，请先调整视图或打开视图菜单手动保存');
    }

    function applyCurrentViewToGlobal() {
        if (!captureUndoViewSnapshot()) {
            showFbeToast('当前视图未就绪，暂无法应用到全局');
            return;
        }
        showModalDialog({
            title: '应用到全局',
            bodyHtml: '确认后会把当前视图（筛选、分组、排序、行高、字段显示等）保存为公共视图，并<span class="fbe-modal-highlight">同步给所有协作者，所有人都将看到此视图</span>。<br><br>如非必要，请不要保存。',
            danger: true,
            buttons: [
                { label: '取消', variant: 'secondary', autoFocus: true },
                { label: '确认应用', variant: 'danger', onClick: () => applyGlobalSaveNow() },
            ],
        });
    }

    function clearPersonalFilterState() {
        const barInfo = findLocalFilterBarInfo();
        clearFilterCacheForCurrentView();
        let mode = 'none';
        if (barInfo?.clearBtn) {
            mode = 'bar-clear';
            barInfo.clearBtn.click();
        } else {
            const snap = getInternalBitableSnapshot();
            const tableId = snap?.ams?.activeTableId || snap?.activeTable?.id;
            const viewId = snap?.ams?.activeViewId || snap?.activeView?.id;
            if (snap?.commandManager && tableId && viewId) {
                mode = 'command-clear';
                try {
                    snap.commandManager.execute({
                        cmd: 'SetFilterInfo',
                        tableId,
                        viewId,
                        filterInfo: { conjunction: 'and', conditions: [] },
                    });
                } catch { /* ignore */ }
            }
        }
        const reportAfterClear = () => {
            const snapAfter = getInternalBitableSnapshot();
            const remaining = sanitizeFilterInfoSnapshot(snapAfter?.activeView?.property?.filterInfo).conditions.length;
            const msg = remaining > 0
                ? `已清除个人筛选，已恢复公共视图原有的 ${remaining} 条筛选条件（排序与分组不受影响）`
                : '已清除个人筛选，当前视图无公共筛选条件（排序与分组不受影响）';
            showFbeToast(msg, 3200);
            return remaining;
        };
        const remainingNow = reportAfterClear();
        if (mode === 'bar-clear') {
            setTimeout(() => {
                reportAfterClear();
                applyPersonalFilterCollapse();
            }, 350);
        } else {
            setTimeout(applyPersonalFilterCollapse, 350);
        }
        return { ok: true, mode, remainingPublicConditions: remainingNow };
    }

    function openFilterPanelFromChip() {
        const existing = Array.from(document.querySelectorAll('.bitable-intelligent-filter')).find(isElementVisible);
        if (!existing) {
            const svg = document.querySelector('.bitable-toolbar svg[data-icon="JiraFilterOutlined"], .bitable-toolbar svg[data-icon*="Filter" i]');
            const trigger = svg?.closest?.('button, [role="button"], .toolbar-btn');
            if (trigger) {
                try { trigger.click(); } catch { /* ignore */ }
            }
        }
        setTimeout(() => {
            scanAndInjectFilterSnapshotPanel();
            const block = document.querySelector('.fbe-filter-snapshot-panel');
            block?.scrollIntoView?.({ block: 'nearest' });
        }, 350);
    }

    let lastSyncedGlobalSavedState = null;

    function applyPersonalFilterCollapse() {
        if (settings.workStateSnapshots && Date.now() < suppressFilterCacheSyncUntil) return;
        removePersonalFilterChip();
        if (settings.workStateSnapshots !== true) {
            restoreCollapsedFilterBars();
            return;
        }
        const bars = findAllViewSaveBarInfos();
        for (const barInfo of bars) {
            collapseFilterBar(barInfo);
        }
        const nextSaved = syncCurrentViewGlobalState();
        if (lastSyncedGlobalSavedState !== nextSaved) {
            lastSyncedGlobalSavedState = nextSaved;
            workStateUIHandles?.render?.();
        }
    }

    function syncFilterCacheFromCurrentView() {
        if (!settings.filterSnapshots) return;
        if (Date.now() < suppressFilterCacheSyncUntil) return;
        const snap = getInternalBitableSnapshot();
        if (!snap) return;
        const key = getFilterCacheViewKey(snap);
        if (!key) return;
        const barInfo = findLocalFilterBarInfo();
        if (!barInfo) return;
        const current = sanitizeFilterInfoSnapshot(snap.activeView.property?.filterInfo);
        const entry = filterCache[key];
        if (current.conditions.length === 0) {
            if (entry) saveFilterCache(clearFilterCacheEntry(filterCache, key));
            return;
        }
        if (!entry || !areFilterInfosEquivalent(entry.filterInfo, current)) {
            saveFilterCache(setFilterCacheEntry(filterCache, key, current, entry?.snapshotId || ''));
        }
    }

    function runFilterCacheTick() {
        if (!settings.filterSnapshots) return;
        maybeRestoreFilterCache();
        syncFilterCacheFromCurrentView();
        applyPersonalFilterCollapse();
    }

    function renderFilterSnapshotPanelBlock(targetBlock = null) {
        if (!settings.filterSnapshots) return;
        const blocks = targetBlock ? [targetBlock] : Array.from(document.querySelectorAll('.fbe-filter-snapshot-panel'));
        const snap = getInternalBitableSnapshot();
        const currentTableKey = getActiveRecordTableKey(snap);
        const currentTableId = snap?.ams?.activeTableId || snap?.activeTable?.id || '';
        const currentAccountKey = getCurrentAccountScopeKey();
        const visibleSnapshots = filterSnapshots.filter(item => {
            if (currentAccountKey && item.accountKey && item.accountKey !== currentAccountKey) return false;
            return doesFilterSnapshotBelongToTable(item, currentTableKey, currentTableId);
        });
        const hasFieldMap = Boolean(snap?.fields && typeof snap.fields === 'object');
        const labels = new Map(visibleSnapshots.map(item => {
            const conditions = item.filterInfo.conditions;
            const storedNames = resolveSnapshotFieldNames(item);
            const names = {};
            const deletedIds = new Set();
            for (const { fieldId } of conditions) {
                const field = snap?.fields?.[fieldId];
                if (field) {
                    names[fieldId] = field?.name || field?._name || fieldId;
                    continue;
                }
                // 字段已被删除：优先用保存时的字段名（老快照从名称还原），并标记为「已删除」。
                names[fieldId] = storedNames[fieldId] || fieldId;
                if (hasFieldMap) deletedIds.add(fieldId);
            }
            return [item.id, filterConditionParts(conditions, names, deletedIds, snap?.fields || null)];
        }));
        const currentViewCacheKey = getFilterCacheViewKey(snap);
        const hasPendingCacheRetry = Boolean(currentViewCacheKey && filterCache[currentViewCacheKey] && filterCacheRestoreLastError);
        for (const block of blocks) {
            if (!block || !block.isConnected) continue;
            const signature = JSON.stringify([
                currentTableKey,
                visibleSnapshots.map(item => [item.id, labels.get(item.id)]),
                hasPendingCacheRetry ? filterCacheRestoreLastError : '',
            ]);
            if (block.dataset.signature === signature) continue;
            block.dataset.signature = signature;
            block.innerHTML = '';

            const header = document.createElement('div');
            header.className = 'fbe-filter-snapshot-header';
            const title = document.createElement('span');
            title.className = 'fbe-filter-snapshot-title';
            title.textContent = '我的筛选';
            const saveBtn = document.createElement('button');
            saveBtn.type = 'button';
            saveBtn.className = 'fbe-filter-snapshot-save';
            saveBtn.textContent = '＋ 保存当前筛选';
            saveBtn.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                const res = captureCurrentFilterSnapshot();
                showFbeToast(res.message);
            });
            header.append(title, saveBtn);

            const list = document.createElement('div');
            list.className = 'fbe-filter-snapshot-list';
            if (visibleSnapshots.length === 0) {
                const empty = document.createElement('div');
                empty.className = 'fbe-filter-snapshot-empty';
                empty.textContent = '本表还没有个人快照，设置好筛选条件后点右上角「保存当前筛选」';
                list.append(empty);
            } else {
                for (const snapshot of visibleSnapshots) {
                    const row = document.createElement('div');
                    row.className = 'fbe-filter-snapshot-row';
                    row.dataset.snapshotId = snapshot.id;
                    const nameEl = document.createElement('div');
                    nameEl.className = 'fbe-filter-snapshot-name';
                    const condParts = labels.get(snapshot.id) || [];
                    if (condParts.length === 0) {
                        const fallbackEl = document.createElement('div');
                        fallbackEl.className = 'fbe-filter-cond';
                        fallbackEl.textContent = snapshot.name;
                        nameEl.append(fallbackEl);
                    } else {
                        for (const part of condParts) {
                            const condEl = document.createElement('div');
                            condEl.className = 'fbe-filter-cond';
                            if (part.field) {
                                const fieldEl = document.createElement('span');
                                fieldEl.className = part.deleted
                                    ? 'fbe-filter-cond-field is-deleted'
                                    : 'fbe-filter-cond-field';
                                fieldEl.textContent = part.field;
                                condEl.append(fieldEl);
                                if (part.deleted) {
                                    const tagEl = document.createElement('span');
                                    tagEl.className = 'fbe-filter-cond-deleted-tag';
                                    tagEl.textContent = '（已删除）';
                                    condEl.append(tagEl);
                                }
                            }
                            if (part.operator) {
                                const opEl = document.createElement('span');
                                opEl.className = 'fbe-filter-cond-op';
                                opEl.textContent = part.operator;
                                condEl.append(opEl);
                            }
                            if (part.value) {
                                const valEl = document.createElement('span');
                                valEl.className = 'fbe-filter-cond-val';
                                valEl.textContent = part.value;
                                condEl.append(valEl);
                            }
                            nameEl.append(condEl);
                        }
                    }
                    nameEl.title = condParts.map(p => [
                        p.deleted ? `${p.field}（已删除）` : p.field,
                        p.operator,
                        p.value,
                    ].filter(Boolean).join(' ')).join('\n') || snapshot.name;
                    const applyBtn = document.createElement('button');
                    applyBtn.type = 'button';
                    applyBtn.className = 'fbe-filter-snapshot-btn';
                    applyBtn.textContent = '套用';
                    applyBtn.addEventListener('click', (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const res = applyFilterSnapshotById(snapshot.id);
                        showFbeToast(res.message);
                    });
                    const delBtn = document.createElement('button');
                    delBtn.type = 'button';
                    delBtn.className = 'fbe-filter-snapshot-btn is-remove';
                    delBtn.textContent = '删除';
                    delBtn.addEventListener('click', (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const prevSnapshots = filterSnapshots.slice();
                        const prevCache = { ...filterCache };
                        saveFilterSnapshots(filterSnapshots.filter(item => item.id !== snapshot.id));
                        const nextCache = clearFilterCacheBySnapshotId(filterCache, snapshot.id);
                        if (Object.keys(nextCache).length !== Object.keys(filterCache).length) {
                            saveFilterCache(nextCache);
                        }
                        showFbeToast(`已删除我的筛选「${snapshot.name}」`, 6500, {
                            label: snapshot.name,
                            restore: () => {
                                saveFilterSnapshots(prevSnapshots);
                                saveFilterCache(prevCache);
                            },
                        });
                    });
                    row.append(nameEl, applyBtn, delBtn);
                    list.append(row);
                }
            }

            if (hasPendingCacheRetry) {
                const retryRow = document.createElement('div');
                retryRow.className = 'fbe-filter-snapshot-row';
                const retryMsg = document.createElement('span');
                retryMsg.className = 'fbe-filter-snapshot-name';
                retryMsg.style.color = '#d83931';
                retryMsg.textContent = filterCacheRestoreLastError;
                const retryBtn = document.createElement('button');
                retryBtn.type = 'button';
                retryBtn.className = 'fbe-filter-snapshot-btn';
                retryBtn.textContent = '重试恢复';
                retryBtn.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    const res = maybeRestoreFilterCache(true);
                    if (res?.message) showFbeToast(res.message);
                    renderFilterSnapshotPanelBlock();
                });
                retryRow.append(retryMsg, retryBtn);
                list.append(retryRow);
            }

            block.append(header, list);
        }
    }

    function scanAndInjectFilterSnapshotPanel() {
        if (!settings.filterSnapshots || !document.body) return;
        const panels = Array.from(document.querySelectorAll('.bitable-intelligent-filter')).filter(isElementVisible);
        for (const panel of panels) {
            const content = panel.querySelector('.bitable-intelligent-filter__content');
            if (!content || isFbeUiElement(content)) continue;

            if (settings.filterSnapshots) {
                let block = content.querySelector(':scope > .fbe-filter-snapshot-panel');
                if (!block) {
                    block = document.createElement('div');
                    block.className = 'fbe-filter-snapshot-panel';
                    block.setAttribute('data-fbe-ui', '1');
                }
                if (content.lastElementChild !== block) {
                    content.append(block);
                }
                renderFilterSnapshotPanelBlock(block);
            }
        }
        applyPersonalFilterCollapse();
    }

    function scheduleFilterSnapshotPanelScan() {
        if (!settings.filterSnapshots || filterSnapshotPanelScanScheduled) return;
        filterSnapshotPanelScanScheduled = true;
        requestAnimationFrame(() => {
            filterSnapshotPanelScanScheduled = false;
            scanAndInjectFilterSnapshotPanel();
        });
    }

    // =========================================================================
    // Feature: 筛选字段只看显示（筛选条件下拉仅列出当前视图可见字段）
    // =========================================================================

    const FILTER_FIELD_NATIVE_HIDDEN_CLASS = 'fbe-filter-field-native-hidden';
    let filterFieldPickerScanScheduled = false;
    let filterHideHiddenFields = readStorage(FILTER_HIDE_HIDDEN_FIELDS_KEY, true) !== false;

    function syncFilterVisibleFieldToggles() {
        document.querySelectorAll('.fbe-filter-visible-toggle').forEach(wrap => {
            const sw = wrap.querySelector('.fbe-filter-visible-switch');
            const checked = String(filterHideHiddenFields);
            if (sw) {
                if (sw.getAttribute('aria-checked') !== checked) sw.setAttribute('aria-checked', checked);
                sw.title = filterHideHiddenFields
                    ? '当前：仅显示本视图可见字段'
                    : '当前：显示全部字段（含本视图已隐藏字段）';
            }
            wrap.classList.toggle('is-active', filterHideHiddenFields);
        });
    }

    function ensureFilterVisibleFieldsToggle(panel) {
        if (!settings.filterOnlyVisibleFields || !panel || !panel.isConnected) return;
        const title = panel.querySelector('.bitable-intelligent-filter__title');
        if (!title) return;
        let wrap = Array.from(title.children || [])
            .find(child => child.classList?.contains?.('fbe-filter-visible-toggle'));
        if (!wrap) {
            wrap = document.createElement('div');
            wrap.className = 'fbe-filter-visible-toggle';
            wrap.setAttribute('data-fbe-ui', '1');
            wrap.title = '开启后字段下拉仅显示当前视图可见字段；关闭后显示全部字段（含本视图已隐藏字段）';
            const label = document.createElement('span');
            label.className = 'fbe-filter-visible-toggle-label';
            label.textContent = '只看显示字段';
            const sw = document.createElement('button');
            sw.type = 'button';
            sw.className = 'fbe-filter-visible-switch';
            sw.setAttribute('role', 'switch');
            sw.setAttribute('aria-label', '只看显示字段');
            sw.setAttribute('aria-checked', String(filterHideHiddenFields));
            wrap.append(label, sw);
            wrap.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                filterHideHiddenFields = !filterHideHiddenFields;
                writeStorage(FILTER_HIDE_HIDDEN_FIELDS_KEY, filterHideHiddenFields);
                syncFilterVisibleFieldToggles();
                if (!filterHideHiddenFields) {
                    teardownFilterFieldPickers();
                } else {
                    scheduleFilterFieldPickerScan();
                }
            });
            title.append(wrap);
        }
        syncFilterVisibleFieldToggles();
    }

    function teardownFilterOnlyVisibleFieldsUI() {
        teardownFilterFieldPickers();
        document.querySelectorAll('.fbe-filter-visible-toggle').forEach(el => el.remove());
    }

    function buildFilterFieldPickerOptions(snap) {
        const fields = snap?.fields || {};
        let ids = [];
        try {
            const fromView = snap?.activeView?.getVisibleFields?.();
            if (Array.isArray(fromView)) ids = fromView;
        } catch { /* ignore */ }
        if (!ids.length && Array.isArray(snap?.ams?.activeViewVisibleFields)) {
            ids = snap.ams.activeViewVisibleFields;
        }
        if (!ids.length) ids = Object.keys(fields);
        const seen = new Set();
        const options = [];
        for (const id of ids) {
            if (!id || seen.has(id)) continue;
            seen.add(id);
            const field = fields[id];
            const name = cleanText(field?.name || field?._name || '');
            if (!name) continue;
            options.push({ id, name, type: field?.type });
        }
        const totalCount = Object.keys(fields).length;
        return {
            options,
            totalCount,
            hiddenCount: Math.max(0, totalCount - options.length),
        };
    }

    function teardownFilterFieldPickers() {
        document.querySelectorAll('.fbe-filter-field-picker').forEach(el => el.remove());
        document.querySelectorAll(`.bitable-auto-test--condition-field-options.${FILTER_FIELD_NATIVE_HIDDEN_CLASS}`)
            .forEach(el => el.classList.remove(FILTER_FIELD_NATIVE_HIDDEN_CLASS));
    }

    function setHiddenNativeSearchValue(input, value) {
        if (!input) return;
        try {
            const proto = Object.getPrototypeOf(input);
            const descriptor = Object.getOwnPropertyDescriptor(proto, 'value')
                || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
            if (descriptor && typeof descriptor.set === 'function') descriptor.set.call(input, value);
            else input.value = value;
        } catch {
            input.value = value;
        }
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function findNativeFilterFieldOptionItem(root, field) {
        if (!root) return null;
        const items = Array.from(root.querySelectorAll('.bitable-dropdown-select__item'));
        for (const item of items) {
            const fk = Object.keys(item).find(k => k.startsWith('__reactFiber'));
            let fiber = fk ? item[fk] : null;
            for (let depth = 0; fiber && depth < 5; depth += 1, fiber = fiber.return) {
                const value = fiber.memoizedProps?.value;
                if (value === field.id || value?.value === field.id) return item;
            }
        }
        // Fallback when React fiber metadata is unavailable: exact visible text.
        return items.find(item => cleanText(item.textContent) === field.name) || null;
    }

    function clickNativeFilterFieldOption(root, field) {
        if (!root || !root.isConnected) return false;
        const input = root.querySelector('input');
        if (!input) return false;
        setHiddenNativeSearchValue(input, field.name);
        const tryClick = () => {
            const item = findNativeFilterFieldOptionItem(root, field);
            if (!item) return false;
            item.click();
            return true;
        };
        if (tryClick()) return true;
        let tries = 0;
        const retry = () => {
            if (!root.isConnected || tries >= 20) return;
            tries += 1;
            if (tryClick()) return;
            setTimeout(retry, 35);
        };
        setTimeout(retry, 35);
        return true;
    }

    function renderFilterFieldPickerList(list, emptyEl, fields, query, onSelect) {
        const q = cleanText(query).toLowerCase();
        const matched = fields.filter(field => !q || field.name.toLowerCase().includes(q));
        list.textContent = '';
        if (matched.length === 0) {
            emptyEl.hidden = false;
            emptyEl.textContent = fields.length === 0 ? '当前视图没有可见字段' : '没有匹配的可见字段';
            return;
        }
        emptyEl.hidden = true;
        const frag = document.createDocumentFragment();
        for (const field of matched) {
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'fbe-filter-field-picker-item';
            item.dataset.fieldId = field.id;
            item.title = field.name;
            item.setAttribute('role', 'option');
            const name = document.createElement('span');
            name.className = 'fbe-filter-field-picker-name';
            name.textContent = field.name;
            item.append(name);
            item.addEventListener('mousedown', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
            });
            item.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                onSelect(field);
            });
            frag.append(item);
        }
        list.append(frag);
    }

    function enhanceFilterFieldPicker(root) {
        if (!settings.filterOnlyVisibleFields || !filterHideHiddenFields || !root || !root.isConnected) return;
        const host = root.parentElement;
        if (!host) return;
        const existing = Array.from(host.children || [])
            .find(child => child.classList?.contains?.('fbe-filter-field-picker'));
        if (existing) {
            if (!root.classList.contains(FILTER_FIELD_NATIVE_HIDDEN_CLASS)) {
                root.classList.add(FILTER_FIELD_NATIVE_HIDDEN_CLASS);
            }
            return;
        }
        const snap = getInternalBitableSnapshot();
        if (!snap) return;
        const data = buildFilterFieldPickerOptions(snap);
        if (data.options.length === 0 || data.hiddenCount <= 0) return;

        const picker = document.createElement('div');
        picker.className = 'fbe-filter-field-picker';
        picker.setAttribute('data-fbe-ui', '1');

        const searchWrap = document.createElement('div');
        searchWrap.className = 'fbe-filter-field-picker-search';
        const searchInput = document.createElement('input');
        searchInput.type = 'search';
        searchInput.className = 'fbe-filter-field-picker-input';
        searchInput.placeholder = '搜索当前视图字段';
        searchInput.setAttribute('aria-label', '搜索当前视图字段');
        searchWrap.append(searchInput);

        const list = document.createElement('div');
        list.className = 'fbe-filter-field-picker-list';
        list.setAttribute('role', 'listbox');

        const empty = document.createElement('div');
        empty.className = 'fbe-filter-field-picker-empty';
        empty.hidden = true;

        const foot = document.createElement('div');
        foot.className = 'fbe-filter-field-picker-foot';
        foot.textContent = data.hiddenCount > 0
            ? `仅显示本视图字段 ${data.options.length} 个（已过滤隐藏 ${data.hiddenCount} 个）`
            : `仅显示本视图字段 ${data.options.length} 个`;

        picker.append(searchWrap, list, empty, foot);
        root.classList.add(FILTER_FIELD_NATIVE_HIDDEN_CLASS);
        host.append(picker);

        const rerender = () => renderFilterFieldPickerList(
            list,
            empty,
            data.options,
            searchInput.value,
            (field) => {
                if (!clickNativeFilterFieldOption(root, field)) {
                    showFbeToast('未能定位飞书字段选项，请重试');
                }
            }
        );
        searchInput.addEventListener('input', rerender);
        rerender();
        setTimeout(() => {
            try { searchInput.focus({ preventScroll: true }); } catch { /* ignore */ }
        }, 30);
    }

    function scanFilterFieldPickers() {
        if (!settings.filterOnlyVisibleFields || !document.body) return;
        if (!filterHideHiddenFields) {
            teardownFilterFieldPickers();
            return;
        }
        const roots = Array.from(document.querySelectorAll('.bitable-auto-test--condition-field-options'));
        for (const root of roots) {
            if (root.isConnected) enhanceFilterFieldPicker(root);
        }
        document.querySelectorAll('.fbe-filter-field-picker').forEach(picker => {
            const host = picker.parentElement;
            if (!host || !host.querySelector('.bitable-auto-test--condition-field-options')) {
                picker.remove();
            }
        });
    }

    function scanFilterVisibleFieldControls() {
        if (!settings.filterOnlyVisibleFields || !document.body) return;
        const panels = Array.from(document.querySelectorAll('.bitable-intelligent-filter')).filter(isElementVisible);
        for (const panel of panels) {
            ensureFilterVisibleFieldsToggle(panel);
        }
        scanFilterFieldPickers();
    }

    function scheduleFilterFieldPickerScan() {
        if (!settings.filterOnlyVisibleFields || filterFieldPickerScanScheduled) return;
        filterFieldPickerScanScheduled = true;
        requestAnimationFrame(() => {
            filterFieldPickerScanScheduled = false;
            scanFilterVisibleFieldControls();
        });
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
                --hig-bg-grouped: #f2f2f7;
                --hig-bg-cell: #ffffff;
                --hig-card-bg: #f7f8fa;
                --hig-label: #1d1d1f;
                --hig-label-2: #52525b;
                --hig-sep: rgba(60, 60, 67, 0.14);
                --hig-segment-track: rgba(118, 118, 128, 0.12);
                --hig-switch-off: #d9d9de;
                --hig-accent-fill: #0071ec;
                --hig-accent-text: #0062ce;
                --hig-green: #28a745;
                --hig-green-ring: rgba(40, 167, 69, 0.24);
                --hig-green-bg: #e7f6ec;
                --hig-green-text: #136f2d;
                --hig-amber-bg: #fff4e0;
                --hig-amber-text: #944e00;
                --hig-glass-bg: linear-gradient(180deg, rgba(255, 255, 255, 0.92) 0%, rgba(242, 246, 255, 0.84) 100%);
                --hig-chrome-bg: rgba(255, 255, 255, 0.82);
                --hig-glass-border: rgba(0, 113, 236, 0.30);
                --hig-panel-border: rgba(0, 0, 0, 0.08);
                --hig-shadow: 0 18px 46px rgba(0, 0, 0, 0.14), 0 2px 8px rgba(0, 0, 0, 0.06);
                --hig-launcher-shadow: 0 8px 22px rgba(0, 62, 148, 0.18), 0 1px 3px rgba(0, 0, 0, 0.08), inset 0 1px 0 rgba(255, 255, 255, 1);
                --hig-launcher-shadow-hover: 0 10px 28px rgba(0, 62, 148, 0.26), 0 2px 6px rgba(0, 0, 0, 0.10), inset 0 1px 0 rgba(255, 255, 255, 1);
                --hig-ico-bg: rgba(0, 113, 236, 0.12);
                position: fixed;
                left: 0;
                top: 0;
                z-index: 2147483000;
                width: auto;
                height: 36px;
                font: 13px/1.4 -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", sans-serif;
                touch-action: none;
                user-select: none;
            }
            #${UI_ROOT_ID}[data-fbe-theme="dark"] {
                --hig-bg-grouped: #111113;
                --hig-bg-cell: #1c1c1e;
                --hig-card-bg: #232328;
                --hig-label: #f5f5f7;
                --hig-label-2: #a1a1aa;
                --hig-sep: rgba(235, 235, 245, 0.14);
                --hig-segment-track: rgba(118, 118, 128, 0.28);
                --hig-switch-off: #3a3a3c;
                --hig-accent-fill: #0a84ff;
                --hig-accent-text: #64b5ff;
                --hig-green: #30d158;
                --hig-green-ring: rgba(48, 209, 88, 0.30);
                --hig-green-bg: rgba(48, 209, 88, 0.18);
                --hig-green-text: #6de28a;
                --hig-amber-bg: rgba(255, 159, 10, 0.18);
                --hig-amber-text: #ffb340;
                --hig-glass-bg: linear-gradient(180deg, rgba(44, 48, 58, 0.90) 0%, rgba(26, 28, 34, 0.88) 100%);
                --hig-chrome-bg: rgba(28, 28, 32, 0.86);
                --hig-glass-border: rgba(92, 176, 255, 0.44);
                --hig-panel-border: rgba(255, 255, 255, 0.12);
                --hig-shadow: 0 22px 52px rgba(0, 0, 0, 0.56), 0 2px 10px rgba(0, 0, 0, 0.36);
                --hig-launcher-shadow: 0 10px 28px rgba(0, 0, 0, 0.52), 0 1px 3px rgba(0, 0, 0, 0.30), inset 0 1px 0 rgba(255, 255, 255, 0.18);
                --hig-launcher-shadow-hover: 0 12px 32px rgba(0, 0, 0, 0.64), 0 2px 6px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.24);
                --hig-ico-bg: rgba(100, 181, 255, 0.18);
            }
            #${UI_ROOT_ID} .fbe-launcher-btn {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 7px;
                box-sizing: border-box;
                height: 36px;
                padding: 0 12px 0 8px;
                border: 1.5px solid var(--hig-glass-border);
                border-radius: 999px;
                background: var(--hig-glass-bg);
                color: var(--hig-label);
                box-shadow: var(--hig-launcher-shadow);
                backdrop-filter: blur(22px) saturate(180%);
                -webkit-backdrop-filter: blur(22px) saturate(180%);
                font: 600 12.5px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Microsoft YaHei", sans-serif;
                white-space: nowrap;
                cursor: pointer;
                transition: transform 0.18s cubic-bezier(0.32, 0.72, 0, 1), box-shadow 0.18s ease, border-color 0.18s ease;
            }
            #${UI_ROOT_ID} .fbe-launcher-btn:hover {
                transform: translateY(-1px);
                border-color: var(--hig-accent-fill);
                box-shadow: var(--hig-launcher-shadow-hover);
            }
            #${UI_ROOT_ID} .fbe-launcher-ico {
                display: grid;
                place-items: center;
                width: 22px;
                height: 22px;
                border-radius: 999px;
                background: var(--hig-ico-bg);
                color: var(--hig-accent-text);
                flex-shrink: 0;
            }
            #${UI_ROOT_ID} .fbe-launcher-ico svg {
                width: 15px;
                height: 15px;
                display: block;
            }
            #${UI_ROOT_ID} .fbe-launcher-label {
                line-height: 1;
            }
            #${UI_ROOT_ID} .fbe-launcher-dot {
                width: 7px;
                height: 7px;
                border-radius: 999px;
                background: #98a2b3;
                flex-shrink: 0;
                transition: background-color 0.18s ease, box-shadow 0.18s ease;
            }
            #${UI_ROOT_ID} .fbe-launcher-btn.is-active .fbe-launcher-dot {
                background: var(--hig-green);
                box-shadow: 0 0 0 2px var(--hig-green-ring);
            }
            #${UI_ROOT_ID} .fbe-menu {
                position: absolute;
                box-sizing: border-box;
                width: min(392px, calc(100vw - 16px));
                max-height: calc(100vh - 16px);
                overflow: auto;
                padding: 0;
                border: 1px solid var(--hig-panel-border);
                border-radius: 18px;
                background: var(--hig-bg-grouped);
                color: var(--hig-label);
                box-shadow: var(--hig-shadow);
                user-select: text;
            }
            #${UI_ROOT_ID} .fbe-menu[hidden] {
                display: none !important;
            }
            #${UI_ROOT_ID} .fbe-menu-header {
                position: sticky;
                top: 0;
                z-index: 2;
                display: flex;
                align-items: center;
                justify-content: flex-start;
                gap: 10px;
                padding: 13px 14px 11px;
                border-bottom: 1px solid var(--hig-sep);
                background: var(--hig-chrome-bg);
                backdrop-filter: blur(22px) saturate(180%);
                -webkit-backdrop-filter: blur(22px) saturate(180%);
            }
            #${UI_ROOT_ID} .fbe-menu-app-icon {
                display: grid;
                place-items: center;
                width: 30px;
                height: 30px;
                border-radius: 9px;
                background: var(--hig-glass-bg);
                border: 1px solid var(--hig-glass-border);
                color: var(--hig-accent-text);
                box-shadow: 0 3px 10px rgba(0, 62, 148, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.9);
                flex-shrink: 0;
            }
            #${UI_ROOT_ID}[data-fbe-theme="dark"] .fbe-menu-app-icon {
                box-shadow: 0 4px 12px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.18);
            }
            #${UI_ROOT_ID} .fbe-menu-app-icon svg {
                width: 17px;
                height: 17px;
                display: block;
            }
            #${UI_ROOT_ID} .fbe-menu-header-meta {
                flex: 1;
                min-width: 0;
            }
            #${UI_ROOT_ID} .fbe-menu-title-row {
                display: flex;
                align-items: center;
                gap: 6px;
                line-height: 1.2;
            }
            #${UI_ROOT_ID} .fbe-menu-title {
                font-size: 14px;
                font-weight: 600;
                letter-spacing: -0.01em;
                color: var(--hig-label);
                white-space: nowrap;
            }
            #${UI_ROOT_ID} .fbe-menu-subtitle {
                margin-top: 2px;
                font-size: 11px;
                color: var(--hig-label-2);
                line-height: 1.25;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            #${UI_ROOT_ID} .fbe-version-tag {
                padding: 1px 6px;
                border-radius: 999px;
                background: var(--hig-segment-track);
                color: var(--hig-label-2);
                font: 500 10.5px/1.4 ui-monospace, "SF Mono", Menlo, Consolas, monospace;
            }
            #${UI_ROOT_ID} .fbe-menu-body[hidden],
            #${UI_ROOT_ID} .fbe-paused[hidden],
            #${UI_ROOT_ID} .is-defaults .fbe-panel-cards,
            #${UI_ROOT_ID} .is-defaults [data-group-key="tools-backup"] { display: none !important; }
            #${UI_ROOT_ID} .fbe-menu-title-row { flex-wrap: wrap; }
            #${UI_ROOT_ID} .fbe-default-control {
                display: flex; align-items: center; gap: 6px; margin-left: auto;
                font-size: 12px; white-space: nowrap; color: var(--hig-label-2);
            }
            #${UI_ROOT_ID} .fbe-scope {
                margin: 10px 12px 0; padding: 11px 12px; border-radius: 12px;
                background: var(--hig-bg-cell); display: flex; align-items: center; gap: 10px;
            }
            #${UI_ROOT_ID} .fbe-scope.is-enabled { background: color-mix(in srgb, var(--hig-accent-fill) 10%, var(--hig-bg-cell)); }
            #${UI_ROOT_ID} .fbe-scope-info { flex: 1; min-width: 0; }
            #${UI_ROOT_ID} .fbe-scope-info b { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 14px; }
            #${UI_ROOT_ID} .fbe-scope-info small { display: block; margin-top: 3px; font-size: 11px; color: var(--hig-label-2); }
            #${UI_ROOT_ID} .fbe-default-control .fbe-feature-pill { zoom: .84; }
            #${UI_ROOT_ID} .fbe-menu .fbe-feature-pill[aria-checked="true"] { background: var(--hig-accent-fill); }
            #${UI_ROOT_ID} .fbe-menu .fbe-feature-pill[aria-checked="true"]::after { transform: translateX(16px); }
            #${UI_ROOT_ID} .fbe-default-edit {
                display: inline-flex; background: transparent; color: var(--hig-accent-fill);
                font-size: 12px; align-items: center; padding: 4px; border: none; cursor: pointer;
            }
            #${UI_ROOT_ID} .fbe-paused { text-align: center; padding: 48px 12px; font-size: 13px; line-height: 2; }
            #${UI_ROOT_ID} .fbe-paused p { margin: 4px 0 12px; font-size: 12px; color: var(--hig-label-2); }
            #${UI_ROOT_ID} .fbe-paused button { border: none; border-radius: 9px; padding: 8px 18px; background: var(--hig-accent-fill); color: white; cursor: pointer; }
            #${UI_ROOT_ID} .fbe-launcher-btn.is-paused { filter: grayscale(1); opacity: .78; }
            @media(max-width: 382px) {
                #${UI_ROOT_ID} .fbe-menu-app-icon { display: none; }
                #${UI_ROOT_ID} .fbe-menu-header { gap: 5px; padding: 10px; }
            }
            #${UI_ROOT_ID} .fbe-menu-body {
                display: flex;
                flex-direction: column;
                gap: 11px;
                padding: 11px 12px 12px;
            }
            #${UI_ROOT_ID} .fbe-tabs {
                display: grid;
                grid-auto-flow: column;
                grid-auto-columns: minmax(0, 1fr);
                gap: 2px;
                margin: 0;
                padding: 3px;
                border-radius: 10px;
                background: var(--hig-segment-track);
            }
            #${UI_ROOT_ID} .fbe-tab {
                padding: 5px 2px;
                border: 0;
                border-radius: 7.5px;
                background: transparent;
                color: var(--hig-label-2);
                font: 500 11.5px/1.3 inherit;
                cursor: pointer;
                white-space: nowrap;
                transition: background-color 0.18s cubic-bezier(0.32, 0.72, 0, 1), color 0.15s ease, box-shadow 0.18s ease;
            }
            #${UI_ROOT_ID} .fbe-tab:hover {
                color: var(--hig-label);
            }
            #${UI_ROOT_ID} .fbe-tab.is-active {
                background: var(--hig-bg-cell);
                color: var(--hig-label);
                font-weight: 600;
                box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12), 0 0 0 0.5px rgba(0, 0, 0, 0.04);
            }
            #${UI_ROOT_ID} .fbe-tab-panel {
                display: flex;
                flex-direction: column;
                gap: 10px;
                height: clamp(140px, calc(100vh - 295px), 420px);
                overflow-y: auto;
                overscroll-behavior: contain;
                scrollbar-width: thin;
            }
            #${UI_ROOT_ID} .fbe-tab-panel[hidden] {
                display: none !important;
            }
            #${UI_ROOT_ID} .fbe-section-label {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 0 8px;
                margin-bottom: -4px;
                font-size: 11px;
                font-weight: 600;
                color: var(--hig-label-2);
            }
            #${UI_ROOT_ID} .fbe-group {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }
            #${UI_ROOT_ID} .fbe-group-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                width: 100%;
                box-sizing: border-box;
                padding: 5px 8px;
                border: 0;
                border-radius: 8px;
                background: transparent;
                color: var(--hig-label-2);
                font: 600 11.5px/1.25 inherit;
                cursor: pointer;
                text-align: left;
                transition: background-color 0.15s ease, color 0.15s ease;
            }
            #${UI_ROOT_ID} .fbe-group-header:hover {
                background: rgba(118, 118, 128, 0.10);
                color: var(--hig-label);
            }
            #${UI_ROOT_ID} .fbe-group-title-wrap {
                display: inline-flex;
                align-items: center;
                gap: 5px;
                min-width: 0;
            }
            #${UI_ROOT_ID} .fbe-group-caret {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 12px;
                height: 12px;
                opacity: 0.78;
                transition: transform 0.18s cubic-bezier(0.32, 0.72, 0, 1);
            }
            #${UI_ROOT_ID} .fbe-group-caret svg {
                width: 11px;
                height: 11px;
                display: block;
            }
            #${UI_ROOT_ID} .fbe-group.is-collapsed .fbe-group-caret {
                transform: rotate(-90deg);
            }
            #${UI_ROOT_ID} .fbe-group-count {
                font-size: 10.5px;
                font-weight: 500;
                color: var(--hig-label-2);
                padding: 1px 6px;
                border-radius: 999px;
                background: var(--hig-segment-track);
                white-space: nowrap;
            }
            #${UI_ROOT_ID} .fbe-group-body {
                display: flex;
                flex-direction: column;
                gap: 8px;
            }
            #${UI_ROOT_ID} .fbe-group-body[hidden] {
                display: none !important;
            }
            #${UI_ROOT_ID} .fbe-feature-list {
                display: flex;
                flex-direction: column;
                border-radius: 14px;
                background: var(--hig-bg-cell);
                overflow: hidden;
                box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
            }
            #${UI_ROOT_ID} .fbe-feature-list:empty {
                display: none;
            }
            #${UI_ROOT_ID} .fbe-panel-cards {
                display: grid;
                gap: 8px;
            }
            #${UI_ROOT_ID} .fbe-panel-cards:empty {
                display: none;
            }
            #${UI_ROOT_ID} .fbe-feature-btn {
                position: relative;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                width: 100%;
                box-sizing: border-box;
                padding: 10px 12px;
                border: 0;
                border-radius: 0;
                background: transparent;
                color: var(--hig-label);
                text-align: left;
                font: inherit;
                transition: background-color 0.15s ease;
            }
            #${UI_ROOT_ID} .fbe-feature-btn:not(:last-child)::after {
                content: '';
                position: absolute;
                left: 49px;
                right: 0;
                bottom: 0;
                height: 1px;
                background: var(--hig-sep);
            }
            #${UI_ROOT_ID} .fbe-feature-btn:hover {
                background: rgba(118, 118, 128, 0.07);
            }
            #${UI_ROOT_ID} .fbe-feature-icon {
                display: grid;
                place-items: center;
                width: 26px;
                height: 26px;
                border-radius: 7px;
                color: #ffffff;
                flex-shrink: 0;
            }
            #${UI_ROOT_ID} .fbe-feature-icon svg {
                width: 14px;
                height: 14px;
                display: block;
            }
            #${UI_ROOT_ID} .fbe-feature-icon.cat-view { background: linear-gradient(180deg, #3291ff, #0071ec); }
            #${UI_ROOT_ID} .fbe-feature-icon.cat-field { background: linear-gradient(180deg, #7774f8, #5856d6); }
            #${UI_ROOT_ID} .fbe-feature-icon.cat-personal { background: linear-gradient(180deg, #ffac33, #ff8800); }
            #${UI_ROOT_ID} .fbe-feature-icon.cat-plugins { background: linear-gradient(180deg, #c66ef2, #9b42d4); }
            #${UI_ROOT_ID} .fbe-feature-icon.cat-tools { background: linear-gradient(180deg, #38c5b6, #0ea192); }
            #${UI_ROOT_ID} .fbe-feature-icon.cat-pro { background: linear-gradient(180deg, #64748b, #475569); }
            #${UI_ROOT_ID} .fbe-feature-main {
                flex: 1;
                min-width: 0;
                padding: 0;
                border: none;
                background: transparent;
                color: inherit;
                text-align: left;
                cursor: pointer;
                font: inherit;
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
                color: var(--hig-label);
                line-height: 1.3;
            }
            #${UI_ROOT_ID} .fbe-feature-hint {
                font-size: 11px;
                color: var(--hig-label-2);
                line-height: 1.35;
            }
            #${UI_ROOT_ID} .fbe-feature-pill {
                position: relative;
                flex-shrink: 0;
                width: 38px;
                height: 22px;
                padding: 0;
                border: none;
                border-radius: 999px;
                background: var(--hig-switch-off);
                cursor: pointer;
                transition: background-color 0.22s cubic-bezier(0.32, 0.72, 0, 1);
            }
            #${UI_ROOT_ID} .fbe-feature-pill::after {
                content: '';
                position: absolute;
                top: 2px;
                left: 2px;
                width: 18px;
                height: 18px;
                border-radius: 50%;
                background: #ffffff;
                box-shadow: 0 2px 4px rgba(0, 0, 0, 0.18), 0 0.5px 1px rgba(0, 0, 0, 0.12);
                transition: transform 0.22s cubic-bezier(0.32, 0.72, 0, 1);
            }
            #${UI_ROOT_ID} .fbe-feature-pill:focus-visible {
                outline: 2px solid var(--hig-accent-fill);
                outline-offset: 2px;
            }
            #${UI_ROOT_ID} .fbe-feature-btn.is-on .fbe-feature-pill {
                background: var(--hig-accent-fill);
            }
            #${UI_ROOT_ID} .fbe-feature-btn.is-on .fbe-feature-pill::after {
                transform: translateX(16px);
            }
            #${UI_ROOT_ID} .fbe-plugin-card {
                display: grid;
                gap: 8px;
                padding: 11px 12px;
                border: 1px solid var(--hig-sep);
                border-radius: 14px;
                background: var(--hig-bg-cell);
                box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
            }
            #${UI_ROOT_ID} .fbe-plugin-card[hidden] {
                display: none !important;
            }
            #${UI_ROOT_ID} .fbe-plugin-card-title {
                font-size: 13px;
                font-weight: 600;
                color: var(--hig-label);
                white-space: nowrap;
            }
            #${UI_ROOT_ID} .fbe-plugin-open-btn {
                padding: 3px 9px;
                border: 1px solid var(--hig-accent-fill);
                border-radius: 999px;
                background: var(--hig-ico-bg);
                color: var(--hig-accent-text);
                font: 500 11px/1.4 inherit;
                cursor: pointer;
                white-space: nowrap;
                flex-shrink: 0;
                transition: background-color 0.15s ease, color 0.15s ease;
            }
            #${UI_ROOT_ID} .fbe-plugin-open-btn:hover {
                background: var(--hig-accent-fill);
                color: #ffffff;
            }
            #${UI_ROOT_ID} .fbe-plugin-item-main.is-clickable {
                cursor: pointer;
            }
            #${UI_ROOT_ID} .fbe-plugin-item-main.is-clickable:hover .fbe-plugin-name {
                color: var(--hig-accent-text);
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
                padding: 6px 8px;
                border: 1px solid var(--hig-sep);
                border-radius: 9px;
                background: var(--hig-card-bg);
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
                color: var(--hig-label);
            }
            #${UI_ROOT_ID} .fbe-plugin-item-actions {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                flex-shrink: 0;
            }
            #${UI_ROOT_ID} .fbe-plugin-mini-btn {
                padding: 3px 8px;
                border: 1px solid var(--hig-sep);
                border-radius: 999px;
                background: var(--hig-bg-cell);
                color: var(--hig-accent-text);
                font: 500 11px/1.4 inherit;
                cursor: pointer;
                transition: background-color 0.15s ease, border-color 0.15s ease;
            }
            #${UI_ROOT_ID} .fbe-plugin-mini-btn:hover:not(:disabled) {
                border-color: var(--hig-accent-fill);
                background: var(--hig-ico-bg);
            }
            #${UI_ROOT_ID} .fbe-plugin-mini-btn:disabled {
                opacity: 0.38;
                cursor: default;
            }
            #${UI_ROOT_ID} .fbe-plugin-mini-btn.is-order {
                padding: 3px 6px;
                color: var(--hig-label-2);
            }
            #${UI_ROOT_ID} .fbe-plugin-mini-btn.is-remove {
                color: var(--hig-label-2);
            }
            #${UI_ROOT_ID} .fbe-plugin-mini-btn.is-remove:hover {
                border-color: #ff453a;
                color: #d70015;
                background: rgba(255, 69, 58, 0.10);
            }
            #${UI_ROOT_ID}[data-fbe-theme="dark"] .fbe-plugin-mini-btn.is-remove:hover {
                color: #ff6961;
                background: rgba(255, 69, 58, 0.18);
            }
            #${UI_ROOT_ID} .fbe-plugin-empty,
            #${UI_ROOT_ID} .fbe-plugin-hint,
            #${UI_ROOT_ID} .fbe-plugin-status {
                font-size: 11px;
                line-height: 1.45;
                color: var(--hig-label-2);
                overflow-wrap: anywhere;
            }
            #${UI_ROOT_ID} .fbe-plugin-empty {
                padding: 8px 6px;
                border: 1px dashed var(--hig-sep);
                border-radius: 9px;
                text-align: center;
                background: var(--hig-card-bg);
            }
            #${UI_ROOT_ID} .fbe-plugin-status {
                color: var(--hig-accent-text);
            }
            /* Shortcut cheat sheet trigger (inline in menu header) + panel */
            #${UI_ROOT_ID} .fbe-shortcut-btn {
                position: static;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex-shrink: 0;
                box-sizing: border-box;
                width: 28px;
                height: 28px;
                padding: 0;
                border: 1px solid var(--hig-sep);
                border-radius: 50%;
                background: var(--hig-bg-cell);
                color: var(--hig-label-2);
                font: 13px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif;
                cursor: pointer;
                box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
                transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
            }
            #${UI_ROOT_ID} .fbe-shortcut-btn svg {
                width: 15px;
                height: 15px;
                display: block;
            }
            #${UI_ROOT_ID} .fbe-shortcut-btn:hover {
                background: var(--hig-ico-bg);
                border-color: var(--hig-accent-fill);
                color: var(--hig-accent-text);
            }
            #${UI_ROOT_ID} .fbe-shortcut-btn[hidden] {
                display: none !important;
            }
            /* View settings toolbar trigger (explicit icon + label + saved count + unsaved state) + popover */
            .fbe-ws-fab-btn {
                position: relative;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 5px;
                flex-shrink: 0;
                box-sizing: border-box;
                height: 26px;
                margin-left: 8px;
                padding: 0 10px;
                border: 1px solid rgba(0, 113, 236, 0.28);
                border-radius: 999px;
                background: rgba(0, 113, 236, 0.10);
                color: #0062ce;
                font: 500 12px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Microsoft YaHei", sans-serif;
                white-space: nowrap;
                cursor: pointer;
                vertical-align: middle;
                backdrop-filter: blur(12px) saturate(150%);
                -webkit-backdrop-filter: blur(12px) saturate(150%);
                transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
            }
            .fbe-ws-fab-btn:hover,
            .fbe-ws-fab-btn.is-open {
                background: rgba(0, 113, 236, 0.16);
                border-color: #0071ec;
                box-shadow: 0 2px 6px rgba(0, 113, 236, 0.18);
            }
            .fbe-ws-fab-btn.is-unsaved {
                background: #fff4e0;
                border-color: rgba(230, 138, 0, 0.48);
                color: #944e00;
            }
            .fbe-ws-fab-btn.is-unsaved:hover,
            .fbe-ws-fab-btn.is-unsaved.is-open {
                background: #ffe9c2;
                border-color: #e69d1f;
                box-shadow: 0 2px 6px rgba(230, 157, 31, 0.22);
            }
            .fbe-ws-fab-btn[data-fbe-theme="dark"] {
                border-color: rgba(100, 181, 255, 0.36);
                background: rgba(10, 132, 255, 0.20);
                color: #64b5ff;
            }
            .fbe-ws-fab-btn[data-fbe-theme="dark"]:hover,
            .fbe-ws-fab-btn[data-fbe-theme="dark"].is-open {
                background: rgba(10, 132, 255, 0.28);
                border-color: #0a84ff;
            }
            .fbe-ws-fab-btn[data-fbe-theme="dark"].is-unsaved {
                background: rgba(255, 159, 10, 0.20);
                border-color: rgba(255, 159, 10, 0.48);
                color: #ffb340;
            }
            .fbe-ws-fab-btn[data-fbe-theme="dark"].is-unsaved:hover,
            .fbe-ws-fab-btn[data-fbe-theme="dark"].is-unsaved.is-open {
                background: rgba(255, 159, 10, 0.28);
                border-color: #ff9f0a;
            }
            .fbe-ws-fab-btn[hidden],
            .fbe-ws-fab-btn[data-fbe-mount-pending="1"] {
                display: none !important;
            }
            #${UI_ROOT_ID} > .fbe-ws-fab-btn {
                position: absolute;
                right: calc(100% + 8px);
                top: 50%;
                transform: translateY(-50%);
                height: 28px;
                margin-left: 0;
                box-shadow: 0 2px 8px rgba(31, 35, 41, 0.14);
            }
            .fbe-ws-fab-icon {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 14px;
                height: 14px;
                flex-shrink: 0;
            }
            .fbe-ws-fab-icon svg {
                width: 14px;
                height: 14px;
                display: block;
            }
            .fbe-ws-fab-label {
                line-height: 1;
            }
            .fbe-ws-fab-caret {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 10px;
                height: 10px;
                opacity: 0.78;
                flex-shrink: 0;
                transition: transform 0.15s ease;
            }
            .fbe-ws-fab-caret svg {
                width: 10px;
                height: 10px;
                display: block;
            }
            .fbe-ws-fab-btn.is-open .fbe-ws-fab-caret {
                transform: rotate(180deg);
            }
            .fbe-ws-quick-panel {
                position: fixed;
                z-index: 2147483001;
                display: flex;
                flex-direction: column;
                gap: 8px;
                box-sizing: border-box;
                width: min(360px, calc(100vw - 16px));
                max-height: min(560px, calc(100vh - 16px));
                padding: 12px 13px;
                border: 1px solid rgba(0, 0, 0, 0.08);
                border-radius: 16px;
                background: rgba(255, 255, 255, 0.90);
                backdrop-filter: blur(22px) saturate(180%);
                -webkit-backdrop-filter: blur(22px) saturate(180%);
                color: #1d1d1f;
                box-shadow: 0 18px 46px rgba(0, 0, 0, 0.16), 0 2px 8px rgba(0, 0, 0, 0.06);
                font: 12px/1.45 -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Microsoft YaHei", sans-serif;
            }
            #${UI_ROOT_ID}[data-fbe-theme="dark"] .fbe-ws-quick-panel {
                border-color: rgba(255, 255, 255, 0.12);
                background: rgba(28, 28, 32, 0.90);
                color: #f5f5f7;
                box-shadow: 0 22px 52px rgba(0, 0, 0, 0.56), 0 2px 10px rgba(0, 0, 0, 0.36);
            }
            #${UI_ROOT_ID}[data-fbe-theme="dark"] .fbe-ws-quick-panel .fbe-ws-quick-close {
                color: #a1a1aa;
            }
            #${UI_ROOT_ID}[data-fbe-theme="dark"] .fbe-ws-quick-panel .fbe-ws-quick-close:hover {
                background: rgba(255, 255, 255, 0.12);
                color: #f5f5f7;
            }
            .fbe-ws-quick-panel[hidden] {
                display: none !important;
            }
            .fbe-ws-quick-panel .fbe-ws-list {
                max-height: 320px;
                overflow-y: auto;
                display: grid;
                gap: 12px;
                padding: 2px 2px 4px;
            }
            .fbe-ws-quick-actions {
                display: inline-flex;
                align-items: center;
                gap: 5px;
                flex-shrink: 0;
            }
            .fbe-ws-quick-close {
                width: 24px;
                height: 24px;
                padding: 0;
                border: none;
                border-radius: 50%;
                background: transparent;
                color: #52525b;
                font: 16px/1 sans-serif;
                cursor: pointer;
                flex-shrink: 0;
                transition: background-color 0.15s ease, color 0.15s ease;
            }
            .fbe-ws-quick-close:hover {
                background: rgba(118, 118, 128, 0.14);
                color: #1d1d1f;
            }
            .fbe-shortcut-panel {
                position: fixed;
                z-index: 2147483001;
                display: flex;
                flex-direction: column;
                box-sizing: border-box;
                width: min(480px, calc(100vw - 16px));
                max-height: min(600px, calc(100vh - 16px));
                border: 1px solid #dee0e3;
                border-radius: 10px;
                background: #ffffff;
                color: #1f2329;
                box-shadow: 0 10px 30px rgba(31, 35, 41, 0.2);
                font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                user-select: text;
                touch-action: auto;
                overflow: hidden;
            }
            .fbe-shortcut-panel[hidden] {
                display: none !important;
            }
            .fbe-shortcut-header {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 10px 12px;
                border-bottom: 1px solid #eff0f1;
            }
            .fbe-shortcut-title {
                flex: 1;
                min-width: 0;
                font-size: 14px;
                font-weight: 600;
                color: #1f2329;
                white-space: nowrap;
            }
            .fbe-shortcut-platform {
                display: inline-flex;
                padding: 2px;
                border-radius: 6px;
                background: #f2f3f5;
            }
            .fbe-shortcut-platform-btn {
                padding: 2px 7px;
                border: 0;
                border-radius: 4px;
                background: transparent;
                color: #646a73;
                font: 500 11px/1.5 inherit;
                cursor: pointer;
            }
            .fbe-shortcut-platform-btn.is-active {
                background: #ffffff;
                color: #245bdb;
                box-shadow: 0 1px 2px rgba(31, 35, 41, 0.12);
            }
            .fbe-shortcut-close {
                width: 24px;
                height: 24px;
                padding: 0;
                border: 0;
                border-radius: 5px;
                background: transparent;
                color: #646a73;
                font-size: 18px;
                line-height: 1;
                cursor: pointer;
            }
            .fbe-shortcut-close:hover {
                background: #f2f3f5;
                color: #1f2329;
            }
            .fbe-shortcut-search-wrap {
                padding: 8px 12px 4px;
            }
            .fbe-shortcut-search {
                width: 100%;
                box-sizing: border-box;
                padding: 6px 9px;
                border: 1px solid #dee0e3;
                border-radius: 6px;
                background: #ffffff;
                color: #1f2329;
                font: 12px/1.4 inherit;
                outline: none;
            }
            .fbe-shortcut-search:focus {
                border-color: #3370ff;
                box-shadow: 0 0 0 2px rgba(51, 112, 255, 0.12);
            }
            .fbe-shortcut-tabs {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
                padding: 4px 12px 8px;
                border-bottom: 1px solid #eff0f1;
            }
            .fbe-shortcut-tab {
                padding: 3px 8px;
                border: 1px solid transparent;
                border-radius: 999px;
                background: #f5f6f7;
                color: #646a73;
                font: 500 11px/1.5 inherit;
                cursor: pointer;
            }
            .fbe-shortcut-tab:hover {
                color: #1f2329;
            }
            .fbe-shortcut-tab.is-active {
                background: #eaf0ff;
                border-color: #bacefd;
                color: #245bdb;
            }
            .fbe-shortcut-list {
                flex: 1;
                min-height: 0;
                overflow-y: auto;
                padding: 6px 12px;
                display: grid;
                gap: 2px;
            }
            .fbe-shortcut-row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                padding: 6px 4px;
                border-bottom: 1px solid #f5f6f7;
            }
            .fbe-shortcut-row:last-child {
                border-bottom: 0;
            }
            .fbe-shortcut-main {
                min-width: 0;
                flex: 1;
            }
            .fbe-shortcut-action {
                font-size: 13px;
                color: #1f2329;
            }
            .fbe-shortcut-note {
                margin-top: 2px;
                font-size: 11px;
                color: #8f959e;
            }
            .fbe-shortcut-keys {
                display: inline-flex;
                align-items: center;
                justify-content: flex-end;
                flex-wrap: wrap;
                gap: 4px;
                flex-shrink: 0;
                max-width: 58%;
            }
            .fbe-shortcut-combo {
                display: inline-flex;
                align-items: center;
                gap: 3px;
                white-space: nowrap;
            }
            .fbe-shortcut-keys kbd {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                min-width: 20px;
                box-sizing: border-box;
                padding: 2px 6px;
                border: 1px solid #d0d3d6;
                border-bottom-width: 2px;
                border-radius: 5px;
                background: #fafbfc;
                color: #1f2329;
                font: 500 11px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
                white-space: nowrap;
            }
            .fbe-shortcut-plus,
            .fbe-shortcut-or {
                color: #8f959e;
                font-size: 11px;
            }
            .fbe-shortcut-or {
                margin: 0 2px;
            }
            .fbe-shortcut-empty {
                padding: 18px 6px;
                text-align: center;
                color: #8f959e;
                font-size: 12px;
            }
            .fbe-shortcut-footer {
                padding: 7px 12px;
                border-top: 1px solid #eff0f1;
                background: #fafbfc;
                color: #8f959e;
                font-size: 11px;
                line-height: 1.4;
            }
            .fbe-shortcut-mode-switch {
                display: inline-flex;
                gap: 2px;
                padding: 2px;
                border-radius: 6px;
                background: #f2f3f5;
                flex-shrink: 0;
            }
            .fbe-shortcut-mode-btn {
                padding: 3px 8px;
                border: 0;
                border-radius: 4px;
                background: transparent;
                color: #646a73;
                font: 500 12px/1.35 inherit;
                cursor: pointer;
                white-space: nowrap;
            }
            .fbe-shortcut-mode-btn.is-active {
                background: #ffffff;
                color: #245bdb;
                font-weight: 600;
                box-shadow: 0 1px 2px rgba(31, 35, 41, 0.12);
            }
            .fbe-excel-row {
                display: grid;
                gap: 4px;
                padding: 8px 6px;
                border-bottom: 1px solid #f0f1f3;
            }
            .fbe-excel-row:last-child {
                border-bottom: 0;
            }
            .fbe-excel-head {
                display: flex;
                align-items: center;
                gap: 6px;
                flex-wrap: wrap;
            }
            .fbe-excel-from {
                padding: 1px 6px;
                border-radius: 4px;
                background: #e8f7ed;
                color: #137333;
                font-size: 11px;
                font-weight: 600;
            }
            .fbe-excel-arrow {
                color: #8f959e;
                font-size: 12px;
            }
            .fbe-excel-to {
                font-size: 13px;
                font-weight: 600;
                color: #1f2329;
            }
            .fbe-excel-path {
                font-size: 12px;
                color: #4e5969;
            }
            .fbe-excel-tip {
                font-size: 11px;
                color: #8f959e;
                line-height: 1.4;
            }
            .fbe-excel-actions {
                display: flex;
                align-items: center;
                gap: 8px;
                margin-top: 2px;
            }
            .fbe-excel-action-btn {
                padding: 2px 8px;
                border: 1px solid #bacefd;
                border-radius: 4px;
                background: #f0f4ff;
                color: #245bdb;
                font: 500 11px/1.4 inherit;
                cursor: pointer;
                text-decoration: none;
            }
            .fbe-excel-action-btn:hover {
                background: #e1eaff;
            }
            .fbe-excel-doc-link {
                font-size: 11px;
                color: #3370ff;
                text-decoration: none;
            }
            .fbe-excel-doc-link:hover {
                text-decoration: underline;
            }
            @keyframes fbeLocatePulse {
                0% { box-shadow: 0 0 0 0 rgba(51, 112, 255, 0.72); }
                70% { box-shadow: 0 0 0 8px rgba(51, 112, 255, 0); }
                100% { box-shadow: 0 0 0 0 rgba(51, 112, 255, 0); }
            }
            .fbe-locate-pulse {
                outline: 2px solid #3370ff !important;
                outline-offset: 2px !important;
                border-radius: 6px !important;
                animation: fbeLocatePulse 1s ease-out 2 !important;
            }

            /* Action impact scope badges inside Feishu menus (#2) */
            .fbe-impact-badge {
                display: inline-flex;
                align-items: center;
                margin-left: auto;
                padding: 0 5px;
                border-radius: 4px;
                font-size: 10px;
                font-weight: 500;
                line-height: 17px;
                white-space: nowrap;
                flex-shrink: 0;
                pointer-events: auto;
            }
            .fbe-impact-badge.is-danger {
                background: #ffece8;
                color: #cb2634;
            }
            .fbe-impact-badge.is-warn {
                background: #fff3e8;
                color: #d25f00;
            }
            .fbe-impact-badge.is-info {
                background: #e8f3ff;
                color: #165dff;
            }
            .fbe-impact-badge.is-safe {
                background: #e8ffea;
                color: #009a29;
            }
            .b-menu__item:has(> .fbe-impact-badge),
            .ud__menu-item:has(> .fbe-impact-badge),
            [role="menuitem"]:has(> .fbe-impact-badge) {
                display: flex !important;
                align-items: center !important;
                gap: 8px !important;
            }

            /* Unsaved view settings native dialog guard */
            [${UNSAVED_DISCARD_HIDDEN_ATTR}="1"] {
                display: none !important;
            }
            [${UNSAVED_AUTO_HIDING_ATTR}="1"] {
                opacity: 0 !important;
                pointer-events: none !important;
            }
            [data-fbe-unsaved-footer="1"] {
                display: flex !important;
                flex-direction: row !important;
                align-items: center !important;
                justify-content: flex-end !important;
                gap: 16px !important;
                margin-top: 16px !important;
            }
            [${UNSAVED_SAVE_DANGER_ATTR}="1"],
            [${UNSAVED_SAVE_DANGER_ATTR}="1"].ud__button--filled {
                order: 2 !important;
                margin: 0 !important;
                height: 32px !important;
                min-width: 92px !important;
                padding: 0 16px !important;
                border-radius: 6px !important;
                background: #f54a45 !important;
                background-color: #f54a45 !important;
                border: 1px solid #f54a45 !important;
                color: #ffffff !important;
                font-size: 14px !important;
                font-weight: 500 !important;
                line-height: 1 !important;
                box-sizing: border-box !important;
            }
            [${UNSAVED_SAVE_DANGER_ATTR}="1"]:hover,
            [${UNSAVED_SAVE_DANGER_ATTR}="1"].ud__button--filled:hover {
                background: #e03e39 !important;
                background-color: #e03e39 !important;
                border-color: #e03e39 !important;
                color: #ffffff !important;
            }
            [${UNSAVED_SAVE_DANGER_ATTR}="1"]:active,
            [${UNSAVED_SAVE_DANGER_ATTR}="1"].ud__button--filled:active {
                background: #cf332f !important;
                background-color: #cf332f !important;
                border-color: #cf332f !important;
                color: #ffffff !important;
            }
            .fbe-unsaved-personal-save-btn {
                order: 1 !important;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                height: 32px;
                min-width: 92px;
                padding: 0 16px;
                margin: 0;
                border-radius: 6px;
                border: 1px solid #2ea121;
                background: #2ea121;
                color: #ffffff;
                font: 500 14px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                box-sizing: border-box;
                cursor: pointer;
                transition: background 0.15s ease, border-color 0.15s ease;
            }
            .fbe-unsaved-personal-save-btn:hover {
                border-color: #25871a;
                background: #25871a;
            }
            .fbe-unsaved-personal-save-btn:active {
                border-color: #1f7316;
                background: #1f7316;
            }
            .fbe-unsaved-view-warning {
                margin: 14px 0 0;
                padding: 11px 14px;
                border-radius: 8px;
                border: 1px solid #dee0e3;
                background: #f5f6f7;
                color: #1f2329;
                text-align: left !important;
                font: 12.5px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                display: flex;
                flex-direction: column;
                gap: 6px;
            }
            .fbe-unsaved-view-warning > div {
                text-align: left !important;
            }
            .fbe-unsaved-view-warning strong {
                font-weight: 600;
            }
            .fbe-unsaved-view-warning .is-personal {
                color: #25871a;
            }
            .fbe-unsaved-view-warning .is-global {
                color: #cb2634;
            }
            .fbe-unsaved-view-warning .fbe-unsaved-view-tip {
                margin-top: 2px;
                padding-top: 6px;
                border-top: 1px dashed #dee0e3;
                color: #646a73;
                font-size: 12px;
            }
            body[theme-mode="dark"] .fbe-unsaved-view-warning,
            [data-theme="dark"] .fbe-unsaved-view-warning {
                border-color: rgba(255, 255, 255, 0.14);
                background: rgba(255, 255, 255, 0.06);
                color: #e5e6eb;
            }
            body[theme-mode="dark"] .fbe-unsaved-view-warning .is-personal,
            [data-theme="dark"] .fbe-unsaved-view-warning .is-personal {
                color: #62d256;
            }
            body[theme-mode="dark"] .fbe-unsaved-view-warning .is-global,
            [data-theme="dark"] .fbe-unsaved-view-warning .is-global {
                color: #ff8c87;
            }
            body[theme-mode="dark"] .fbe-unsaved-view-warning .fbe-unsaved-view-tip,
            [data-theme="dark"] .fbe-unsaved-view-warning .fbe-unsaved-view-tip {
                border-top-color: rgba(255, 255, 255, 0.12);
                color: #a6abb3;
            }
            .fbe-unsaved-auto-check {
                display: flex;
                align-items: center;
                gap: 7px;
                margin: 10px 0 0;
                padding: 0 2px;
                color: #646a73;
                font: 12.5px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                text-align: left !important;
                cursor: pointer;
                user-select: none;
            }
            .fbe-unsaved-auto-check input[type="checkbox"] {
                width: 14px;
                height: 14px;
                margin: 0;
                accent-color: #2ea121;
                cursor: pointer;
                flex-shrink: 0;
            }
            .fbe-unsaved-auto-check:hover {
                color: #1f2329;
            }
            body[theme-mode="dark"] .fbe-unsaved-auto-check,
            [data-theme="dark"] .fbe-unsaved-auto-check {
                color: #a6abb3;
            }
            body[theme-mode="dark"] .fbe-unsaved-auto-check:hover,
            [data-theme="dark"] .fbe-unsaved-auto-check:hover {
                color: #e5e6eb;
            }

            /* Field type selection assistant inside Add Field popover (#3) */
            .fbe-field-type-helper {
                margin: 0 12px 6px;
                border: 1px solid #dee0e3;
                border-radius: 8px;
                background: #fafbfc;
                font: 12px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                overflow: hidden;
                flex-shrink: 0;
            }
            .fbe-field-type-helper-toggle {
                display: flex;
                align-items: center;
                justify-content: space-between;
                width: 100%;
                padding: 6px 10px;
                border: 0;
                background: #f0f4ff;
                color: #245bdb;
                font: 600 12px/1.4 inherit;
                cursor: pointer;
                text-align: left;
            }
            .fbe-field-type-helper-toggle:hover {
                background: #e5edff;
            }
            .fbe-field-type-helper-head {
                display: flex;
                align-items: stretch;
            }
            .fbe-field-type-helper-head .fbe-field-type-helper-toggle {
                flex: 1;
                min-width: 0;
            }
            .fbe-field-type-guide-btn {
                flex-shrink: 0;
                padding: 6px 10px;
                border: 0;
                border-left: 1px solid #dee0e3;
                background: #f0f4ff;
                color: #245bdb;
                font: 500 12px/1.4 inherit;
                cursor: pointer;
                white-space: nowrap;
            }
            .fbe-field-type-guide-btn:hover {
                background: #e5edff;
            }
            .fbe-field-type-helper-body {
                display: grid;
                gap: 6px;
                padding: 8px 10px;
                border-top: 1px solid #e5e6eb;
            }
            .fbe-field-type-helper-body[hidden] {
                display: none !important;
            }
            .fbe-field-type-helper-input {
                width: 100%;
                box-sizing: border-box;
                padding: 5px 8px;
                border: 1px solid #dee0e3;
                border-radius: 6px;
                background: #ffffff;
                color: #1f2329;
                font: 12px/1.4 inherit;
                outline: none;
            }
            .fbe-field-type-helper-input:focus {
                border-color: #3370ff;
                box-shadow: 0 0 0 2px rgba(51, 112, 255, 0.12);
            }
            .fbe-field-type-chips {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
            }
            .fbe-field-type-chip {
                padding: 2px 7px;
                border: 1px solid #dee0e3;
                border-radius: 999px;
                background: #ffffff;
                color: #4e5969;
                font: 500 11px/1.4 inherit;
                cursor: pointer;
            }
            .fbe-field-type-chip:hover {
                border-color: #3370ff;
                color: #245bdb;
                background: #f5f8ff;
            }
            .fbe-field-type-recs {
                display: grid;
                gap: 5px;
                max-height: 150px;
                overflow-y: auto;
            }
            .fbe-field-type-rec {
                display: flex;
                align-items: flex-start;
                justify-content: space-between;
                gap: 8px;
                padding: 6px 8px;
                border: 1px solid #e5e6eb;
                border-radius: 6px;
                background: #ffffff;
            }
            .fbe-field-type-rec-main {
                min-width: 0;
                flex: 1;
            }
            .fbe-field-type-rec-name {
                font-size: 12px;
                font-weight: 600;
                color: #1f2329;
            }
            .fbe-field-type-rec-reason {
                margin-top: 2px;
                font-size: 11px;
                color: #646a73;
                line-height: 1.35;
            }
            .fbe-field-type-apply {
                flex-shrink: 0;
                padding: 3px 8px;
                border: 1px solid #3370ff;
                border-radius: 5px;
                background: #ffffff;
                color: #3370ff;
                font: 500 11px/1.4 inherit;
                cursor: pointer;
                white-space: nowrap;
            }
            .fbe-field-type-apply:hover {
                background: #f0f4ff;
            }
            .fbe-field-option-highlight {
                background: #eaf0ff !important;
                outline: 1px solid #3370ff !important;
                border-radius: 6px !important;
            }

            /* Field type guide modal (#3) */
            #${FIELD_TYPE_GUIDE_OVERLAY_ID} {
                position: fixed;
                inset: 0;
                z-index: 2147483006;
                display: grid;
                place-items: center;
                padding: 18px;
                background: rgba(31, 35, 41, 0.45);
                font: 12px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
            }
            #${FIELD_TYPE_GUIDE_OVERLAY_ID} .fbe-ftg-card {
                display: flex;
                flex-direction: column;
                width: min(680px, 100%);
                max-height: min(82vh, 680px);
                border-radius: 12px;
                background: #ffffff;
                color: #1f2329;
                box-shadow: 0 14px 36px rgba(31, 35, 41, 0.28);
                overflow: hidden;
            }
            #${FIELD_TYPE_GUIDE_OVERLAY_ID} .fbe-ftg-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                padding: 12px 16px;
                border-bottom: 1px solid #eff0f1;
            }
            #${FIELD_TYPE_GUIDE_OVERLAY_ID} .fbe-ftg-title {
                font-size: 14px;
                font-weight: 600;
            }
            #${FIELD_TYPE_GUIDE_OVERLAY_ID} .fbe-ftg-close {
                padding: 3px 10px;
                border: 1px solid #dee0e3;
                border-radius: 6px;
                background: #ffffff;
                color: #4e5969;
                font: 500 12px/1.4 inherit;
                cursor: pointer;
            }
            #${FIELD_TYPE_GUIDE_OVERLAY_ID} .fbe-ftg-close:hover {
                background: #f5f6f7;
            }
            #${FIELD_TYPE_GUIDE_OVERLAY_ID} .fbe-ftg-body {
                flex: 1;
                min-height: 0;
                overflow: auto;
                padding: 12px 16px;
                display: grid;
                gap: 12px;
            }
            #${FIELD_TYPE_GUIDE_OVERLAY_ID} .fbe-ftg-note {
                padding: 8px 10px;
                border-radius: 8px;
                background: #f5f8ff;
                color: #245bdb;
                font-size: 12px;
            }
            #${FIELD_TYPE_GUIDE_OVERLAY_ID} .fbe-ftg-section-title {
                margin-bottom: 6px;
                font-size: 12px;
                font-weight: 600;
                color: #1f2329;
            }
            #${FIELD_TYPE_GUIDE_OVERLAY_ID} .fbe-ftg-item {
                display: grid;
                grid-template-columns: 92px minmax(0, 1fr);
                gap: 2px 10px;
                padding: 7px 10px;
                border: 1px solid #eff0f1;
                border-radius: 8px;
                background: #fafbfc;
                margin-bottom: 5px;
            }
            #${FIELD_TYPE_GUIDE_OVERLAY_ID} .fbe-ftg-item-name {
                grid-row: span 2;
                align-self: start;
                font-weight: 600;
                color: #1f2329;
            }
            #${FIELD_TYPE_GUIDE_OVERLAY_ID} .fbe-ftg-item-desc {
                color: #4e5969;
            }
            #${FIELD_TYPE_GUIDE_OVERLAY_ID} .fbe-ftg-item-example {
                color: #8f959e;
                font-size: 11px;
            }
            #${FIELD_TYPE_GUIDE_OVERLAY_ID} .fbe-ftg-footer {
                padding: 10px 16px;
                border-top: 1px solid #eff0f1;
                background: #fafbfc;
            }
            #${FIELD_TYPE_GUIDE_OVERLAY_ID} .fbe-ftg-link {
                color: #3370ff;
                font-weight: 500;
                text-decoration: none;
            }
            #${FIELD_TYPE_GUIDE_OVERLAY_ID} .fbe-ftg-link:hover {
                text-decoration: underline;
            }

            /* Record detail drawer enhancement toolbar (#7, #11) */
            .fbe-record-toolbar {
                display: grid;
                gap: 6px;
                padding: 7px 16px;
                border-bottom: 1px solid #eff0f1;
                background: #fafbfc;
                font: 12px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                flex-shrink: 0;
            }
            .fbe-record-toolbar-row {
                display: flex;
                align-items: center;
                gap: 5px;
                flex-wrap: wrap;
            }
            .fbe-record-tool-btn {
                display: inline-flex;
                align-items: center;
                gap: 3px;
                padding: 3px 8px;
                border: 1px solid #dee0e3;
                border-radius: 5px;
                background: #ffffff;
                color: #1f2329;
                font: 500 11px/1.4 inherit;
                cursor: pointer;
                white-space: nowrap;
            }
            .fbe-record-tool-btn:hover {
                border-color: #3370ff;
                color: #245bdb;
                background: #f5f8ff;
            }
            .fbe-record-tool-btn.is-active {
                background: #3370ff;
                border-color: #3370ff;
                color: #ffffff;
            }
            .fbe-record-tool-btn.is-mark-active {
                background: #fff7e6;
                border-color: #f5a623;
                color: #b37400;
            }
            .fbe-record-search-input {
                flex: 1;
                min-width: 110px;
                max-width: 190px;
                box-sizing: border-box;
                padding: 3px 7px;
                border: 1px solid #dee0e3;
                border-radius: 5px;
                background: #ffffff;
                color: #1f2329;
                font: 11px/1.4 inherit;
                outline: none;
            }
            .fbe-record-search-input:focus {
                border-color: #3370ff;
                box-shadow: 0 0 0 2px rgba(51, 112, 255, 0.12);
            }
            .fbe-record-mark-note {
                flex: 1;
                min-width: 120px;
                box-sizing: border-box;
                padding: 2px 7px;
                border: 1px solid #dee0e3;
                border-radius: 5px;
                background: #ffffff;
                color: #1f2329;
                font: 11px/1.4 inherit;
                outline: none;
            }
            .fbe-record-mark-note:focus {
                border-color: #f5a623;
            }
            .fbe-record-fields-flex {
                display: flex !important;
                flex-direction: column !important;
            }
            .fbe-record-field-hidden {
                display: none !important;
            }
            .fbe-record-field-pinned {
                order: -1 !important;
                border-left: 2px solid #3370ff;
                padding-left: 6px;
                background: #f8faff;
                border-radius: 4px;
            }
            .fbe-record-pin-btn {
                margin-left: 4px;
                padding: 0 4px;
                border: 0;
                border-radius: 3px;
                background: transparent;
                color: #8f959e;
                font-size: 11px;
                line-height: 1.4;
                cursor: pointer;
                opacity: 0;
                transition: opacity 0.12s ease, background-color 0.12s ease, color 0.12s ease;
                vertical-align: middle;
                flex-shrink: 0;
            }
            .card-field-editor:hover .fbe-record-pin-btn,
            .fbe-record-pin-btn.is-pinned {
                opacity: 1;
            }
            .fbe-record-pin-btn:hover {
                background: #eaf0ff;
                color: #245bdb;
            }
            .fbe-record-pin-btn.is-pinned {
                color: #245bdb;
                background: #eaf0ff;
            }

            /* My marked records card inside launcher menu (#11) */
            #${UI_ROOT_ID} .fbe-marks-card {
                display: grid;
                gap: 6px;
                padding: 11px 12px;
                border: 1px solid var(--hig-sep);
                border-radius: 14px;
                background: var(--hig-bg-cell);
                box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
            }
            #${UI_ROOT_ID} .fbe-marks-card[hidden] {
                display: none !important;
            }
            #${UI_ROOT_ID} .fbe-marks-title {
                font-size: 12.5px;
                font-weight: 600;
                color: var(--hig-label);
            }
            #${UI_ROOT_ID} .fbe-marks-list {
                display: grid;
                gap: 5px;
                max-height: 160px;
                overflow-y: auto;
            }
            #${UI_ROOT_ID} .fbe-marks-item {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 6px;
                padding: 6px 8px;
                border: 1px solid var(--hig-sep);
                border-radius: 9px;
                background: var(--hig-card-bg);
            }
            #${UI_ROOT_ID} .fbe-marks-main {
                min-width: 0;
                flex: 1;
            }
            #${UI_ROOT_ID} .fbe-marks-name {
                font-size: 11.5px;
                font-weight: 500;
                color: var(--hig-label);
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            #${UI_ROOT_ID} .fbe-marks-note {
                font-size: 11px;
                line-height: 1.45;
                color: var(--hig-label-2);
                white-space: normal;
                word-break: break-word;
                overflow-wrap: anywhere;
            }

            /* Phase 3 launcher card (#6) */
            #${UI_ROOT_ID} .fbe-ws-card {
                display: grid;
                gap: 6px;
                padding: 11px 12px;
                border: 1px solid var(--hig-sep);
                border-radius: 14px;
                background: var(--hig-bg-cell);
                box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
            }
            #${UI_ROOT_ID} .fbe-ws-card[hidden] {
                display: none !important;
            }
            #${UI_ROOT_ID} .fbe-ws-head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 6px;
            }
            #${UI_ROOT_ID} .fbe-ws-head .fbe-plugin-mini-btn,
            #${UI_ROOT_ID} .fbe-plugin-item-actions .fbe-plugin-mini-btn {
                white-space: nowrap;
                flex-shrink: 0;
            }
            #${UI_ROOT_ID} .fbe-ws-title {
                font-size: 12.5px;
                font-weight: 600;
                color: var(--hig-label);
                white-space: nowrap;
            }
            #${UI_ROOT_ID} .fbe-ws-list {
                display: grid;
                gap: 10px;
                max-height: 160px;
                overflow-y: auto;
            }
            #${UI_ROOT_ID} .fbe-ws-item {
                display: grid;
                gap: 6px;
                padding: 9px 10px;
                border: 1px solid #d0d3d6;
                border-radius: 11px;
                background: #f7f8fa;
                box-shadow: 0 1px 3px rgba(31, 35, 41, 0.06);
            }
            #${UI_ROOT_ID} .fbe-ws-row-top {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 4px;
                padding-bottom: 6px;
                border-bottom: 1px solid #e5e6eb;
            }
            #${UI_ROOT_ID}[data-fbe-theme="dark"] .fbe-ws-item {
                border-color: rgba(235, 235, 245, 0.16);
                background: var(--hig-card-bg);
                box-shadow: 0 2px 6px rgba(0, 0, 0, 0.28);
            }
            #${UI_ROOT_ID}[data-fbe-theme="dark"] .fbe-ws-row-top {
                border-bottom-color: rgba(235, 235, 245, 0.12);
            }
            #${UI_ROOT_ID} .fbe-ws-name {
                font-size: 11.5px;
                font-weight: 500;
                color: var(--hig-label);
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            #${UI_ROOT_ID} .fbe-ws-badges {
                display: flex;
                flex-wrap: wrap;
                gap: 3px;
            }
            #${UI_ROOT_ID} .fbe-ws-badge {
                padding: 0 5px;
                border-radius: 4px;
                background: var(--hig-segment-track);
                color: var(--hig-label-2);
                font-size: 10px;
                line-height: 16px;
            }
            #${UI_ROOT_ID} .fbe-ws-current {
                display: grid;
                gap: 6px;
                padding-bottom: 8px;
                border-bottom: 1px solid var(--hig-sep);
            }
            #${UI_ROOT_ID} .fbe-ws-saved-title {
                display: flex;
                align-items: center;
                gap: 6px;
                margin-top: 2px;
                font-size: 12px;
                font-weight: 600;
                color: var(--hig-label);
            }
            #${UI_ROOT_ID} .fbe-ws-saved-count {
                font-weight: 400;
                color: var(--hig-label-2);
                font-size: 11px;
            }
            #${UI_ROOT_ID} .fbe-ws-current-status {
                margin-left: 8px;
                padding: 1px 7px;
                border-radius: 999px;
                background: var(--hig-segment-track);
                color: var(--hig-label-2);
                font-size: 11px;
                font-weight: 500;
                white-space: nowrap;
            }
            #${UI_ROOT_ID} .fbe-ws-current-status.is-global {
                background: var(--hig-green-bg);
                color: var(--hig-green-text);
            }
            #${UI_ROOT_ID} .fbe-ws-actions {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
            }
            #${UI_ROOT_ID} .fbe-ws-detail {
                display: grid;
                gap: 2px;
            }
            #${UI_ROOT_ID} .fbe-ws-detail-line {
                display: flex;
                gap: 6px;
                font-size: 11px;
                line-height: 1.4;
                align-items: baseline;
            }
            #${UI_ROOT_ID} .fbe-ws-detail-label {
                color: var(--hig-label-2);
                white-space: nowrap;
                flex-shrink: 0;
            }
            #${UI_ROOT_ID} .fbe-ws-detail-value {
                color: var(--hig-label);
                overflow-wrap: anywhere;
            }

            /* Phase 4 professional cards (#13, #14) */
            #${UI_ROOT_ID} .fbe-pro-card {
                display: grid;
                gap: 7px;
                padding: 11px 12px;
                border: 1px solid var(--hig-sep);
                border-radius: 14px;
                background: var(--hig-bg-cell);
                box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
            }
            #${UI_ROOT_ID} .fbe-pro-card[hidden] {
                display: none !important;
            }
            #${UI_ROOT_ID} .fbe-pro-btn-row {
                display: flex;
                flex-wrap: wrap;
                gap: 5px;
            }
            #${UI_ROOT_ID} .fbe-header-group {
                display: grid;
                gap: 5px;
                padding: 8px 10px;
                border: 1px solid var(--hig-sep);
                border-radius: 10px;
                background: var(--hig-card-bg);
            }
            #${UI_ROOT_ID} .fbe-header-group-title {
                font-size: 12px;
                font-weight: 600;
                color: var(--hig-label);
            }
            #${UI_ROOT_ID} .fbe-header-group-sub {
                font-size: 11px;
                line-height: 1.4;
                color: var(--hig-label-2);
                white-space: normal;
                word-break: break-word;
            }
            #${UI_ROOT_ID} .fbe-snap-group-title {
                font-size: 11px;
                font-weight: 600;
                color: var(--hig-label-2);
                margin-top: 2px;
            }
            #${UI_ROOT_ID} .fbe-snap-row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 6px;
                padding: 5px 8px;
                border: 1px solid var(--hig-sep);
                border-radius: 9px;
                background: var(--hig-card-bg);
            }
            #${UI_ROOT_ID} .fbe-snap-info {
                display: flex;
                align-items: baseline;
                gap: 6px;
                flex: 1;
                min-width: 0;
            }
            #${UI_ROOT_ID} .fbe-snap-label {
                font-size: 11.5px;
                font-weight: 500;
                color: var(--hig-label);
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                min-width: 0;
            }
            #${UI_ROOT_ID} .fbe-snap-meta {
                font-size: 10px;
                color: var(--hig-label-2);
                white-space: nowrap;
                flex-shrink: 0;
            }

            /* Schema diff modal (#14) */
            #${SCHEMA_DIFF_OVERLAY_ID} {
                position: fixed;
                inset: 0;
                z-index: 2147483006;
                display: grid;
                place-items: center;
                padding: 18px;
                background: rgba(31, 35, 41, 0.45);
                font: 12px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
            }
            #${SCHEMA_DIFF_OVERLAY_ID} .fbe-diff-card {
                display: flex;
                flex-direction: column;
                width: min(680px, 100%);
                max-height: min(82vh, 680px);
                border-radius: 12px;
                background: #ffffff;
                color: #1f2329;
                box-shadow: 0 14px 36px rgba(31, 35, 41, 0.28);
                overflow: hidden;
            }
            #${SCHEMA_DIFF_OVERLAY_ID} .fbe-diff-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                padding: 12px 16px;
                border-bottom: 1px solid #eff0f1;
            }
            #${SCHEMA_DIFF_OVERLAY_ID} .fbe-diff-body {
                flex: 1;
                min-height: 0;
                overflow: auto;
                padding: 12px 16px;
                display: grid;
                gap: 10px;
            }
            #${SCHEMA_DIFF_OVERLAY_ID} .fbe-diff-section-title {
                font-size: 12px;
                font-weight: 600;
                margin-bottom: 4px;
            }
            #${SCHEMA_DIFF_OVERLAY_ID} .fbe-diff-item {
                padding: 6px 8px;
                border-radius: 6px;
                font-size: 12px;
                margin-bottom: 4px;
            }
            #${SCHEMA_DIFF_OVERLAY_ID} .fbe-diff-item.is-added {
                background: #e8ffea;
                color: #006622;
            }
            #${SCHEMA_DIFF_OVERLAY_ID} .fbe-diff-item.is-missing {
                background: #ffece8;
                color: #a8071a;
            }
            #${SCHEMA_DIFF_OVERLAY_ID} .fbe-diff-item.is-changed {
                background: #fff7e6;
                color: #874d00;
            }

            /* Phase 5 modals (#15, #12, #17) */
            #${CMD_OVERLAY_ID} {
                position: fixed;
                inset: 0;
                z-index: 2147483090;
                background: rgba(15, 23, 42, 0.36);
                display: flex;
                align-items: flex-start;
                justify-content: center;
                padding: 84px 16px 24px;
            }
            #${CMD_OVERLAY_ID} .fbe-cmd-box {
                width: min(620px, 100%);
                max-height: calc(100vh - 120px);
                display: flex;
                flex-direction: column;
                background: #fff;
                border: 1px solid #dee0e3;
                border-radius: 12px;
                box-shadow: 0 18px 48px rgba(15, 23, 42, 0.24);
                overflow: hidden;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
            }
            #${CMD_OVERLAY_ID} .fbe-cmd-head {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 11px 14px;
                border-bottom: 1px solid #eff0f1;
            }
            #${CMD_OVERLAY_ID} .fbe-cmd-input {
                flex: 1;
                border: none;
                outline: none;
                font: inherit;
                font-size: 14px;
                color: #1f2329;
                background: transparent;
            }
            #${CMD_OVERLAY_ID} .fbe-cmd-kbd {
                font-size: 11px;
                color: #646a73;
                background: #f2f3f5;
                border: 1px solid #dee0e3;
                border-radius: 4px;
                padding: 1px 6px;
            }
            #${CMD_OVERLAY_ID} .fbe-cmd-list {
                overflow: auto;
                padding: 6px;
                display: grid;
                gap: 2px;
            }
            #${CMD_OVERLAY_ID} .fbe-cmd-item {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                width: 100%;
                border: none;
                border-radius: 8px;
                background: transparent;
                padding: 8px 10px;
                text-align: left;
                cursor: pointer;
                color: #1f2329;
            }
            #${CMD_OVERLAY_ID} .fbe-cmd-item:hover,
            #${CMD_OVERLAY_ID} .fbe-cmd-item.is-active {
                background: #eef3ff;
            }
            #${CMD_OVERLAY_ID} .fbe-cmd-item-main {
                min-width: 0;
                display: grid;
                gap: 1px;
            }
            #${CMD_OVERLAY_ID} .fbe-cmd-item-title {
                font-size: 13px;
                font-weight: 500;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            #${CMD_OVERLAY_ID} .fbe-cmd-item-sub {
                font-size: 11px;
                color: #646a73;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            #${CMD_OVERLAY_ID} .fbe-cmd-cat {
                flex-shrink: 0;
                font-size: 11px;
                padding: 2px 7px;
                border-radius: 999px;
                background: #f2f3f5;
                color: #646a73;
            }
            #${CMD_OVERLAY_ID} .fbe-cmd-empty {
                padding: 24px 12px;
                text-align: center;
                font-size: 13px;
                color: #646a73;
            }
            #${CMD_OVERLAY_ID} .fbe-cmd-foot {
                padding: 7px 14px;
                border-top: 1px solid #eff0f1;
                background: #fafbfc;
                font-size: 11px;
                color: #646a73;
                display: flex;
                justify-content: space-between;
            }
            #${BACKUP_OVERLAY_ID} {
                position: fixed;
                inset: 0;
                z-index: 2147483095;
                background: rgba(15, 23, 42, 0.36);
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 16px;
            }
            #${BACKUP_OVERLAY_ID} .fbe-backup-box {
                width: min(560px, 100%);
                max-height: 85vh;
                display: flex;
                flex-direction: column;
                background: #fff;
                border: 1px solid #dee0e3;
                border-radius: 12px;
                box-shadow: 0 18px 48px rgba(15, 23, 42, 0.24);
                overflow: hidden;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
            }
            #${BACKUP_OVERLAY_ID} .fbe-backup-head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 11px 16px;
                border-bottom: 1px solid #eff0f1;
                font-size: 14px;
                font-weight: 600;
            }
            #${BACKUP_OVERLAY_ID} .fbe-backup-body {
                padding: 12px 16px;
                overflow: auto;
                display: grid;
                gap: 10px;
                font-size: 12px;
                color: #1f2329;
            }
            #${BACKUP_OVERLAY_ID} .fbe-backup-textarea {
                width: 100%;
                min-height: 110px;
                resize: vertical;
                border: 1px solid #d0d3d6;
                border-radius: 7px;
                padding: 8px;
                font: 12px/1.45 ui-monospace, SFMono-Regular, Consolas, monospace;
            }
            #${BACKUP_OVERLAY_ID} .fbe-backup-summary {
                background: #f5f6f7;
                border: 1px solid #dee0e3;
                border-radius: 8px;
                padding: 8px 10px;
                display: grid;
                gap: 4px;
                max-height: 160px;
                overflow: auto;
            }
            #${BACKUP_OVERLAY_ID} .fbe-backup-actions {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                justify-content: flex-end;
            }

            /* Compact personal-filter chip replacing the native long notice bar */
            .fbe-personal-filter-chip-wrap {
                position: relative;
                display: inline-flex;
                align-items: center;
                align-self: center;
                margin-left: 8px;
                vertical-align: middle;
                flex-shrink: 0;
                font: 12px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                z-index: 30;
            }
            .fbe-personal-filter-chip {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                height: 24px;
                box-sizing: border-box;
                padding: 0 8px;
                border: 1px solid #bacefd;
                border-radius: 12px;
                background: #eef3ff;
                color: #245bdb;
                font: 500 11px/1 inherit;
                white-space: nowrap;
                cursor: pointer;
                transition: background-color 0.15s ease, border-color 0.15s ease;
            }
            .fbe-personal-filter-chip:hover {
                background: #e0e9ff;
                border-color: #3370ff;
            }
            .fbe-personal-filter-dot {
                width: 6px;
                height: 6px;
                border-radius: 50%;
                background: #3370ff;
                flex-shrink: 0;
            }
            .fbe-personal-filter-menu {
                position: absolute;
                top: calc(100% + 4px);
                left: 0;
                z-index: 2147483000;
                display: none;
                min-width: 176px;
                box-sizing: border-box;
                padding: 4px;
                border: 1px solid #dee0e3;
                border-radius: 8px;
                background: #ffffff;
                box-shadow: 0 8px 24px rgba(31, 35, 41, 0.16);
                text-align: left;
            }
            .fbe-personal-filter-chip-wrap:hover .fbe-personal-filter-menu,
            .fbe-personal-filter-chip-wrap.is-open .fbe-personal-filter-menu {
                display: block;
            }
            .fbe-personal-filter-status {
                max-width: 220px;
                margin-bottom: 3px;
                padding: 5px 8px;
                border-bottom: 1px solid #eff0f1;
                color: #646a73;
                font-size: 11px;
                line-height: 1.4;
                white-space: normal;
                overflow-wrap: anywhere;
            }
            .fbe-personal-filter-action {
                display: block;
                width: 100%;
                box-sizing: border-box;
                padding: 6px 8px;
                border: 0;
                border-radius: 5px;
                background: transparent;
                color: #1f2329;
                font: 400 12px/1.4 inherit;
                text-align: left;
                cursor: pointer;
            }
            .fbe-personal-filter-action:hover {
                background: #f2f3f5;
            }
            .fbe-personal-filter-action.is-remove:hover {
                background: #fff5f5;
                color: #d83931;
            }

            /* Personal filter snapshots block inside Feishu filter panel (Apple UI) */
            .fbe-filter-snapshot-panel {
                box-sizing: border-box;
                min-width: 0;
                max-width: 100%;
                margin: 12px 4px 4px;
                padding: 14px 14px 12px;
                border-radius: 16px;
                background: linear-gradient(180deg, rgba(255, 255, 255, 0.94), rgba(247, 248, 252, 0.98));
                -webkit-backdrop-filter: blur(24px) saturate(180%);
                backdrop-filter: blur(24px) saturate(180%);
                border: 1px solid rgba(60, 60, 67, 0.10);
                box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04), 0 8px 24px rgba(16, 24, 40, 0.06);
                font: 13px/1.45 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                color: #1c1c1e;
            }
            .fbe-filter-snapshot-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                margin-bottom: 10px;
            }
            .fbe-filter-snapshot-title {
                font-size: 13px;
                font-weight: 600;
                letter-spacing: -0.01em;
                color: #1c1c1e;
            }
            .fbe-filter-snapshot-save {
                padding: 5px 13px;
                border: 0;
                border-radius: 980px;
                background: #007aff;
                color: #ffffff;
                font: 600 12px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                letter-spacing: 0.01em;
                cursor: pointer;
                white-space: nowrap;
                box-shadow: 0 1px 2px rgba(0, 122, 255, 0.24), 0 3px 8px rgba(0, 122, 255, 0.16);
                transition: background-color 0.16s ease, transform 0.08s ease, box-shadow 0.16s ease;
            }
            .fbe-filter-snapshot-save:hover {
                background: #0071eb;
            }
            .fbe-filter-snapshot-save:active {
                transform: scale(0.97);
                box-shadow: 0 1px 2px rgba(0, 122, 255, 0.20);
            }
            .fbe-filter-snapshot-list {
                display: grid;
                grid-template-columns: minmax(0, 1fr);
                gap: 6px;
                max-height: min(36vh, 260px);
                overflow-x: hidden;
                overflow-y: auto;
                padding: 2px;
                margin: 0 -2px;
            }
            .fbe-filter-snapshot-empty {
                padding: 14px 8px;
                color: #8e8e93;
                font-size: 12px;
                text-align: center;
            }
            .fbe-filter-snapshot-row {
                display: flex;
                min-width: 0;
                align-items: center;
                gap: 8px;
                padding: 9px 12px;
                border: 1px solid rgba(60, 60, 67, 0.08);
                border-radius: 12px;
                background: rgba(255, 255, 255, 0.86);
                box-shadow: 0 1px 2px rgba(16, 24, 40, 0.03);
                transition: background-color 0.15s ease, box-shadow 0.15s ease, border-color 0.15s ease;
            }
            .fbe-filter-snapshot-row:hover {
                border-color: rgba(60, 60, 67, 0.14);
                box-shadow: 0 2px 8px rgba(16, 24, 40, 0.06);
            }
            .fbe-filter-snapshot-name {
                flex: 1;
                min-width: 0;
                display: flex;
                flex-direction: column;
                color: #1c1c1e;
            }
            .fbe-filter-cond {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 1px 6px;
                padding: 5px 0;
                border-bottom: 1px dashed rgba(60, 60, 67, 0.10);
                font-size: 12.5px;
                line-height: 1.5;
            }
            .fbe-filter-cond:first-child {
                padding-top: 0;
            }
            .fbe-filter-cond:last-child {
                padding-bottom: 0;
                border-bottom: 0;
            }
            .fbe-filter-cond-field {
                font-weight: 600;
                letter-spacing: -0.01em;
                color: #1c1c1e;
            }
            .fbe-filter-cond-field.is-deleted {
                color: #ff3b30;
                text-decoration: line-through;
                text-decoration-thickness: 1.5px;
            }
            .fbe-filter-cond-deleted-tag {
                font-size: 11.5px;
                color: #ff3b30;
            }
            .fbe-filter-cond-op {
                font-size: 11.5px;
                color: #8e8e93;
            }
            .fbe-filter-cond-val {
                min-width: 0;
                font-weight: 500;
                overflow-wrap: anywhere;
                color: #1c1c1e;
            }
            .fbe-filter-snapshot-btn {
                flex-shrink: 0;
                padding: 4px 11px;
                border: 0;
                border-radius: 980px;
                background: rgba(0, 122, 255, 0.10);
                color: #007aff;
                font: 600 12px/1.4 inherit;
                letter-spacing: 0.01em;
                cursor: pointer;
                transition: background-color 0.15s ease, color 0.15s ease;
            }
            .fbe-filter-snapshot-btn:hover {
                background: rgba(0, 122, 255, 0.16);
                color: #0066d6;
            }
            .fbe-filter-snapshot-btn:active {
                opacity: 0.7;
            }
            .fbe-filter-snapshot-btn.is-remove {
                background: rgba(255, 59, 48, 0.10);
                color: #ff3b30;
            }
            .fbe-filter-snapshot-btn.is-remove:hover {
                background: rgba(255, 59, 48, 0.16);
                color: #e0352b;
            }

            /* Filter panel inline toggle: hide / show hidden fields in the field dropdown */
            .fbe-filter-visible-toggle {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                margin-left: auto;
                flex-shrink: 0;
                cursor: pointer;
                color: #646a73;
                font: 500 11px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                user-select: none;
            }
            .fbe-filter-visible-toggle-label {
                white-space: nowrap;
            }
            .fbe-filter-visible-switch {
                position: relative;
                width: 28px;
                height: 16px;
                padding: 0;
                border: 0;
                border-radius: 9px;
                background: #c9cdd4;
                cursor: pointer;
                transition: background-color 0.15s ease;
                flex-shrink: 0;
            }
            .fbe-filter-visible-switch::after {
                content: '';
                position: absolute;
                top: 2px;
                left: 2px;
                width: 12px;
                height: 12px;
                border-radius: 50%;
                background: #ffffff;
                box-shadow: 0 1px 2px rgba(31, 35, 41, 0.25);
                transition: transform 0.15s ease;
            }
            .fbe-filter-visible-switch[aria-checked="true"] {
                background: #3370ff;
            }
            .fbe-filter-visible-switch[aria-checked="true"]::after {
                transform: translateX(12px);
            }
            .fbe-filter-visible-switch:focus-visible {
                outline: 2px solid #bacefd;
                outline-offset: 2px;
            }

            /* Filter condition field picker: only visible fields of the current view */
            .bitable-dropdown-select__grouped-list.bitable-auto-test--condition-field-options.${FILTER_FIELD_NATIVE_HIDDEN_CLASS} {
                display: none !important;
            }
            .fbe-filter-field-picker {
                box-sizing: border-box;
                width: 220px;
                max-width: calc(100vw - 32px);
                background: #ffffff;
                color: #1f2329;
                font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
            }
            .fbe-filter-field-picker-search {
                padding: 6px 8px;
                border-bottom: 1px solid #eff0f1;
            }
            .fbe-filter-field-picker-input {
                box-sizing: border-box;
                width: 100%;
                height: 28px;
                padding: 0 8px;
                border: 1px solid #dee0e3;
                border-radius: 6px;
                outline: none;
                background: #f7f8fa;
                color: #1f2329;
                font: inherit;
            }
            .fbe-filter-field-picker-input:focus {
                border-color: #3370ff;
                background: #ffffff;
            }
            .fbe-filter-field-picker-list {
                max-height: 300px;
                overflow-y: auto;
                padding: 4px 0;
            }
            .fbe-filter-field-picker-item {
                display: flex;
                align-items: center;
                width: 100%;
                height: 32px;
                padding: 0 12px;
                border: 0;
                background: transparent;
                color: #1f2329;
                font: inherit;
                text-align: left;
                cursor: pointer;
            }
            .fbe-filter-field-picker-item:hover,
            .fbe-filter-field-picker-item:focus-visible {
                background: #f2f3f5;
                outline: none;
            }
            .fbe-filter-field-picker-name {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            .fbe-filter-field-picker-empty {
                padding: 12px 10px;
                color: #8f959e;
                font-size: 12px;
                text-align: center;
            }
            .fbe-filter-field-picker-empty[hidden] {
                display: none !important;
            }
            .fbe-filter-field-picker-foot {
                padding: 6px 10px;
                border-top: 1px solid #eff0f1;
                color: #8f959e;
                font-size: 11px;
                line-height: 1.4;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            /* Lightweight toast feedback */
            #fbe-toast {
                position: fixed;
                left: 50%;
                bottom: 28px;
                z-index: 2147483003;
                transform: translate(-50%, 8px);
                max-width: min(560px, calc(100vw - 32px));
                box-sizing: border-box;
                padding: 8px 14px;
                border-radius: 8px;
                background: rgba(31, 35, 41, 0.92);
                color: #ffffff;
                font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                box-shadow: 0 6px 20px rgba(31, 35, 41, 0.24);
                opacity: 0;
                pointer-events: none;
                transition: opacity 0.18s ease, transform 0.18s ease;
            }
            #fbe-toast.is-visible {
                opacity: 1;
                transform: translate(-50%, 0);
            }

            /* Long-text hover preview tooltip */
            #${HOVER_TOOLTIP_ID} {
                position: fixed;
                left: 0;
                top: 0;
                z-index: 2147483002;
                display: none;
                box-sizing: border-box;
                max-width: min(440px, calc(100vw - 24px));
                border: 1px solid #dee0e3;
                border-radius: 8px;
                background: #ffffff;
                color: #1f2329;
                box-shadow: 0 8px 24px rgba(31, 35, 41, 0.18);
                font: 13px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                pointer-events: none;
                user-select: text;
                overflow: hidden;
            }
            #${HOVER_TOOLTIP_ID}.is-visible {
                display: flex;
                flex-direction: column;
            }
            #${HOVER_TOOLTIP_ID}.is-interactive,
            #${HOVER_TOOLTIP_ID}.is-pinned {
                pointer-events: auto;
            }
            #${HOVER_TOOLTIP_ID}.is-pinned {
                border-color: #3370ff;
                box-shadow: 0 10px 28px rgba(51, 112, 255, 0.22);
            }
            #${HOVER_TOOLTIP_ID} .fbe-hover-bar {
                display: flex;
                align-items: center;
                justify-content: flex-end;
                gap: 6px;
                padding: 5px 8px;
                border-bottom: 1px solid #eff0f1;
                background: #f7f8fa;
                flex-shrink: 0;
            }
            #${HOVER_TOOLTIP_ID} .fbe-hover-bar[hidden] {
                display: none !important;
            }
            #${HOVER_TOOLTIP_ID} .fbe-hover-btn {
                padding: 1px 7px;
                border: 1px solid #dee0e3;
                border-radius: 4px;
                background: #ffffff;
                color: #4e5969;
                font: 11px/1.5 inherit;
                cursor: pointer;
            }
            #${HOVER_TOOLTIP_ID} .fbe-hover-btn:hover {
                border-color: #3370ff;
                color: #3370ff;
            }
            #${HOVER_TOOLTIP_ID} .fbe-hover-body {
                max-height: 280px;
                overflow-y: auto;
                padding: 8px 10px;
                white-space: pre-wrap;
                word-break: break-word;
            }

            /* Frequent people pinned at the top of the person picker */
            .fbe-recent-people-block {
                box-sizing: border-box;
                margin: 0;
                padding: 4px 6px 6px;
                border-bottom: 1px solid #eff0f1;
                background: #fffdf7;
                font: 12px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                color: #1f2329;
                max-height: 86px;
                overflow-y: auto;
            }
            .fbe-recent-people-header {
                padding: 0 4px 2px;
                color: #805200;
                font-size: 11px;
            }
            .fbe-recent-person-row {
                max-width: 100%;
                margin: 2px;
                padding: 3px 7px;
                border: 0;
                border-radius: 5px;
                background: #fff2d4;
                color: #1f2329;
                font: inherit;
                overflow: hidden;
                white-space: nowrap;
                text-overflow: ellipsis;
                vertical-align: middle;
                cursor: pointer;
            }
            .fbe-recent-person-row:hover {
                background: #ffe6ab;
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

            /* Pinned favorites injected at the top of "最近使用" */
            .fbe-recent-pinned-block {
                display: flex;
                flex-direction: column;
                gap: 2px;
                grid-column: 1 / -1;
                width: 100%;
                box-sizing: border-box;
                margin: 0 0 6px;
                padding: 0 0 6px;
                border-bottom: 1px dashed #eff0f1;
                font: 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                color: #1f2329;
            }
            .fbe-pinned-recent-row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                padding: 6px 10px;
                border-radius: 8px;
                background: #fffdf7;
                transition: background-color 0.15s ease;
            }
            .fbe-pinned-recent-row:hover {
                background: #f5f6f7;
            }
            .fbe-pinned-recent-main {
                flex: 1;
                min-width: 0;
                display: inline-flex;
                align-items: center;
                gap: 12px;
                padding: 0;
                border: 0;
                background: transparent;
                color: #1f2329;
                font: 500 14px/1.4 inherit;
                text-align: left;
                cursor: pointer;
            }
            .fbe-pinned-recent-main:hover .fbe-pinned-recent-name {
                color: #245bdb;
            }
            .fbe-pinned-recent-icon {
                width: 36px;
                height: 36px;
                border-radius: 10px;
                object-fit: cover;
                flex-shrink: 0;
            }
            .fbe-pinned-recent-mono {
                display: inline-grid;
                place-items: center;
                width: 36px;
                height: 36px;
                border-radius: 10px;
                color: #ffffff;
                font-size: 16px;
                font-weight: 600;
                flex-shrink: 0;
            }
            .fbe-pinned-recent-name {
                flex: 1;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                color: #1f2329;
            }
            .fbe-pinned-recent-badge {
                flex-shrink: 0;
                padding: 1px 6px;
                border-radius: 4px;
                background: #fff7e6;
                color: #b37400;
                font-size: 11px;
                font-weight: 500;
                line-height: 1.5;
            }
            .fbe-pinned-recent-unpin {
                flex-shrink: 0;
                padding: 3px 8px;
                border: 1px solid #f5d9a8;
                border-radius: 6px;
                background: #fff7e6;
                color: #b37400;
                font: 500 11px/1.4 inherit;
                white-space: nowrap;
                cursor: pointer;
                transition: all 0.15s ease;
            }
            .fbe-pinned-recent-unpin:hover {
                border-color: #f54a45;
                color: #d83931;
                background: #fff5f5;
            }
            #${UI_ROOT_ID} .fbe-menu-footer {
                position: sticky;
                bottom: 0;
                z-index: 2;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                margin-top: 0;
                padding: 10px 14px;
                border-top: 1px solid var(--hig-sep);
                background: var(--hig-chrome-bg);
                backdrop-filter: blur(22px) saturate(180%);
                -webkit-backdrop-filter: blur(22px) saturate(180%);
            }
            #${UI_ROOT_ID} .fbe-update-group {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                min-width: 0;
            }
            #${UI_ROOT_ID} .fbe-update-badge {
                display: inline-flex;
                align-items: center;
                padding: 2px 7px;
                border: 0;
                border-radius: 999px;
                font: 500 10.5px/1.4 inherit;
                white-space: nowrap;
                cursor: default;
            }
            #${UI_ROOT_ID} .fbe-update-badge[hidden] {
                display: none !important;
            }
            #${UI_ROOT_ID} .fbe-update-badge.is-update {
                background: var(--hig-amber-bg);
                color: var(--hig-amber-text);
            }
            #${UI_ROOT_ID} .fbe-update-badge.is-clickable {
                cursor: pointer;
            }
            #${UI_ROOT_ID} .fbe-update-badge.is-clickable:hover {
                filter: brightness(0.95);
                text-decoration: underline;
            }
            #${UI_ROOT_ID} .fbe-hub-link {
                font-size: 11.5px;
                font-weight: 500;
                color: var(--hig-accent-text);
                text-decoration: none;
                white-space: nowrap;
            }
            #${UI_ROOT_ID} .fbe-hub-link:hover {
                text-decoration: underline;
            }
            #${UI_ROOT_ID} .fbe-status {
                padding: 6px 14px 10px;
                margin-top: 0;
                color: var(--hig-label-2);
                font-size: 11px;
                line-height: 1.4;
                overflow-wrap: anywhere;
                background: var(--hig-bg-grouped);
            }
            #${UI_ROOT_ID} .fbe-status[hidden] {
                display: none !important;
            }

            /* Hide stale feedback even for silent native property updates. */
            .mention-checkbox-wrapper:not(:has(input[type="checkbox"]:not(:checked):not(:indeterminate), [role="checkbox"][aria-checked="false"])) .fbe-mention-badge {
                display: none;
            }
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

            /* Field config "只看显示字段" bar */
            .fbe-field-filter-bar {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                padding: 7px 12px;
                border-bottom: 1px solid #eff0f1;
                background: #fafbfc;
                font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "PingFang SC", sans-serif;
            }
            .fbe-field-filter-toggle {
                display: inline-flex;
                align-items: center;
                gap: 7px;
                cursor: pointer;
                color: #1f2329;
                font-size: 12px;
                line-height: 1.4;
                font-weight: 500;
                user-select: none;
            }
            .fbe-field-filter-toggle:hover {
                color: #245bdb;
            }
            .fbe-field-filter-toggle.is-active {
                color: #245bdb;
            }
            .fbe-field-filter-stat {
                font-size: 11px;
                color: #646a73;
                white-space: nowrap;
            }
            .fbe-field-filter-bar[data-fbe-theme="dark"] {
                border-bottom-color: rgba(235, 235, 245, 0.12);
                background: #232328;
            }
            .fbe-field-filter-bar[data-fbe-theme="dark"] .fbe-field-filter-toggle {
                color: #f5f5f7;
            }
            .fbe-field-filter-bar[data-fbe-theme="dark"] .fbe-field-filter-toggle:hover,
            .fbe-field-filter-bar[data-fbe-theme="dark"] .fbe-field-filter-toggle.is-active {
                color: #64b5ff;
            }
            .fbe-field-filter-bar[data-fbe-theme="dark"] .fbe-field-filter-stat {
                color: #a1a1aa;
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
                line-height: 1.6;
            }
            #${MODAL_OVERLAY_ID} .fbe-modal-highlight {
                color: #d83931;
                font-weight: 700;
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
    const MENTION_CONTROL = 'input[type="checkbox"], [role="checkbox"]';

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

        const checkbox = await waitForSelector(wrapper, MENTION_CONTROL, 3000, 50);
        if (!checkbox || !settings.disableMentionNotify || !wrapper.isConnected) {
            handledMentionWrappers.delete(wrapper);
            return;
        }

        const state = el => el?.matches('input[type="checkbox"]')
            ? (el.indeterminate ? null : String(el.checked))
            : el?.getAttribute('aria-checked');
        const syncBadge = () => {
            const control = wrapper.querySelector(MENTION_CONTROL);
            if (settings.disableMentionNotify && wrapper.isConnected && state(control) === 'false') {
                attachMentionBadge(wrapper);
            } else {
                wrapper.querySelector('.fbe-mention-badge')?.remove();
            }
        };
        // Only the initial default may be changed. Later changes belong to the user.
        wrapper.addEventListener('change', syncBadge, true);
        wrapper.addEventListener('click', () => requestAnimationFrame(syncBadge), true);
        const observer = new MutationObserver(syncBadge);
        observer.observe(wrapper, { subtree: true, attributes: true, attributeFilter: ['aria-checked', 'checked'] });
        if (state(checkbox) === 'true') checkbox.click();
        syncBadge();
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
    let saveGraceViewKey = '';

    function closeActiveModal() {
        if (typeof activeModalCleanup === 'function') {
            activeModalCleanup();
            activeModalCleanup = null;
        }
    }

    function showModalDialog({ title, body, bodyHtml = '', danger = false, buttons = [], onDismiss = null }) {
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
        if (bodyHtml) bodyEl.innerHTML = bodyHtml;
        else bodyEl.textContent = body;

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
                if (typeof onDismiss === 'function') onDismiss();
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
            if (event.target === overlay) {
                close();
                if (typeof onDismiss === 'function') onDismiss();
            }
        });

        card.append(titleEl, bodyEl, actions);
        overlay.append(card);
        document.body.append(overlay);
        document.addEventListener('keydown', onKeyDown, true);
        activeModalCleanup = close;
        (focusTarget || actions.firstElementChild)?.focus?.({ preventScroll: true });
    }

    function performViewSaveClick(info) {
        const clickable = info?.clickable;
        if (!clickable || !clickable.isConnected || clickable.disabled || clickable.getAttribute?.('aria-disabled') === 'true' || typeof clickable.click !== 'function') {
            return { ok: false, error: '保存按钮已失效或不可点击，未执行公共保存' };
        }
        const sourceViewKey = getCurrentViewKey(location.href);
        saveGraceViewKey = sourceViewKey;
        saveGraceUntil = Date.now() + 3000;
        bypassSaveTarget = clickable;
        try {
            clickable.click();
            return { ok: true, viewKey: sourceViewKey };
        } catch (err) {
            saveGraceUntil = 0;
            saveGraceViewKey = '';
            return { ok: false, error: `触发保存按钮失败：${err?.message || err}` };
        } finally {
            setTimeout(() => {
                if (bypassSaveTarget === clickable) bypassSaveTarget = null;
            }, 50);
        }
    }

    function findNativeDialogCloseButton(dialogEl) {
        if (!dialogEl || typeof dialogEl.querySelector !== 'function') return null;
        return dialogEl.querySelector(
            '.ud__dialog-close-btn, .ud__modal-close, .ud__dialog__close, button[aria-label="Close"], button[aria-label="关闭"]'
        );
    }

    function performPersonalSaveAndProceed(dialogEl, fallbackDiscardBtn, { auto = false } = {}) {
        if (!dialogEl) return false;
        if (auto && dialogEl.hasAttribute(UNSAVED_AUTO_HANDLED_ATTR)) return false;
        let res = null;
        try {
            res = captureCurrentWorkStateSnapshot();
        } catch (err) {
            if (!auto) showFbeToast(`个人保存失败：${err?.message || err}`);
            else showFbeToast(`自动保存个人视图失败：${err?.message || err}，请手动选择保存方式`);
            return false;
        }
        if (!res?.ok) {
            if (!auto) showFbeToast(res?.message || '个人保存失败，请稍后重试');
            else showFbeToast(`自动保存个人视图失败：${res?.message || '请手动选择保存方式'}`);
            return false;
        }
        if (auto) {
            dialogEl.setAttribute(UNSAVED_AUTO_HANDLED_ATTR, '1');
            dialogEl.setAttribute(UNSAVED_AUTO_HIDING_ATTR, '1');
        }
        showFbeToast(auto ? '已自动保存个人视图（仅自己可见），已放行切换' : '已个人保存当前视图（仅自己可见），正在切换页面');
        workStateUIHandles?.render?.();
        const triggerLeave = () => {
            const liveDiscardBtn = findUnsavedViewDialogButtons(dialogEl).discardBtn || fallbackDiscardBtn;
            if (liveDiscardBtn && typeof liveDiscardBtn.click === 'function') {
                liveDiscardBtn.click();
            } else {
                findNativeDialogCloseButton(dialogEl)?.click?.();
            }
        };
        if (auto) {
            setTimeout(() => {
                if (dialogEl.isConnected !== false) triggerLeave();
            }, 30);
        } else {
            triggerLeave();
        }
        return true;
    }

    function showEnableAutoSaveConfirmModal(dialogEl, discardBtn, checkbox) {
        showModalDialog({
            title: '开启「切页默认个人保存」',
            body: '开启后，每次切换页面遇到「视图设置未保存」时，系统将自动把当前视图保存为个人快照并放行切换，不再弹出此提示。\n\n如需关闭该功能，请点击右下角「小助手」→「视图」→「视图与保护」，将「切页默认个人保存」关闭。',
            danger: false,
            onDismiss: () => {
                if (checkbox) checkbox.checked = false;
            },
            buttons: [
                {
                    label: '取消',
                    variant: 'secondary',
                    onClick: () => {
                        if (checkbox) checkbox.checked = false;
                    },
                },
                {
                    label: '确认开启',
                    variant: 'primary',
                    autoFocus: true,
                    onClick: () => {
                        if (checkbox) checkbox.checked = true;
                        updateSettings({ autoSavePersonalViewOnLeave: true });
                        showFbeToast('已开启「切页默认个人保存」，如需关闭请到配置页面「视图与保护」');
                        if (!dialogEl.hasAttribute(UNSAVED_AUTO_HANDLED_ATTR)) {
                            performPersonalSaveAndProceed(dialogEl, discardBtn, { auto: true });
                        }
                    },
                },
            ],
        });
    }

    function isAutoSavePersonalViewEnabled() {
        try {
            return Boolean(settings && settings.autoSavePersonalViewOnLeave === true);
        } catch {
            return false;
        }
    }

    function enhanceUnsavedViewSettingsDialog(dialogEl) {
        if (!isUnsavedViewSettingsDialog(dialogEl)) return false;
        const { discardBtn, saveBtn } = findUnsavedViewDialogButtons(dialogEl);
        if (!saveBtn) return false;

        if (isAutoSavePersonalViewEnabled() && !dialogEl.hasAttribute(UNSAVED_AUTO_HANDLED_ATTR)) {
            const handled = performPersonalSaveAndProceed(dialogEl, discardBtn, { auto: true });
            if (handled) return true;
        }

        dialogEl.setAttribute(UNSAVED_VIEW_DIALOG_ATTR, '1');

        if (discardBtn && !discardBtn.hasAttribute(UNSAVED_DISCARD_HIDDEN_ATTR)) {
            if (discardBtn.hasAttribute('tabindex')) {
                discardBtn.dataset.fbeOrigTabindex = discardBtn.getAttribute('tabindex') || '';
            }
            discardBtn.setAttribute(UNSAVED_DISCARD_HIDDEN_ATTR, '1');
            discardBtn.setAttribute('aria-hidden', 'true');
            discardBtn.setAttribute('tabindex', '-1');
        }

        if (!saveBtn.hasAttribute(UNSAVED_SAVE_DANGER_ATTR)) {
            saveBtn.dataset.fbeUnsavedTitleSet = '1';
            saveBtn.dataset.fbeOrigTitle = saveBtn.hasAttribute('title') ? (saveBtn.getAttribute('title') || '') : '__FBE_NO_TITLE__';
            saveBtn.dataset.fbeOrigText = saveBtn.textContent || '';
            saveBtn.setAttribute(UNSAVED_SAVE_DANGER_ATTR, '1');
            saveBtn.setAttribute('title', UNSAVED_VIEW_SAVE_TITLE);
            saveBtn.textContent = '全局保存';
        }

        const btnParent = saveBtn.parentElement;
        if (btnParent) {
            btnParent.setAttribute('data-fbe-unsaved-footer', '1');
        }
        if (btnParent && !btnParent.querySelector?.('.fbe-unsaved-personal-save-btn')) {
            const personalBtn = document.createElement('button');
            personalBtn.type = 'button';
            personalBtn.className = 'fbe-unsaved-personal-save-btn';
            personalBtn.setAttribute('data-fbe-ui', '1');
            personalBtn.textContent = '个人保存';
            personalBtn.title = '先将当前视图保存到本机「视图设置」快照，再按「不保存」切走（不影响其他协作者）';
            personalBtn.addEventListener?.('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                performPersonalSaveAndProceed(dialogEl, discardBtn, { auto: false });
            });
            btnParent.insertBefore(personalBtn, saveBtn);
        }

        if (!dialogEl.querySelector('.fbe-unsaved-view-warning')) {
            const warning = document.createElement('div');
            warning.className = 'fbe-unsaved-view-warning';
            warning.setAttribute('data-fbe-ui', '1');
            warning.setAttribute('role', 'alert');

            const personalLine = document.createElement('div');
            const personalLabel = document.createElement('strong');
            personalLabel.className = 'is-personal';
            personalLabel.textContent = '个人保存：';
            const personalDesc = document.createTextNode ? document.createTextNode('仅保存到本机「视图设置」快照，自己随时恢复，不影响其他协作者。') : null;
            personalLine.append(personalLabel);
            if (personalDesc) personalLine.append(personalDesc);
            else personalLine.textContent = '个人保存：仅保存到本机「视图设置」快照，自己随时恢复，不影响其他协作者。';

            const globalLine = document.createElement('div');
            const globalLabel = document.createElement('strong');
            globalLabel.className = 'is-global';
            globalLabel.textContent = '全局保存：';
            const globalDesc = document.createTextNode ? document.createTextNode('点击「全局保存」将覆盖当前公共视图并同步给所有协作者，影响全员，请慎重操作。') : null;
            globalLine.append(globalLabel);
            if (globalDesc) globalLine.append(globalDesc);
            else globalLine.textContent = '全局保存：点击「全局保存」将覆盖当前公共视图并同步给所有协作者，影响全员，请慎重操作。';

            const tipLine = document.createElement('div');
            tipLine.className = 'fbe-unsaved-view-tip';
            tipLine.textContent = '如不想改动公共视图，请点击左侧绿色「个人保存」，或直接关闭此弹窗。';

            warning.append(personalLine, globalLine, tipLine);

            const autoCheckWrap = document.createElement('label');
            autoCheckWrap.className = 'fbe-unsaved-auto-check';
            autoCheckWrap.setAttribute('data-fbe-ui', '1');
            const autoCheckbox = document.createElement('input');
            autoCheckbox.type = 'checkbox';
            autoCheckbox.className = 'fbe-unsaved-auto-check-input';
            autoCheckbox.checked = isAutoSavePersonalViewEnabled();
            autoCheckbox.addEventListener?.('change', () => {
                if (autoCheckbox.checked) {
                    autoCheckbox.checked = false;
                    showEnableAutoSaveConfirmModal(dialogEl, discardBtn, autoCheckbox);
                } else {
                    updateSettings({ autoSavePersonalViewOnLeave: false });
                }
            });
            const autoLabel = document.createElement('span');
            autoLabel.textContent = '默认保存个人视图（下次切页自动保存并放行，不再弹窗）';
            autoCheckWrap.append(autoCheckbox, autoLabel);

            const footer = saveBtn.closest?.('.ud__dialog-footer, .ud__modal-footer, [class*="footer"]') || saveBtn.parentElement;
            if (footer && footer.parentElement && dialogEl.contains(footer.parentElement)) {
                footer.parentElement.insertBefore(warning, footer);
                footer.parentElement.insertBefore(autoCheckWrap, footer);
            } else {
                dialogEl.append(warning, autoCheckWrap);
            }
        }
        return true;
    }

    function teardownUnsavedViewDialogEnhancements() {
        document.querySelectorAll('.fbe-unsaved-view-warning, .fbe-unsaved-auto-check, .fbe-unsaved-personal-save-btn').forEach(el => el.remove());
        document.querySelectorAll(`[${UNSAVED_AUTO_HANDLED_ATTR}="1"]`).forEach(el => {
            el.removeAttribute(UNSAVED_AUTO_HANDLED_ATTR);
        });
        document.querySelectorAll(`[${UNSAVED_AUTO_HIDING_ATTR}="1"]`).forEach(el => {
            el.removeAttribute(UNSAVED_AUTO_HIDING_ATTR);
        });
        document.querySelectorAll('[data-fbe-unsaved-footer="1"]').forEach(el => {
            el.removeAttribute('data-fbe-unsaved-footer');
        });
        document.querySelectorAll(`[${UNSAVED_DISCARD_HIDDEN_ATTR}="1"]`).forEach(el => {
            el.removeAttribute(UNSAVED_DISCARD_HIDDEN_ATTR);
            el.removeAttribute('aria-hidden');
            if (el.dataset.fbeOrigTabindex !== undefined) {
                el.setAttribute('tabindex', el.dataset.fbeOrigTabindex);
                delete el.dataset.fbeOrigTabindex;
            } else {
                el.removeAttribute('tabindex');
            }
        });
        document.querySelectorAll(`[${UNSAVED_SAVE_DANGER_ATTR}="1"]`).forEach(el => {
            el.removeAttribute(UNSAVED_SAVE_DANGER_ATTR);
            if (el.dataset.fbeUnsavedTitleSet === '1') {
                const orig = el.dataset.fbeOrigTitle;
                if (orig === '__FBE_NO_TITLE__') el.removeAttribute('title');
                else if (orig !== undefined) el.setAttribute('title', orig);
                if (el.dataset.fbeOrigText !== undefined) {
                    el.textContent = el.dataset.fbeOrigText;
                    delete el.dataset.fbeOrigText;
                }
                delete el.dataset.fbeUnsavedTitleSet;
                delete el.dataset.fbeOrigTitle;
            }
        });
        document.querySelectorAll(`[${UNSAVED_VIEW_DIALOG_ATTR}="1"]`).forEach(el => {
            el.removeAttribute(UNSAVED_VIEW_DIALOG_ATTR);
        });
    }

    function scanAndEnhanceUnsavedViewDialogs() {
        if (!settings.viewGuard || !document.body) return 0;
        const dialogs = document.querySelectorAll('.ud__dialog, .ud__modal, [role="dialog"], [role="alertdialog"]');
        let count = 0;
        for (const dialog of dialogs) {
            if (isFbeUiElement(dialog) || !isElementVisible(dialog)) continue;
            if (enhanceUnsavedViewSettingsDialog(dialog)) count += 1;
        }
        return count;
    }

    let unsavedViewDialogScanScheduled = false;
    function scheduleUnsavedViewDialogScan() {
        if (!settings.viewGuard || unsavedViewDialogScanScheduled) return;
        unsavedViewDialogScanScheduled = true;
        requestAnimationFrame(() => {
            unsavedViewDialogScanScheduled = false;
            scanAndEnhanceUnsavedViewDialogs();
        });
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
                    onClick: () => performViewSaveClick(info),
                },
            ],
        });
    }

    function showFilterSaveChoiceModal(info) {
        showModalDialog({
            title: '保存筛选条件',
            body: '请选择保存方式：「个人保存」只会把当前筛选条件保存为本地快照，不影响其他协作者；「全局保存」会覆盖当前公共视图并同步给所有协作者。',
            danger: false,
            buttons: [
                {
                    label: '取消',
                    variant: 'secondary',
                },
                {
                    label: '个人保存',
                    variant: 'primary',
                    autoFocus: true,
                    onClick: () => {
                        const res = captureCurrentFilterSnapshot();
                        if (res.ok) {
                            showFbeToast(`已个人保存为快照「${res.snapshot.name}」，未修改公共视图`);
                            applyPersonalFilterCollapse();
                        } else {
                            showFbeToast(res.message);
                        }
                    },
                },
                {
                    label: '全局保存',
                    variant: 'danger',
                    onClick: () => {
                        executeGlobalFilterSave(info);
                    },
                },
            ],
        });
    }

    let lastSeenViewKey = getCurrentViewKey(location.href);
    function checkViewChanged() {
        if (lastBasePath !== location.pathname) {
            cachedInternalFaster = null;
            loadBasePreferences(sessionOnly ? basePreferences : readStorage(SETTINGS_KEY, null));
            uiHandles?.closeShortcutPanel();
            uiHandles?.closeWorkStatePanel();
            closeGlobalCommandSearch();
            closeSchemaDiffModal();
            onSettingsChanged();
        }
        const nextKey = getCurrentViewKey(location.href);
        if (nextKey !== lastSeenViewKey) {
            lastSeenViewKey = nextKey;
            saveGraceUntil = 0;
            saveGraceViewKey = '';
            globalSaveSuppressUntil = 0;
            currentViewHasUnsavedOverride = false;
            closeActiveModal();
            lastColorOverlaySig = '';
            renderGridColorOverlay(true);
            cellColorUIHandles?.render?.();
            workStateUIHandles?.render?.();
        }
    }

    // =========================================================================
    // Feature 3: 字段配置「只看显示字段」滑块开关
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
                    if (row.style.display !== 'none' || row.style.getPropertyPriority('display') !== 'important') {
                        row.style.setProperty('display', 'none', 'important');
                    }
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

        const { toggle, button, stat } = state;
        if (toggle) {
            toggle.classList.toggle('is-active', state.onlyVisible);
        }
        if (button) {
            const checked = String(state.onlyVisible);
            if (button.getAttribute('aria-checked') !== checked) button.setAttribute('aria-checked', checked);
            button.title = state.onlyVisible
                ? '当前：仅显示可见字段'
                : '当前：显示全部字段（含已隐藏字段）';
        }
        if (stat) {
            const summary = rows.length === 0 ? '未检测到字段项' : state.onlyVisible
                ? `显示 ${visibleCount} 项（已藏 ${hiddenCount} 项）`
                : `显示 ${visibleCount} / 隐藏 ${hiddenCount}`;
            if (stat.textContent !== summary) stat.textContent = summary;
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
        bar.setAttribute('data-fbe-theme', detectFeishuPageTheme());

        const toggle = document.createElement('div');
        toggle.className = 'fbe-field-filter-toggle';
        toggle.title = '开启后仅显示当前视图可见字段；关闭后显示全部字段（含已隐藏字段）';

        const label = document.createElement('span');
        label.className = 'fbe-filter-visible-toggle-label';
        label.textContent = '只看显示字段';

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'fbe-filter-visible-switch';
        button.setAttribute('role', 'switch');
        button.setAttribute('aria-label', '只看显示字段');
        button.setAttribute('aria-checked', 'false');

        toggle.append(label, button);

        const stat = document.createElement('span');
        stat.className = 'fbe-field-filter-stat';

        bar.append(toggle, stat);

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
            toggle,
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

        toggle.addEventListener('click', (event) => {
            event.preventDefault();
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
    // Plugin icon helpers (shared by pinned recent rows and favorites manager)
    // =========================================================================

    const PLUGIN_MONO_COLORS = ['#3370ff', '#00b42a', '#ff7d00', '#722ed1', '#0fc6c2', '#f53f3f', '#165dff', '#3491fa'];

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
        return PLUGIN_MONO_COLORS[Math.abs(hash) % PLUGIN_MONO_COLORS.length];
    }

    function createPluginIconVisual(favorite, classPrefix = 'fbe-pinned-recent') {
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

    // =========================================================================
    // Feature: 操作影响范围提示 (#2)
    // =========================================================================

    function detectMenuKind(menuEl) {
        if (!menuEl) return '';
        const text = cleanText(menuEl.textContent || '');
        if (/Add\s*Field\s*To\s*Group|添加到分组|编辑字段|Edit\s*field|Hide\s*field|隐藏字段/i.test(text)) return 'field';
        if (/Expand\s*record|展开记录|Duplicate\s*record|复制记录|Insert\s*record|插入记录/i.test(text)) return 'record';
        if (/Duplicate\s*view|复制视图|Lock\s*view|锁定视图|Personal\s*view|个人视图|Create\s*view|新建视图/i.test(text)) return 'view';
        if (/Duplicate\s*table|复制数据表|Rename\s*table|重命名数据表|Move\s*table|移动数据表/i.test(text)) return 'table';
        return '';
    }

    function getMenuItemOwnLabel(item) {
        if (!item) return '';
        const clone = item.cloneNode(true);
        clone.querySelectorAll('.fbe-impact-badge, [data-fbe-ui="1"]').forEach(el => el.remove());
        return cleanText(clone.textContent || '');
    }

    function removeAllImpactHints() {
        document.querySelectorAll('.fbe-impact-badge').forEach(el => el.remove());
        document.querySelectorAll('[data-fbe-impact-title="1"]').forEach(el => {
            el.removeAttribute('title');
            delete el.dataset.fbeImpactTitle;
        });
    }

    function scanAndInjectImpactHints() {
        if (!settings.impactScopeHints || !document.body) return;
        const menus = document.querySelectorAll('.ud__menu[role="menu"], [role="menu"], .ud__dropdown-menu');
        for (const menu of menus) {
            if (isFbeUiElement(menu) || !isElementVisible(menu)) continue;
            const menuKind = detectMenuKind(menu);
            const items = menu.querySelectorAll('.b-menu__item, .ud__menu-item, [role="menuitem"]');
            for (const item of items) {
                if (isFbeUiElement(item) || !isElementVisible(item)) continue;
                if (item.classList?.contains('ud__menu-item-divider') || item.classList?.contains('b-menu__divider')) continue;
                if (item.querySelector(':scope > .fbe-impact-badge')) continue;
                const label = getMenuItemOwnLabel(item);
                const info = classifyActionImpact(label, { menuKind });
                if (!info) continue;
                const badge = document.createElement('span');
                badge.className = `fbe-impact-badge is-${info.level}`;
                badge.setAttribute('data-fbe-ui', '1');
                badge.textContent = info.badge;
                badge.title = info.title;
                item.append(badge);
            }
        }
        // Subtle hover title on uncollapsed local view-change bar Save button
        for (const bar of document.querySelectorAll('.local-operation-notice-tag-content')) {
            if (isFbeUiElement(bar) || !isElementVisible(bar)) continue;
            for (const btn of bar.querySelectorAll('button, [role="button"]')) {
                const t = cleanText(btn.textContent || '');
                if (/^(Save|保存)$/i.test(t) && !btn.getAttribute('title')) {
                    btn.setAttribute('title', '保存会同步给当前公共视图的所有协作者；仅自己看可选择「个人保存」');
                    btn.dataset.fbeImpactTitle = '1';
                }
            }
        }
    }

    let impactScanScheduled = false;
    function scheduleImpactHintsScan() {
        if (!settings.impactScopeHints || impactScanScheduled) return;
        impactScanScheduled = true;
        requestAnimationFrame(() => {
            impactScanScheduled = false;
            scanAndEnhanceUnsavedViewDialogs();
        scanAndInjectImpactHints();
        });
    }

    // =========================================================================
    // Feature: 字段类型选择助手 (#3)
    // =========================================================================

    // 每次打开「新增字段」面板都默认收起，员工不知道选什么时再点开。
    let fieldHelperExpanded = false;

    function teardownFieldTypeHelpers() {
        document.querySelectorAll('.fbe-field-type-helper').forEach(el => el.remove());
        document.querySelectorAll('.fbe-field-option-highlight').forEach(el => el.classList.remove('fbe-field-option-highlight'));
    }

    function detectFieldPanelLanguage(optPanel) {
        const texts = Array.from(optPanel?.querySelectorAll('.field-option-list__item') || [])
            .map(el => cleanText(el.textContent || ''))
            .join(' ');
        if (!texts) return optPanel?.dataset?.fbeLang || 'cn';
        const lang = /[\u4e00-\u9fa5]/.test(texts) && !/\b(Single Option|Multiple Options|Numbering|Date Created)\b/i.test(texts)
            ? 'cn'
            : 'en';
        if (optPanel) optPanel.dataset.fbeLang = lang;
        return lang;
    }

    function highlightMatchingFieldOption(optPanel, targetLabel) {
        if (!optPanel) return false;
        optPanel.querySelectorAll('.fbe-field-option-highlight').forEach(el => el.classList.remove('fbe-field-option-highlight'));
        const normTarget = cleanText(targetLabel).toLowerCase();
        if (!normTarget) return false;
        const items = Array.from(optPanel.querySelectorAll('.field-option-list__item'));
        const hit = items.find(el => cleanText(el.textContent || '').toLowerCase() === normTarget)
            || items.find(el => cleanText(el.textContent || '').toLowerCase().includes(normTarget));
        if (hit) {
            hit.classList.add('fbe-field-option-highlight');
            try { hit.scrollIntoView?.({ block: 'nearest' }); } catch { /* ignore */ }
            setTimeout(() => hit.classList.remove('fbe-field-option-highlight'), 2800);
            return true;
        }
        return false;
    }

    const FIELD_TYPE_GUIDE_OVERLAY_ID = 'fbe-field-type-guide-overlay';
    const FIELD_TYPE_GUIDE_DOC_URL = 'https://www.feishu.cn/hc/zh-CN/articles/541575577400';
    const FIELD_TYPE_GUIDE = Object.freeze([
        {
            group: '常规',
            items: [
                { name: '文本', desc: '输入较长的文本内容，支持表情等特殊符号，可在单元格内换行。', example: '备注、说明、详细地址' },
                { name: '单选', desc: '给记录打标签，可自定义颜色和选项，单元格内只能选一个。', example: '状态、优先级、渠道' },
                { name: '多选', desc: '给记录打标签，单元格内可选择多个选项。', example: '标签、涉及部门、技能' },
                { name: '人员', desc: '填入内部成员或外部联系人，可同时添加多个人员。', example: '负责人、跟进人、审批人' },
                { name: '群组', desc: '可填入内部或外部群组。', example: '项目群、部门群' },
                { name: '日期', desc: '支持以多种格式显示日期与时间。', example: '截止时间、开始日期、生日' },
                { name: '附件', desc: '支持上传多种文件类型的附件，可预览与下载。', example: '合同、发票、截图' },
                { name: '数字', desc: '支持小数、百分比、千分位等形式展示数字。', example: '数量、得分、工时' },
                { name: '复选框', desc: '可勾选的小方块，可快速标记记录为「完成」状态。', example: '是否完成、已核对' },
                { name: '超链接', desc: '输入网页地址，可以自定义网址的文本名称。', example: '官网、文档链接' },
                { name: '公式', desc: '可以通过丰富的函数公式对字段进行计算。', example: '金额汇总、状态判定、文本拼接' },
                { name: '查找引用', desc: '基于 FILTER 函数的字段，可以快捷查找统计数据。', example: '带出关联表的统计值' },
            ],
        },
        {
            group: '业务',
            items: [
                { name: '流程', desc: '可自定义流程节点名称，展示事件当前状态。', example: '审批进度、流转阶段' },
                { name: '按钮', desc: '自动化流程的触发条件，点击按钮可触发自动化操作。', example: '一键发起审批' },
                { name: '自动编号', desc: '为每一条记录生成唯一可识别且自动递增的编号。', example: '工单号、流水号' },
                { name: '电话号码', desc: '录入并管理联系人电话，移动端可便捷拨号或发送短信。', example: '联系电话、座机' },
                { name: '邮箱', desc: '录入人员的邮箱地址，可校验格式并便捷发送邮件。', example: '员工邮箱、客户邮箱' },
                { name: '地理位置', desc: '快速记录位置信息或获取实时地理位置。', example: '门店位置、巡检点' },
                { name: '条码', desc: '通过移动端自动扫描并识别条形码、二维码中的信息。', example: '物料条码、快递单号' },
                { name: '进度', desc: '通过进度条视觉化直观展示项目进程。', example: '完成率、达成率' },
                { name: '货币', desc: '根据不同市场或数据使用对象，选择相应的货币。', example: '金额、单价、预算' },
                { name: '评分', desc: '用于评价、调研等场景，可自定义评分范围及图形。', example: '满意度、服务评分' },
                { name: '签字', desc: '用于审批确认、门店巡检、验收、培训签到等场景的签字留痕。', example: '验收签字、会议签到' },
            ],
        },
        {
            group: '高级',
            items: [
                { name: '双向关联', desc: '对两个数据表中的数据进行双向关联。', example: '订单 ↔ 客户' },
                { name: '单向关联', desc: '对两个数据表中的数据进行单向关联。', example: '任务 → 项目' },
                { name: '创建人', desc: '每一条记录的创建者，由系统自动生成。', example: '录入人' },
                { name: '修改人', desc: '每一条记录的最后修改人，由系统自动生成。', example: '最后操作人' },
                { name: '创建时间', desc: '每一条记录的创建时间，由系统自动生成。', example: '录入时间' },
                { name: '最后更新时间', desc: '每一条记录最后一次被修改的时间，由系统自动生成。', example: '更新时间' },
            ],
        },
    ]);

    function closeFieldTypeGuideModal() {
        document.getElementById(FIELD_TYPE_GUIDE_OVERLAY_ID)?.remove();
    }

    function openFieldTypeGuideModal() {
        closeFieldTypeGuideModal();
        ensureStyles();

        const overlay = document.createElement('div');
        overlay.id = FIELD_TYPE_GUIDE_OVERLAY_ID;
        overlay.setAttribute('data-fbe-ui', '1');
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.tabIndex = -1;

        const card = document.createElement('div');
        card.className = 'fbe-ftg-card';

        const header = document.createElement('div');
        header.className = 'fbe-ftg-header';
        const title = document.createElement('div');
        title.className = 'fbe-ftg-title';
        title.textContent = '字段类型说明';
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'fbe-ftg-close';
        closeBtn.textContent = '关闭';
        closeBtn.addEventListener('click', () => overlay.remove());
        header.append(title, closeBtn);

        const body = document.createElement('div');
        body.className = 'fbe-ftg-body';
        const note = document.createElement('div');
        note.className = 'fbe-ftg-note';
        note.textContent = '首列为索引列，不能删除、移动或隐藏。不确定时优先选「文本」，需要参与计算再选「数字」。';
        body.append(note);

        for (const section of FIELD_TYPE_GUIDE) {
            const sectionEl = document.createElement('div');
            sectionEl.className = 'fbe-ftg-section';
            const heading = document.createElement('div');
            heading.className = 'fbe-ftg-section-title';
            heading.textContent = `${section.group}（${section.items.length}）`;
            sectionEl.append(heading);
            for (const item of section.items) {
                const row = document.createElement('div');
                row.className = 'fbe-ftg-item';
                const name = document.createElement('span');
                name.className = 'fbe-ftg-item-name';
                name.textContent = item.name;
                const desc = document.createElement('span');
                desc.className = 'fbe-ftg-item-desc';
                desc.textContent = item.desc;
                const example = document.createElement('span');
                example.className = 'fbe-ftg-item-example';
                example.textContent = `例：${item.example}`;
                row.append(name, desc, example);
                sectionEl.append(row);
            }
            body.append(sectionEl);
        }

        const footer = document.createElement('div');
        footer.className = 'fbe-ftg-footer';
        const link = document.createElement('a');
        link.className = 'fbe-ftg-link';
        link.href = FIELD_TYPE_GUIDE_DOC_URL;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = '查看飞书官方《使用多维表格字段》说明 ↗';
        footer.append(link);

        overlay.addEventListener('click', (event) => {
            if (event.target === overlay) overlay.remove();
        });
        overlay.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                overlay.remove();
            }
        });

        card.append(header, body, footer);
        overlay.append(card);
        document.body.append(overlay);
        closeBtn.focus();
    }

    function mountFieldTypeHelper(creationPanel) {
        if (!creationPanel || creationPanel.querySelector('.fbe-field-type-helper')) return;
        const optPanel = creationPanel.querySelector('.field-option-panel');
        const searchWrap = optPanel?.querySelector('.ud__search');
        if (!optPanel || !searchWrap) return;

        const helper = document.createElement('div');
        helper.className = 'fbe-field-type-helper';
        helper.setAttribute('data-fbe-ui', '1');

        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'fbe-field-type-helper-toggle';

        const guideBtn = document.createElement('button');
        guideBtn.type = 'button';
        guideBtn.className = 'fbe-field-type-guide-btn';
        guideBtn.textContent = '📖 全部说明';
        guideBtn.title = '查看全部字段类型说明与飞书官方文档';
        guideBtn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            openFieldTypeGuideModal();
        });

        const headRow = document.createElement('div');
        headRow.className = 'fbe-field-type-helper-head';
        headRow.append(toggleBtn, guideBtn);

        const body = document.createElement('div');
        body.className = 'fbe-field-type-helper-body';

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'fbe-field-type-helper-input';
        input.placeholder = '输入你想记录的内容，例如：手机号、订单号、负责人…';
        input.setAttribute('aria-label', '描述字段用途以推荐类型');

        const chipsWrap = document.createElement('div');
        chipsWrap.className = 'fbe-field-type-chips';
        for (const rec of FIELD_TYPE_RECOMMENDATIONS.filter(r => ['phone', 'code-id', 'money', 'person', 'single-select', 'link'].includes(r.id))) {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'fbe-field-type-chip';
            chip.textContent = rec.chip;
            chip.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                input.value = rec.chip;
                renderRecs();
            });
            chipsWrap.append(chip);
        }

        const recsWrap = document.createElement('div');
        recsWrap.className = 'fbe-field-type-recs';

        function syncToggleUI() {
            body.hidden = !fieldHelperExpanded;
            toggleBtn.setAttribute('aria-expanded', String(fieldHelperExpanded));
            toggleBtn.textContent = fieldHelperExpanded
                ? '💡 不知道选什么字段类型？ ▾'
                : '💡 不知道选什么字段类型？ ▸';
        }

        function renderRecs() {
            recsWrap.innerHTML = '';
            const lang = detectFieldPanelLanguage(optPanel);
            const list = recommendFieldTypes(input.value || '', 4);
            if (list.length === 0) {
                const empty = document.createElement('div');
                empty.className = 'fbe-field-type-rec-reason';
                empty.textContent = '未命中特定规则，一般优先选「文本 (Text)」；数值计算选「数字 (Number)」。';
                recsWrap.append(empty);
                return;
            }
            for (const rec of list) {
                const card = document.createElement('div');
                card.className = 'fbe-field-type-rec';
                const main = document.createElement('div');
                main.className = 'fbe-field-type-rec-main';
                const nameEl = document.createElement('div');
                nameEl.className = 'fbe-field-type-rec-name';
                const primaryLabel = lang === 'cn' ? `${rec.cnType} (${rec.enType})` : `${rec.enType}（${rec.cnType}）`;
                const altLabel = rec.altCn ? ` / 备选：${lang === 'cn' ? rec.altCn : rec.altEn}` : '';
                nameEl.textContent = `${primaryLabel}${altLabel}`;
                const reasonEl = document.createElement('div');
                reasonEl.className = 'fbe-field-type-rec-reason';
                reasonEl.textContent = rec.reason;
                main.append(nameEl, reasonEl);

                const applyBtn = document.createElement('button');
                applyBtn.type = 'button';
                applyBtn.className = 'fbe-field-type-apply';
                applyBtn.textContent = '填入搜索';
                applyBtn.addEventListener('click', async (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    const curLang = detectFieldPanelLanguage(optPanel);
                    const targetKeyword = curLang === 'cn' ? rec.cnType : rec.enType;
                    const nativeInput = searchWrap.querySelector('input');
                    if (nativeInput) {
                        setNativeInputValue(nativeInput, targetKeyword, false);
                    }
                    await waitUntil(() => highlightMatchingFieldOption(optPanel, targetKeyword), 1500, 100);
                });

                card.append(main, applyBtn);
                recsWrap.append(card);
            }
        }

        toggleBtn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            fieldHelperExpanded = !fieldHelperExpanded;
            syncToggleUI();
        });
        input.addEventListener('input', renderRecs);
        helper.addEventListener('mousedown', (event) => event.stopPropagation());
        helper.addEventListener('click', (event) => event.stopPropagation());

        body.append(input, chipsWrap, recsWrap);
        helper.append(headRow, body);
        searchWrap.insertAdjacentElement('afterend', helper);
        syncToggleUI();
        renderRecs();
    }

    function scanAndInjectFieldTypeHelper() {
        if (!settings.fieldTypeAssistant || !document.body) return;
        const panels = document.querySelectorAll('.b-field-creation-panel--select-type, .b-field-creation-panel');
        for (const panel of panels) {
            if (isFbeUiElement(panel) || !isElementVisible(panel)) continue;
            if (!panel.querySelector('.field-option-panel .ud__search')) continue;
            mountFieldTypeHelper(panel);
        }
    }

    let fieldHelperScanScheduled = false;
    function scheduleFieldTypeHelperScan() {
        if (!settings.fieldTypeAssistant || fieldHelperScanScheduled) return;
        fieldHelperScanScheduled = true;
        requestAnimationFrame(() => {
            fieldHelperScanScheduled = false;
            scanAndInjectFieldTypeHelper();
        });
    }

    // Helper for Excel guide "定位入口" button
    function locateBitableEntry(locateKey) {
        const pulse = (el) => {
            if (!el) return false;
            el.classList.remove('fbe-locate-pulse');
            void el.offsetWidth;
            el.classList.add('fbe-locate-pulse');
            setTimeout(() => el.classList.remove('fbe-locate-pulse'), 2400);
            return true;
        };
        if (locateKey === 'field') {
            return pulse(document.querySelector('.toolbar-field-wrapper'));
        }
        if (locateKey === 'addField') {
            const existing = document.querySelector('.bitable-field-panel-add-field');
            if (existing && isElementVisible(existing)) return pulse(existing);
            return pulse(document.querySelector('.toolbar-field-wrapper'));
        }
        if (locateKey === 'viewSettings') {
            return pulse(document.querySelector('.toolbar-hierarchy-bar-settings-wrapper'));
        }
        if (locateKey === 'viewAdd') {
            const addView = document.querySelector('.bitable-view-tab-bar [class*="add"], .bitable-view-tab-bar button');
            return pulse(addView || document.querySelector('.bitable-view-tab-bar'));
        }
        if (locateKey === 'filter' || locateKey === 'group') {
            const re = locateKey === 'filter' ? /^(筛选|Filter)(\s*\d+)?$/i : /^(分组|Group\s*By)(\s*\d+)?$/i;
            const hit = Array.from(document.querySelectorAll('.toolbar-btn-container, [class*="toolbar-btn"]'))
                .find(el => isElementVisible(el) && re.test(cleanText(el.textContent || '')));
            return pulse(hit);
        }
        return false;
    }

    // =========================================================================
    // Feature: 记录详情增强 (#7)、记录个人标记 (#11)、两条记录对比 (#23)
    // =========================================================================

    let recordDrawerWidth = Number(readStorage(RECORD_DRAWER_WIDTH_KEY, 0)) || 0;
    let recordPinnedFieldsMap = (() => {
        const raw = readStorage(RECORD_PINNED_FIELDS_KEY, {});
        return raw && typeof raw === 'object' ? raw : {};
    })();
    let recordMarksMap = normalizeRecordMarks(readStorage(RECORD_MARKS_KEY, {}));
    let cellColorMarksMap = normalizeCellColorMarks(readStorage(CELL_COLOR_MARKS_KEY, {}));
    let cellColorUIHandles = null;
    let lastGridContextTarget = null;
    let lastGridColorScope = 'cell';
    let lastColorOverlaySig = '';
    let colorOverlayRaf = 0;
    let recordHideEmpty = false;
    let recordFieldQuery = '';
    let recordMarksUIHandles = null;
    let recordDrawerObserver = null;
    let activeDrawerWrapper = null;
    let lastRecordedDrawerWidth = 0;

    function getActiveRecordTableKey() {
        return deriveBitableContextKey(location.href);
    }

    function getActiveRecordIdFromDrawer() {
        const snap = getInternalBitableSnapshot();
        const tableId = snap?.ams?.activeTableId || snap?.activeTable?.id;
        try {
            const state = snap?.faster?.activeModuleStore?.renderer?.reduxStore?.getState?.();
            const rid = tableId ? state?.bitable?.Status?.[tableId]?.editingCardEditor?.recordId : '';
            if (rid) return String(rid);
        } catch { /* ignore */ }
        try {
            const urlRid = new URL(location.href).searchParams.get('record');
            if (urlRid) return urlRid;
        } catch { /* ignore */ }
        return '';
    }

    function getRecordObject(recordId) {
        if (!recordId) return null;
        const snap = getInternalBitableSnapshot();
        try {
            return snap?.activeTable?.getRecordById?.(recordId) || snap?.activeTable?.records?.[recordId] || null;
        } catch {
            return null;
        }
    }

    function getRecordDisplayTitle(recordId) {
        if (!recordId) return '';
        const snap = getInternalBitableSnapshot();
        const rec = getRecordObject(recordId);
        const fields = snap?.fields || {};
        const primaryFieldId = Object.keys(fields).find(id => fields[id]?.isPrimary)
            || snap?.ams?.activeViewAllFields?.[0]
            || Object.keys(fields)[0];
        if (rec && primaryFieldId) {
            const txt = formatRecordValueForDisplay(rec[primaryFieldId], fields[primaryFieldId]);
            if (txt) return txt.slice(0, 60);
        }
        const drawerTitle = document.querySelector('.bitable-drawer-card .bitable-card-modal-header-v2')?.textContent;
        const cleaned = cleanText(drawerTitle || '').slice(0, 60);
        return cleaned || recordId;
    }

    function openRecordCardById(recordId) {
        if (!recordId) return false;
        const snap = getInternalBitableSnapshot();
        const renderer = snap?.ams?.renderer;
        if (renderer && typeof renderer.showCardModal === 'function') {
            try {
                renderer.showCardModal({ record: recordId });
                setTimeout(scheduleRecordDrawerScan, 250);
                setTimeout(scheduleRecordDrawerScan, 700);
                return true;
            } catch { /* ignore */ }
        }
        showFbeToast('未能直接打开该记录，请确认当前处于对应数据表');
        return false;
    }

    function saveCellColorMarksMap(nextMap) {
        cellColorMarksMap = normalizeCellColorMarks(nextMap);
        const res = writeStorage(CELL_COLOR_MARKS_KEY, cellColorMarksMap);
        lastColorOverlaySig = '';
        renderGridColorOverlay(true);
        cellColorUIHandles?.render?.();
        return res;
    }

    // -------------------------------------------------------------------------
    // 分组视图下的行映射：渲染行里会插入「分组标题行」，行号不再等于 visibleRecords 下标
    // -------------------------------------------------------------------------

    function readGridRowRect(grid, row) {
        const rect = grid?.getCellRect?.({ row, col: 0 });
        if (!rect || !Number.isFinite(rect.y) || !Number.isFinite(rect.height) || rect.height <= 0) return null;
        return rect;
    }

    // 事件回调与几何计算里不允许抛错；渲染层需要保留「布局失效」信号时改用 readGridRowRect。
    function safeReadGridRowRect(grid, row) {
        try { return readGridRowRect(grid, row); } catch { return null; }
    }

    function isGroupedGridSource(src) {
        try { return Boolean(src?.isGrouped); } catch { return false; }
    }

    function resolveRenderedRowRecordId(src, visibleRecords, row, grouped) {
        const byIndex = typeof src?.getRecordIdByIndex === 'function' ? src.getRecordIdByIndex(row) : null;
        if (grouped) return byIndex || null;
        return visibleRecords?.[row] || byIndex || null;
    }

    function getRenderedRowUpperBound(visibleRecordCount) {
        return Math.max(64, (Number(visibleRecordCount) || 0) * 4 + 500);
    }

    function findFirstRowAtOrBelow(grid, y, upperBound, read = readGridRowRect) {
        let lo = 0;
        let hi = Math.max(0, upperBound - 1);
        let best = -1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const rect = read(grid, mid);
            if (!rect) { hi = mid - 1; continue; }
            if (rect.y + rect.height <= y) lo = mid + 1;
            else { best = mid; hi = mid - 1; }
        }
        return best;
    }

    // 命中测试：先用二分定位，若遇到没有单元格矩形的行（如分组标题行）则退化为线性扫描。
    function findRowAtY(grid, y, upperBound, read = safeReadGridRowRect) {
        const row = findFirstRowAtOrBelow(grid, y, upperBound, read);
        if (row >= 0) {
            const rect = read(grid, row);
            if (rect && y >= rect.y && y < rect.y + rect.height) return row;
        }
        for (let index = 0; index < upperBound; index += 1) {
            const rect = read(grid, index);
            if (!rect) continue;
            if (rect.y > y) break;
            if (y >= rect.y && y < rect.y + rect.height) return index;
        }
        return -1;
    }

    function collectVisibleRows(grid, top, bottom, upperBound, read = readGridRowRect) {
        const rows = [];
        let start = findFirstRowAtOrBelow(grid, top, upperBound, read);
        start = start >= 0 ? Math.max(0, start - 2) : 0;
        for (let row = start; row < upperBound; row += 1) {
            const rect = read(grid, row);
            if (!rect) continue;
            if (rect.y >= bottom) break;
            if (rect.y + rect.height <= top) continue;
            rows.push({ row, rect });
        }
        return rows;
    }

    function findFirstRecordRow(grid, src, visibleRecords, grouped, upperBound, read = safeReadGridRowRect) {
        const limit = Math.min(Math.max(0, upperBound), 60);
        for (let row = 0; row < limit; row += 1) {
            if (!read(grid, row)) continue;
            if (resolveRenderedRowRecordId(src, visibleRecords, row, grouped)) return row;
        }
        return -1;
    }

    function getActiveGridGeometry(canvas, snap) {
        if (!canvas || !snap?.grid) return null;
        const grid = snap.grid;
        const src = grid.source;
        if (!src) return null;
        const cr = canvas.getBoundingClientRect();
        if (cr.width < 100 || cr.height < 60) return null;
        const headerHeight = Number(grid.getColHeaderHeight?.() || 36);
        const rowHeaderWidth = Number(grid.rowHeaderWidth || grid.getRowHeaderWidth?.() || 0);
        const visibleRecords = snap.activeView.getVisibleRecords?.() || [];
        const visibleFields = snap.activeView.getVisibleFields?.() || [];
        const grouped = isGroupedGridSource(src);
        const rowUpperBound = getRenderedRowUpperBound(visibleRecords.length);
        const frozenCount = Math.max(0, Number(
            src.visibleFrozenCount
            ?? snap.activeView.getVisibleFrozenColumnCount?.()
            ?? 0
        ));
        let frozenWidth = 0;
        for (let i = 0; i < frozenCount && i < visibleFields.length; i += 1) {
            frozenWidth += Number(snap.activeView.getColumnWidth?.(visibleFields[i]) || 0);
        }
        const leftTable = grid._leftTable;
        const rightTable = grid._rightTable;
        const leftTableRect = leftTable && Number.isFinite(leftTable.width)
            ? { x: Number(leftTable.x || 0), y: Number(leftTable.y || headerHeight), w: Number(leftTable.width), h: Number(leftTable.height || 0) }
            : null;
        const rightTableRect = rightTable && Number.isFinite(rightTable.width)
            ? { x: Number(rightTable.x || 0), y: Number(rightTable.y || headerHeight), w: Number(rightTable.width), h: Number(rightTable.height || 0) }
            : null;
        let lastRowRect = null;
        let lastColRect = null;
        if (!grouped) {
            if (visibleRecords.length > 0) {
                try { lastRowRect = grid.getCellRect({ row: visibleRecords.length - 1, col: 0 }); } catch { lastRowRect = null; }
            }
            if (visibleFields.length > 0 && visibleRecords.length > 0) {
                try { lastColRect = grid.getCellRect({ row: 0, col: visibleFields.length - 1 }); } catch { lastColRect = null; }
            }
        } else {
            // 分组视图：末行边界不可靠（分组标题行会打断行号），数据区底边退化为可视区底边；
            // 整列色带改为按记录行分段，整行色带靠末列右边收紧，避免溢出到空白区。
            const colSampleRow = findFirstRecordRow(grid, src, visibleRecords, grouped, rowUpperBound);
            if (visibleFields.length > 0 && colSampleRow >= 0) {
                try { lastColRect = grid.getCellRect({ row: colSampleRow, col: visibleFields.length - 1 }); } catch { lastColRect = null; }
            }
        }
        const bounds = computeGridDataBounds({
            headerHeight,
            canvasWidth: cr.width,
            canvasHeight: cr.height,
            rowHeaderWidth,
            fallbackFrozenRight: rowHeaderWidth + frozenWidth,
            leftTableRect,
            rightTableRect,
            lastRowRect,
            lastColRect,
            hasRows: visibleRecords.length > 0,
            hasCols: visibleFields.length > 0,
        });
        const rowHeight = Number(src.getRealRowHeight?.(0) || 32);
        return {
            grid,
            src,
            cr,
            headerHeight: bounds.dataTop,
            dataBottom: bounds.dataBottom,
            dataRight: bounds.dataRight,
            rowHeaderWidth,
            visibleRecords,
            visibleFields,
            frozenCount,
            frozenRight: bounds.frozenRight,
            rowHeight,
            grouped,
            rowUpperBound,
        };
    }

    function resolveCanvasCellAtPoint(canvas, clientX, clientY) {
        if (!canvas || typeof canvas.getBoundingClientRect !== 'function') return null;
        const snap = getInternalBitableSnapshot();
        const geo = getActiveGridGeometry(canvas, snap);
        if (!geo) return null;
        const { grid, src, cr, headerHeight, dataBottom, dataRight, rowHeaderWidth, visibleRecords, visibleFields, frozenCount, frozenRight, grouped, rowUpperBound } = geo;
        const x = clientX - cr.left;
        const y = clientY - cr.top;
        if (x < 0 || y < 0 || x > dataRight || y > dataBottom) return null;

        let matchedRow = -1;
        let recordId = null;
        if (y >= headerHeight) {
            const row = findRowAtY(grid, y, rowUpperBound);
            if (row >= 0) {
                matchedRow = row;
                recordId = resolveRenderedRowRecordId(src, visibleRecords, row, grouped);
                // 分组标题行没有对应记录，不提供标记/填色入口。
                if (!recordId) return null;
            }
        }

        let matchedCol = -1;
        let fieldId = null;
        let fieldName = '';
        const colSampleRow = matchedRow >= 0 ? matchedRow : findFirstRecordRow(grid, src, visibleRecords, grouped, rowUpperBound);
        if (x >= rowHeaderWidth && visibleFields.length > 0 && colSampleRow >= 0) {
            for (let col = 0; col < visibleFields.length; col += 1) {
                let cellRect;
                try { cellRect = grid.getCellRect({ row: colSampleRow, col }); } catch { continue; }
                if (!cellRect) continue;
                const span = computeClippedHorizontalSpan(cellRect.x, cellRect.width, col, frozenCount, rowHeaderWidth, frozenRight, dataRight);
                if (!span) continue;
                if (x >= span.left && x < span.left + span.width) {
                    matchedCol = col;
                    fieldId = visibleFields[col];
                    fieldName = cleanText(snap.fields?.[fieldId]?.name || fieldId);
                    break;
                }
            }
        }

        if (!recordId && !fieldId) return null;
        const area = y < headerHeight ? 'col' : x < rowHeaderWidth ? 'row' : (recordId && fieldId ? 'cell' : recordId ? 'row' : 'col');
        return {
            area,
            row: matchedRow,
            col: matchedCol,
            recordId,
            rowTitle: recordId ? getRecordDisplayTitle(recordId) : '',
            fieldId,
            fieldName,
        };
    }

    const GRID_COLOR_OVERLAY_ID = 'fbe-grid-color-overlay';

    function renderGridColorOverlay(force = false) {
        const existing = document.getElementById(GRID_COLOR_OVERLAY_ID);
        if (!settings.cellColorMarks) {
            existing?.remove();
            lastColorOverlaySig = '';
            return;
        }
        const tk = getActiveRecordTableKey();
        const bucket = tk ? cellColorMarksMap[tk] : null;
        const counts = countTableColorMarks(cellColorMarksMap, tk);
        if (!bucket || counts.total === 0) {
            existing?.remove();
            lastColorOverlaySig = '';
            return;
        }
        const canvas = document.querySelector('.faster-view canvas, #bitable-container canvas');
        const snap = getInternalBitableSnapshot();
        const geo = getActiveGridGeometry(canvas, snap);
        if (!geo) {
            existing?.remove();
            lastColorOverlaySig = '';
            return;
        }
        const { grid, src, cr, headerHeight, dataBottom, dataRight, rowHeaderWidth, visibleRecords, visibleFields, frozenCount, frozenRight, grouped, rowUpperBound } = geo;
        // Fingerprint just the rows in the viewport and fields carrying marks. The
        // visible ID arrays can reorder in place without a resize or count change.
        const rowRectById = new Map();
        const colSpanById = new Map();
        const layout = [tk, cr.left, cr.top, cr.width, cr.height, headerHeight, dataBottom, dataRight, rowHeaderWidth, grouped];
        const rowRead = grouped ? safeReadGridRowRect : readGridRowRect;
        const readCellRect = (row, col) => {
            if (!grouped) return grid.getCellRect({ row, col });
            try { return grid.getCellRect({ row, col }); } catch { return null; }
        };
        try {
            let colSampleRow = -1;
            if (counts.rows || counts.cells || (grouped && counts.cols)) {
                // 分组视图下渲染行含分组标题行，按渲染行逐行解析记录 ID。
                for (const { row, rect } of collectVisibleRows(grid, headerHeight, dataBottom, rowUpperBound, rowRead)) {
                    const id = resolveRenderedRowRecordId(src, visibleRecords, row, grouped);
                    if (!id) continue;
                    if (colSampleRow < 0) colSampleRow = row;
                    rowRectById.set(id, rect);
                    layout.push([id, rect.y, rect.height]);
                }
            }
            if ((counts.cols || counts.cells) && colSampleRow < 0) {
                colSampleRow = findFirstRecordRow(grid, src, visibleRecords, grouped, rowUpperBound, rowRead);
            }
            if ((counts.cols || counts.cells) && colSampleRow >= 0) {
                const marked = new Set(Object.keys(bucket.cols || {}));
                for (const key of Object.keys(bucket.cells || {})) marked.add(key.slice(key.indexOf('|') + 1));
                for (let col = 0; col < visibleFields.length; col++) {
                    const id = visibleFields[col];
                    if (!marked.has(id)) continue;
                    const rect = readCellRect(colSampleRow, col);
                    const span = computeClippedHorizontalSpan(rect?.x, rect?.width, col, frozenCount, rowHeaderWidth, frozenRight, dataRight);
                    if (!span) continue;
                    colSpanById.set(id, span);
                    layout.push([id, span.left, span.width]);
                }
            }
        } catch {
            existing?.remove();
            lastColorOverlaySig = '';
            return;
        }
        const sig = JSON.stringify(layout);
        if (!force && existing && sig === lastColorOverlaySig) return;
        lastColorOverlaySig = sig;

        let overlay = existing;
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = GRID_COLOR_OVERLAY_ID;
            overlay.dataset.fbeUi = '1';
            // Keep the fill layer above the grid canvas but below Feishu popovers/menus (z-index >= 10).
            // Appended last to <body>, z-index 0 still paints above the positioned grid canvas.
            overlay.style.cssText = 'position:fixed;z-index:0;pointer-events:none;overflow:hidden;';
            document.body.append(overlay);
        }
        overlay.style.left = `${Math.round(cr.left)}px`;
        overlay.style.top = `${Math.round(cr.top)}px`;
        overlay.style.width = `${Math.round(cr.width)}px`;
        overlay.style.height = `${Math.round(cr.height)}px`;

        if (dataBottom <= headerHeight || dataRight <= rowHeaderWidth) {
            overlay.innerHTML = '';
            return;
        }

        const frag = document.createDocumentFragment();
        const dataHeight = Math.max(0, dataBottom - headerHeight);
        const getRowRect = rid => rowRectById.get(rid);
        const getColSpan = fid => colSpanById.get(fid);

        // Layer 1: Columns (clipped strictly to dataTop..dataBottom and rowHeaderWidth..dataRight)
        for (const [fid, colorKey] of Object.entries(bucket.cols || {})) {
            const cMeta = EXCEL_COLOR_MAP.get(colorKey);
            if (!cMeta) continue;
            const span = getColSpan(fid);
            if (!span) continue;
            const bar = document.createElement('div');
            bar.style.cssText = `position:absolute;left:${Math.round(span.left)}px;top:${Math.max(0, Math.round(headerHeight - 3))}px;width:${Math.round(span.width)}px;height:3px;background:${cMeta.border};opacity:0.85;`;
            if (grouped) {
                // 分组视图：整列色带只覆盖真实记录行，不压分组标题行与空白区。
                frag.append(bar);
                for (const rect of rowRectById.values()) {
                    const top = Math.max(headerHeight, rect.y);
                    const bottom = Math.min(dataBottom, rect.y + rect.height);
                    if (bottom <= top) continue;
                    const seg = document.createElement('div');
                    seg.style.cssText = `position:absolute;left:${Math.round(span.left)}px;top:${Math.round(top)}px;width:${Math.round(span.width)}px;height:${Math.round(bottom - top)}px;background:${cMeta.fillCol};`;
                    frag.append(seg);
                }
                continue;
            }
            const band = document.createElement('div');
            band.style.cssText = `position:absolute;left:${Math.round(span.left)}px;top:${Math.round(headerHeight)}px;width:${Math.round(span.width)}px;height:${Math.round(dataHeight)}px;background:${cMeta.fillCol};`;
            frag.append(band, bar);
        }

        // Layer 2: Rows (clipped strictly to rowHeaderWidth..dataRight and dataTop..dataBottom)
        const dataWidth = Math.max(0, dataRight - rowHeaderWidth);
        for (const [rid, colorKey] of Object.entries(bucket.rows || {})) {
            const cMeta = EXCEL_COLOR_MAP.get(colorKey);
            if (!cMeta) continue;
            const rect = getRowRect(rid);
            if (!rect || !Number.isFinite(rect.y)) continue;
            const top = Math.max(headerHeight, rect.y);
            const bottom = Math.min(dataBottom, rect.y + rect.height);
            if (bottom <= top) continue;
            const rowBand = document.createElement('div');
            rowBand.style.cssText = `position:absolute;left:${Math.round(rowHeaderWidth)}px;top:${Math.round(top)}px;width:${Math.round(dataWidth)}px;height:${Math.round(bottom - top)}px;background:${cMeta.fillRow};`;
            frag.append(rowBand);
        }

        // Layer 3: Individual cells (crispest tint + subtle border, strictly inside cell bounds)
        for (const [cellKey, colorKey] of Object.entries(bucket.cells || {})) {
            const cMeta = EXCEL_COLOR_MAP.get(colorKey);
            if (!cMeta) continue;
            const sep = cellKey.indexOf('|');
            if (sep <= 0) continue;
            const rid = cellKey.slice(0, sep);
            const fid = cellKey.slice(sep + 1);
            const rect = getRowRect(rid);
            if (!rect || !Number.isFinite(rect.y)) continue;
            const top = Math.max(headerHeight, rect.y);
            const bottom = Math.min(dataBottom, rect.y + rect.height);
            if (bottom <= top) continue;
            const span = getColSpan(fid);
            if (!span) continue;
            const cellBox = document.createElement('div');
            cellBox.style.cssText = `position:absolute;left:${Math.round(span.left)}px;top:${Math.round(top)}px;width:${Math.round(span.width)}px;height:${Math.round(bottom - top)}px;background:${cMeta.fillCell};box-shadow:inset 0 0 0 1px ${cMeta.border};`;
            frag.append(cellBox);
        }

        overlay.innerHTML = '';
        overlay.append(frag);
    }

    function scheduleGridColorOverlaySync() {
        if (!settings.cellColorMarks || colorOverlayRaf) return;
        colorOverlayRaf = requestAnimationFrame(() => {
            colorOverlayRaf = 0;
            renderGridColorOverlay(false);
        });
    }

    function injectGridColorMenuRow() {
        if (!settings.cellColorMarks || !lastGridContextTarget) return;
        const target = lastGridContextTarget;
        const menus = Array.from(document.querySelectorAll('.ud__menu[role="menu"], [role="menu"], .ud__dropdown-menu'))
            .filter(m => !isFbeUiElement(m) && isElementVisible(m));
        if (menus.length === 0) return;
        const menu = menus[menus.length - 1];
        if (menu.querySelector(':scope > .fbe-grid-color-menu')) return;

        const tk = getActiveRecordTableKey();
        if (!tk) return;
        const availScopes = [];
        if (target.recordId && target.fieldId) availScopes.push({ key: 'cell', label: '单元格' });
        if (target.recordId) availScopes.push({ key: 'row', label: '整行' });
        if (target.fieldId) availScopes.push({ key: 'col', label: '整列' });
        if (availScopes.length === 0) return;

        let activeScope = target.area === 'col' && target.fieldId
            ? 'col'
            : target.area === 'row' && target.recordId
                ? 'row'
                : (availScopes.some(s => s.key === lastGridColorScope) ? lastGridColorScope : availScopes[0].key);

        const getScopeTargetKey = (scope) => {
            if (scope === 'row') return target.recordId;
            if (scope === 'col') return target.fieldId;
            return `${target.recordId}|${target.fieldId}`;
        };
        const getCurrentColor = (scope) => {
            const b = cellColorMarksMap[tk];
            if (!b) return '';
            const field = scope === 'row' ? 'rows' : scope === 'col' ? 'cols' : 'cells';
            return b[field]?.[getScopeTargetKey(scope)] || '';
        };
        const closeMenu = () => {
            const host = menu.parentElement || document.body;
            host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        };

        const wrap = document.createElement('div');
        wrap.className = 'fbe-grid-color-menu';
        wrap.dataset.fbeUi = '1';
        wrap.style.cssText = 'display:grid;gap:5px;padding:6px 10px;border-bottom:1px solid #eff0f1;background:#fafbfc;font-size:12px;';

        const topRow = document.createElement('div');
        topRow.style.cssText = 'display:flex;align-items:center;gap:4px;flex-wrap:nowrap;';
        const lbl = document.createElement('span');
        lbl.textContent = '🎨 填色：';
        lbl.style.cssText = 'color:#646a73;font-size:11px;white-space:nowrap;flex-shrink:0;';
        topRow.append(lbl);

        const scopeBtns = new Map();
        const swatchRow = document.createElement('div');
        swatchRow.style.cssText = 'display:flex;align-items:center;gap:5px;flex-wrap:nowrap;';

        const renderSwatches = () => {
            for (const [sk, sb] of scopeBtns) {
                const active = sk === activeScope;
                sb.style.background = active ? '#eef3ff' : '#fff';
                sb.style.borderColor = active ? '#3370ff' : '#d0d3d6';
                sb.style.color = active ? '#3370ff' : '#4e5969';
                sb.style.fontWeight = active ? '600' : '400';
            }
            const curColor = getCurrentColor(activeScope);
            swatchRow.innerHTML = '';
            for (const c of EXCEL_COLOR_PALETTE) {
                const btn = document.createElement('button');
                btn.type = 'button';
                const isCur = curColor === c.key;
                btn.title = `${c.label}${isCur ? '（再点取消）' : ''}`;
                btn.style.cssText = `width:18px;height:18px;padding:0;border-radius:50%;background:${c.swatch};border:2px solid ${isCur ? '#1f2329' : 'rgba(0,0,0,0.12)'};cursor:pointer;flex-shrink:0;box-sizing:border-box;`;
                btn.addEventListener('click', (ev) => {
                    ev.preventDefault();
                    ev.stopPropagation();
                    const tKey = getScopeTargetKey(activeScope);
                    const nextColor = isCur ? '' : c.key;
                    saveCellColorMarksMap(setCellColorMark(cellColorMarksMap, tk, activeScope, tKey, nextColor));
                    const scopeName = activeScope === 'row' ? '整行' : activeScope === 'col' ? `整列「${target.fieldName}」` : '单元格';
                    showFbeToast(nextColor ? `已将${scopeName}标为${c.label}（本地视图）` : `已清除${scopeName}颜色`);
                    closeMenu();
                });
                swatchRow.append(btn);
            }
            if (curColor) {
                const clr = document.createElement('button');
                clr.type = 'button';
                clr.textContent = '清';
                clr.title = '清除当前范围颜色';
                clr.style.cssText = 'padding:1px 6px;border-radius:5px;border:1px solid #f5c2c0;background:#fff;color:#d83931;cursor:pointer;font-size:11px;margin-left:auto;white-space:nowrap;';
                clr.addEventListener('click', (ev) => {
                    ev.preventDefault();
                    ev.stopPropagation();
                    saveCellColorMarksMap(setCellColorMark(cellColorMarksMap, tk, activeScope, getScopeTargetKey(activeScope), ''));
                    showFbeToast('已清除颜色标记');
                    closeMenu();
                });
                swatchRow.append(clr);
            }
        };

        for (const sc of availScopes) {
            const sb = document.createElement('button');
            sb.type = 'button';
            sb.textContent = sc.label;
            sb.style.cssText = 'padding:1px 6px;border-radius:5px;border:1px solid #d0d3d6;background:#fff;font-size:11px;line-height:1.4;cursor:pointer;white-space:nowrap;flex-shrink:0;';
            sb.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                activeScope = sc.key;
                if (availScopes.length === 3) lastGridColorScope = sc.key;
                renderSwatches();
            });
            scopeBtns.set(sc.key, sb);
            topRow.append(sb);
        }

        renderSwatches();
        wrap.append(topRow, swatchRow);

        const markBar = menu.querySelector(':scope > .fbe-grid-mark-menu');
        if (markBar) markBar.insertAdjacentElement('afterend', wrap);
        else menu.prepend(wrap);
    }

    function saveRecordMarksMap(nextMap) {
        recordMarksMap = normalizeRecordMarks(nextMap);
        const res = writeStorage(RECORD_MARKS_KEY, recordMarksMap);
        recordMarksUIHandles?.render?.();
        updateRecordToolbarMarkState();
        renderGridMarkRail();
        return res;
    }

    function saveRecordPinnedFields(tableKey, list) {
        recordPinnedFieldsMap = { ...recordPinnedFieldsMap, [tableKey]: list };
        writeStorage(RECORD_PINNED_FIELDS_KEY, recordPinnedFieldsMap);
    }

    function applyRecordDrawerFiltersAndPins(drawerCard) {
        if (!drawerCard || !drawerCard.isConnected) return;
        const firstWrapper = drawerCard.querySelector('.base_record_card_field_editor_wrapper');
        const listContainer = firstWrapper?.parentElement;
        if (!listContainer) return;

        const wrappers = Array.from(listContainer.querySelectorAll(':scope > .base_record_card_field_editor_wrapper'));
        if (wrappers.length === 0) return;

        const tableKey = getActiveRecordTableKey();
        const pinnedIds = settings.recordDetailEnhance
            ? (Array.isArray(recordPinnedFieldsMap[tableKey]) ? recordPinnedFieldsMap[tableKey] : [])
            : [];
        const pinnedSet = new Set(pinnedIds);

        if (pinnedSet.size > 0) listContainer.classList.add('fbe-record-fields-flex');
        else listContainer.classList.remove('fbe-record-fields-flex');

        const recordId = getActiveRecordIdFromDrawer();
        const rec = getRecordObject(recordId);
        const snap = getInternalBitableSnapshot();
        const fields = snap?.fields || {};
        const q = settings.recordDetailEnhance ? cleanText(recordFieldQuery).toLowerCase() : '';
        let hiddenEmptyCount = 0;

        for (const wrapper of wrappers) {
            const editor = wrapper.querySelector('.card-field-editor[data-field-id]');
            const fieldId = editor?.getAttribute('data-field-id') || '';
            const labelEl = editor?.querySelector('.bitable-card-field-name');
            const fieldName = cleanText(fields[fieldId]?.name || labelEl?.textContent || '').replace(/📌/g, '').trim();

            // Per-field pin button (only when recordDetailEnhance is ON)
            if (settings.recordDetailEnhance && labelEl && fieldId) {
                let pinBtn = labelEl.querySelector(':scope > .fbe-record-pin-btn');
                if (!pinBtn) {
                    pinBtn = document.createElement('button');
                    pinBtn.type = 'button';
                    pinBtn.className = 'fbe-record-pin-btn';
                    pinBtn.setAttribute('data-fbe-ui', '1');
                    pinBtn.textContent = '📌';
                    pinBtn.addEventListener('click', (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const tk = getActiveRecordTableKey();
                        const cur = Array.isArray(recordPinnedFieldsMap[tk]) ? recordPinnedFieldsMap[tk] : [];
                        const res = togglePinnedRecordField(cur, fieldId);
                        saveRecordPinnedFields(tk, res.list);
                        applyRecordDrawerFiltersAndPins(drawerCard);
                        showFbeToast(res.pinned ? `已置顶字段「${fieldName}」` : `已取消置顶「${fieldName}」`);
                    });
                    labelEl.append(pinBtn);
                }
                const isPinned = pinnedSet.has(fieldId);
                pinBtn.classList.toggle('is-pinned', isPinned);
                pinBtn.title = isPinned ? '取消置顶此字段' : '置顶此常用字段（仅本地）';
                wrapper.classList.toggle('fbe-record-field-pinned', isPinned);
            } else {
                wrapper.querySelector('.fbe-record-pin-btn')?.remove();
                wrapper.classList.remove('fbe-record-field-pinned');
            }

            // Empty field check (strictly keeps number 0 & unchecked checkbox false!)
            let isEmpty = false;
            if (fieldId && rec && Object.prototype.hasOwnProperty.call(rec, fieldId)) {
                isEmpty = isRecordFieldValueEmpty(rec[fieldId], fields[fieldId]?.type);
            } else if (fieldId && rec) {
                isEmpty = true;
            }
            if (isEmpty) hiddenEmptyCount += 1;

            const hideByEmpty = settings.recordDetailEnhance && recordHideEmpty && isEmpty && !pinnedSet.has(fieldId);
            const hideByQuery = Boolean(q) && !fieldName.toLowerCase().includes(q);
            wrapper.classList.toggle('fbe-record-field-hidden', hideByEmpty || hideByQuery);
        }

        const hideBtn = drawerCard.querySelector('.fbe-record-hide-empty-btn');
        if (hideBtn) {
            hideBtn.classList.toggle('is-active', recordHideEmpty);
            hideBtn.setAttribute('aria-pressed', String(recordHideEmpty));
            hideBtn.textContent = recordHideEmpty
                ? `✓ 已隐藏空 (${hiddenEmptyCount})`
                : `隐藏空字段 (${hiddenEmptyCount})`;
        }
    }

    function applySavedDrawerWidth(drawerCard) {
        if (!settings.recordDetailEnhance || !drawerCard) return;
        const wrapper = drawerCard.querySelector('.ud__drawer__content__wrapper');
        if (!wrapper) return;
        if (recordDrawerWidth >= 480 && recordDrawerWidth <= 1120) {
            const clamped = Math.min(recordDrawerWidth, Math.max(480, (window.innerWidth || 1280) - 32));
            wrapper.style.width = `${Math.round(clamped)}px`;
        }
        if (activeDrawerWrapper !== wrapper) {
            recordDrawerObserver?.disconnect?.();
            activeDrawerWrapper = wrapper;
            lastRecordedDrawerWidth = Math.round(wrapper.getBoundingClientRect().width);
            if (typeof ResizeObserver === 'function') {
                recordDrawerObserver = new ResizeObserver(() => {
                    if (!settings.recordDetailEnhance || !wrapper.isConnected) return;
                    const w = Math.round(wrapper.getBoundingClientRect().width);
                    if (w >= 480 && w <= 1120 && Math.abs(w - lastRecordedDrawerWidth) >= 8) {
                        lastRecordedDrawerWidth = w;
                        recordDrawerWidth = w;
                        writeStorage(RECORD_DRAWER_WIDTH_KEY, w);
                    }
                });
                recordDrawerObserver.observe(wrapper);
            }
        }
    }

    function updateRecordToolbarMarkState() {
        const toolbar = document.querySelector('.bitable-drawer-card .fbe-record-toolbar');
        if (!toolbar || !settings.recordMarks) return;
        const recordId = getActiveRecordIdFromDrawer();
        const tableKey = getActiveRecordTableKey();
        const existing = (recordMarksMap[tableKey] || []).find(item => item.recordId === recordId) || null;
        for (const btn of toolbar.querySelectorAll('.fbe-record-mark-btn')) {
            const active = Boolean(existing) && existing.tag === btn.dataset.tagKey;
            btn.classList.toggle('is-mark-active', active);
            btn.setAttribute('aria-pressed', String(active));
        }
        const noteInput = toolbar.querySelector('.fbe-record-mark-note');
        if (noteInput && document.activeElement !== noteInput) {
            noteInput.value = existing?.note || '';
        }
        const clearBtn = toolbar.querySelector('.fbe-record-mark-clear');
        if (clearBtn) clearBtn.hidden = !existing;
    }

    function teardownRecordDrawerUI() {
        document.querySelectorAll('.fbe-record-toolbar').forEach(el => el.remove());
        document.querySelectorAll('.fbe-record-pin-btn').forEach(el => el.remove());
        document.querySelectorAll('.fbe-record-field-hidden').forEach(el => el.classList.remove('fbe-record-field-hidden'));
        document.querySelectorAll('.fbe-record-field-pinned').forEach(el => el.classList.remove('fbe-record-field-pinned'));
        document.querySelectorAll('.fbe-record-fields-flex').forEach(el => el.classList.remove('fbe-record-fields-flex'));
        recordDrawerObserver?.disconnect?.();
        activeDrawerWrapper = null;
    }

    function mountRecordDrawerToolbar(drawerCard) {
        if (!drawerCard || !drawerCard.isConnected) return;
        if (!settings.recordDetailEnhance && !settings.recordMarks) {
            teardownRecordDrawerUI();
            return;
        }
        const header = drawerCard.querySelector('.bitable-card-modal-header-v2');
        if (!header) return;

        let toolbar = drawerCard.querySelector('.fbe-record-toolbar');
        const sig = `${Number(settings.recordDetailEnhance)}${Number(settings.recordMarks)}`;
        if (toolbar && toolbar.dataset.sig !== sig) {
            toolbar.remove();
            toolbar = null;
        }

        if (!toolbar) {
            toolbar = document.createElement('div');
            toolbar.className = 'fbe-record-toolbar';
            toolbar.setAttribute('data-fbe-ui', '1');
            toolbar.dataset.sig = sig;

            if (settings.recordDetailEnhance) {
                const row1 = document.createElement('div');
                row1.className = 'fbe-record-toolbar-row';

                if (settings.recordDetailEnhance) {
                    const hideBtn = document.createElement('button');
                    hideBtn.type = 'button';
                    hideBtn.className = 'fbe-record-tool-btn fbe-record-hide-empty-btn';
                    hideBtn.textContent = '隐藏空字段';
                    hideBtn.addEventListener('click', (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        recordHideEmpty = !recordHideEmpty;
                        applyRecordDrawerFiltersAndPins(drawerCard);
                    });

                    const searchInput = document.createElement('input');
                    searchInput.type = 'search';
                    searchInput.className = 'fbe-record-search-input';
                    searchInput.placeholder = '搜索字段…';
                    searchInput.value = recordFieldQuery;
                    searchInput.setAttribute('aria-label', '搜索记录详情字段');
                    searchInput.addEventListener('input', () => {
                        recordFieldQuery = searchInput.value || '';
                        applyRecordDrawerFiltersAndPins(drawerCard);
                    });

                    const prevBtn = document.createElement('button');
                    prevBtn.type = 'button';
                    prevBtn.className = 'fbe-record-tool-btn';
                    prevBtn.textContent = '↑ 上一条';
                    prevBtn.addEventListener('click', (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const upSvg = drawerCard.querySelector('.bitable-card-modal-header-v2 svg[data-icon="UpOutlined"]');
                        upSvg?.closest('button, [role="button"]')?.click();
                        setTimeout(() => scheduleRecordDrawerScan(), 260);
                    });

                    const nextBtn = document.createElement('button');
                    nextBtn.type = 'button';
                    nextBtn.className = 'fbe-record-tool-btn';
                    nextBtn.textContent = '↓ 下一条';
                    nextBtn.addEventListener('click', (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const downSvg = drawerCard.querySelector('.bitable-card-modal-header-v2 svg[data-icon="DownOutlined"]');
                        downSvg?.closest('button, [role="button"]')?.click();
                        setTimeout(() => scheduleRecordDrawerScan(), 260);
                    });

                    const widthBtn = document.createElement('button');
                    widthBtn.type = 'button';
                    widthBtn.className = 'fbe-record-tool-btn';
                    const syncWidthBtn = () => {
                        const isWide = recordDrawerWidth >= 820;
                        widthBtn.textContent = isWide ? '默认宽度' : '宽屏';
                    };
                    syncWidthBtn();
                    widthBtn.addEventListener('click', (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const targetW = recordDrawerWidth >= 820 ? 640 : Math.min(960, Math.max(760, (window.innerWidth || 1280) - 60));
                        recordDrawerWidth = targetW;
                        writeStorage(RECORD_DRAWER_WIDTH_KEY, targetW);
                        lastRecordedDrawerWidth = targetW;
                        applySavedDrawerWidth(drawerCard);
                        syncWidthBtn();
                    });

                    row1.append(hideBtn, searchInput, prevBtn, nextBtn, widthBtn);
                }

                toolbar.append(row1);
            }

            if (settings.recordMarks) {
                const row2 = document.createElement('div');
                row2.className = 'fbe-record-toolbar-row';
                for (const tag of RECORD_MARK_TAGS) {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'fbe-record-tool-btn fbe-record-mark-btn';
                    btn.dataset.tagKey = tag.key;
                    btn.textContent = tag.label;
                    btn.addEventListener('click', (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const rid = getActiveRecordIdFromDrawer();
                        if (!rid) return;
                        const tk = getActiveRecordTableKey();
                        const noteVal = toolbar.querySelector('.fbe-record-mark-note')?.value || '';
                        const existing = (recordMarksMap[tk] || []).find(i => i.recordId === rid);
                        if (existing && existing.tag === tag.key) {
                            saveRecordMarksMap(removeRecordMark(recordMarksMap, tk, rid));
                            showFbeToast('已取消记录标记');
                        } else {
                            saveRecordMarksMap(upsertRecordMark(recordMarksMap, tk, {
                                recordId: rid,
                                tag: tag.key,
                                title: getRecordDisplayTitle(rid),
                                note: noteVal,
                            }));
                            showFbeToast(`已标记为「${tag.label}」（已在「个人 → 我的标记」生效）`);
                        }
                    });
                    row2.append(btn);
                }

                const noteInput = document.createElement('input');
                noteInput.type = 'text';
                noteInput.className = 'fbe-record-mark-note';
                noteInput.placeholder = '个人备注（回车保存）…';
                noteInput.setAttribute('aria-label', '记录个人备注');
                const saveNote = () => {
                    const rid = getActiveRecordIdFromDrawer();
                    if (!rid) return;
                    const tk = getActiveRecordTableKey();
                    const noteVal = cleanText(noteInput.value || '');
                    const existing = (recordMarksMap[tk] || []).find(i => i.recordId === rid);
                    if (!existing && !noteVal) return;
                    saveRecordMarksMap(upsertRecordMark(recordMarksMap, tk, {
                        recordId: rid,
                        tag: existing?.tag || 'note',
                        title: getRecordDisplayTitle(rid),
                        note: noteVal,
                    }));
                };
                noteInput.addEventListener('keydown', (event) => {
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        saveNote();
                        showFbeToast('已保存个人备注');
                    }
                });
                noteInput.addEventListener('blur', saveNote);

                const clearMarkBtn = document.createElement('button');
                clearMarkBtn.type = 'button';
                clearMarkBtn.className = 'fbe-record-tool-btn fbe-record-mark-clear';
                clearMarkBtn.textContent = '清除';
                clearMarkBtn.hidden = true;
                clearMarkBtn.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    const rid = getActiveRecordIdFromDrawer();
                    if (!rid) return;
                    saveRecordMarksMap(removeRecordMark(recordMarksMap, getActiveRecordTableKey(), rid));
                    showFbeToast('已清除记录标记');
                });

                row2.append(noteInput, clearMarkBtn);
                toolbar.append(row2);
            }

            toolbar.addEventListener('mousedown', (event) => event.stopPropagation());
            toolbar.addEventListener('click', (event) => event.stopPropagation());
            header.insertAdjacentElement('afterend', toolbar);
        }

        applySavedDrawerWidth(drawerCard);
        applyRecordDrawerFiltersAndPins(drawerCard);
        updateRecordToolbarMarkState();
    }

    function scanRecordDetailDrawer() {
        const drawerCard = document.querySelector('.bitable-drawer-card');
        if (!drawerCard || !isElementVisible(drawerCard)) {
            if (activeDrawerWrapper) {
                recordDrawerObserver?.disconnect?.();
                activeDrawerWrapper = null;
            }
            return;
        }
        mountRecordDrawerToolbar(drawerCard);
    }

    let recordDrawerScanScheduled = false;
    function scheduleRecordDrawerScan() {
        if (!settings.recordDetailEnhance && !settings.recordMarks) return;
        if (recordDrawerScanScheduled) return;
        recordDrawerScanScheduled = true;
        requestAnimationFrame(() => {
            recordDrawerScanScheduled = false;
            scanRecordDetailDrawer();
        });
    }

    // =========================================================================
    // Feature: 导航跳转辅助（供全局命令搜索使用）& 个人工作状态快照 (#6)
    // =========================================================================

    let workStateSnapshotsMap = normalizeWorkStateSnapshots(readStorage(WORK_STATE_SNAPSHOTS_KEY, {}));
    let wsIncludeLayout = false;
    let workStateUIHandles = null;

    function getCurrentNavMeta() {
        const snap = getInternalBitableSnapshot();
        const baseKey = deriveBitableBaseKey(location.href);
        const tableId = snap?.ams?.activeTableId || snap?.activeTable?.id || '';
        const viewId = snap?.ams?.activeViewId || snap?.activeView?.id || '';
        const tableName = cleanText(snap?.activeTable?.name || snap?.activeTable?._name || tableId);
        const viewName = cleanText(snap?.activeView?.name || snap?.activeView?._name || viewId);
        return { baseKey, tableId, tableName, viewId, viewName };
    }

    const lastWorkStateApplyReports = new Map();

    function saveWorkStateSnapshotsMap(nextMap) {
        workStateSnapshotsMap = normalizeWorkStateSnapshots(nextMap);
        const res = writeStorage(WORK_STATE_SNAPSHOTS_KEY, workStateSnapshotsMap);
        workStateUIHandles?.render?.();
        return res;
    }

    function getCurrentViewSettingsKey(snap = null) {
        return getFilterCacheViewKey(snap);
    }

    function getCurrentViewSettingsList() {
        const key = getCurrentViewSettingsKey();
        return key ? (workStateSnapshotsMap[key] || []) : [];
    }

    function setCurrentViewSettingsList(list) {
        const key = getCurrentViewSettingsKey();
        if (!key) return { ok: false, backend: 'memory', error: '未识别当前视图' };
        const next = { ...workStateSnapshotsMap };
        if (Array.isArray(list) && list.length > 0) next[key] = list;
        else delete next[key];
        return saveWorkStateSnapshotsMap(next);
    }

    let undoViewSnapshot = null;
    let currentViewGlobalSaved = true;
    let currentViewHasUnsavedOverride = false;
    let globalSaveSuppressUntil = 0;

    function syncCurrentViewGlobalState() {
        if (Date.now() < globalSaveSuppressUntil) return currentViewGlobalSaved;
        const hasLocalBar = Boolean(findViewSaveBarInfo()?.saveBtn);
        if (hasLocalBar) {
            currentViewGlobalSaved = false;
            currentViewHasUnsavedOverride = false;
        } else if (currentViewHasUnsavedOverride) {
            currentViewGlobalSaved = false;
        } else {
            currentViewGlobalSaved = true;
        }
        return currentViewGlobalSaved;
    }

    function captureUndoViewSnapshot() {
        const snap = getInternalBitableSnapshot();
        if (!snap) return false;
        const prop = snap.activeView.property || {};
        const allFields = Array.isArray(snap.ams?.activeViewAllFields) ? snap.ams.activeViewAllFields : Object.keys(snap.fields || {});
        const visibleSet = new Set(Array.isArray(snap.ams?.activeViewVisibleFields) ? snap.ams.activeViewVisibleFields : allFields);
        const hiddenFieldIds = allFields.filter(id => !visibleSet.has(id));
        undoViewSnapshot = {
            state: sanitizeWorkStateSnapshot({
                filterInfo: prop.filterInfo,
                sortInfo: prop.sortInfo,
                autoSort: prop.autoSort,
                group: prop.group,
                hiddenFieldIds,
                rowHeightLevel: prop.rowHeightLevel,
                frozenColCount: prop.frozenColCount,
            }),
            fieldNames: getFieldNameMap(snap.fields),
            capturedAt: Date.now(),
        };
        return true;
    }

    function applyUndoViewSnapshot() {
        if (currentViewGlobalSaved) {
            showFbeToast('当前视图已保存到全局，不支持撤销');
            return false;
        }
        if (!undoViewSnapshot) {
            showFbeToast('没有可撤销的上一版视图');
            return false;
        }
        const entry = { id: '__undo__', name: '撤销上一版', state: undoViewSnapshot.state, fieldNames: undoViewSnapshot.fieldNames };
        const res = applyWorkStateSnapshot(entry, true);
        if (res.ok) {
            undoViewSnapshot = null;
            currentViewGlobalSaved = false;
            currentViewHasUnsavedOverride = true;
            globalSaveSuppressUntil = 0;
            showFbeToast('已撤销到上一版视图');
        } else {
            showFbeToast(res.message);
        }
        workStateUIHandles?.render?.();
        return res.ok;
    }

    function applyViewSettingEntry(entry) {
        captureUndoViewSnapshot();
        currentViewGlobalSaved = false;
        currentViewHasUnsavedOverride = true;
        globalSaveSuppressUntil = 0;
        const res = applyWorkStateSnapshot(entry, true);
        showFbeToast(res.message);
        workStateUIHandles?.render?.();
        return res;
    }

    function jumpToNavEntry(entry) {
        if (!entry?.tableId) return;
        const tableEl = document.querySelector(`.bitable-new-table-tab-wrap[data-table-id="${entry.tableId}"]`);
        const curMeta = getCurrentNavMeta();
        const clickViewTab = () => {
            if (!entry.viewId || !entry.viewName) return;
            const tabItems = Array.from(document.querySelectorAll('.bitable-view-tab-bar .bitable-view-menu-item, .bitable-view-tab-bar [role="tab"]'));
            const hit = tabItems.find(el => cleanText(el.textContent || '') === entry.viewName);
            if (hit) hit.click();
        };
        if (curMeta.tableId !== entry.tableId) {
            if (tableEl) {
                const clickable = tableEl.querySelector('.bitable-new-table-item, [class*="wrapper"]') || tableEl;
                clickable.click();
                setTimeout(clickViewTab, 650);
                return;
            }
            try {
                const url = new URL(location.href);
                url.searchParams.set('table', entry.tableId);
                if (entry.viewId) url.searchParams.set('view', entry.viewId);
                location.href = url.toString();
            } catch { /* ignore */ }
            return;
        }
        clickViewTab();
    }

    function resolveCanvasRecordAtPoint(canvas, clientX, clientY) {
        if (!canvas || typeof canvas.getBoundingClientRect !== 'function') return null;
        const snap = getInternalBitableSnapshot();
        if (!snap?.grid) return null;
        const grid = snap.grid;
        const src = grid.source;
        if (!src) return null;
        const rect = canvas.getBoundingClientRect();
        const x = clientX - rect.left;
        const y = clientY - rect.top;
        const headerHeight = Number(grid.getColHeaderHeight?.() || 36);
        if (y < headerHeight || x < 0 || y > rect.height) return null;
        const visibleRecords = snap.activeView.getVisibleRecords?.() || [];
        const grouped = isGroupedGridSource(src);
        const row = findRowAtY(grid, y, getRenderedRowUpperBound(visibleRecords.length));
        if (row < 0) return null;
        const recordId = resolveRenderedRowRecordId(src, visibleRecords, row, grouped);
        if (!recordId) return null;
        return { row, recordId, title: getRecordDisplayTitle(recordId) };
    }

    let lastGridContextRecord = null;
    const GRID_MARK_RAIL_ID = 'fbe-grid-mark-rail';

    function renderGridMarkRail() {
        const existing = document.getElementById(GRID_MARK_RAIL_ID);
        if (!settings.recordMarks) {
            existing?.remove();
            return;
        }
        const canvas = document.querySelector('.faster-view canvas, #bitable-container canvas');
        const snap = getInternalBitableSnapshot();
        const tk = getActiveRecordTableKey();
        const marks = tk ? (recordMarksMap[tk] || []) : [];
        if (!canvas || !snap?.grid || marks.length === 0) {
            existing?.remove();
            return;
        }
        const cr = canvas.getBoundingClientRect();
        if (cr.width < 100 || cr.height < 60) {
            existing?.remove();
            return;
        }
        const grid = snap.grid;
        const src = grid.source;
        const headerHeight = Number(grid.getColHeaderHeight?.() || 36);
        const visibleRecords = snap.activeView.getVisibleRecords?.() || [];
        const grouped = isGroupedGridSource(src);
        const rowUpperBound = getRenderedRowUpperBound(visibleRecords.length);
        const markById = new Map(marks.map(m => [m.recordId, m]));
        const visibleMarked = [];
        for (const { row, rect } of collectVisibleRows(grid, headerHeight, cr.height, rowUpperBound, safeReadGridRowRect)) {
            const rid = resolveRenderedRowRecordId(src, visibleRecords, row, grouped);
            if (!rid) continue;
            const entry = markById.get(rid);
            if (!entry) continue;
            visibleMarked.push({ entry, rect, rid });
        }
        if (visibleMarked.length === 0) {
            existing?.remove();
            return;
        }
        let rail = existing;
        if (!rail) {
            rail = document.createElement('div');
            rail.id = GRID_MARK_RAIL_ID;
            rail.dataset.fbeUi = '1';
            rail.style.cssText = 'position:fixed;z-index:1;pointer-events:none;overflow:hidden;';
            document.body.append(rail);
        }
        rail.style.left = `${Math.round(cr.left + 2)}px`;
        rail.style.top = `${Math.round(cr.top + headerHeight)}px`;
        rail.style.width = '22px';
        rail.style.height = `${Math.max(0, Math.round(cr.height - headerHeight))}px`;
        rail.innerHTML = '';
        for (const { entry, rect, rid } of visibleMarked) {
            const tagMeta = RECORD_MARK_TAGS.find(t => t.key === entry.tag);
            const emoji = (tagMeta?.label || '📌').split(' ')[0];
            const badge = document.createElement('button');
            badge.type = 'button';
            badge.textContent = emoji;
            badge.title = `${tagMeta?.label || '标记'}${entry.note ? '：' + entry.note : ''}（点击打开记录详情）`;
            const topPx = Math.round(rect.y - headerHeight + (rect.height - 18) / 2);
            badge.style.cssText = `position:absolute;left:1px;top:${topPx}px;width:18px;height:18px;padding:0;border:1px solid #d0d7de;border-radius:4px;background:rgba(255,255,255,0.95);font-size:11px;line-height:16px;text-align:center;cursor:pointer;pointer-events:auto;box-shadow:0 1px 2px rgba(0,0,0,0.08);`;
            badge.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                openRecordCardById(rid);
            });
            rail.append(badge);
        }
    }

    function injectGridMarkMenuRow() {
        if (!settings.recordMarks || !lastGridContextRecord) return;
        const { recordId, title } = lastGridContextRecord;
        const menus = Array.from(document.querySelectorAll('.ud__menu[role="menu"], [role="menu"], .ud__dropdown-menu'))
            .filter(m => !isFbeUiElement(m) && isElementVisible(m));
        if (menus.length === 0) return;
        const menu = menus[menus.length - 1];
        if (menu.querySelector(':scope > .fbe-grid-mark-menu')) return;

        const tk = getActiveRecordTableKey();
        const existing = (recordMarksMap[tk] || []).find(i => i.recordId === recordId);

        const wrap = document.createElement('div');
        wrap.className = 'fbe-grid-mark-menu';
        wrap.dataset.fbeUi = '1';
        wrap.style.cssText = 'display:flex;align-items:center;gap:4px;padding:6px 10px;border-bottom:1px solid #eff0f1;background:#fafbfc;font-size:12px;flex-wrap:wrap;';

        const lbl = document.createElement('span');
        lbl.textContent = '📌 标记：';
        lbl.style.cssText = 'color:#646a73;font-size:11px;margin-right:2px;';
        wrap.append(lbl);

        const closeMenu = () => {
            const target = menu.parentElement || document.body;
            target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        };

        for (const tag of RECORD_MARK_TAGS) {
            const btn = document.createElement('button');
            btn.type = 'button';
            const isCur = existing && existing.tag === tag.key;
            btn.textContent = tag.label.split(' ')[0];
            btn.title = tag.label;
            btn.style.cssText = `padding:2px 6px;border-radius:5px;border:1px solid ${isCur ? '#3370ff' : '#d0d3d6'};background:${isCur ? '#eef3ff' : '#fff'};cursor:pointer;font-size:12px;line-height:1.2;`;
            btn.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                if (isCur) {
                    saveRecordMarksMap(removeRecordMark(recordMarksMap, tk, recordId));
                    showFbeToast('已取消该行标记');
                } else {
                    saveRecordMarksMap(upsertRecordMark(recordMarksMap, tk, {
                        recordId,
                        tag: tag.key,
                        title,
                        note: existing?.note || '',
                    }));
                    showFbeToast(`已在表格中标记为「${tag.label}」`);
                }
                closeMenu();
            });
            wrap.append(btn);
        }

        if (existing) {
            const clearBtn = document.createElement('button');
            clearBtn.type = 'button';
            clearBtn.textContent = '清';
            clearBtn.title = '清除标记';
            clearBtn.style.cssText = 'padding:2px 6px;border-radius:5px;border:1px solid #f5c2c0;background:#fff;color:#d83931;cursor:pointer;font-size:11px;margin-left:auto;';
            clearBtn.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                saveRecordMarksMap(removeRecordMark(recordMarksMap, tk, recordId));
                showFbeToast('已清除该行标记');
                closeMenu();
            });
            wrap.append(clearBtn);
        }

        menu.prepend(wrap);
    }

    function captureCurrentWorkStateSnapshot() {
        const snap = getInternalBitableSnapshot();
        if (!snap) return { ok: false, message: '未读取到当前视图状态，请确认多维表已加载完成' };
        const prop = snap.activeView.property || {};
        const allFields = Array.isArray(snap.ams?.activeViewAllFields) ? snap.ams.activeViewAllFields : Object.keys(snap.fields || {});
        const visibleSet = new Set(Array.isArray(snap.ams?.activeViewVisibleFields) ? snap.ams.activeViewVisibleFields : allFields);
        const hiddenFieldIds = allFields.filter(id => !visibleSet.has(id));
        const state = sanitizeWorkStateSnapshot({
            filterInfo: prop.filterInfo,
            sortInfo: prop.sortInfo,
            autoSort: prop.autoSort,
            group: prop.group,
            hiddenFieldIds,
            rowHeightLevel: prop.rowHeightLevel,
            frozenColCount: prop.frozenColCount,
        });
        const key = getCurrentViewSettingsKey(snap);
        if (!key) return { ok: false, message: '未识别当前数据表或视图' };
        const fieldNames = getFieldNameMap(snap.fields);
        const curList = workStateSnapshotsMap[key] || [];
        const now = Date.now();
        const defaultName = formatSavedViewTimestamp(now);
        const entry = {
            id: `ws_${now.toString(36)}`,
            name: defaultName,
            state,
            fieldNames,
            createdAt: now,
        };
        const persistRes = saveWorkStateSnapshotsMap({
            ...workStateSnapshotsMap,
            [key]: [entry, ...curList].slice(0, 30),
        });
        if (!persistRes.ok) {
            return {
                ok: false,
                persisted: false,
                transient: true,
                entry,
                message: `保存视图「${defaultName}」仅在本次页面生效，本地存储写入失败（建议在「配置导入导出」导出 JSON 备份）`,
            };
        }
        return { ok: true, persisted: true, entry, message: `已保存视图「${defaultName}」` };
    }

    function applyWorkStateSnapshot(entry, includeLayout = false, onlySteps = null) {
        const snap = getInternalBitableSnapshot();
        const cm = snap?.commandManager;
        const tableId = snap?.ams?.activeTableId || snap?.activeTable?.id;
        const viewId = snap?.ams?.activeViewId || snap?.activeView?.id;
        if (!cm || !tableId || !viewId) {
            return { ok: false, partial: false, succeeded: [], failed: [{ key: 'controller', label: '视图控制器', reason: '未检测到视图控制器' }], message: '未能访问当前视图控制器' };
        }
        const st = sanitizeWorkStateSnapshot(entry?.state);
        const stepFilter = Array.isArray(onlySteps) && onlySteps.length > 0 ? new Set(onlySteps) : null;
        const shouldRun = (key) => !stepFilter || stepFilter.has(key);

        const succeeded = [];
        const failed = [];
        const runStep = (key, label, fn) => {
            if (!shouldRun(key)) return;
            try {
                const res = fn();
                if (!isBitableCommandSuccess(res)) {
                    const reason = res?.failInfo ? String(res.failInfo) : '命令未生效或被拒绝';
                    failed.push({ key, label, reason });
                    return;
                }
                succeeded.push({ key, label });
            } catch (err) {
                failed.push({ key, label, reason: String(err?.message || err || '执行异常') });
            }
        };

        runStep('filter', '筛选', () => {
            const fieldsMap = snap.fields;
            if (st.filterInfo.conditions.length > 0 && fieldsMap && Object.keys(fieldsMap).length > 0) {
                const missing = st.filterInfo.conditions.filter(c => !c.fieldId || !Object.prototype.hasOwnProperty.call(fieldsMap, c.fieldId));
                if (missing.length > 0) {
                    return { result: 1, failInfo: `缺少 ${missing.length} 个筛选字段` };
                }
            }
            return cm.execute({ cmd: 'SetFilterInfo', tableId, viewId, filterInfo: st.filterInfo });
        });

        runStep('sort', '排序', () => cm.execute({ cmd: 'SortRecordV2', tableId, viewId, sortInfo: st.sortInfo, autoSort: st.autoSort }));

        runStep('group', '分组', () => cm.execute({ cmd: 'SetGroup', tableId, viewId, group: st.group }));

        runStep('fields', '字段显隐', () => {
            const curCols = snap.activeView.property?.colInfos;
            if (!curCols || typeof curCols !== 'object') {
                return { result: 1, failInfo: '未读取到列显示配置' };
            }
            const nextCols = JSON.parse(JSON.stringify(curCols));
            const hiddenSet = new Set(st.hiddenFieldIds);
            const allFields = Array.isArray(snap.ams?.activeViewAllFields) ? snap.ams.activeViewAllFields : Object.keys(snap.fields || {});
            for (const fid of allFields) {
                if (!nextCols[fid] || typeof nextCols[fid] !== 'object') nextCols[fid] = {};
                nextCols[fid].hidden = hiddenSet.has(fid);
            }
            return cm.execute({ cmd: 'SetViewProperty', tableId, viewId, data: { colInfos: nextCols } });
        });

        if (includeLayout || (stepFilter && (stepFilter.has('rowHeight') || stepFilter.has('frozen')))) {
            if (Number.isInteger(st.rowHeightLevel)) {
                const curRowHeightLevel = typeof snap.activeView.getRowHeightLevel === 'function'
                    ? snap.activeView.getRowHeightLevel()
                    : snap.activeView.property?.rowHeightLevel;
                const curRowHeightPx = typeof snap.activeView.getRowHeightPx === 'function'
                    ? snap.activeView.getRowHeightPx()
                    : null;
                runStep('rowHeight', '行高', () => {
                    if (curRowHeightLevel === st.rowHeightLevel && curRowHeightPx == null) {
                        return { result: 2, noop: true };
                    }
                    return cm.execute({ cmd: 'SetGridRowHeight', tableId, viewId, rowHeightLevel: st.rowHeightLevel });
                });
            }
            if (Number.isInteger(st.frozenColCount)) {
                const curFrozenCol = typeof snap.activeView.getFrozenColumnCount === 'function'
                    ? snap.activeView.getFrozenColumnCount()
                    : snap.activeView.property?.frozenColCount;
                runStep('frozen', '冻结列', () => {
                    if (curFrozenCol === st.frozenColCount) {
                        return { result: 2, noop: true };
                    }
                    return cm.execute({ cmd: 'SetGridFrozenColumn', tableId, viewId, col: st.frozenColCount });
                });
            }
        }

        const filterApplied = succeeded.some(s => s.key === 'filter');
        if (filterApplied) {
            suppressFilterCacheSyncUntil = Date.now() + 2000;
            cacheFilterForCurrentView(st.filterInfo, '');
        }

        const report = {
            ok: failed.length === 0 && succeeded.length > 0,
            partial: succeeded.length > 0 && failed.length > 0,
            succeeded,
            failed,
            temporaryScope: true,
        };
        if (entry?.id) {
            const prevFailed = stepFilter
                ? (lastWorkStateApplyReports.get(entry.id)?.failed || []).filter(f => !stepFilter.has(f.key))
                : [];
            const remainingFailed = [...prevFailed, ...failed];
            if (remainingFailed.length > 0) {
                lastWorkStateApplyReports.set(entry.id, { ...report, failed: remainingFailed });
            } else {
                lastWorkStateApplyReports.delete(entry.id);
            }
            workStateUIHandles?.render?.();
        }
        if (succeeded.length === 0) {
            const failList = failed.map(f => f.label).join('、') || '全部项';
            report.message = `套用「${entry?.name || '快照'}」失败：${failList} 均未生效`;
        } else if (failed.length > 0) {
            report.message = `「${entry?.name || '快照'}」部分生效：成功 ${succeeded.map(s => s.label).join('/')}；失败 ${failed.map(f => f.label).join('/')}（仅临时视图生效，可单独重试）`;
        } else {
            report.message = `已套用「${entry?.name || '快照'}」（${succeeded.map(s => s.label).join(' / ')}，仅临时生效，未覆盖公共视图）`;
        }
        return report;
    }

    // =========================================================================
    // Feature: 只读表结构底座 & 开发者工具箱 (#16) / 导出 (#13) / 变更对比 (#14)
    // =========================================================================

    function getActiveSchemaTableKey(schema = null) {
        const canonical = getActiveRecordTableKey();
        if (canonical) return canonical;
        const s = schema || extractCurrentTableSchema();
        return s?.baseToken && s?.tableId ? `${s.baseToken}|${s.tableId}` : '';
    }

    function getSchemaSnapshotsForActiveTable(schema = null) {
        const canonical = getActiveSchemaTableKey(schema);
        const s = schema || extractCurrentTableSchema();
        const legacy = s?.baseToken && s?.tableId ? `${s.baseToken}|${s.tableId}` : '';
        if (canonical && legacy && legacy !== canonical && Array.isArray(schemaSnapshotsMap[legacy]) && !Array.isArray(schemaSnapshotsMap[canonical])) {
            schemaSnapshotsMap[canonical] = schemaSnapshotsMap[legacy];
            delete schemaSnapshotsMap[legacy];
            writeStorage(SCHEMA_SNAPSHOTS_KEY, schemaSnapshotsMap);
        }
        return { tk: canonical, items: Array.isArray(schemaSnapshotsMap[canonical]) ? schemaSnapshotsMap[canonical] : [] };
    }

    let schemaSnapshotsMap = normalizeSchemaSnapshotsV2(readStorage(SCHEMA_SNAPSHOTS_KEY, {}));
    let lastAutoSchemaCheckAt = 0;
    function autoRecordSchemaSnapshotTick(force = false) {
        if (!settings.schemaDiff) return;
        const now = Date.now();
        if (!force && lastAutoSchemaCheckAt > 0 && now - lastAutoSchemaCheckAt < 5000) return;
        const s = extractCurrentTableSchema();
        if (!s || !s.tableId || !s.fields?.length) return;
        lastAutoSchemaCheckAt = now;
        const { tk } = getSchemaSnapshotsForActiveTable(s);
        if (!tk) return;
        const res = recordSchemaSnapshotEntry(schemaSnapshotsMap, tk, s, 'auto', '', 10, now);
        if (res.saved) {
            saveSchemaSnapshotsMap(res.map);
        }
    }
    let schemaExportUIHandles = null;
    let schemaDiffUIHandles = null;

    function extractCurrentTableSchema() {
        const snap = getInternalBitableSnapshot();
        if (!snap) return null;
        const ams = snap.ams || {};
        const baseToken = cleanText(ams.bitableStore?.getBaseToken?.() || ams.bitableStore?.token || deriveBitableBaseKey(location.href));
        const tableId = cleanText(ams.activeTableId || snap.activeTable?.id || '');
        const tableName = cleanText(snap.activeTable?.name || snap.activeTable?._name || tableId);
        const viewId = cleanText(ams.activeViewId || snap.activeView?.id || '');
        const viewName = cleanText(snap.activeView?.name || snap.activeView?._name || viewId);
        const rawFields = snap.fields || {};
        const allFieldIds = Array.isArray(ams.activeViewAllFields) && ams.activeViewAllFields.length > 0
            ? ams.activeViewAllFields
            : Object.keys(rawFields);
        const visibleSet = new Set(Array.isArray(ams.activeViewVisibleFields) ? ams.activeViewVisibleFields : allFieldIds);

        const fields = allFieldIds.map((fid) => {
            const f = rawFields[fid] || {};
            const prop = f.property || f._property || {};
            const rawOpts = Array.isArray(prop.options) ? prop.options : [];
            const options = rawOpts.map(o => cleanText(o?.name || o?.id || '')).filter(Boolean);
            return {
                fieldId: fid,
                name: cleanText(f.name || f._name || fid),
                type: f.type ?? f._type ?? null,
                typeLabel: getFieldTypeLabel(f.type ?? f._type ?? null),
                isPrimary: Boolean(f.isPrimary),
                visibleInView: visibleSet.has(fid),
                description: extractFieldDescriptionText(f.description),
                options,
                formula: typeof prop.formula === 'string' ? prop.formula : '',
                linkTableId: typeof prop.tableId === 'string' ? prop.tableId : (prop.optionsRule?.targetTable || ''),
                targetField: typeof prop.targetField === 'string' ? prop.targetField : (prop.optionsRule?.targetField || ''),
                alias: '',
                personalNote: '',
            };
        });

        const rawViews = ams.activeTableViews || {};
        const views = Object.values(rawViews).filter(Boolean).map((v) => ({
            viewId: cleanText(v.id || v._id || ''),
            name: cleanText(v.name || v._name || ''),
            type: v.type ?? null,
            filterCount: v.property?.filterInfo?.conditions?.length || 0,
            sortCount: v.property?.sortInfo?.length || 0,
            groupCount: v.property?.group?.length || 0,
        }));

        return { baseToken, tableId, tableName, viewId, viewName, fields, views, capturedAt: Date.now() };
    }

    function openManualCopyDialog(text) {
        if (!document.body) return;
        const old = document.getElementById('fbe-manual-copy-overlay');
        if (old) old.remove();
        const overlay = document.createElement('div');
        overlay.id = 'fbe-manual-copy-overlay';
        overlay.dataset.fbeUi = '1';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483010;display:grid;place-items:center;padding:16px;background:rgba(31,35,41,0.45);';
        const card = document.createElement('div');
        card.style.cssText = 'width:min(520px,100%);display:grid;gap:8px;padding:12px 14px;border-radius:10px;background:#fff;color:#1f2329;box-shadow:0 12px 32px rgba(0,0,0,0.22);font:12px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif;';
        const head = document.createElement('div');
        head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;font-weight:600;';
        head.textContent = '自动复制失败，请手动按 Ctrl+C 复制';
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'fbe-plugin-mini-btn';
        closeBtn.textContent = '关闭';
        closeBtn.addEventListener('click', () => overlay.remove());
        head.append(closeBtn);
        const ta = document.createElement('textarea');
        ta.value = String(text ?? '');
        ta.readOnly = true;
        ta.style.cssText = 'width:100%;height:140px;box-sizing:border-box;padding:8px;border:1px solid #dee0e3;border-radius:6px;font:11px/1.4 ui-monospace,Consolas,monospace;';
        card.append(head, ta);
        overlay.append(card);
        overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
        document.body.append(overlay);
        try { ta.focus?.(); ta.select?.(); } catch { /* ignore */ }
    }

    async function copyTextToClipboard(text, okMessage = '已复制到剪贴板') {
        try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                await navigator.clipboard.writeText(String(text));
                showFbeToast(okMessage);
                return true;
            }
        } catch { /* fallback below */ }
        try {
            const ta = document.createElement('textarea');
            ta.value = String(text);
            ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
            document.body.append(ta);
            ta.select();
            const copied = typeof document.execCommand === 'function' ? Boolean(document.execCommand('copy')) : false;
            ta.remove();
            if (copied) {
                showFbeToast(okMessage);
                return true;
            }
        } catch { /* fall through to failure handling */ }
        showFbeToast('复制失败：剪贴板不可用，请从手动复制框中按 Ctrl+C 复制', 3600);
        openManualCopyDialog(text);
        return false;
    }

    function saveSchemaSnapshotsMap(nextMap) {
        schemaSnapshotsMap = normalizeSchemaSnapshotsV2(nextMap);
        const res = writeStorage(SCHEMA_SNAPSHOTS_KEY, schemaSnapshotsMap);
        schemaDiffUIHandles?.render?.();
        return res;
    }

    function saveManualSchemaBaseline(promptFn = null) {
        const s = extractCurrentTableSchema();
        if (!s) {
            showFbeToast('未读取到表结构');
            return { saved: false, error: '未读取到表结构' };
        }
        const ask = typeof promptFn === 'function'
            ? promptFn
            : (typeof window !== 'undefined' && typeof window.prompt === 'function' ? (msg, def) => window.prompt(msg, def) : () => '');
        const rawName = ask('给长期保留的结构基线起个名字（留空使用时间戳，点取消不保存）', '');
        if (rawName === null) {
            return { saved: false, cancelled: true };
        }
        const { tk } = getSchemaSnapshotsForActiveTable(s);
        if (!tk) {
            showFbeToast('未识别到当前表标识');
            return { saved: false, error: '未识别到当前表标识' };
        }
        const res = recordSchemaSnapshotEntry(schemaSnapshotsMap, tk, s, 'manual', String(rawName), 10, Date.now());
        if (res.saved) {
            const pRes = saveSchemaSnapshotsMap(res.map);
            showFbeToast(pRes.ok
                ? `已长期保存「${res.entry.label}」（${s.fields.length} 字段）`
                : `「${res.entry.label}」仅在本次页面生效，本地存储写入失败（建议导出备份）`);
            return { saved: true, persisted: pRes.ok, entry: res.entry };
        }
        return { saved: false };
    }

    async function copyExcelHeadersWithFormat(schema) {
        const { html, tsv, fieldCount } = buildExcelHeaderClipboardData(schema, true);
        if (!fieldCount) {
            showFbeToast('当前视图没有可复制的显示字段');
            return false;
        }
        try {
            if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
                await navigator.clipboard.write([
                    new ClipboardItem({
                        'text/html': new Blob([html], { type: 'text/html' }),
                        'text/plain': new Blob([tsv], { type: 'text/plain' }),
                    }),
                ]);
                showFbeToast(`已复制 ${fieldCount} 个表头到 Excel（含样式格式 + 纯文本）`);
                return true;
            }
        } catch { /* fallback to plain text TSV */ }
        return copyTextToClipboard(tsv, `已复制 ${fieldCount} 个表头到 Excel（纯文本格式）`);
    }

    async function pasteImportBitableHeadersToActiveTable(options = {}) {
        const snap = getInternalBitableSnapshot();
        const cm = snap?.commandManager;
        const tableId = snap?.ams?.activeTableId;
        const viewId = snap?.ams?.activeViewId;
        if (!cm || !tableId || !viewId) {
            showFbeToast('未检测到当前可编辑的数据表');
            return { ok: false, created: 0, skipped: 0, unsupported: [], failed: [] };
        }
        let raw = typeof options.rawText === 'string' ? options.rawText : '';
        if (!raw) {
            try {
                raw = await navigator.clipboard.readText();
            } catch { /* prompt fallback */ }
        }
        if (!raw && typeof window !== 'undefined' && typeof window.prompt === 'function') {
            raw = window.prompt('请粘贴从源表「复制到多维表」复制出的表头结构 JSON：', '') || '';
        }
        if (!raw.trim()) return { ok: false, cancelled: true, created: 0, skipped: 0, unsupported: [], failed: [] };
        const parsed = parseBitableHeaderClipboardPayload(raw);
        if (!parsed.ok) {
            showFbeToast(parsed.error);
            return { ok: false, error: parsed.error, created: 0, skipped: 0, unsupported: [], failed: [] };
        }
        const existingNames = Object.values(snap.fields || {}).map(f => cleanText(f?.name || '')).filter(Boolean);
        const plan = planBitableHeaderImport(parsed.fields, existingNames);

        if (plan.creatable.length === 0) {
            const parts = [];
            if (plan.duplicates.length) parts.push(`同名跳过 ${plan.duplicates.length} 个`);
            if (plan.unsupported.length) {
                const names = plan.unsupported.slice(0, 5).map(u => `${u.field.name}（${u.field.typeLabel || getFieldTypeLabel(u.field.type)}）`).join('、');
                parts.push(`不支持完整还原已跳过 ${plan.unsupported.length} 个：${names}${plan.unsupported.length > 5 ? ' 等' : ''}`);
            }
            showFbeToast(`未创建任何新列（${parts.join('；') || '无可导入字段'}）`, 4200);
            return { ok: false, created: 0, skipped: plan.duplicates.length, unsupported: plan.unsupported, failed: [] };
        }

        if (plan.unsupported.length > 0 && !options.skipConfirm && typeof window !== 'undefined' && typeof window.confirm === 'function') {
            const unsupLines = plan.unsupported.slice(0, 8)
                .map(u => `· ${u.field.name}（${u.field.typeLabel || getFieldTypeLabel(u.field.type)}）：${u.reason}`)
                .join('\n');
            const summaryMsg = [
                `即将导入表头结构到当前数据表：`,
                `- 将新增：${plan.creatable.length} 个标准字段`,
                `- 将跳过同名列：${plan.duplicates.length} 个`,
                `- 不支持完整还原（将跳过，不创建残缺列）：${plan.unsupported.length} 个`,
                unsupLines,
                plan.unsupported.length > 8 ? `… 另有 ${plan.unsupported.length - 8} 个不支持字段` : '',
                '',
                '是否继续导入可支持的字段？',
            ].filter(Boolean).join('\n');
            if (!window.confirm(summaryMsg)) {
                showFbeToast('已取消表头结构导入');
                return { ok: false, cancelled: true, created: 0, skipped: plan.duplicates.length, unsupported: plan.unsupported, failed: [] };
            }
        }

        let created = 0;
        const failed = [];
        for (const f of plan.creatable) {
            const data = { name: f.name, type: f.type, property: {} };
            if ((f.type === 3 || f.type === 4) && f.options.length > 0) {
                data.property.options = f.options.map((optName, idx) => ({
                    name: optName,
                    color: idx % 10,
                }));
            }
            if (f.description) data.description = { text: f.description };
            try {
                const res = cm.execute({ cmd: 'AddField', tableId, viewId, data });
                if (isBitableCommandSuccess(res)) {
                    created += 1;
                } else {
                    failed.push({ field: f, reason: res?.failInfo ? String(res.failInfo) : 'AddField 被拒绝' });
                }
            } catch (err) {
                failed.push({ field: f, reason: String(err?.message || err || '执行异常') });
            }
        }
        const parts = [`新增 ${created} 个`];
        if (plan.duplicates.length) parts.push(`跳过同名 ${plan.duplicates.length} 个`);
        if (plan.unsupported.length) parts.push(`跳过不支持（公式/关联/引用等）${plan.unsupported.length} 个`);
        if (failed.length) parts.push(`失败 ${failed.length} 个`);
        showFbeToast(`表头结构导入完成：${parts.join('，')}`, 4200);
        schemaDiffUIHandles?.render?.();
        schemaExportUIHandles?.render?.();
        return {
            ok: created > 0 && failed.length === 0,
            created,
            skipped: plan.duplicates.length,
            unsupported: plan.unsupported,
            failed,
        };
    }

    function closeSchemaDiffModal() {
        document.getElementById(SCHEMA_DIFF_OVERLAY_ID)?.remove();
    }

    function openSchemaDiffModal(snapshotEntry) {
        const current = extractCurrentTableSchema();
        if (!current) {
            showFbeToast('未能读取当前表结构');
            return;
        }
        const diff = diffTableSchemas(snapshotEntry.schema, current);
        closeSchemaDiffModal();
        ensureStyles();

        const overlay = document.createElement('div');
        overlay.id = SCHEMA_DIFF_OVERLAY_ID;
        overlay.setAttribute('data-fbe-ui', '1');
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');

        const card = document.createElement('div');
        card.className = 'fbe-diff-card';

        const header = document.createElement('div');
        header.className = 'fbe-diff-header';
        const title = document.createElement('div');
        title.style.cssText = 'font-size:14px;font-weight:600';
        title.textContent = `表结构对比（+${diff.added.length} / -${diff.missing.length} / ~${diff.changed.length}）`;
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'fbe-record-tool-btn';
        closeBtn.textContent = '关闭';
        closeBtn.addEventListener('click', () => overlay.remove());
        header.append(title, closeBtn);

        const body = document.createElement('div');
        body.className = 'fbe-diff-body';
        const meta = document.createElement('div');
        meta.style.cssText = 'font-size:11px;color:#646a73';
        meta.textContent = `对比基准：${snapshotEntry.label}（${snapshotEntry.schema.fields.length} 字段） → 当前（${current.fields.length} 字段）。注：权限变更可能导致部分字段显示为「当前未检测到」，不代表一定被删除。`;
        body.append(meta);

        if (diff.added.length === 0 && diff.missing.length === 0 && diff.changed.length === 0) {
            const none = document.createElement('div');
            none.style.cssText = 'padding:20px;text-align:center;color:#8f959e';
            none.textContent = '表结构与所选快照完全一致，未检测到变更';
            body.append(none);
        } else {
            const addSection = (heading, items, cls, formatter) => {
                if (items.length === 0) return;
                const sec = document.createElement('div');
                const h = document.createElement('div');
                h.className = 'fbe-diff-section-title';
                h.textContent = `${heading}（${items.length}）`;
                sec.append(h);
                for (const it of items) {
                    const el = document.createElement('div');
                    el.className = `fbe-diff-item ${cls}`;
                    el.textContent = formatter(it);
                    sec.append(el);
                }
                body.append(sec);
            };
            addSection('＋ 新增字段', diff.added, 'is-added', f => `＋ ${f.name}（${f.typeLabel || getFieldTypeLabel(f.type)} · ${f.fieldId}）`);
            addSection('－ 当前未检测到（可能已删除或无权限）', diff.missing, 'is-missing', f => `－ ${f.name}（${f.typeLabel || getFieldTypeLabel(f.type)} · ${f.fieldId}）`);
            addSection('~ 字段变更', diff.changed, 'is-changed', c => `~ ${c.name}（${c.fieldId}）：${c.diffs.join('；')}`);
        }

        overlay.addEventListener('click', (event) => {
            if (event.target === overlay) overlay.remove();
        });
        card.append(header, body);
        overlay.append(card);
        document.body.append(overlay);
    }

    // =========================================================================
    // Feature #18: 全局命令搜索（Alt + K）
    // =========================================================================

    let cmdCardUIHandles = null;

    function closeGlobalCommandSearch() {
        document.getElementById(CMD_OVERLAY_ID)?.remove();
    }

    function buildGlobalCommandItems() {
        const items = [];
        const add = (item) => items.push(item);

        // 1. Direct tool modals & actions (strictly gated by enabled feature flags)
        if (settings.schemaExport === true) {
            add({
                id: 'act:header-bitable', categoryLabel: '专业', label: '复制表头到多维表（带字段结构）',
                subtitle: '含字段名、类型、完整选项与说明，可在目标表粘贴导入',
                keywords: 'header copy bitable 表头 复制 多维表',
                run: () => {
                    if (settings.schemaExport !== true) return showFbeToast('「表头复制」已停用，请先开启后再使用');
                    const s = extractCurrentTableSchema();
                    if (!s) return showFbeToast('未读取到表结构');
                    const payload = buildBitableHeaderClipboardPayload(s, false);
                    copyTextToClipboard(JSON.stringify(payload, null, 2), `已复制 ${payload.fields.length} 个字段结构（可到目标表粘贴导入）`);
                },
            });
            add({
                id: 'act:header-excel', categoryLabel: '专业', label: '复制表头到 Excel（尝试带格式）',
                subtitle: '优先写入加粗浅蓝底 HTML 表头，不支持时自动退回纯文本',
                keywords: 'header copy excel 表头 复制 tsv',
                run: () => {
                    if (settings.schemaExport !== true) return showFbeToast('「表头复制」已停用，请先开启后再使用');
                    const s = extractCurrentTableSchema();
                    if (!s) return showFbeToast('未读取到表结构');
                    copyExcelHeadersWithFormat(s);
                },
            });
        }
        if (settings.shortcutCheatSheet === true || settings.excelMappingGuide === true) {
            add({
                id: 'act:shortcut', categoryLabel: '工具', label: '打开快捷键速查 & Excel 对照',
                subtitle: 'Alt + / 随时开关',
                keywords: 'shortcut excel vlookup 快捷键 对照',
                run: () => {
                    if (settings.shortcutCheatSheet !== true && settings.excelMappingGuide !== true) {
                        return showFbeToast('快捷键速查与 Excel 对照均已停用');
                    }
                    uiHandles?.toggleShortcutPanel?.();
                },
            });
        }
        if (settings.workStateSnapshots === true) {
            add({
                id: 'act:work-state', categoryLabel: '个人', label: '打开我的视图设置（筛选+排序+分组+显隐）',
                subtitle: '一键保存/切换整套视图设置',
                keywords: 'workstate snapshot 视图设置 工作状态 快照',
                run: () => {
                    if (settings.workStateSnapshots !== true) return showFbeToast('「我的视图设置」已停用，请先开启后再使用');
                    uiHandles?.toggleWorkStatePanel?.();
                },
            });
        }
        add({
            id: 'act:backup-export', categoryLabel: '个人', label: '导出脚本配置备份 (JSON)',
            subtitle: '默认全量导出全部 16 类配置（含标记、颜色标记、视图设置、我的筛选）',
            keywords: 'backup export json 备份 导出 配置 云盘',
            run: () => {
                exportConfigBackupFile();
            },
        });
        add({
            id: 'act:backup-import', categoryLabel: '个人', label: '导入脚本配置备份 (JSON)',
            subtitle: '支持选择文件或粘贴 JSON（新电脑建议选覆盖导入以完整复刻）',
            keywords: 'backup import json 恢复 导入 配置',
            run: () => {
                openConfigBackupImportModal();
            },
        });
        add({
            id: 'act:feedback', categoryLabel: '工具', label: '提交问题反馈 / 新功能建议',
            subtitle: '反馈问题或建议，可附多张截图。打开时附带浏览器、系统和助手版本信息',
            keywords: 'feedback bug issue 反馈 建议 联系 报错',
            run: () => {
                openFeedbackForm();
            },
        });

        // 2. Open menu tabs
        for (const cat of FEATURE_CATEGORIES) {
            add({
                id: `tab:${cat.key}`, categoryLabel: '页签', label: `打开「${cat.label}」页签`,
                subtitle: '切换右下角增强助手菜单',
                keywords: `tab menu 菜单 ${cat.label} ${cat.key}`,
                run: () => uiHandles?.openTab?.(cat.key),
            });
        }

        // 3. Toggle features
        for (const f of FEATURE_LIST.filter(f => !f.alwaysOn)) {
            const on = settings[f.key] === true;
            add({
                id: `feat:${f.key}`, categoryLabel: '开关',
                label: `${on ? '关闭' : '开启'}「${f.label}」`,
                subtitle: f.hint,
                keywords: `${f.key} ${f.label} 开关 toggle`,
                run: () => {
                    updateSettings({ [f.key]: !on });
                    showFbeToast(`已${on ? '关闭' : '开启'}「${f.label}」`);
                },
            });
        }

        // 4. Current base tables (from DOM tabs + favorites/recents)
        const navMeta = getCurrentNavMeta();
        const seenTables = new Set();
        document.querySelectorAll('.bitable-new-table-tab-wrap[data-table-id]').forEach(el => {
            const tid = el.getAttribute('data-table-id') || '';
            const tname = cleanText(el.textContent || tid);
            if (!tid || seenTables.has(tid)) return;
            seenTables.add(tid);
            add({
                id: `table:${tid}`, categoryLabel: '数据表', label: tname,
                subtitle: tid === navMeta.tableId ? `当前数据表 · ${tid}` : `跳转数据表 · ${tid}`,
                keywords: `table 数据表 ${tname} ${tid}`,
                run: () => jumpToNavEntry({ tableId: tid, tableName: tname }),
            });
        });

        // 5. Current table views
        const snap = getInternalBitableSnapshot();
        const rawViews = snap?.ams?.activeTableViews;
        if (rawViews && typeof rawViews === 'object') {
            const viewList = Array.isArray(rawViews) ? rawViews : Object.values(rawViews);
            for (const v of viewList) {
                const vid = v?.id || '';
                const vname = cleanText(v?.name || v?._name || vid);
                if (!vid || !vname) continue;
                add({
                    id: `view:${vid}`, categoryLabel: '视图', label: vname,
                    subtitle: vid === navMeta.viewId ? `当前视图 · ${vid}` : `切换到视图 · ${vid}`,
                    keywords: `view 视图 ${vname} ${vid}`,
                    run: () => jumpToNavEntry({ tableId: navMeta.tableId, tableName: navMeta.tableName, viewId: vid, viewName: vname }),
                });
            }
        }

        // 6. Current table fields
        const schema = extractCurrentTableSchema();
        if (schema?.fields?.length) {
            for (const f of schema.fields) {
                add({
                    id: `field:${f.fieldId}`, categoryLabel: '字段', label: f.name,
                    subtitle: `${getFieldTypeLabel(f.type)} · ${f.fieldId}（回车复制 ID）`,
                    keywords: `field 字段 ${f.name} ${f.fieldId}`,
                    run: () => copyTextToClipboard(f.fieldId, `已复制字段「${f.name}」ID：${f.fieldId}`),
                });
            }
        }

        // 7. Personal record marks (only when recordMarks is enabled)
        if (settings.recordMarks === true) {
            const tk = getActiveRecordTableKey();
            const marks = tk ? (recordMarksMap[tk] || []) : [];
            for (const m of marks.slice(0, 30)) {
                const tagInfo = RECORD_MARK_TAGS.find(t => t.key === m.tag);
                add({
                    id: `mark:${m.recordId}`, categoryLabel: '标记',
                    label: `${tagInfo?.emoji || '📌'} ${m.title || m.recordId}`,
                    subtitle: `${m.note || tagInfo?.label || '个人标记'} · 点击打开记录`,
                    keywords: `mark 标记 ${m.title || ''} ${m.note || ''} ${m.recordId}`,
                    run: () => {
                        if (settings.recordMarks !== true) return showFbeToast('「记录个人标记」已停用');
                        openRecordCardById(m.recordId);
                    },
                });
            }
        }

        return items;
    }

    function openGlobalCommandSearch() {
        if (!settings.globalCommandSearch) return;
        const existing = document.getElementById(CMD_OVERLAY_ID);
        if (existing) {
            closeGlobalCommandSearch();
            return;
        }
        const allItems = buildGlobalCommandItems();
        let filtered = filterGlobalCommands(allItems, '', 40);
        let activeIdx = 0;

        const overlay = document.createElement('div');
        overlay.id = CMD_OVERLAY_ID;
        overlay.dataset.fbeUi = '1';
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeGlobalCommandSearch();
        });

        const box = document.createElement('div');
        box.className = 'fbe-cmd-box';
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-label', '全局命令搜索');

        const head = document.createElement('div');
        head.className = 'fbe-cmd-head';
        const icon = document.createElement('span');
        icon.textContent = '🔎';
        const input = document.createElement('input');
        input.type = 'search';
        input.className = 'fbe-cmd-input';
        input.placeholder = '搜索功能、数据表、视图、字段（含别名）或个人标记…';
        const kbd = document.createElement('span');
        kbd.className = 'fbe-cmd-kbd';
        kbd.textContent = 'Esc';
        head.append(icon, input, kbd);

        const listEl = document.createElement('div');
        listEl.className = 'fbe-cmd-list';

        const foot = document.createElement('div');
        foot.className = 'fbe-cmd-foot';
        const footLeft = document.createElement('span');
        footLeft.textContent = '↑↓ 选择 · Enter 执行 · Alt + K 开关';
        const footRight = document.createElement('span');
        foot.append(footLeft, footRight);

        const runItem = (item) => {
            closeGlobalCommandSearch();
            try { item.run?.(); } catch { showFbeToast('执行失败，请重试'); }
        };

        const renderList = () => {
            listEl.innerHTML = '';
            footRight.textContent = `${filtered.length} 条匹配`;
            if (filtered.length === 0) {
                const empty = document.createElement('div');
                empty.className = 'fbe-cmd-empty';
                empty.textContent = '没有找到匹配的功能、表、视图或字段';
                listEl.append(empty);
                return;
            }
            if (activeIdx >= filtered.length) activeIdx = 0;
            if (activeIdx < 0) activeIdx = filtered.length - 1;
            filtered.forEach((it, idx) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'fbe-cmd-item' + (idx === activeIdx ? ' is-active' : '');
                const main = document.createElement('span');
                main.className = 'fbe-cmd-item-main';
                const t = document.createElement('span');
                t.className = 'fbe-cmd-item-title';
                t.textContent = it.label;
                const s = document.createElement('span');
                s.className = 'fbe-cmd-item-sub';
                s.textContent = it.subtitle || '';
                main.append(t, s);
                const cat = document.createElement('span');
                cat.className = 'fbe-cmd-cat';
                cat.textContent = it.categoryLabel || '命令';
                btn.append(main, cat);
                btn.addEventListener('mouseenter', () => {
                    activeIdx = idx;
                    listEl.querySelectorAll('.fbe-cmd-item').forEach((n, j) => n.classList.toggle('is-active', j === activeIdx));
                });
                btn.addEventListener('click', () => runItem(it));
                listEl.append(btn);
            });
            const activeBtn = listEl.querySelector('.fbe-cmd-item.is-active');
            activeBtn?.scrollIntoView?.({ block: 'nearest' });
        };

        input.addEventListener('input', () => {
            filtered = filterGlobalCommands(allItems, input.value, 40);
            activeIdx = 0;
            renderList();
        });
        input.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                activeIdx = Math.min(filtered.length - 1, activeIdx + 1);
                renderList();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                activeIdx = Math.max(0, activeIdx - 1);
                renderList();
            } else if (e.key === 'Enter' && filtered[activeIdx]) {
                e.preventDefault();
                runItem(filtered[activeIdx]);
            } else if (e.key === 'Escape') {
                e.preventDefault();
                closeGlobalCommandSearch();
            }
        });

        box.append(head, listEl, foot);
        overlay.append(box);
        document.body.append(overlay);
        renderList();
        setTimeout(() => input.focus(), 10);
    }

    // =========================================================================
    // Feature #24: 本地 JSON 配置导入导出（仅本地文件，不调私有云盘接口）
    // =========================================================================

    let backupCardUIHandles = null;

    function closeConfigBackupImportModal() {
        document.getElementById(BACKUP_OVERLAY_ID)?.remove();
    }

    let backupIncludeBusinessData = true;
    let lastKnownGoodBackupSnapshot = null;

    function readLiveConfigValueForBackup(key) {
        if (key === SETTINGS_KEY && sessionOnly) return basePreferences;
        const stored = readStorage(key, STORAGE_MISS);
        if (stored !== STORAGE_MISS && stored !== undefined) return stored;
        // Fallback to live in-memory session state so users can still export when storage writes failed
        switch (key) {
            case SETTINGS_KEY: return basePreferences;
            case POSITION_KEY: return launcherPosition ?? undefined;
            case PLUGIN_FAVORITES_KEY: return pluginFavorites;
            case FILTER_SNAPSHOTS_KEY: return filterSnapshots;
            case FILTER_CACHE_KEY: return filterCache;
            case FILTER_HIDE_HIDDEN_FIELDS_KEY: return filterHideHiddenFields;
            case PEOPLE_USAGE_KEY: return peopleUsage;
            case FIELD_HELPER_EXPANDED_KEY: return fieldHelperExpanded;
            case RECORD_PINNED_FIELDS_KEY: return recordPinnedFieldsMap;
            case RECORD_DRAWER_WIDTH_KEY: return recordDrawerWidth || undefined;
            case RECORD_MARKS_KEY: return recordMarksMap;
            case CELL_COLOR_MARKS_KEY: return cellColorMarksMap;
            case WORK_STATE_SNAPSHOTS_KEY: return workStateSnapshotsMap;
            case SCHEMA_SNAPSHOTS_KEY: return schemaSnapshotsMap;
            case GROUP_COLLAPSE_KEY: return groupCollapseMap;
            default: return undefined;
        }
    }

    function createCurrentConfigBackup(options = {}) {
        const includeBusinessData = typeof options.includeBusinessData === 'boolean'
            ? options.includeBusinessData
            : true;
        return buildConfigBackupPayload(
            readLiveConfigValueForBackup,
            LOCAL_VERSION,
            new Date().toISOString(),
            { includeBusinessData }
        );
    }

    function exportConfigBackupFile(options = {}) {
        const includeBusinessData = typeof options.includeBusinessData === 'boolean'
            ? options.includeBusinessData
            : backupIncludeBusinessData;
        const payload = createCurrentConfigBackup({ includeBusinessData });
        const sections = summarizeConfigBackup(payload);
        const text = JSON.stringify(payload, null, 2);
        const dateTag = new Date().toISOString().slice(0, 10);
        const scopeTag = includeBusinessData ? 'full' : 'prefs';
        const filename = `feishu-bitable-enhance-backup-${scopeTag}-${dateTag}.json`;
        const scopeLabel = includeBusinessData ? '完整配置备份' : '仅偏好设置';
        try {
            const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.append(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            const kb = (text.length / 1024).toFixed(1);
            showFbeToast(`已导出${scopeLabel}（${sections.length} 类，${kb} KB）`);
        } catch {
            copyTextToClipboard(text, `已复制${scopeLabel} JSON（${sections.length} 类）`);
        }
    }

    function normalizeGroupCollapseMap(raw) {
        const out = {};
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
        for (const [k, v] of Object.entries(raw)) {
            if (k && v === true) out[k] = true;
        }
        return out;
    }

    let groupCollapseMap = normalizeGroupCollapseMap(readStorage(GROUP_COLLAPSE_KEY, {}));

    function reloadAllRuntimeCachesFromStorage() {
        loadBasePreferences();
        launcherPosition = readStorage(POSITION_KEY, null);
        pluginFavorites = normalizePluginFavorites(readStorage(PLUGIN_FAVORITES_KEY, []));
        peopleUsage = normalizePeopleUsage(readStorage(PEOPLE_USAGE_KEY, {}));
        filterSnapshots = normalizeFilterSnapshots(readStorage(FILTER_SNAPSHOTS_KEY, []));
        filterCache = normalizeFilterCache(readStorage(FILTER_CACHE_KEY, {}));
        filterHideHiddenFields = readStorage(FILTER_HIDE_HIDDEN_FIELDS_KEY, true) !== false;
        fieldHelperExpanded = Boolean(readStorage(FIELD_HELPER_EXPANDED_KEY, false));
        recordMarksMap = normalizeRecordMarks(readStorage(RECORD_MARKS_KEY, {}));
        cellColorMarksMap = normalizeCellColorMarks(readStorage(CELL_COLOR_MARKS_KEY, {}));
        const pinnedRaw = readStorage(RECORD_PINNED_FIELDS_KEY, {});
        recordPinnedFieldsMap = (pinnedRaw && typeof pinnedRaw === 'object' && !Array.isArray(pinnedRaw)) ? pinnedRaw : {};
        recordDrawerWidth = Number(readStorage(RECORD_DRAWER_WIDTH_KEY, 0)) || 0;
        workStateSnapshotsMap = normalizeWorkStateSnapshots(readStorage(WORK_STATE_SNAPSHOTS_KEY, {}));
        schemaSnapshotsMap = normalizeSchemaSnapshotsV2(readStorage(SCHEMA_SNAPSHOTS_KEY, {}));
        groupCollapseMap = normalizeGroupCollapseMap(readStorage(GROUP_COLLAPSE_KEY, {}));
    }

    function applyImportedConfigBackup(payload, mode = 'merge') {
        const rechecked = parseConfigBackupPayload(typeof payload === 'string' ? payload : JSON.stringify(payload || null));
        if (!rechecked.ok) {
            showFbeToast(rechecked.error || '备份校验未通过，未写入任何数据', 3600);
            return { ok: false, appliedCount: 0, error: rechecked.error };
        }
        const incoming = rechecked.payload.data;
        const previousValues = {};
        const plannedWrites = [];
        for (const meta of BACKUP_STORAGE_KEYS) {
            if (!Object.prototype.hasOwnProperty.call(incoming, meta.key)) continue;
            const currentVal = readStorage(meta.key, undefined);
            previousValues[meta.key] = currentVal;
            const nextVal = mode === 'overwrite'
                ? incoming[meta.key]
                : mergeConfigBackupValue(meta.key, currentVal, incoming[meta.key]);
            const checkedMerged = validateBackupKeyValue(meta.key, nextVal);
            if (!checkedMerged.ok) {
                showFbeToast(`导入已中止：${meta.label} 校验失败（${checkedMerged.error}），未写入任何数据`, 3600);
                return { ok: false, appliedCount: 0, error: checkedMerged.error };
            }
            plannedWrites.push({ key: meta.key, label: meta.label, value: checkedMerged.value });
        }
        if (plannedWrites.length === 0) {
            showFbeToast('备份中没有可导入的配置项');
            return { ok: false, appliedCount: 0, error: '无可导入配置项' };
        }
        lastKnownGoodBackupSnapshot = previousValues;

        const writtenKeys = [];
        for (const item of plannedWrites) {
            const writeRes = writeStorage(item.key, item.value);
            if (!writeRes.ok) {
                for (const rollbackKey of writtenKeys) {
                    if (previousValues[rollbackKey] !== undefined) {
                        writeStorage(rollbackKey, previousValues[rollbackKey]);
                    }
                }
                showFbeToast(`导入失败（${item.label} 写入受阻：${writeRes.error}），已回滚本次修改`, 3800);
                return { ok: false, appliedCount: 0, rolledBack: true, error: writeRes.error };
            }
            writtenKeys.push(item.key);
        }

        reloadAllRuntimeCachesFromStorage();
        uiHandles?.restorePosition?.();
        onSettingsChanged();
        showFbeToast(`已${mode === 'overwrite' ? '覆盖' : '合并'}导入 ${writtenKeys.length} 类配置`);
        return { ok: true, appliedCount: writtenKeys.length };
    }

    // Only build the environment label when the employee opens the feedback form.
    function feedbackEnvironment(ua) {
        const browsers = [
            ['Edge', /(?:Edg|EdgiOS|EdgA|Edge)\/(\d{1,4})/],
            ['Opera', /OPR\/(\d{1,4})/],
            ['Firefox', /(?:Firefox|FxiOS)\/(\d{1,4})/],
            ['Chrome', /(?:Chrome|CriOS)\/(\d{1,4})/],
            ['Safari', /Version\/(\d{1,4}).*Safari\//],
        ];
        let browser = '其他浏览器';
        for (const [name, pattern] of browsers) {
            const match = pattern.exec(ua);
            if (match) {
                browser = name + ' ' + match[1];
                break;
            }
        }
        const os = /Android/i.test(ua) ? 'Android'
            : /iPhone|iPad|iPod/i.test(ua) ? 'iOS'
            : /Windows/i.test(ua) ? 'Windows'
            : /Macintosh|Mac OS X/i.test(ua) ? 'macOS'
            : /CrOS/i.test(ua) ? 'ChromeOS'
            : /Linux/i.test(ua) ? 'Linux' : '其他系统';
        return browser + ' / ' + os;
    }

    function buildFeedbackUrl(ua, version) {
        const url = new URL(FEEDBACK_FORM_URL);
        for (const [question, value] of [['脚本版本', version], ['浏览器环境', feedbackEnvironment(ua)]]) {
            url.searchParams.set('prefill_' + question, value);
            url.searchParams.set('hide_' + question, '1');
        }
        return url.href;
    }

    function openFeedbackForm() {
        window.open(buildFeedbackUrl(navigator.userAgent || '', LOCAL_VERSION), '_blank', 'noopener,noreferrer');
    }

    function openConfigBackupImportModal() {
        closeConfigBackupImportModal();

        const overlay = document.createElement('div');
        overlay.id = BACKUP_OVERLAY_ID;
        overlay.dataset.fbeUi = '1';
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeConfigBackupImportModal();
        });

        const box = document.createElement('div');
        box.className = 'fbe-backup-box';
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-label', '导入脚本配置备份');

        const head = document.createElement('div');
        head.className = 'fbe-backup-head';
        const title = document.createElement('span');
        title.textContent = '📥 导入脚本配置备份（本地 JSON）';
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'fbe-plugin-mini-btn';
        closeBtn.textContent = '关闭';
        closeBtn.addEventListener('click', closeConfigBackupImportModal);
        head.append(title, closeBtn);

        const body = document.createElement('div');
        body.className = 'fbe-backup-body';

        const tip = document.createElement('div');
        tip.style.color = '#646a73';
        tip.textContent = '请选择本脚本导出的 .json 备份文件（或粘贴 JSON）。换电脑完整复刻建议选择「覆盖导入」，增量补充建议选择「合并导入」；导入前会自动校验版本与数据结构。';

        const fileRow = document.createElement('div');
        fileRow.style.cssText = 'display:flex;gap:8px;align-items:center;';
        const fileBtn = document.createElement('button');
        fileBtn.type = 'button';
        fileBtn.className = 'fbe-plugin-mini-btn';
        fileBtn.textContent = '选择 .json 备份文件';
        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = '.json,application/json';
        fileInput.hidden = true;
        fileBtn.addEventListener('click', () => fileInput.click());
        fileRow.append(fileBtn, fileInput);

        const textarea = document.createElement('textarea');
        textarea.className = 'fbe-backup-textarea';
        textarea.placeholder = '在此粘贴导出的 JSON 内容，或点击上方「选择 .json 备份文件」…';

        const summaryBox = document.createElement('div');
        summaryBox.className = 'fbe-backup-summary';
        summaryBox.textContent = '等待读取备份内容…';

        let parsedPayload = null;
        const refreshPreview = () => {
            const raw = textarea.value.trim();
            summaryBox.innerHTML = '';
            if (!raw) {
                parsedPayload = null;
                summaryBox.textContent = '等待读取备份内容…';
                mergeBtn.disabled = true;
                overwriteBtn.disabled = true;
                return;
            }
            const res = parseConfigBackupPayload(raw);
            if (!res.ok) {
                parsedPayload = null;
                summaryBox.style.color = '#d83931';
                summaryBox.textContent = res.error;
                mergeBtn.disabled = true;
                overwriteBtn.disabled = true;
                return;
            }
            parsedPayload = res.payload;
            summaryBox.style.color = '#1f2329';
            const sections = summarizeConfigBackup(parsedPayload);
            const metaLine = document.createElement('div');
            metaLine.style.fontWeight = '600';
            const scopeDesc = parsedPayload.includesBusinessData ? '完整备份（含业务相关数据）' : '仅偏好设置';
            metaLine.textContent = `检测到 ${sections.length} 类配置（${scopeDesc} · 版本：${parsedPayload.scriptVersion || '未知'} · 时间：${(parsedPayload.exportedAt || '').slice(0, 19).replace('T', ' ') || '未知'}）`;
            summaryBox.append(metaLine);
            for (const sec of sections) {
                const line = document.createElement('div');
                line.textContent = `· ${sec.label}：${sec.count} 项`;
                summaryBox.append(line);
            }
            mergeBtn.disabled = false;
            overwriteBtn.disabled = false;
        };

        fileInput.addEventListener('change', () => {
            const file = fileInput.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
                textarea.value = String(reader.result || '');
                refreshPreview();
            };
            reader.readAsText(file);
            fileInput.value = '';
        });
        textarea.addEventListener('input', refreshPreview);

        const actions = document.createElement('div');
        actions.className = 'fbe-backup-actions';
        const mergeBtn = document.createElement('button');
        mergeBtn.type = 'button';
        mergeBtn.className = 'fbe-plugin-mini-btn';
        mergeBtn.style.cssText = 'background:#3370ff;border-color:#3370ff;color:#fff;padding:5px 12px;';
        mergeBtn.textContent = '合并导入（推荐）';
        mergeBtn.disabled = true;
        mergeBtn.addEventListener('click', () => {
            if (!parsedPayload) return;
            applyImportedConfigBackup(parsedPayload, 'merge');
            closeConfigBackupImportModal();
        });

        const overwriteBtn = document.createElement('button');
        overwriteBtn.type = 'button';
        overwriteBtn.className = 'fbe-plugin-mini-btn is-remove';
        overwriteBtn.style.padding = '5px 12px';
        overwriteBtn.textContent = '覆盖导入';
        overwriteBtn.disabled = true;
        overwriteBtn.addEventListener('click', () => {
            if (!parsedPayload) return;
            applyImportedConfigBackup(parsedPayload, 'overwrite');
            closeConfigBackupImportModal();
        });
        actions.append(mergeBtn, overwriteBtn);

        body.append(tip, fileRow, textarea, summaryBox, actions);
        box.append(head, body);
        overlay.append(box);
        document.body.append(overlay);
    }

    // =========================================================================
    // Feature 5: 迷你浮动入口 + 独立开关 + 一键检查更新
    // =========================================================================

    let uiHandles = null;

    function createShortcutCheatSheet(root, onOpen, headerEl = null) {
        const savedPlatform = readStorage(SHORTCUT_PLATFORM_KEY, '');
        let platform = savedPlatform === 'mac' || savedPlatform === 'windows'
            ? savedPlatform
            : detectShortcutPlatform(navigator.platform || '', navigator.userAgent || '');
        let activeMode = 'shortcuts'; // 'shortcuts' | 'excel'
        let activeCategory = 'all';
        let activeExcelCategory = 'all';
        let query = '';
        let isOpen = false;

        const isAnyGuideEnabled = () => settings.shortcutCheatSheet === true || settings.excelMappingGuide === true;
        const normalizeMode = () => {
            if (activeMode === 'shortcuts' && settings.shortcutCheatSheet !== true && settings.excelMappingGuide === true) {
                activeMode = 'excel';
            } else if (activeMode === 'excel' && settings.excelMappingGuide !== true && settings.shortcutCheatSheet === true) {
                activeMode = 'shortcuts';
            }
        };

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fbe-shortcut-btn';
        btn.innerHTML = '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4.2" width="14" height="9.6" rx="2"/><path d="M5 7.5h.01M8 7.5h.01M11 7.5h.01M13 7.5h.01M5 10h8"/></svg>';
        btn.title = '快捷键速查 & Excel 对照（Alt + /）';
        btn.setAttribute('aria-label', '查看快捷键速查与 Excel 对照');
        btn.setAttribute('aria-expanded', 'false');

        const panel = document.createElement('div');
        panel.id = 'fbe-shortcut-panel';
        panel.className = 'fbe-shortcut-panel';
        panel.hidden = true;
        panel.setAttribute('data-fbe-ui', '1');
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', '多维表格快捷键与 Excel 对照');

        const header = document.createElement('div');
        header.className = 'fbe-shortcut-header';

        const modeSwitch = document.createElement('div');
        modeSwitch.className = 'fbe-shortcut-mode-switch';
        const modeButtons = new Map();
        for (const cfg of [{ key: 'shortcuts', label: '⌨ 快捷键' }, { key: 'excel', label: '📘 Excel 对照' }]) {
            const mbtn = document.createElement('button');
            mbtn.type = 'button';
            mbtn.className = 'fbe-shortcut-mode-btn';
            mbtn.dataset.modeKey = cfg.key;
            mbtn.textContent = cfg.label;
            mbtn.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                activeMode = cfg.key;
                query = '';
                searchInput.value = '';
                renderAll();
                placePanel();
            });
            modeButtons.set(cfg.key, mbtn);
            modeSwitch.append(mbtn);
        }

        const spacer = document.createElement('span');
        spacer.style.flex = '1';

        const platformSwitch = document.createElement('div');
        platformSwitch.className = 'fbe-shortcut-platform';
        const platformButtons = new Map();
        for (const cfg of [{ key: 'mac', label: 'Mac' }, { key: 'windows', label: 'Win' }]) {
            const pbtn = document.createElement('button');
            pbtn.type = 'button';
            pbtn.className = 'fbe-shortcut-platform-btn';
            pbtn.textContent = cfg.label;
            pbtn.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                platform = cfg.key;
                writeStorage(SHORTCUT_PLATFORM_KEY, platform);
                renderAll();
            });
            platformButtons.set(cfg.key, pbtn);
            platformSwitch.append(pbtn);
        }
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'fbe-shortcut-close';
        closeBtn.textContent = '×';
        closeBtn.title = '关闭';
        closeBtn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            close();
        });
        header.append(modeSwitch, spacer, platformSwitch, closeBtn);

        const searchWrap = document.createElement('div');
        searchWrap.className = 'fbe-shortcut-search-wrap';
        const searchInput = document.createElement('input');
        searchInput.type = 'search';
        searchInput.className = 'fbe-shortcut-search';
        searchInput.addEventListener('input', () => {
            query = searchInput.value || '';
            renderList();
        });
        searchWrap.append(searchInput);

        const tabsEl = document.createElement('div');
        tabsEl.className = 'fbe-shortcut-tabs';
        tabsEl.setAttribute('role', 'tablist');

        const listEl = document.createElement('div');
        listEl.className = 'fbe-shortcut-list';

        const footer = document.createElement('div');
        footer.className = 'fbe-shortcut-footer';

        panel.append(header, searchWrap, tabsEl, listEl, footer);
        root.append(panel);
        if (headerEl && headerEl.isConnected) {
            const menuTitle = headerEl.querySelector('.fbe-menu-title');
            if (menuTitle && menuTitle.parentElement === headerEl) menuTitle.insertAdjacentElement('afterend', btn);
            else headerEl.append(btn);
        } else {
            root.append(btn);
        }

        function renderKeyCombos(combos) {
            const wrap = document.createElement('span');
            wrap.className = 'fbe-shortcut-keys';
            combos.forEach((combo, comboIndex) => {
                if (comboIndex > 0) {
                    const or = document.createElement('span');
                    or.className = 'fbe-shortcut-or';
                    or.textContent = '或';
                    wrap.append(or);
                }
                const comboEl = document.createElement('span');
                comboEl.className = 'fbe-shortcut-combo';
                combo.forEach((key, keyIndex) => {
                    if (keyIndex > 0) {
                        const plus = document.createElement('span');
                        plus.className = 'fbe-shortcut-plus';
                        plus.textContent = '+';
                        comboEl.append(plus);
                    }
                    const kbd = document.createElement('kbd');
                    kbd.textContent = key;
                    comboEl.append(kbd);
                });
                wrap.append(comboEl);
            });
            return wrap;
        }

        function renderTabs() {
            tabsEl.innerHTML = '';
            const sourceCats = activeMode === 'excel' ? EXCEL_GUIDE_CATEGORIES : SHORTCUT_CATEGORIES;
            const currentCat = activeMode === 'excel' ? activeExcelCategory : activeCategory;
            const allCategories = [{ key: 'all', label: '全部' }, ...sourceCats];
            for (const cat of allCategories) {
                const tab = document.createElement('button');
                tab.type = 'button';
                tab.className = 'fbe-shortcut-tab';
                tab.setAttribute('role', 'tab');
                tab.setAttribute('aria-selected', String(currentCat === cat.key));
                tab.classList.toggle('is-active', currentCat === cat.key);
                tab.textContent = cat.label;
                tab.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (activeMode === 'excel') activeExcelCategory = cat.key;
                    else activeCategory = cat.key;
                    renderTabs();
                    renderList();
                });
                tabsEl.append(tab);
            }
        }

        function renderExcelList() {
            const items = filterExcelGuide(query, activeExcelCategory);
            if (items.length === 0) {
                const empty = document.createElement('div');
                empty.className = 'fbe-shortcut-empty';
                empty.textContent = '没有匹配的 Excel 对照项';
                listEl.append(empty);
                return;
            }
            for (const item of items) {
                const row = document.createElement('div');
                row.className = 'fbe-excel-row';

                const head = document.createElement('div');
                head.className = 'fbe-excel-head';
                const from = document.createElement('span');
                from.className = 'fbe-excel-from';
                from.textContent = item.excel;
                const arrow = document.createElement('span');
                arrow.className = 'fbe-excel-arrow';
                arrow.textContent = '→';
                const to = document.createElement('span');
                to.className = 'fbe-excel-to';
                to.textContent = item.bitable;
                head.append(from, arrow, to);

                const pathEl = document.createElement('div');
                pathEl.className = 'fbe-excel-path';
                pathEl.textContent = `路径：${item.path}`;

                row.append(head, pathEl);

                if (item.tip) {
                    const tipEl = document.createElement('div');
                    tipEl.className = 'fbe-excel-tip';
                    tipEl.textContent = `提示：${item.tip}`;
                    row.append(tipEl);
                }

                if (item.locateKey || item.docUrl) {
                    const actions = document.createElement('div');
                    actions.className = 'fbe-excel-actions';
                    if (item.locateKey) {
                        const locBtn = document.createElement('button');
                        locBtn.type = 'button';
                        locBtn.className = 'fbe-excel-action-btn';
                        locBtn.textContent = '定位入口';
                        locBtn.addEventListener('click', (event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            const ok = locateBitableEntry(item.locateKey);
                            showFbeToast(ok ? '已高亮对应功能入口' : '当前界面暂未找到对应入口，请按路径操作');
                        });
                        actions.append(locBtn);
                    }
                    if (item.docUrl) {
                        const link = document.createElement('a');
                        link.className = 'fbe-excel-doc-link';
                        link.href = item.docUrl;
                        link.target = '_blank';
                        link.rel = 'noopener noreferrer';
                        link.textContent = '官方说明 ↗';
                        actions.append(link);
                    }
                    row.append(actions);
                }

                listEl.append(row);
            }
        }

        function renderList() {
            listEl.innerHTML = '';
            if (activeMode === 'excel') {
                renderExcelList();
                return;
            }
            const items = filterBitableShortcuts(query, activeCategory, platform);
            if (items.length === 0) {
                const empty = document.createElement('div');
                empty.className = 'fbe-shortcut-empty';
                empty.textContent = '没有匹配的快捷键';
                listEl.append(empty);
                return;
            }
            for (const item of items) {
                const row = document.createElement('div');
                row.className = 'fbe-shortcut-row';
                const main = document.createElement('div');
                main.className = 'fbe-shortcut-main';
                const actionEl = document.createElement('div');
                actionEl.className = 'fbe-shortcut-action';
                actionEl.textContent = item.action;
                main.append(actionEl);
                if (item.note) {
                    const noteEl = document.createElement('div');
                    noteEl.className = 'fbe-shortcut-note';
                    noteEl.textContent = item.note;
                    main.append(noteEl);
                }
                const keysEl = renderKeyCombos(getShortcutCombos(item, platform));
                row.append(main, keysEl);
                listEl.append(row);
            }
        }

        function renderAll() {
            normalizeMode();
            modeButtons.get('shortcuts').hidden = settings.shortcutCheatSheet !== true;
            modeButtons.get('excel').hidden = settings.excelMappingGuide !== true;
            for (const [key, mbtn] of modeButtons) {
                mbtn.classList.toggle('is-active', activeMode === key);
                mbtn.setAttribute('aria-pressed', String(activeMode === key));
            }
            platformSwitch.hidden = activeMode !== 'shortcuts';
            for (const [key, pbtn] of platformButtons) {
                pbtn.classList.toggle('is-active', platform === key);
                pbtn.setAttribute('aria-pressed', String(platform === key));
            }
            if (activeMode === 'excel') {
                searchInput.placeholder = '搜索 Excel 术语，如：VLOOKUP、Sheet、透视表、冻结、前导零';
                searchInput.setAttribute('aria-label', '搜索 Excel 功能对照');
                footer.textContent = '从 Excel 迁移到多维表格速查 · Alt + / 可随时开关';
            } else {
                searchInput.placeholder = '搜索操作或快捷键，例如：复制、查找、Ctrl + F';
                searchInput.setAttribute('aria-label', '搜索快捷键');
                footer.textContent = '按官方帮助中心整理 · 按 Alt + / 可随时打开或关闭';
            }
            renderTabs();
            renderList();
        }

        function placePanel() {
            if (panel.hidden) return;
            const vw = window.innerWidth || 1280;
            const vh = window.innerHeight || 800;
            const rr = root.getBoundingClientRect();
            const pw = panel.offsetWidth || 480;
            const ph = panel.offsetHeight || 460;
            const gap = 8;
            let left = rr.left - gap - pw;
            let top = rr.bottom - ph;
            if (left < gap) left = rr.right + gap;
            if (left + pw > vw - gap) left = Math.max(gap, vw - pw - gap);
            top = clamp(top, vh - ph - gap);
            if (top < gap) top = gap;
            panel.style.left = `${Math.round(left)}px`;
            panel.style.top = `${Math.round(top)}px`;
        }

        function open(preferredMode = '') {
            if (!isAnyGuideEnabled()) return;
            if (preferredMode === 'excel' && settings.excelMappingGuide === true) activeMode = 'excel';
            else if (preferredMode === 'shortcuts' && settings.shortcutCheatSheet === true) activeMode = 'shortcuts';
            normalizeMode();
            if (typeof onOpen === 'function') onOpen();
            panel.hidden = false;
            isOpen = true;
            btn.setAttribute('aria-expanded', 'true');
            renderAll();
            placePanel();
        }

        function close() {
            if (!isOpen && panel.hidden) return;
            panel.hidden = true;
            isOpen = false;
            btn.setAttribute('aria-expanded', 'false');
        }

        function toggle() {
            if (isOpen) close();
            else open();
        }

        btn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            toggle();
        });

        document.addEventListener('pointerdown', (event) => {
            if (!isOpen) return;
            if (!root.contains(event.target) && !btn.contains(event.target)) close();
        }, true);

        document.addEventListener('keydown', (event) => {
            if (event.altKey && !event.ctrlKey && !event.metaKey && (event.code === 'Slash' || event.key === '/' || event.key === '÷')) {
                if (!isAnyGuideEnabled()) return;
                if (isEditableKeyboardTarget(event.target)) return;
                event.preventDefault();
                event.stopPropagation();
                toggle();
                return;
            }
            if (event.key === 'Escape' && isOpen) {
                event.preventDefault();
                event.stopPropagation();
                close();
            }
        }, true);

        window.addEventListener('resize', placePanel);
        window.addEventListener('scroll', placePanel, true);

        return {
            button: btn,
            panel,
            open,
            close,
            toggle,
            reposition: placePanel,
            render: () => {
                btn.hidden = !isAnyGuideEnabled();
                if (!isAnyGuideEnabled()) close();
                if (isOpen) renderAll();
            },
        };
    }

    function formatSavedViewTimestamp(ts) {
        const num = Number(ts);
        if (!Number.isFinite(num) || num <= 0) return '已保存';
        const d = new Date(num);
        if (Number.isNaN(d.getTime())) return '已保存';
        const pad = (n) => String(n).padStart(2, '0');
        return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    function renderWorkStateSnapshotList(listEl) {
        const items = getCurrentViewSettingsList();
        listEl.innerHTML = '';
        if (items.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'fbe-marks-note';
            empty.textContent = '还没有保存视图。先在「当前视图」调好内容，点「保存当前视图」。';
            listEl.append(empty);
            return items;
        }
        for (const entry of items) {
            const displayName = formatSavedViewTimestamp(entry.createdAt);
            const row = document.createElement('div');
            row.className = 'fbe-ws-item';
            const top = document.createElement('div');
            top.className = 'fbe-ws-row-top';
            const nameEl = document.createElement('span');
            nameEl.className = 'fbe-ws-name';
            nameEl.textContent = displayName;
            nameEl.title = `保存于 ${displayName}`;
            const acts = document.createElement('span');
            acts.className = 'fbe-plugin-item-actions';
            const applyBtn = document.createElement('button');
            applyBtn.type = 'button';
            applyBtn.className = 'fbe-plugin-mini-btn';
            applyBtn.textContent = '应用';
            applyBtn.title = '应用此保存视图，应用前会自动记录上一版以便撤销';
            applyBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                applyViewSettingEntry(entry);
            });
            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'fbe-plugin-mini-btn is-remove';
            delBtn.textContent = '删除';
            delBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                const prevMap = { ...workStateSnapshotsMap };
                const listNext = items.filter(i => i.id !== entry.id);
                const prevList = items.slice();
                setCurrentViewSettingsList(listNext);
                showFbeToast(`已删除保存视图「${displayName}」`, 6500, {
                    label: displayName,
                    restore: () => {
                        const key = getCurrentViewSettingsKey();
                        if (key) saveWorkStateSnapshotsMap({ ...workStateSnapshotsMap, [key]: prevList });
                        else saveWorkStateSnapshotsMap(prevMap);
                    },
                });
            });
            acts.append(applyBtn, delBtn);
            top.append(nameEl, acts);

            const detailWrap = document.createElement('div');
            detailWrap.className = 'fbe-ws-detail';
            const detail = buildViewStateDetail(entry.state, entry.fieldNames);
            const conjunction = entry.state?.filterInfo?.conjunction === 'or' ? '（满足任一）' : '（满足全部）';
            let shownCount = 0;
            if (detail.filterLines.length > 0) {
                appendViewDetailLine(detailWrap, '筛选', `${detail.filterLines.join('；')}${conjunction}`);
                shownCount += 1;
            }
            if (detail.groupLines.length > 0) {
                appendViewDetailLine(detailWrap, '分组', detail.groupLines.join('；'));
                shownCount += 1;
            }
            if (detail.sortLines.length > 0) {
                appendViewDetailLine(detailWrap, '排序', detail.sortLines.join('；'));
                shownCount += 1;
            }
            if (detail.rowHeightLevel != null && Number(detail.rowHeightLevel) !== 1) {
                appendViewDetailLine(detailWrap, '行高', `等级 ${detail.rowHeightLevel}`);
                shownCount += 1;
            }
            if (detail.frozenColCount != null && Number(detail.frozenColCount) > 1) {
                appendViewDetailLine(detailWrap, '冻结列', `冻结 ${detail.frozenColCount} 列`);
                shownCount += 1;
            }
            if (shownCount === 0) {
                appendViewDetailLine(detailWrap, '内容', '默认视图');
            }
            row.append(top, detailWrap);

            const report = lastWorkStateApplyReports.get(entry.id);
            if (report && Array.isArray(report.failed) && report.failed.length > 0) {
                const errRow = document.createElement('div');
                errRow.style.cssText = 'display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-top:3px;font-size:10px;color:#d83931;';
                const errLbl = document.createElement('span');
                errLbl.textContent = `未生效：${report.failed.map(f => f.label).join('、')}`;
                errRow.append(errLbl);
                row.append(errRow);
            }
            listEl.append(row);
        }
        return items;
    }

    function createWorkStateQuickPanel(root, onOpen) {
        let isOpen = false;
        if (typeof document.querySelectorAll === 'function') {
            for (const stale of document.querySelectorAll('.fbe-ws-fab-btn')) stale.remove();
        }

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fbe-ws-fab-btn';
        btn.title = '视图设置（保存/应用个人视图存档，或应用到全局）';
        btn.setAttribute('aria-label', '打开视图设置面板');
        btn.setAttribute('aria-expanded', 'false');
        dockedWorkStateButton = btn;

        const iconWrap = document.createElement('span');
        iconWrap.className = 'fbe-ws-fab-icon';
        iconWrap.setAttribute('aria-hidden', 'true');
        iconWrap.innerHTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><line x1="2.5" y1="4.5" x2="13.5" y2="4.5"/><circle cx="5.5" cy="4.5" r="1.6" fill="currentColor"/><line x1="2.5" y1="8" x2="13.5" y2="8"/><circle cx="10.5" cy="8" r="1.6" fill="currentColor"/><line x1="2.5" y1="11.5" x2="13.5" y2="11.5"/><circle cx="6.5" cy="11.5" r="1.6" fill="currentColor"/></svg>';

        const btnLabel = document.createElement('span');
        btnLabel.className = 'fbe-ws-fab-label';
        btnLabel.textContent = '视图设置';

        const caretWrap = document.createElement('span');
        caretWrap.className = 'fbe-ws-fab-caret';
        caretWrap.setAttribute('aria-hidden', 'true');
        caretWrap.innerHTML = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5L6 7.5L9 4.5"/></svg>';

        btn.append(iconWrap, btnLabel, caretWrap);

        const panel = document.createElement('div');
        panel.id = 'fbe-ws-quick-panel';
        panel.className = 'fbe-ws-quick-panel';
        panel.hidden = true;
        panel.setAttribute('data-fbe-ui', '1');
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', '视图设置');

        const head = document.createElement('div');
        head.className = 'fbe-ws-head';
        const titleEl = document.createElement('span');
        titleEl.className = 'fbe-ws-title';
        titleEl.textContent = '🎛 视图设置';

        const headActs = document.createElement('span');
        headActs.className = 'fbe-ws-quick-actions';
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'fbe-ws-quick-close';
        closeBtn.textContent = '×';
        closeBtn.title = '关闭';
        closeBtn.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            close();
        });
        headActs.append(closeBtn);
        head.append(titleEl, headActs);

        const currentBlock = document.createElement('div');
        currentBlock.className = 'fbe-ws-current';
        const currentTitle = document.createElement('div');
        currentTitle.className = 'fbe-ws-saved-title';
        const currentTitleText = document.createElement('span');
        currentTitleText.textContent = '当前视图';
        const currentStatus = document.createElement('span');
        currentStatus.className = 'fbe-ws-current-status';
        currentTitle.append(currentTitleText, currentStatus);
        const currentActions = document.createElement('div');
        currentActions.className = 'fbe-ws-actions';
        const saveViewBtn = document.createElement('button');
        saveViewBtn.type = 'button';
        saveViewBtn.className = 'fbe-plugin-mini-btn';
        saveViewBtn.style.cssText = 'background:#3370ff;border-color:#3370ff;color:#fff;';
        saveViewBtn.textContent = '保存当前视图';
        saveViewBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const res = captureCurrentWorkStateSnapshot();
            showFbeToast(res.message);
            render();
        });
        const globalBtn = document.createElement('button');
        globalBtn.type = 'button';
        globalBtn.className = 'fbe-plugin-mini-btn';
        globalBtn.style.cssText = 'border-color:#d83931;color:#d83931;';
        globalBtn.textContent = '应用到全局';
        globalBtn.title = '将当前视图保存为公共视图，同步给所有协作者';
        globalBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            applyCurrentViewToGlobal();
        });
        const undoBtn = document.createElement('button');
        undoBtn.type = 'button';
        undoBtn.className = 'fbe-plugin-mini-btn';
        undoBtn.textContent = '撤销';
        undoBtn.title = '撤销到应用前的上一版视图（本次会话有效）';
        undoBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            applyUndoViewSnapshot();
        });
        currentActions.append(saveViewBtn, globalBtn, undoBtn);
        currentBlock.append(currentTitle, currentActions);

        const savedHead = document.createElement('div');
        savedHead.className = 'fbe-ws-saved-title';
        const savedLabel = document.createElement('span');
        savedLabel.textContent = '保存视图';
        savedLabel.className = 'fbe-ws-saved-label';
        savedHead.append(savedLabel);

        const listEl = document.createElement('div');
        listEl.className = 'fbe-ws-list';

        panel.append(head, currentBlock, savedHead, listEl);
        root.append(panel);
        mountWorkStateQuickButton(btn);

        function placePanel() {
            if (panel.hidden) return;
            const vw = window.innerWidth || 1280;
            const vh = window.innerHeight || 800;
            const rr = btn.getBoundingClientRect();
            const pw = panel.offsetWidth || 340;
            const ph = panel.offsetHeight || 360;
            const gap = 8;
            const maxLeft = Math.max(gap, vw - pw - gap);
            const left = Math.min(Math.max(rr.left, gap), maxLeft);
            let top = rr.bottom + gap;
            if (top + ph > vh - gap) top = rr.top - gap - ph;
            top = Math.min(Math.max(top, gap), Math.max(gap, vh - ph - gap));
            panel.style.left = `${Math.round(left)}px`;
            panel.style.top = `${Math.round(top)}px`;
        }

        function syncCurrentStatus() {
            syncCurrentViewGlobalState();
            lastSyncedGlobalSavedState = currentViewGlobalSaved;
            currentStatus.textContent = currentViewGlobalSaved ? '已保存全局' : '仅个人可见';
            currentStatus.classList.toggle('is-global', currentViewGlobalSaved);
            globalBtn.hidden = currentViewGlobalSaved;
            undoBtn.hidden = currentViewGlobalSaved;
            btn.classList.toggle('is-unsaved', !currentViewGlobalSaved);
            btn.title = currentViewGlobalSaved
                ? '视图设置（当前已保存全局，点击保存或切换视图存档）'
                : '视图设置（当前有仅个人可见的调整，点击保存/应用到全局/撤销）';
        }

        function render() {
            const enabled = settings.workStateSnapshots === true;
            btn.hidden = !enabled;
            if (!enabled) {
                close();
                return;
            }
            mountWorkStateQuickButton(btn);
            syncCurrentStatus();
            if (isOpen) {
                renderWorkStateSnapshotList(listEl);
                placePanel();
            }
        }

        function open() {
            if (settings.workStateSnapshots !== true) return;
            syncFeishuPageTheme();
            if (typeof onOpen === 'function') onOpen();
            panel.hidden = false;
            isOpen = true;
            btn.classList.add('is-open');
            btn.setAttribute('aria-expanded', 'true');
            render();
        }

        function close() {
            if (!isOpen && panel.hidden) return;
            panel.hidden = true;
            isOpen = false;
            btn.classList.remove('is-open');
            btn.setAttribute('aria-expanded', 'false');
        }

        function toggle() {
            if (isOpen) close();
            else open();
        }

        btn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            toggle();
        });

        document.addEventListener('pointerdown', (event) => {
            if (!isOpen) return;
            if (!root.contains(event.target) && !btn.contains(event.target)) close();
        }, true);

        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && isOpen) {
                event.preventDefault();
                event.stopPropagation();
                close();
            }
        }, true);

        window.addEventListener('resize', placePanel);
        window.addEventListener('scroll', placePanel, true);

        return { button: btn, panel, open, close, toggle, reposition: placePanel, render };
    }

    function mountLauncherUI() {
        if (window.top !== window.self) return;
        if (document.getElementById(UI_ROOT_ID)) return;
        ensureStyles();

        const BRAND_SPARKLE_SVG = '<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M10 1.6l1.7 5.2 5.2 1.7-5.2 1.7L10 15.4l-1.7-5.2-5.2-1.7 5.2-1.7z"/><path d="M15.8 12.6l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" opacity=".82"/></svg>';
        const FEATURE_ICON_SVGS = {
            viewGuard: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2.2l5.8 2.2v4.3c0 3.7-2.5 6.4-5.8 7.2-3.3-.8-5.8-3.5-5.8-7.2V4.4z"/><path d="M6.6 9.1l1.7 1.7 3.3-3.4"/></svg>',
            autoSavePersonalViewOnLeave: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.4 3.4h8.6l2.6 2.6v8.6a1.4 1.4 0 0 1-1.4 1.4H4.8a1.4 1.4 0 0 1-1.4-1.4z"/><path d="M6.2 3.4v3.4h4.8V3.4"/><path d="M6.5 11.8l1.8 1.8 3.4-3.4"/></svg>',
            filterSnapshots: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2.8 3.8h12.4l-4.8 5.4v4.2l-2.8 1.5V9.2z"/></svg>',
            filterOnlyVisibleFields: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9s2.7-4.5 7-4.5S16 9 16 9s-2.7 4.5-7 4.5S2 9 2 9z"/><circle cx="9" cy="9" r="2.1"/></svg>',
            textHoverPreview: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.6" y="3.4" width="12.8" height="11.2" rx="2.2"/><path d="M5.6 7h6.8M5.6 10.6h4.2"/></svg>',
            disableMentionNotify: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 11.4c-.7-.8-1-2.1-1-3.4a2.8 2.8 0 0 0-5-1.7M4.5 8c0 2.5-.9 3.8-1.5 4.5h9.5"/><path d="M7.6 14.4a1.6 1.6 0 0 0 2.8 0"/><path d="M2.6 2.6l12.8 12.8"/></svg>',
            fieldConfigOnlyVisible: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h12M3 9h12M3 13h7"/><circle cx="13.2" cy="13" r="1.8"/></svg>',
            recentPeopleFirst: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.4" cy="6.2" r="2.6"/><path d="M2.8 14.4a4.6 4.6 0 0 1 9.2 0"/><path d="M13.6 4.2l.7 1.5 1.7.2-1.2 1.2.3 1.7-1.5-.8-1.5.8.3-1.7-1.2-1.2 1.7-.2z"/></svg>',
            fieldTypeAssistant: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2.4l1.4 3.8L14.2 7.6l-3.8 1.4L9 12.8 7.6 9 3.8 7.6l3.8-1.4z"/><path d="M14 12.4l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/></svg>',
            recordMarks: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 2.8h8v12.4L9 12.4l-4 2.8z"/></svg>',
            cellColorMarks: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2.5a6.5 6.5 0 1 0 0 13c1 0 1.7-.7 1.7-1.6 0-.5-.2-.9-.5-1.2-.3-.3-.4-.6-.4-1 0-.9.7-1.6 1.6-1.6h1.3A2.8 2.8 0 0 0 15.5 7.3C15.5 4.6 12.6 2.5 9 2.5z"/><circle cx="6.2" cy="7.6" r=".8" fill="currentColor"/><circle cx="9.2" cy="5.8" r=".8" fill="currentColor"/><circle cx="12.2" cy="7.4" r=".8" fill="currentColor"/></svg>',
            workStateSnapshots: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5.2h12M3 9h12M3 12.8h12"/><circle cx="6.3" cy="5.2" r="1.5" fill="currentColor"/><circle cx="11.7" cy="9" r="1.5" fill="currentColor"/><circle cx="7.4" cy="12.8" r="1.5" fill="currentColor"/></svg>',
            configBackup: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2.8v7.8M6.2 7.8L9 10.6l2.8-2.8"/><path d="M3.2 12v2.1a1.2 1.2 0 0 0 1.2 1.2h9.2a1.2 1.2 0 0 0 1.2-1.2V12"/></svg>',
            pluginFavorites: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2.6l1.9 3.9 4.3.6-3.1 3 .7 4.3L9 12.3l-3.8 2.1.7-4.3-3.1-3 4.3-.6z"/></svg>',
            shortcutCheatSheet: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4.2" width="14" height="9.6" rx="2"/><path d="M5 7.5h.01M8 7.5h.01M11 7.5h.01M13 7.5h.01M5 10h8"/></svg>',
            excelMappingGuide: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.6" y="3" width="12.8" height="12" rx="2"/><path d="M2.6 7.2h12.8M7 7.2v7.8"/></svg>',
            impactScopeHints: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="9" r="6.4"/><path d="M9 8.2v3.6M9 5.9h.01"/></svg>',
            recordDetailEnhance: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.8" y="3" width="12.4" height="12" rx="2"/><path d="M5.8 6.8h6.4M5.8 9.6h6.4M5.8 12.4h3.8"/></svg>',
            globalCommandSearch: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="4.8"/><path d="M11.6 11.6l3.4 3.4"/></svg>',
            schemaExport: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="8.6" height="8.6" rx="1.8"/><path d="M4.2 12H3.8a1.4 1.4 0 0 1-1.4-1.4V3.8a1.4 1.4 0 0 1 1.4-1.4h6.8A1.4 1.4 0 0 1 12 3.8v.4"/></svg>',
            schemaDiff: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5.2 3.2v11.6M12.8 3.2v11.6"/><circle cx="5.2" cy="6.2" r="1.6" fill="currentColor"/><circle cx="12.8" cy="11.8" r="1.6" fill="currentColor"/><path d="M6.8 6.2h2.4a2 2 0 0 1 2 2v2"/></svg>',
        };
        const CATEGORY_FALLBACK_SVGS = {
            view: FEATURE_ICON_SVGS.filterSnapshots,
            field: FEATURE_ICON_SVGS.fieldConfigOnlyVisible,
            personal: FEATURE_ICON_SVGS.recordMarks,
            plugins: FEATURE_ICON_SVGS.pluginFavorites,
            tools: FEATURE_ICON_SVGS.globalCommandSearch,
            pro: FEATURE_ICON_SVGS.schemaDiff,
        };
        function getFeatureIconSvg(item) {
            return FEATURE_ICON_SVGS[item.key] || CATEGORY_FALLBACK_SVGS[item.category] || BRAND_SPARKLE_SVG;
        }

        const root = document.createElement('div');
        root.id = UI_ROOT_ID;
        root.setAttribute('data-fbe-ui', '1');

        const launcher = document.createElement('button');
        launcher.type = 'button';
        launcher.className = 'fbe-launcher-btn';
        launcher.innerHTML = `<span class="fbe-launcher-ico" aria-hidden="true">${BRAND_SPARKLE_SVG}</span><span class="fbe-launcher-label">小助手</span><span class="fbe-launcher-dot" aria-hidden="true"></span>`;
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

        const appIcon = document.createElement('span');
        appIcon.className = 'fbe-menu-app-icon';
        appIcon.setAttribute('aria-hidden', 'true');
        appIcon.innerHTML = BRAND_SPARKLE_SVG;

        const headerMeta = document.createElement('div');
        headerMeta.className = 'fbe-menu-header-meta';

        const titleRow = document.createElement('div');
        titleRow.className = 'fbe-menu-title-row';

        const title = document.createElement('span');
        title.className = 'fbe-menu-title';
        title.textContent = '多维表增强助手';

        const versionTag = document.createElement('span');
        versionTag.className = 'fbe-version-tag';
        versionTag.textContent = `v${LOCAL_VERSION}`;

        let editingDefaults = false;
        function makeSwitch(label, action) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'fbe-feature-pill fbe-scope-switch';
            btn.setAttribute('role', 'switch');
            btn.setAttribute('aria-label', label);
            btn.addEventListener('click', action);
            return btn;
        }
        const defaultControl = document.createElement('span');
        defaultControl.className = 'fbe-default-control';
        const defaultSwitch = makeSwitch('新表默认开启', () =>
            changeProfile(true, { enabled: !basePreferences.defaults.enabled }));
        defaultSwitch.title = '仅影响今后首次打开的多维表';
        const editDefaults = document.createElement('button');
        editDefaults.type = 'button';
        editDefaults.className = 'fbe-default-edit';
        const sliders = '<svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2 6h16M2 14h16M7 3v6m6 2v6"/></svg>';
        editDefaults.addEventListener('click', () => {
            editingDefaults = !editingDefaults;
            renderMenu();
        });
        defaultControl.append('新表默认开启', defaultSwitch, editDefaults);
        titleRow.append(title, defaultControl);

        const scope = document.createElement('div');
        scope.className = 'fbe-scope';
        const info = document.createElement('div');
        info.className = 'fbe-scope-info';
        const scopeName = document.createElement('b');
        const scopeHint = document.createElement('small');
        info.append(scopeName, scopeHint);
        const master = makeSwitch('在整份多维表启用助手', () =>
            changeProfile(false, { enabled: !currentProfile.enabled }));
        scope.append(info, master);
        const paused = document.createElement('div');
        paused.className = 'fbe-paused';
        const pausedHeading = document.createElement('b');
        pausedHeading.textContent = '整份多维表已暂停增强';
        const pausedHint = document.createElement('p');
        const resume = document.createElement('button');
        resume.type = 'button';
        resume.textContent = '重新开启';
        resume.addEventListener('click', () => changeProfile(false, { enabled: true }));
        paused.append(pausedHeading, pausedHint, resume);
        function updateBaseTitle() {
            const name = editingDefaults ? '新表默认功能' :
                cleanText(document.title).replace(/\s*[-–—|]\s*飞书.*$/, '') || '当前多维表';
            if (scopeName.textContent !== name) scopeName.textContent = scopeName.title = name;
        }

        const subtitle = document.createElement('div');
        subtitle.className = 'fbe-menu-subtitle';
        subtitle.textContent = '点击功能名直接使用 · 右侧开关控制启用';

        headerMeta.append(titleRow, subtitle);
        header.append(appIcon, headerMeta);

        const menuBody = document.createElement('div');
        menuBody.className = 'fbe-menu-body';

        const tabBar = document.createElement('div');
        tabBar.className = 'fbe-tabs';
        tabBar.setAttribute('role', 'tablist');
        tabBar.setAttribute('aria-label', '功能分类');

        const featureButtons = new Map();
        const tabButtons = new Map();
        const tabPanels = new Map();
        const sectionCounts = new Map();
        const groupCounts = new Map();
        const groupRefs = new Map();
        let pluginCard = null;
        let shortcutHandles = null;
        let workStateQuickHandles = null;
        let activeTabKey = FEATURE_CATEGORIES[0]?.key || 'view';

        function openFeatureFromLabel(item, rowEl) {
            if (settings[item.key] !== true) {
                showFbeToast(`「${item.label}」当前已关闭，请点击右侧开关启用`);
                return;
            }
            if (item.key === 'shortcutCheatSheet') {
                setMenuOpen(false);
                shortcutHandles?.open?.('shortcuts');
                return;
            }
            if (item.key === 'excelMappingGuide') {
                setMenuOpen(false);
                shortcutHandles?.open?.('excel');
                return;
            }
            if (item.key === 'workStateSnapshots') {
                setMenuOpen(false);
                workStateQuickHandles?.open?.();
                return;
            }
            if (item.key === 'globalCommandSearch') {
                setMenuOpen(false);
                openGlobalCommandSearch();
                return;
            }
            if (item.key === 'filterSnapshots') {
                setMenuOpen(false);
                openFilterPanelFromChip();
                return;
            }
            const panelEl = rowEl?.closest?.('.fbe-tab-panel') || tabPanels.get(item.category);
            const nextCard = panelEl?.querySelector?.(`[data-card-for="${item.key}"]`) || rowEl?.nextElementSibling;
            if (nextCard && !nextCard.hidden && typeof nextCard.scrollIntoView === 'function') {
                nextCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                return;
            }
            showFbeToast(`「${item.label}」已开启：${item.hint}`);
        }

        function createFeatureButton(item) {
            const row = document.createElement('div');
            row.className = 'fbe-feature-btn';
            row.dataset.featureKey = item.key;

            const iconEl = document.createElement('span');
            iconEl.className = `fbe-feature-icon cat-${item.iconTone || item.category || 'tools'}`;
            iconEl.setAttribute('aria-hidden', 'true');
            iconEl.innerHTML = getFeatureIconSvg(item);

            const mainBtn = document.createElement('button');
            mainBtn.type = 'button';
            mainBtn.className = 'fbe-feature-main';
            mainBtn.title = `点击使用「${item.label}」（停用请点右侧开关）`;

            const textWrap = document.createElement('span');
            textWrap.className = 'fbe-feature-text';

            const nameEl = document.createElement('span');
            nameEl.className = 'fbe-feature-name';
            nameEl.textContent = item.label;

            const hintEl = document.createElement('span');
            hintEl.className = 'fbe-feature-hint';
            hintEl.textContent = item.hint;

            textWrap.append(nameEl, hintEl);
            mainBtn.append(textWrap);
            mainBtn.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                if (editingDefaults) pill.click();
                else openFeatureFromLabel(item, row);
            });

            const pill = document.createElement('button');
            pill.type = 'button';
            pill.className = 'fbe-feature-pill';
            pill.setAttribute('role', 'switch');
            pill.setAttribute('aria-label', `开关「${item.label}」`);
            pill.title = '点击开启';
            pill.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                if (editingDefaults) changeProfile(true, { flags: { [item.key]: !basePreferences.defaults.flags[item.key] } });
                else updateSettings({ [item.key]: !settings[item.key] });
            });

            row.append(iconEl, mainBtn, pill);

            featureButtons.set(item.key, { btn: row, mainBtn, pill });
            return row;
        }

        function createPluginFavoritesCard() {
            const card = document.createElement('div');
            card.className = 'fbe-plugin-card';

            const cardHead = document.createElement('div');
            cardHead.className = 'fbe-ws-head';

            const cardTitle = document.createElement('div');
            cardTitle.className = 'fbe-plugin-card-title';
            cardTitle.textContent = '📌 插件收藏置顶';

            const openPanelBtn = document.createElement('button');
            openPanelBtn.type = 'button';
            openPanelBtn.className = 'fbe-plugin-open-btn';
            openPanelBtn.textContent = '打开插件';
            openPanelBtn.title = '直接展开飞书右侧「插件」面板';
            openPanelBtn.addEventListener('click', async (event) => {
                event.preventDefault();
                event.stopPropagation();
                setMenuOpen(false);
                const res = await ensurePluginPanelOpen();
                if (res && res.open) {
                    showFbeToast('已打开飞书「插件」面板，点击「☆ 收藏」即可添加');
                } else {
                    showFbeToast('未检测到飞书「插件」按钮，请在页面右侧栏或顶部工具栏手动打开');
                }
            });

            cardHead.append(cardTitle, openPanelBtn);

            const listEl = document.createElement('div');
            listEl.className = 'fbe-plugin-list';

            const hintEl = document.createElement('div');
            hintEl.className = 'fbe-plugin-hint';
            hintEl.textContent = '点右上角「打开插件」即可展开飞书插件面板；在插件旁点「☆ 收藏」会固定在「最近使用」最上方，仅保存在本地浏览器。';

            const pluginStatusEl = document.createElement('div');
            pluginStatusEl.className = 'fbe-plugin-status';
            pluginStatusEl.setAttribute('role', 'status');

            function setPluginStatus(message) {
                pluginStatusEl.textContent = message || '';
            }

            async function launchFavoriteFromCard(favorite) {
                setMenuOpen(false);
                showFbeToast(`正在打开插件「${favorite.name}」…`);
                const res = await openFavoritePlugin(favorite);
                if (res === 'opened') showFbeToast(`已打开插件「${favorite.name}」`);
                else if (res === 'closed') showFbeToast(`已关闭插件「${favorite.name}」`);
                else if (res === 'busy') showFbeToast('正在切换插件，请稍候…');
                else if (res === 'panel-closed') showFbeToast('未能自动展开飞书插件面板，请手动点开右侧「插件」面板');
                else showFbeToast(`未在插件面板中找到「${favorite.name}」`);
            }

            function renderPluginFavorites() {
                listEl.innerHTML = '';
                if (pluginFavorites.length === 0) {
                    const empty = document.createElement('div');
                    empty.className = 'fbe-plugin-empty';
                    empty.textContent = '还没有收藏插件，点上方「打开插件」前往插件面板点「☆ 收藏」添加';
                    listEl.append(empty);
                    return;
                }
                pluginFavorites.forEach((favorite, index) => {
                    const row = document.createElement('div');
                    row.className = 'fbe-plugin-item';
                    row.dataset.pluginName = favorite.name;

                    const main = document.createElement('span');
                    main.className = 'fbe-plugin-item-main is-clickable';
                    main.title = `点击直接打开插件「${favorite.name}」`;
                    const iconEl = createPluginIconVisual(favorite, 'fbe-plugin-item');
                    const nameEl = document.createElement('span');
                    nameEl.className = 'fbe-plugin-name';
                    nameEl.textContent = favorite.name;
                    main.append(iconEl, nameEl);
                    main.addEventListener('click', (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        launchFavoriteFromCard(favorite);
                    });

                    const actions = document.createElement('span');
                    actions.className = 'fbe-plugin-item-actions';

                    const openBtn = document.createElement('button');
                    openBtn.type = 'button';
                    openBtn.className = 'fbe-plugin-mini-btn';
                    openBtn.textContent = '打开';
                    openBtn.title = `打开插件「${favorite.name}」`;
                    openBtn.addEventListener('click', (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        launchFavoriteFromCard(favorite);
                    });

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

                    const removeBtn = document.createElement('button');
                    removeBtn.type = 'button';
                    removeBtn.className = 'fbe-plugin-mini-btn is-remove';
                    removeBtn.textContent = '移除';
                    removeBtn.title = '取消收藏';
                    removeBtn.addEventListener('click', (event) => {
                        event.stopPropagation();
                        const result = togglePluginFavorite(pluginFavorites, favorite.name);
                        savePluginFavorites(result.list);
                        setPluginStatus(`已取消收藏「${favorite.name}」`);
                    });

                    actions.append(openBtn, upBtn, downBtn, removeBtn);
                    row.append(main, actions);
                    listEl.append(row);
                });
            }

            card.append(cardHead, listEl, hintEl, pluginStatusEl);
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

            const sectionLabel = document.createElement('div');
            sectionLabel.className = 'fbe-section-label';
            const sectionTitle = document.createElement('span');
            sectionTitle.textContent = `${category.label}功能`;
            const sectionCount = document.createElement('span');
            sectionLabel.append(sectionTitle, sectionCount);
            sectionCounts.set(category.key, sectionCount);
            panel.append(sectionLabel);

            const groups = FEATURE_GROUPS.filter(g => g.category === category.key);
            for (const grp of groups) {
                const grpItems = FEATURE_LIST.filter(f => f.group === grp.key);
                if (grpItems.length === 0) continue;

                const groupEl = document.createElement('section');
                groupEl.className = 'fbe-group';
                groupEl.dataset.groupKey = grp.key;

                const groupHeader = document.createElement('button');
                groupHeader.type = 'button';
                groupHeader.className = 'fbe-group-header';

                const titleWrap = document.createElement('span');
                titleWrap.className = 'fbe-group-title-wrap';
                const caretEl = document.createElement('span');
                caretEl.className = 'fbe-group-caret';
                caretEl.setAttribute('aria-hidden', 'true');
                caretEl.innerHTML = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.25L6 7.75L9.5 4.25"/></svg>';
                const gTitle = document.createElement('span');
                gTitle.textContent = grp.label;
                titleWrap.append(caretEl, gTitle);

                const gCount = document.createElement('span');
                gCount.className = 'fbe-group-count';
                groupCounts.set(grp.key, gCount);
                groupHeader.append(titleWrap, gCount);

                const groupBody = document.createElement('div');
                groupBody.className = 'fbe-group-body';

                const applyCollapsed = (collapsed) => {
                    groupEl.classList.toggle('is-collapsed', collapsed);
                    groupBody.hidden = collapsed;
                    groupHeader.setAttribute('aria-expanded', String(!collapsed));
                };
                applyCollapsed(groupCollapseMap[grp.key] === true);
                groupHeader.addEventListener('click', (ev) => {
                    ev.preventDefault();
                    ev.stopPropagation();
                    const nextCollapsed = !groupBody.hidden;
                    if (nextCollapsed) groupCollapseMap[grp.key] = true;
                    else delete groupCollapseMap[grp.key];
                    applyCollapsed(nextCollapsed);
                    writeStorage(GROUP_COLLAPSE_KEY, groupCollapseMap);
                });
                groupRefs.set(grp.key, { applyCollapsed });

                const list = document.createElement('div');
                list.className = 'fbe-feature-list';
                const panelCards = document.createElement('div');
                panelCards.className = 'fbe-panel-cards';
                const appendSubCard = (key, cardEl) => {
                    cardEl.dataset.cardFor = key;
                    panelCards.append(cardEl);
                };

                for (const item of grpItems) {
                    if (!item.alwaysOn) {
                        list.append(createFeatureButton(item));
                    }
                    if (item.key === 'pluginFavorites') {
                        pluginCard = createPluginFavoritesCard();
                        appendSubCard(item.key, pluginCard);
                    }
                if (item.key === 'schemaExport') {
                    const card = document.createElement('div');
                    card.className = 'fbe-pro-card';
                    const head = document.createElement('div');
                    head.className = 'fbe-ws-title';

                    // 场景 1：复制到另一张多维表
                    const g1 = document.createElement('div');
                    g1.className = 'fbe-header-group';
                    const g1Title = document.createElement('div');
                    g1Title.className = 'fbe-header-group-title';
                    g1Title.textContent = '场景 1 · 复制到另一张多维表';
                    const g1Sub = document.createElement('div');
                    g1Sub.className = 'fbe-header-group-sub';
                    g1Sub.textContent = '会把字段名、类型、下拉选项、说明一起带过去（不会复制行数据，同名列自动跳过）。';
                    const g1Row = document.createElement('div');
                    g1Row.className = 'fbe-pro-btn-row';

                    const cpBitableBtn = document.createElement('button');
                    cpBitableBtn.type = 'button';
                    cpBitableBtn.className = 'fbe-plugin-mini-btn';
                    cpBitableBtn.style.cssText = 'background:var(--hig-accent-fill);border-color:var(--hig-accent-fill);color:#fff;';
                    cpBitableBtn.textContent = '① 复制本表表头';
                    cpBitableBtn.addEventListener('click', (ev) => {
                        ev.stopPropagation();
                        const s = extractCurrentTableSchema();
                        if (!s) return showFbeToast('未读取到表结构');
                        const payload = buildBitableHeaderClipboardPayload(s, false);
                        copyTextToClipboard(JSON.stringify(payload, null, 2), `第 1 步完成：已复制 ${payload.fields.length} 个字段。请打开目标多维表，再点「② 粘贴导入」`);
                    });

                    const pasteBitableBtn = document.createElement('button');
                    pasteBitableBtn.type = 'button';
                    pasteBitableBtn.className = 'fbe-plugin-mini-btn';
                    pasteBitableBtn.textContent = '② 粘贴导入到当前表';
                    pasteBitableBtn.addEventListener('click', (ev) => {
                        ev.stopPropagation();
                        pasteImportBitableHeadersToActiveTable();
                    });

                    g1Row.append(cpBitableBtn, pasteBitableBtn);
                    g1.append(g1Title, g1Sub, g1Row);

                    // 场景 2：复制到 Excel / WPS
                    const g2 = document.createElement('div');
                    g2.className = 'fbe-header-group';
                    const g2Title = document.createElement('div');
                    g2Title.className = 'fbe-header-group-title';
                    g2Title.textContent = '场景 2 · 复制到 Excel / WPS';
                    const g2Sub = document.createElement('div');
                    g2Sub.className = 'fbe-header-group-sub';
                    g2Sub.textContent = '只复制当前显示列的表头文字（自动带浅蓝底加粗样式）；点完切到 Excel 按 Ctrl+V 即可。';
                    const g2Row = document.createElement('div');
                    g2Row.className = 'fbe-pro-btn-row';

                    const cpExcelBtn = document.createElement('button');
                    cpExcelBtn.type = 'button';
                    cpExcelBtn.className = 'fbe-plugin-mini-btn';
                    cpExcelBtn.textContent = '复制表头到 Excel';
                    cpExcelBtn.addEventListener('click', (ev) => {
                        ev.stopPropagation();
                        const s = extractCurrentTableSchema();
                        if (!s) return showFbeToast('未读取到表结构');
                        copyExcelHeadersWithFormat(s);
                    });

                    g2Row.append(cpExcelBtn);
                    g2.append(g2Title, g2Sub, g2Row);

                    const renderExp = () => {
                        card.hidden = settings.schemaExport !== true;
                        const s = extractCurrentTableSchema();
                        head.textContent = s
                            ? `📋 表头复制（当前表 ${s.fields.length} 个字段）`
                            : '📋 表头复制';
                    };
                    schemaExportUIHandles = { render: renderExp };
                    renderExp();
                    card.append(head, g1, g2);
                    appendSubCard(item.key, card);
                }
                if (item.key === 'schemaDiff') {
                    const card = document.createElement('div');
                    card.className = 'fbe-pro-card';
                    const head = document.createElement('div');
                    head.className = 'fbe-ws-head';
                    const titleEl = document.createElement('span');
                    titleEl.className = 'fbe-ws-title';
                    titleEl.textContent = '🔍 结构变更记录';
                    const saveSnapBtn = document.createElement('button');
                    saveSnapBtn.type = 'button';
                    saveSnapBtn.className = 'fbe-plugin-mini-btn';
                    saveSnapBtn.textContent = '＋ 保存基线';
                    saveSnapBtn.addEventListener('click', (ev) => {
                        ev.stopPropagation();
                        saveManualSchemaBaseline();
                    });
                    head.append(titleEl, saveSnapBtn);

                    const tip = document.createElement('div');
                    tip.className = 'fbe-marks-note';
                    tip.textContent = '仅对比字段结构变化（不恢复筛选/排序）；自动留最近 10 次，手动基线长期保留。';

                    const listEl = document.createElement('div');
                    listEl.className = 'fbe-ws-list';
                    const formatSnapDisplayLabel = (entry) => {
                        const raw = String(entry?.label || '').trim();
                        const stripped = raw.replace(/^(手动基线|自动记录)\s+/, '');
                        return stripped || raw || '未命名';
                    };
                    const renderDiff = () => {
                        card.hidden = settings.schemaDiff !== true;
                        const { tk, items } = getSchemaSnapshotsForActiveTable();
                        const manualItems = items.filter(i => i.kind === 'manual');
                        const autoItems = items.filter(i => i.kind !== 'manual');
                        listEl.innerHTML = '';
                        if (items.length === 0) {
                            const empty = document.createElement('div');
                            empty.className = 'fbe-marks-note';
                            empty.textContent = '暂无快照，变更时自动记录。';
                            listEl.append(empty);
                            return;
                        }
                        const renderGroup = (labelText, groupItems) => {
                            if (groupItems.length === 0) return;
                            const sub = document.createElement('div');
                            sub.className = 'fbe-snap-group-title';
                            sub.textContent = labelText;
                            listEl.append(sub);
                            for (const entry of groupItems) {
                                const row = document.createElement('div');
                                row.className = 'fbe-snap-row';
                                const info = document.createElement('div');
                                info.className = 'fbe-snap-info';
                                info.title = `${entry.label}（${entry.schema?.fields?.length || 0} 字段）`;
                                const labelEl = document.createElement('span');
                                labelEl.className = 'fbe-snap-label';
                                labelEl.textContent = formatSnapDisplayLabel(entry);
                                const metaEl = document.createElement('span');
                                metaEl.className = 'fbe-snap-meta';
                                metaEl.textContent = `${entry.schema?.fields?.length || 0} 字段`;
                                info.append(labelEl, metaEl);
                                const acts = document.createElement('span');
                                acts.className = 'fbe-plugin-item-actions';
                                const cmpBtn = document.createElement('button');
                                cmpBtn.type = 'button';
                                cmpBtn.className = 'fbe-plugin-mini-btn';
                                cmpBtn.textContent = '对比';
                                cmpBtn.addEventListener('click', (ev) => {
                                    ev.stopPropagation();
                                    setMenuOpen(false);
                                    openSchemaDiffModal(entry);
                                });
                                const delBtn = document.createElement('button');
                                delBtn.type = 'button';
                                delBtn.className = 'fbe-plugin-mini-btn is-remove';
                                delBtn.textContent = '删除';
                                delBtn.addEventListener('click', (ev) => {
                                    ev.stopPropagation();
                                    const prevMap = { ...schemaSnapshotsMap };
                                    const nextList = items.filter(i => i.id !== entry.id);
                                    const nextMap = { ...schemaSnapshotsMap };
                                    if (nextList.length > 0) nextMap[tk] = nextList;
                                    else delete nextMap[tk];
                                    saveSchemaSnapshotsMap(nextMap);
                                    showFbeToast(`已删除结构记录「${entry.label}」`, 6500, {
                                        label: entry.label,
                                        restore: () => saveSchemaSnapshotsMap(prevMap),
                                    });
                                });
                                acts.append(cmpBtn, delBtn);
                                row.append(info, acts);
                                listEl.append(row);
                            }
                        };
                        renderGroup(`手动基线（${manualItems.length}）`, manualItems);
                        renderGroup(`自动记录（${autoItems.length}/10）`, autoItems);
                    };
                    schemaDiffUIHandles = { render: renderDiff };
                    renderDiff();
                    card.append(head, tip, listEl);
                    appendSubCard(item.key, card);
                }
                if (item.key === 'globalCommandSearch') {
                    const card = document.createElement('div');
                    card.className = 'fbe-pro-card';
                    const b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'fbe-plugin-mini-btn';
                    b.textContent = '🔎 打开全局命令搜索（Alt + K）';
                    b.addEventListener('click', (ev) => { ev.stopPropagation(); setMenuOpen(false); openGlobalCommandSearch(); });
                    const render = () => { card.hidden = settings.globalCommandSearch !== true; };
                    cmdCardUIHandles = { render };
                    render();
                    card.append(b);
                    appendSubCard(item.key, card);
                }
                if (item.key === 'workStateSnapshots') {
                    // Keep toolbar 视图设置 button/popover live-synced without rendering a duplicate inline card in the menu.
                    workStateUIHandles = { render: () => workStateQuickHandles?.render?.() };
                }
                if (item.key === 'configBackup') {
                    const card = document.createElement('div');
                    card.className = 'fbe-pro-card';
                    const head = document.createElement('div');
                    head.className = 'fbe-ws-title';
                    head.textContent = '💾 配置导入导出（默认全量）';
                    const descEl = document.createElement('div');
                    descEl.className = 'fbe-marks-note';
                    descEl.textContent = '默认内置开启，无需开关。导出包含全部 16 类本地配置：功能开关、入口位置、插件收藏、记录标记、颜色标记、视图设置、「我的筛选」、分组折叠偏好及快照历史等；在另一台电脑选择「覆盖导入」即可完整复刻。';

                    const row = document.createElement('div');
                    row.className = 'fbe-pro-btn-row';
                    const expBtn = document.createElement('button');
                    expBtn.type = 'button';
                    expBtn.className = 'fbe-plugin-mini-btn';
                    expBtn.textContent = '📤 导出 JSON';
                    expBtn.addEventListener('click', (ev) => { ev.stopPropagation(); exportConfigBackupFile({ includeBusinessData: true }); });
                    const copyBtn = document.createElement('button');
                    copyBtn.type = 'button';
                    copyBtn.className = 'fbe-plugin-mini-btn';
                    copyBtn.textContent = '复制 JSON';
                    copyBtn.addEventListener('click', (ev) => {
                        ev.stopPropagation();
                        const payload = createCurrentConfigBackup({ includeBusinessData: true });
                        const sections = summarizeConfigBackup(payload);
                        copyTextToClipboard(JSON.stringify(payload, null, 2), `已复制完整配置备份 JSON（${sections.length} 类）`);
                    });
                    const impBtn = document.createElement('button');
                    impBtn.type = 'button';
                    impBtn.className = 'fbe-plugin-mini-btn';
                    impBtn.textContent = '📥 导入 JSON';
                    impBtn.addEventListener('click', (ev) => { ev.stopPropagation(); setMenuOpen(false); openConfigBackupImportModal(); });
                    row.append(expBtn, copyBtn, impBtn);
                    backupCardUIHandles = { render: () => { card.hidden = false; } };
                    card.append(head, descEl, row);
                    appendSubCard(item.key, card);
                }
                if (item.key === 'recordMarks') {
                    // Inline card intentionally omitted on 个人 tab; row badges & right-click menu remain active.
                    recordMarksUIHandles = null;
                }
                    if (item.key === 'cellColorMarks') {
                        // Inline card intentionally omitted on 个人 tab; right-click fill colors remain active.
                        cellColorUIHandles = null;
                    }
                }
                groupBody.append(list, panelCards);
                groupEl.append(groupHeader, groupBody);
                panel.append(groupEl);
            }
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

        const updateBadge = document.createElement('button');
        updateBadge.type = 'button';
        updateBadge.className = 'fbe-update-badge';
        updateBadge.hidden = true;
        updateBadge.disabled = true;

        const updateGroup = document.createElement('span');
        updateGroup.className = 'fbe-update-group';
        updateGroup.append(updateBadge);

        const footerLinks = document.createElement('span');
        footerLinks.style.cssText = 'display:inline-flex;align-items:center;gap:10px;flex-shrink:0;';

        const feedbackBtn = document.createElement('button');
        feedbackBtn.type = 'button';
        feedbackBtn.className = 'fbe-hub-link';
        feedbackBtn.style.cssText = 'padding:0;border:0;background:transparent;cursor:pointer;font-family:inherit;color:#e5484d;';
        feedbackBtn.textContent = '问题反馈';
        feedbackBtn.title = '反馈问题或建议，可附多张截图。打开时附带浏览器、系统和助手版本信息';
        feedbackBtn.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            setMenuOpen(false);
            openFeedbackForm();
        });

        const helpLink = document.createElement('a');
        helpLink.href = 'https://baili-pharm.feishu.cn/docx/Fja5dobx9oTngaxE2gkcxOlBnih';
        helpLink.target = '_blank';
        helpLink.rel = 'noopener noreferrer';
        helpLink.className = 'fbe-hub-link';
        helpLink.textContent = '使用说明';
        helpLink.title = '打开使用说明（公司内部飞书文档）';

        footerLinks.append(helpLink, feedbackBtn);
        footer.append(updateGroup, footerLinks, versionTag);

        const statusEl = document.createElement('div');
        statusEl.className = 'fbe-status';
        statusEl.setAttribute('role', 'status');
        statusEl.hidden = true;

        menuBody.append(tabBar, ...tabPanels.values());
        menu.append(header, scope, menuBody, paused, footer, statusEl);
        root.append(launcher, menu);
        document.body.append(root);
        shortcutHandles = createShortcutCheatSheet(root, () => {
            setMenuOpen(false);
            workStateQuickHandles?.close?.();
        }, header);
        workStateQuickHandles = createWorkStateQuickPanel(root, () => {
            setMenuOpen(false);
            shortcutHandles?.close?.();
        });

        function setStatus(message) {
            statusEl.textContent = message || '';
            statusEl.hidden = !message;
        }

        let updateCheckInFlight = false;
        let updateCheckCompletedThisLoad = false;
        let lastUpdateCheckResult = null;

        function applyUpdateBadge(cache) {
            if (!cache || cache.status !== 'update') {
                updateBadge.hidden = true;
                updateBadge.disabled = true;
                updateBadge.textContent = '';
                updateBadge.className = 'fbe-update-badge';
                updateBadge.removeAttribute?.('title');
                return;
            }
            updateBadge.hidden = false;
            updateBadge.disabled = false;
            updateBadge.className = 'fbe-update-badge is-update is-clickable';
            updateBadge.textContent = '有更新';
            updateBadge.title = `发现新版本 v${cache.remoteVersion || '?'}，当前 v${LOCAL_VERSION}，点击前往更新`;
        }

        function saveUpdateCheckResult(result) {
            const cache = {
                date: getLocalDateKey(new Date()),
                status: result.status,
                remoteVersion: result.remoteVersion || '',
                checkedAt: Date.now(),
            };
            writeStorage(UPDATE_CHECK_STORAGE_KEY, cache);
            applyUpdateBadge(cache);
            return cache;
        }

        function finishUpdateCheck(result, message) {
            updateCheckInFlight = false;
            updateCheckCompletedThisLoad = true;
            lastUpdateCheckResult = result;
            saveUpdateCheckResult(result);
            setStatus(message || '');
        }

        function performUpdateCheck({ auto = false } = {}) {
            if (updateCheckInFlight) return;
            if (typeof GM_xmlhttpRequest !== 'function') {
                if (auto) {
                    applyUpdateBadge({ status: 'error', remoteVersion: '' });
                    return;
                }
                finishUpdateCheck({ status: 'error', remoteVersion: '' }, '当前环境无法检查更新，请前往内网更新地址手动更新。');
                return;
            }
            updateCheckInFlight = true;
            GM_xmlhttpRequest({
                method: 'GET',
                anonymous: true,
                url: `${SCRIPT_META_URL}?t=${Date.now()}`,
                headers: { 'Cache-Control': 'no-cache' },
                timeout: 10000,
                onload: (res) => {
                    const match = res.status >= 200 && res.status < 300
                        ? String(res.responseText ?? '').match(/^\/\/\s*@version\s+([^\s]+)/m)
                        : null;
                    const remoteVersion = match?.[1]?.trim() ?? '';
                    if (!remoteVersion) {
                        finishUpdateCheck(
                            { status: 'error', remoteVersion: '' },
                            auto ? '' : '未能解析远端版本号，请稍后重试。'
                        );
                        return;
                    }
                    const result = resolveUpdateCheckStatus(remoteVersion, LOCAL_VERSION);
                    if (!auto && result.status === 'update') {
                        finishUpdateCheck(result, `发现新版本 v${remoteVersion}，请点击右侧「有更新」前往更新。`);
                        return;
                    }
                    if (!auto && result.status === 'latest') {
                        finishUpdateCheck(result, '');
                        return;
                    }
                    finishUpdateCheck(result, '');
                },
                onerror: () => {
                    finishUpdateCheck(
                        { status: 'error', remoteVersion: '' },
                        auto ? '' : '检查版本失败，请稍后重试。'
                    );
                },
                ontimeout: () => {
                    finishUpdateCheck(
                        { status: 'error', remoteVersion: '' },
                        auto ? '' : '检查版本超时，请稍后重试。'
                    );
                },
            });
        }

        function runStartupUpdateCheck({ force = false } = {}) {
            const cachedStatus = resolveCachedUpdateBadgeStatus(readStorage(UPDATE_CHECK_STORAGE_KEY, null), LOCAL_VERSION);
            applyUpdateBadge(cachedStatus);
            if (!force && updateCheckCompletedThisLoad && lastUpdateCheckResult?.status !== 'error') {
                return;
            }
            performUpdateCheck({ auto: true });
        }

        updateBadge.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (updateBadge.disabled || !updateBadge.classList.contains('is-update')) return;
            window.open(SCRIPT_DOWNLOAD_URL, '_blank', 'noopener');
            setStatus('已打开脚本更新安装页。');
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
            shortcutHandles?.reposition?.();
            workStateQuickHandles?.reposition?.();
        }

        function restorePosition() {
            if (drag) return;
            const b = bounds();
            const hasSaved = launcherPosition
                && typeof launcherPosition.x === 'number'
                && typeof launcherPosition.y === 'number';
            const left = hasSaved ? b.maxLeft * launcherPosition.x : Math.max(0, b.maxLeft - 16);
            const top = hasSaved ? b.maxTop * launcherPosition.y : Math.min(56, b.maxTop);
            moveRoot(left, top, b);
        }

        function setMenuOpen(open) {
            if (!open && editingDefaults) {
                editingDefaults = false;
                renderMenu();
            }
            if (open) updateBaseTitle();
            menu.hidden = !open;
            launcher.setAttribute('aria-expanded', String(open));
            if (open) {
                syncFeishuPageTheme();
                shortcutHandles?.close?.();
                workStateQuickHandles?.close?.();
                runStartupUpdateCheck();
                recordMarksUIHandles?.render?.();
                cellColorUIHandles?.render?.();
                workStateUIHandles?.render?.();
                schemaExportUIHandles?.render?.();
                schemaDiffUIHandles?.render?.();
                cmdCardUIHandles?.render?.();
                backupCardUIHandles?.render?.();
                placeMenu();
            }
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
            const profile = editingDefaults ? basePreferences.defaults : currentProfile;
            const stopped = !currentProfile.enabled;
            defaultSwitch.setAttribute('aria-checked', String(basePreferences.defaults.enabled));
            editDefaults.innerHTML = editingDefaults ? '完成' : sliders;
            editDefaults.title = editingDefaults ? '返回当前多维表' : '设置新表默认功能';
            editDefaults.setAttribute('aria-label', editDefaults.title);
            menu.classList.toggle('is-defaults', editingDefaults);
            subtitle.textContent = editingDefaults ? '正在编辑新表默认设置 · 修改自动保存' : '点击功能名直接使用 · 右侧开关控制启用';
            updateBaseTitle();
            scopeHint.textContent = editingDefaults ? '仅用于今后首次打开的多维表，已有设置不变' :
                (stopped ? '本表已停用' : '本表已启用') + ' · 仅对我生效 · 所有子表和视图共用';
            scope.classList.toggle('is-enabled', profile.enabled);
            master.style.display = editingDefaults ? 'none' : '';
            master.setAttribute('aria-checked', String(currentProfile.enabled));
            menuBody.hidden = !editingDefaults && stopped;
            paused.hidden = !menuBody.hidden;
            launcher.classList.toggle('is-paused', stopped);
            let enabledCount = 0;
            let toggleableTotal = 0;
            const catTotals = new Map();
            const catEnabled = new Map();
            const grpTotals = new Map();
            const grpEnabled = new Map();
            for (const item of FEATURE_LIST) {
                const isAlwaysOn = Boolean(item.alwaysOn);
                const active = isAlwaysOn || profile.flags[item.key] === true;
                if (!isAlwaysOn) {
                    toggleableTotal += 1;
                    if (active) enabledCount += 1;
                    catTotals.set(item.category, (catTotals.get(item.category) || 0) + 1);
                    if (active) catEnabled.set(item.category, (catEnabled.get(item.category) || 0) + 1);
                    if (item.group) {
                        grpTotals.set(item.group, (grpTotals.get(item.group) || 0) + 1);
                        if (active) grpEnabled.set(item.group, (grpEnabled.get(item.group) || 0) + 1);
                    }
                }
                const entry = featureButtons.get(item.key);
                if (!entry) continue;
                entry.btn.classList.toggle('is-on', active);
                entry.pill.setAttribute('aria-checked', String(active));
                entry.pill.setAttribute('aria-pressed', String(active));
                entry.pill.title = active ? '点击关闭' : '点击开启';
            }
            for (const [catKey, countEl] of sectionCounts) {
                countEl.textContent = `${catEnabled.get(catKey) || 0} / ${catTotals.get(catKey) || 0} 已开启`;
            }
            for (const [grpKey, gCountEl] of groupCounts) {
                const tot = grpTotals.get(grpKey) || 0;
                gCountEl.textContent = tot === 0 ? '常驻' : `${grpEnabled.get(grpKey) || 0} / ${tot}`;
            }
            for (const [grpKey, ref] of groupRefs) {
                ref.applyCollapsed(groupCollapseMap[grpKey] === true);
            }
            if (pluginCard) {
                pluginCard.hidden = settings.pluginFavorites !== true;
            }
            pluginUIHandles?.render?.();
            shortcutHandles?.render?.();
            workStateQuickHandles?.render?.();
            pausedHint.textContent = '已保留 ' + enabledCount + ' 项设置，重新开启即可恢复。';
            launcher.classList.toggle('is-active', !stopped);
            launcher.title = stopped ? '本表已停用，点击重新设置' : `飞书多维表格增强助手（已开启 ${FEATURE_LIST.filter(f => !f.alwaysOn && settings[f.key]).length}/${toggleableTotal} 项，可拖动）`;
        }

        uiHandles = {
            renderMenu,
            refreshTitle: () => { if (!menu.hidden) updateBaseTitle(); },
            restorePosition,
            openTab: (tabKey) => {
                setMenuOpen(true);
                setActiveTab(tabKey);
            },
            closeShortcutPanel: () => shortcutHandles?.close?.(),
            toggleShortcutPanel: () => shortcutHandles?.toggle?.(),
            closeWorkStatePanel: () => workStateQuickHandles?.close?.(),
            toggleWorkStatePanel: () => workStateQuickHandles?.toggle?.(),
        };
        syncFeishuPageTheme();
        ensureFeishuThemeObserver();
        renderMenu();
        restorePosition();
        runStartupUpdateCheck({ force: true });
        if (sessionOnly) showFbeToast('本地存储写入失败，设置只在本次页面生效');
    }

    // =========================================================================
    // Unified lifecycle & event wiring
    // =========================================================================

    function onSettingsChanged() {
        uiHandles?.renderMenu();
        syncRoleOrganizer?.();
        if (!settings.cellColorMarks) document.querySelectorAll('.fbe-grid-color-menu').forEach(el => el.remove());
        if (!settings.recordMarks) document.querySelectorAll('.fbe-grid-mark-menu').forEach(el => el.remove());
        if (!settings.disableMentionNotify) {
            removeAllMentionBadges();
        } else if (document.body) {
            scanMentionWrappers(document.body);
        }
        if (!settings.viewGuard) {
            closeActiveModal();
            teardownUnsavedViewDialogEnhancements();
        } else {
            scheduleUnsavedViewDialogScan();
        }
        if (!settings.fieldConfigOnlyVisible) {
            teardownAllFieldConfigPanels();
        } else {
            scanFieldConfigPanels();
        }
        if (settings.pluginFavorites) {
            schedulePluginStarScan();
            applyPinnedFavoritesInRecentSection();
        } else {
            document.querySelectorAll('.fbe-plugin-star-wrap, .fbe-plugin-star').forEach(el => el.remove());
            document.querySelectorAll('.fbe-recent-pinned-block').forEach(el => el.remove());
            restoreAllPinnedNativeRows();
        }
        if (!settings.textHoverPreview) {
            hideTextHoverPreview();
        }
        if (settings.recentPeopleFirst) {
            schedulePeopleScan();
        } else {
            document.querySelectorAll('.fbe-recent-people-block').forEach(el => el.remove());
        }
        if (settings.filterSnapshots) {
            lastFilterCacheRestoreKey = '';
            scheduleFilterSnapshotPanelScan();
            runFilterCacheTick();
        } else {
            document.querySelectorAll('.fbe-filter-snapshot-panel').forEach(el => el.remove());
            removePersonalFilterChip();
        }
        applyPersonalFilterCollapse();
        if (settings.filterOnlyVisibleFields) {
            scheduleFilterFieldPickerScan();
        } else {
            teardownFilterOnlyVisibleFieldsUI();
        }
        if (settings.impactScopeHints) {
            scheduleImpactHintsScan();
        } else {
            removeAllImpactHints();
        }
        if (settings.fieldTypeAssistant) {
            scheduleFieldTypeHelperScan();
        } else {
            teardownFieldTypeHelpers();
        }
        if (settings.recordDetailEnhance || settings.recordMarks) {
            scheduleRecordDrawerScan();
        } else {
            teardownRecordDrawerUI();
        }
        recordMarksUIHandles?.render?.();
        renderGridMarkRail();
        cellColorUIHandles?.render?.();
        renderGridColorOverlay(true);
        workStateUIHandles?.render?.();
        schemaExportUIHandles?.render?.();
        schemaDiffUIHandles?.render?.();
        if (!settings.schemaDiff) closeSchemaDiffModal();
        cmdCardUIHandles?.render?.();
        backupCardUIHandles?.render?.();
        if (!settings.globalCommandSearch) closeGlobalCommandSearch();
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
            if (lastBasePath !== location.pathname) checkViewChanged();
            if (!currentProfile.enabled) return;
            let needFieldScan = false;
            for (const mutation of mutations) {
                if (mutation.type !== 'childList' || mutation.target.closest?.('[data-fbe-ui="1"]')) continue;
                for (const node of mutation.addedNodes) {
                    if (node.nodeType !== 1) continue;
                    if (node.id === UI_ROOT_ID || node.id === MODAL_OVERLAY_ID) continue;
                    if (node.hasAttribute?.('data-fbe-ui')) continue;

                    if (settings.disableMentionNotify) {
                        scanMentionWrappers(node);
                    }
                    if (settings.pluginFavorites && mayAffectPluginPanel(node)) {
                        schedulePluginStarScan();
                    }
                    if (settings.recentPeopleFirst) {
                        schedulePeopleScan();
                    }
                    if (settings.filterSnapshots) {
                        scheduleFilterSnapshotPanelScan();
                    }
                    if (settings.workStateSnapshots && (node.matches?.('.local-operation-notice-tag, .local-operation-notice-tag-content') || node.querySelector?.('.local-operation-notice-tag-content'))) {
                        applyPersonalFilterCollapse();
                    }
                    if (settings.filterOnlyVisibleFields) {
                        scheduleFilterFieldPickerScan();
                    }
                    if (settings.viewGuard) {
                        if (node.matches?.('.ud__dialog, .ud__modal, [role="dialog"], [role="alertdialog"]') || node.querySelector?.('.ud__dialog, .ud__modal, [role="dialog"], [role="alertdialog"]')) {
                            scanAndEnhanceUnsavedViewDialogs();
                        } else {
                            scheduleUnsavedViewDialogScan();
                        }
                    }
                    if (settings.impactScopeHints) {
                        scheduleImpactHintsScan();
                    }
                    if (settings.fieldTypeAssistant) {
                        scheduleFieldTypeHelperScan();
                    }
                    if (settings.recordDetailEnhance || settings.recordMarks) {
                        scheduleRecordDrawerScan();
                    }
                    needFieldScan = true;
                }
                if (mutation.removedNodes.length > 0 && enhancedPanels.size > 0) {
                    needFieldScan = true;
                }
                if (settings.pluginFavorites && mutation.removedNodes.length && mutation.target.closest?.(PLUGIN_PANEL_HINT)) {
                    schedulePluginStarScan();
                }
                if (mutation.removedNodes.length > 0 && settings.recentPeopleFirst) {
                    schedulePeopleScan();
                }
                if (mutation.removedNodes.length > 0 && settings.filterSnapshots) {
                    scheduleFilterSnapshotPanelScan();
                }
                if (mutation.addedNodes.length > 0 || mutation.removedNodes.length > 0) {
                    scheduleWorkStateQuickButtonMount();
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
        applyPinnedFavoritesInRecentSection();
        scanAndInjectRecentPeople();
        scanAndInjectFilterSnapshotPanel();
        applyPersonalFilterCollapse();
        scanFilterVisibleFieldControls();
        scanAndEnhanceUnsavedViewDialogs();
        scanAndInjectImpactHints();
        scanAndInjectFieldTypeHelper();
        scanRecordDetailDrawer();
        scheduleWorkStateQuickButtonMount();
        setTimeout(() => { workStateUIHandles?.render?.(); }, 900);
        setTimeout(runFilterCacheTick, 800);

        document.addEventListener('mousemove', (event) => {
            if (!settings.textHoverPreview) return;
            scheduleHoverPreview(event);
        }, true);
        document.addEventListener('mouseleave', () => hideTextHoverPreview(), true);
        window.addEventListener('mouseout', (event) => {
            if (!event.relatedTarget) hideTextHoverPreview();
        }, true);
        document.addEventListener('scroll', (event) => {
            if (isInsideHoverPreview(event.target)) return;
            hideTextHoverPreview();
        }, true);
        document.addEventListener('mousedown', (event) => {
            if (isInsideHoverPreview(event.target)) return;
            hideTextHoverPreview(true);
        }, true);
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                hideTextHoverPreview(true);
                document.getElementById('fbe-manual-copy-overlay')?.remove();
                closeSchemaDiffModal();
                closeGlobalCommandSearch();
                closeConfigBackupImportModal();
                return;
            }
            if (settings.globalCommandSearch && event.altKey && !event.ctrlKey && !event.metaKey && (event.code === 'KeyK' || event.key?.toLowerCase() === 'k')) {
                if (isEditableKeyboardTarget(event.target)) return;
                event.preventDefault();
                openGlobalCommandSearch();
            }
        }, true);

        // Capture-phase click handler for view guard & "保存" secondary confirmation
        document.addEventListener('click', (event) => {
            checkViewChanged();
            const target = event.target;
            if (!target || target.nodeType !== 1) return;

            if (settings.recentPeopleFirst && !isFbeUiElement(target)) {
                const optionRow = target.closest?.('.larkw-data-panel__option-item-container');
                if (optionRow?.closest('.ud-user-panel-container')) {
                    const title = optionRow.querySelector('.larkw-option-item__title__content')
                        || optionRow.querySelector('[class*="option-item__title"]');
                    const name = cleanText(title?.textContent || '');
                    if (name) savePeopleUsage(recordPersonUsage(peopleUsage, { name }));
                }
            }

            if (settings.filterSnapshots && target.closest?.('.local-operation-notice-tag-content')) {
                const actionBtn = target.closest('button, [role="button"]');
                const actionText = cleanText(actionBtn?.textContent || '');
                if (/^(Clear|Discard|Reset|清除|重置|恢复默认|取消修改)$/i.test(actionText)) {
                    clearFilterCacheForCurrentView();
                }
            }

            if (settings.viewGuard || settings.filterSnapshots) {
                // Only intercept "保存" on the "你调整了xxx 清除 保存" bar; never pop up at any other time
                if (bypassSaveTarget && (target === bypassSaveTarget || bypassSaveTarget.contains(target))) {
                    return;
                }
                const saveClick = classifyViewSaveClick(target);
                const inSameViewGrace = Date.now() <= saveGraceUntil && saveGraceViewKey && saveGraceViewKey === getCurrentViewKey(location.href);
                if (saveClick && !inSameViewGrace) {
                    const useFilterChoice = settings.filterSnapshots && saveClick.isFilter;
                    if (useFilterChoice || settings.viewGuard) {
                        event.preventDefault();
                        event.stopPropagation();
                        event.stopImmediatePropagation();
                        if (useFilterChoice) showFilterSaveChoiceModal(saveClick);
                        else showViewSaveConfirmModal(saveClick);
                        return;
                    }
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
            if (settings.impactScopeHints) {
                setTimeout(scheduleImpactHintsScan, 120);
                setTimeout(scheduleImpactHintsScan, 360);
            }
            if (settings.fieldTypeAssistant) {
                setTimeout(scheduleFieldTypeHelperScan, 120);
                setTimeout(scheduleFieldTypeHelperScan, 400);
            }
            if (settings.recordDetailEnhance || settings.recordMarks) {
                setTimeout(scheduleRecordDrawerScan, 150);
                setTimeout(scheduleRecordDrawerScan, 450);
            }
        }, true);

        document.addEventListener('contextmenu', (event) => {
            if (settings.recordMarks || settings.cellColorMarks) {
                const target = event.target;
                const cvs = target?.matches?.('canvas') ? target : target?.closest?.('.faster-view canvas, #bitable-container canvas');
                if (cvs) {
                    if (settings.recordMarks) {
                        lastGridContextRecord = resolveCanvasRecordAtPoint(cvs, event.clientX, event.clientY);
                        if (lastGridContextRecord) {
                            setTimeout(injectGridMarkMenuRow, 90);
                            setTimeout(injectGridMarkMenuRow, 260);
                            setTimeout(injectGridMarkMenuRow, 500);
                        }
                    }
                    if (settings.cellColorMarks) {
                        lastGridContextTarget = resolveCanvasCellAtPoint(cvs, event.clientX, event.clientY);
                        if (lastGridContextTarget) {
                            setTimeout(injectGridColorMenuRow, 95);
                            setTimeout(injectGridColorMenuRow, 265);
                            setTimeout(injectGridColorMenuRow, 505);
                        }
                    }
                } else {
                    lastGridContextRecord = null;
                    lastGridContextTarget = null;
                }
            }
            if (settings.impactScopeHints) {
                setTimeout(scheduleImpactHintsScan, 80);
                setTimeout(scheduleImpactHintsScan, 260);
            }
        }, true);

        document.addEventListener('scroll', () => {
            if (settings.recordMarks) requestAnimationFrame(renderGridMarkRail);
            if (settings.cellColorMarks) scheduleGridColorOverlaySync();
        }, true);
        document.addEventListener('wheel', () => {
            if (!settings.cellColorMarks) return;
            scheduleGridColorOverlaySync();
            setTimeout(scheduleGridColorOverlaySync, 80);
            setTimeout(scheduleGridColorOverlaySync, 220);
        }, { passive: true, capture: true });
        window.addEventListener('resize', () => {
            if (settings.recordMarks) requestAnimationFrame(renderGridMarkRail);
            if (settings.cellColorMarks) renderGridColorOverlay(true);
        });

        window.addEventListener('popstate', checkViewChanged);
        window.addEventListener('hashchange', checkViewChanged);
        setTimeout(() => { autoRecordSchemaSnapshotTick(true); renderGridMarkRail(); renderGridColorOverlay(true); }, 1500);
        setInterval(() => {
            if (document.hidden) return;
            syncFeishuPageTheme();
            checkViewChanged();
            uiHandles?.refreshTitle();
            if (!currentProfile.enabled) return;
            runFilterCacheTick();
            if (settings.workStateSnapshots) applyPersonalFilterCollapse();
            autoRecordSchemaSnapshotTick();
            renderGridMarkRail();
            renderGridColorOverlay(false);
            if (document.querySelector('.bitable-drawer-card')) {
                scheduleRecordDrawerScan();
            }
        }, 1000);
        // Lightweight virtual-scroll sync strictly while active table has color marks
        setInterval(() => {
            if (document.hidden || !settings.cellColorMarks) return;
            const tk = getActiveRecordTableKey();
            if (!tk || !cellColorMarksMap[tk]) return;
            scheduleGridColorOverlaySync();
        }, 160);

        if (typeof GM_addValueChangeListener === 'function') {
            GM_addValueChangeListener(BASE_PREFERENCES_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                const before = JSON.stringify(currentProfile);
                loadBasePreferences(newVal);
                if (before !== JSON.stringify(currentProfile)) onSettingsChanged();
                else uiHandles?.renderMenu();
            });
            GM_addValueChangeListener(POSITION_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                launcherPosition = newVal;
                uiHandles?.restorePosition();
            });
            GM_addValueChangeListener(PLUGIN_FAVORITES_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                pluginFavorites = normalizePluginFavorites(newVal);
                pluginUIHandles?.render?.();
                updateInjectedPluginStars();
                applyPinnedFavoritesInRecentSection();
            });
            GM_addValueChangeListener(PEOPLE_USAGE_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                peopleUsage = normalizePeopleUsage(newVal);
                schedulePeopleScan();
            });
            GM_addValueChangeListener(FILTER_SNAPSHOTS_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                filterSnapshots = normalizeFilterSnapshots(newVal);
                scheduleFilterSnapshotPanelScan();
                renderFilterSnapshotPanelBlock();
            });
            GM_addValueChangeListener(FILTER_CACHE_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                filterCache = normalizeFilterCache(newVal);
                lastFilterCacheRestoreKey = '';
            });
            GM_addValueChangeListener(RECORD_MARKS_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                recordMarksMap = normalizeRecordMarks(newVal);
                recordMarksUIHandles?.render?.();
                updateRecordToolbarMarkState();
            });
            GM_addValueChangeListener(CELL_COLOR_MARKS_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                cellColorMarksMap = normalizeCellColorMarks(newVal);
                lastColorOverlaySig = '';
                renderGridColorOverlay(true);
                cellColorUIHandles?.render?.();
            });
            GM_addValueChangeListener(RECORD_PINNED_FIELDS_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                recordPinnedFieldsMap = newVal && typeof newVal === 'object' ? newVal : {};
                scheduleRecordDrawerScan();
            });
            GM_addValueChangeListener(RECORD_DRAWER_WIDTH_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                recordDrawerWidth = Number(newVal) || 0;
                scheduleRecordDrawerScan();
            });
            GM_addValueChangeListener(WORK_STATE_SNAPSHOTS_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                workStateSnapshotsMap = normalizeWorkStateSnapshots(newVal);
                workStateUIHandles?.render?.();
            });
            GM_addValueChangeListener(SCHEMA_SNAPSHOTS_KEY, (_key, _oldVal, newVal, remote) => {
                if (!remote) return;
                schemaSnapshotsMap = newVal && typeof newVal === 'object' ? newVal : {};
                schemaDiffUIHandles?.render?.();
            });
        }
    }


    // --- admin custom role organization model (pure) ---
    function normalizeRoleOrg(raw) {
        const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
        const usedIds = new Set();
        const folders = [];
        for (const item of Array.isArray(source.folders) ? source.folders : []) {
            if (!item || typeof item !== 'object') continue;
            const name = String(item.name ?? '').trim().slice(0, 40);
            if (!name) continue;
            let id = String(item.id ?? '').trim() || `folder_${folders.length + 1}`;
            while (usedIds.has(id)) id = `${id}_${folders.length + 1}`;
            usedIds.add(id);
            const roles = [];
            for (const role of Array.isArray(item.roles) ? item.roles : []) {
                const value = String(role ?? '').trim();
                if (value && !roles.includes(value)) roles.push(value);
            }
            folders.push({ id, name, collapsed: item.collapsed === true, roles });
        }
        const order = [];
        for (const role of Array.isArray(source.order) ? source.order : []) {
            const value = String(role ?? '').trim();
            if (value && !order.includes(value)) order.push(value);
        }
        return { version: 1, enabled: source.enabled !== false, order, folders };
    }

    // 每个角色只出现一次：先按目录放，再按根顺序，剩下没记录的按当前顺序补到根目录。
    function roleLayout(names, org) {
        const known = new Set(names);
        const placed = new Set();
        const folders = [];
        for (const folder of org.folders) {
            const roles = [];
            for (const name of folder.roles) {
                if (!known.has(name) || placed.has(name)) continue;
                roles.push(name);
                placed.add(name);
            }
            folders.push({ id: folder.id, name: folder.name, collapsed: folder.collapsed === true, roles });
        }
        const root = [];
        for (const name of org.order) {
            if (!known.has(name) || placed.has(name)) continue;
            root.push(name);
            placed.add(name);
        }
        for (const name of names) {
            if (placed.has(name)) continue;
            root.push(name);
            placed.add(name);
        }
        return { folders, root };
    }

    function syncRoleOrg(org, names) {
        const layout = roleLayout(names, org);
        return { version: 1, enabled: org.enabled !== false, order: layout.root, folders: layout.folders };
    }

    function insertRoleIntoOrg(org, name, target) {
        const value = String(name ?? '').trim();
        if (!value) return false;
        org.order = org.order.filter(item => item !== value);
        for (const folder of org.folders) folder.roles = folder.roles.filter(item => item !== value);
        const list = target?.type === 'folder'
            ? org.folders.find(folder => folder.id === target.id)?.roles
            : org.order;
        if (!list) return false;
        const index = Number.isFinite(target?.index) ? Math.max(0, Math.min(list.length, target.index)) : list.length;
        list.splice(index, 0, value);
        return true;
    }

    function createRoleFolder(org, name) {
        const value = String(name ?? '').trim().slice(0, 40);
        if (!value || org.folders.some(folder => folder.name === value)) return null;
        const folder = {
            id: `folder_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            name: value,
            collapsed: false,
            roles: [],
        };
        org.folders.push(folder);
        return folder;
    }

    function renameRoleFolder(org, id, name) {
        const folder = org.folders.find(item => item.id === id);
        const value = String(name ?? '').trim().slice(0, 40);
        if (!folder || !value || org.folders.some(item => item !== folder && item.name === value)) return false;
        folder.name = value;
        return true;
    }

    function removeRoleFolder(org, id) {
        const folder = org.folders.find(item => item.id === id);
        if (!folder) return false;
        org.order.push(...folder.roles);
        org.folders = org.folders.filter(item => item.id !== id);
        return true;
    }

    function moveRoleFolder(org, id, index) {
        const from = org.folders.findIndex(item => item.id === id);
        if (from < 0) return false;
        const [folder] = org.folders.splice(from, 1);
        const to = Number.isFinite(index) ? Math.max(0, Math.min(org.folders.length, index)) : org.folders.length;
        org.folders.splice(to, 0, folder);
        return true;
    }

    function toggleRoleFolder(org, id) {
        const folder = org.folders.find(item => item.id === id);
        if (!folder) return false;
        folder.collapsed = !folder.collapsed;
        return true;
    }
    // --- end admin custom role organization model ---

    // 多维表格「高级权限」弹窗里的「自定义角色」：自由拖拽排序 + 目录分类。
    // 只在检测到该列表时接管；其余增强照常运行，互不影响。
    function installCustomRoleOrganizer() {
        const roleOrgKey = 'customRoleOrganization';
        const roleOrgStyleId = 'fbe-role-org-style';
        const roleOrgHostId = 'fbe-role-org-host';
        const roleHiddenAttribute = 'data-fbe-role-hidden';
        // 飞书「高级权限」左侧角色列表的真实结构（与界面语言无关）。
        const boxSelector = '.bitable-perm-v2-role-menus-box';
        const rowSelector = '.bitable-perm-v2-role-menu';
        const titleSelector = '.bitable-perm-v2-role-menus-box__title.custom-role-title';
        const nameSelector = '.bitable-perm-v2-role-menu-text-name';
        const moreSelector = '.bitable-perm-v2-role-menu-more button';
        const menuSelector = '.ud__menu-normal, .ud__menu, [role="menu"]';

        const styles = `
            [${roleHiddenAttribute}] { display: none !important; }
            #${roleOrgHostId} { margin: 6px 0 8px; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; font-size: 13px; line-height: 1.4; color: #1c1c1e; }
            #${roleOrgHostId} .fbe-role-toolbar { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; flex-wrap: wrap; }
            #${roleOrgHostId} .fbe-role-btn {
                border: 0; border-radius: 980px; cursor: pointer; height: 26px; padding: 0 12px;
                background: rgba(0, 122, 255, 0.10); color: #007aff;
                font: 600 12px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                letter-spacing: 0.01em; transition: background-color 0.15s ease, color 0.15s ease;
            }
            #${roleOrgHostId} .fbe-role-btn:hover { background: rgba(0, 122, 255, 0.16); color: #0066d6; }
            #${roleOrgHostId} .fbe-role-btn.is-primary { background: #007aff; color: #ffffff; box-shadow: 0 1px 2px rgba(0, 122, 255, 0.24), 0 3px 8px rgba(0, 122, 255, 0.16); }
            #${roleOrgHostId} .fbe-role-btn.is-primary:hover { background: #0071eb; color: #ffffff; }
            #${roleOrgHostId} .fbe-role-input {
                flex: 1; min-width: 0; box-sizing: border-box;
                border: 1px solid rgba(0, 122, 255, 0.45); border-radius: 8px; background: #ffffff; color: #1c1c1e;
                font: 500 12px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                padding: 4px 8px; outline: none;
            }
            #${roleOrgHostId} .fbe-role-input:focus { box-shadow: 0 0 0 3px rgba(0, 122, 255, 0.14); }
            #${roleOrgHostId} .fbe-role-folder {
                border: 1px solid rgba(0, 122, 255, 0.22); border-radius: 12px;
                background: linear-gradient(180deg, rgba(0, 122, 255, 0.12), rgba(0, 122, 255, 0.06));
                margin-bottom: 7px; overflow: hidden; box-shadow: 0 1px 2px rgba(0, 122, 255, 0.06);
            }
            #${roleOrgHostId} .fbe-role-folder.is-drop-target { outline: 2px solid #007aff; }
            #${roleOrgHostId} .fbe-role-folder-head { display: flex; align-items: center; gap: 7px; padding: 8px 10px; cursor: pointer; font-weight: 600; color: #0b4f9e; user-select: none; }
            #${roleOrgHostId} .fbe-role-folder-head:hover { background: rgba(0, 122, 255, 0.08); }
            #${roleOrgHostId} .fbe-role-folder-head.is-drop-before { box-shadow: inset 0 2px 0 #007aff; }
            #${roleOrgHostId} .fbe-role-folder-head.is-drop-after { box-shadow: inset 0 -2px 0 #007aff; }
            #${roleOrgHostId} .fbe-role-caret { width: 10px; color: #4a7fb8; }
            #${roleOrgHostId} .fbe-role-folder-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            #${roleOrgHostId} .fbe-role-folder-count { color: #4a7fb8; font-weight: 500; font-size: 12px; }
            #${roleOrgHostId} .fbe-role-folder-body { padding: 0 6px 7px; }
            #${roleOrgHostId} .fbe-role-folder-body[hidden] { display: none !important; }
            #${roleOrgHostId} .fbe-role-delete {
                flex-shrink: 0; border: 1px solid rgba(255, 59, 48, 0.30); border-radius: 980px; background: #ffffff; color: #ff3b30;
                font: 600 11px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
                padding: 2px 9px; cursor: pointer;
            }
            #${roleOrgHostId} .fbe-role-delete:hover { background: #fff0ef; }
            #${roleOrgHostId} .fbe-role-root { min-height: 4px; border-radius: 8px; }
            #${roleOrgHostId} .fbe-role-root.is-drop-target { outline: 2px dashed rgba(0, 122, 255, 0.45); }
            #${roleOrgHostId} .fbe-role-section-title { margin: 8px 2px 4px; color: #8e8e93; font-size: 11px; font-weight: 600; letter-spacing: 0.01em; }
            #${roleOrgHostId} .fbe-role-item { display: flex; align-items: center; gap: 7px; padding: 6px 10px; border-radius: 9px; cursor: grab; user-select: none; color: #1c1c1e; }
            #${roleOrgHostId} .fbe-role-item:hover { background: rgba(0, 122, 255, 0.08); }
            #${roleOrgHostId} .fbe-role-item.is-selected { background: rgba(0, 122, 255, 0.14); color: #007aff; font-weight: 600; }
            #${roleOrgHostId} .fbe-role-item.is-dragging { opacity: 0.45; }
            #${roleOrgHostId} .fbe-role-item.is-drop-before { box-shadow: inset 0 2px 0 #007aff; }
            #${roleOrgHostId} .fbe-role-item.is-drop-after { box-shadow: inset 0 -2px 0 #007aff; }
            #${roleOrgHostId} .fbe-role-item-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            #${roleOrgHostId} .fbe-role-item-more { padding: 0 4px; border: 0; background: transparent; color: #8e8e93; font-size: 15px; line-height: 1; cursor: pointer; border-radius: 5px; }
            #${roleOrgHostId} .fbe-role-item-more:hover { background: rgba(0, 0, 0, 0.06); color: #1c1c1e; }
            #${roleOrgHostId} .fbe-role-empty { padding: 6px 8px; color: #6b8cae; font-size: 12px; }
            #${roleOrgHostId} .fbe-role-note { margin: 6px 2px 0; color: #8e8e93; font-size: 11px; }
        `;

        const roleText = element => (element?.textContent || '').replace(/\s+/g, ' ').trim();

        const ensureStyles = () => {
            if (document.getElementById(roleOrgStyleId)) return;
            const style = document.createElement('style');
            style.id = roleOrgStyleId;
            style.textContent = styles;
            document.head.append(style);
        };

        const readOrg = () => {
            try { return normalizeRoleOrg(GM_getValue(roleOrgKey, null)); } catch { return normalizeRoleOrg(null); }
        };

        const roleIdOf = row => {
            for (const cls of row.classList || []) {
                if (/^rol[A-Za-z0-9_-]+$/.test(cls)) return cls;
            }
            return '';
        };

        // 只接管「自定义角色」标题之后的角色行，上方的系统角色保持原样。
        const findSection = () => {
            const title = document.querySelector(titleSelector);
            if (!title) return null;
            const box = title.closest(boxSelector) || title.parentElement;
            if (!box) return null;
            const rows = [];
            let afterTitle = false;
            for (const node of box.children) {
                if (node === title) { afterTitle = true; continue; }
                if (!afterTitle) continue;
                if (!node.matches?.(rowSelector)) continue;
                const id = roleIdOf(node);
                const name = roleText(node.querySelector(nameSelector) || node);
                if (!id || !name) continue;
                rows.push({ row: node, id, name });
            }
            if (rows.length === 0) return null;
            return { box, rows };
        };

        let drag = null;
        let lastSignature = '';
        let editing = false;
        let renamingRoleKey = '';
        const drafts = new Map();

        const clearDropMarks = host => {
            for (const node of host.querySelectorAll('.is-drop-before, .is-drop-after, .is-drop-target')) {
                node.classList.remove('is-drop-before', 'is-drop-after', 'is-drop-target');
            }
        };

        const findOpenMenu = () => [...document.querySelectorAll(menuSelector)].find(el => {
            const rect = el.getBoundingClientRect();
            return rect.width > 40 && rect.height > 20;
        });

        // 原生菜单锚定在已隐藏的原生行上，会跑到屏幕外；这里把它挪到我们自己的「⋯」按钮旁边。
        // 同时必须把菜单的外层浮层设为可见并抬高层级：飞书在隐藏触发元素上打开菜单时，
        // 浮层会停在 opacity:0 的入场前状态，且 z-index 低于「高级权限」弹窗，看起来就像点击没反应。
        const positionMenuAt = (menu, trigger) => {
            const wrapper = menu.closest?.('.ud__dropdown') || menu.parentElement;
            if (wrapper) {
                wrapper.style.setProperty('opacity', '1', 'important');
                wrapper.style.setProperty('animation', 'none', 'important');
                wrapper.style.setProperty('visibility', 'visible', 'important');
                wrapper.style.setProperty('pointer-events', 'auto', 'important');
                wrapper.style.setProperty('transform', 'none', 'important');
                wrapper.style.setProperty('z-index', '2147483000', 'important');
            }
            menu.style.position = 'fixed';
            menu.style.left = '0px';
            menu.style.top = '0px';
            menu.style.right = 'auto';
            menu.style.bottom = 'auto';
            menu.style.margin = '0';
            menu.style.zIndex = '2147483000';
            menu.style.visibility = 'visible';
            menu.style.opacity = '1';
            menu.style.pointerEvents = 'auto';
            const rect = trigger.getBoundingClientRect();
            const size = menu.getBoundingClientRect();
            let left = rect.right - size.width;
            let top = rect.bottom + 6;
            left = Math.max(8, Math.min(left, window.innerWidth - size.width - 8));
            if (top + size.height > window.innerHeight - 8) top = Math.max(8, rect.top - size.height - 6);
            menu.style.left = `${Math.round(left)}px`;
            menu.style.top = `${Math.round(top)}px`;
            const placed = menu.getBoundingClientRect();
            const dx = left - placed.left;
            const dy = top - placed.top;
            if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
                menu.style.transform = `translate(${Math.round(dx)}px, ${Math.round(dy)}px)`;
            }
        };

        // 原生「重命名」会在被隐藏的原生行里生成内联输入框，用户看不到；
        // 选中重命名时临时露出该原生行，结束后再收起并重建自定义列表。
        const beginNativeRename = (nativeRow, key, input) => {
            if (!nativeRow || !input) return;
            renamingRoleKey = key;
            const customItem = document.querySelector(`#${roleOrgHostId} .fbe-role-item[data-role-id="${key}"]`);
            const itemRect = customItem?.getBoundingClientRect();
            const prevStyle = nativeRow.getAttribute('style');
            nativeRow.removeAttribute(roleHiddenAttribute);
            if (customItem) customItem.style.visibility = 'hidden';
            // 把原生重命名行固定定位到自定义角色项的位置上，避免输入框跑到列表最底部。
            if (itemRect) {
                let originLeft = 0;
                let originTop = 0;
                let cb = nativeRow.parentElement;
                while (cb && cb !== document.documentElement) {
                    const cs = getComputedStyle(cb);
                    if (cs.transform !== 'none' || cs.perspective !== 'none' || cs.filter !== 'none'
                        || (cs.willChange || '').includes('transform')) {
                        const r = cb.getBoundingClientRect();
                        originLeft = r.left;
                        originTop = r.top;
                        break;
                    }
                    cb = cb.parentElement;
                }
                nativeRow.style.position = 'fixed';
                nativeRow.style.left = `${Math.round(itemRect.left - originLeft)}px`;
                nativeRow.style.top = `${Math.round(itemRect.top - originTop)}px`;
                nativeRow.style.width = `${Math.round(itemRect.width)}px`;
                nativeRow.style.height = `${Math.round(itemRect.height)}px`;
                nativeRow.style.margin = '0';
                nativeRow.style.padding = '0 10px';
                nativeRow.style.boxSizing = 'border-box';
                nativeRow.style.zIndex = '2147483000';
                nativeRow.style.background = customItem.classList.contains('is-selected') ? 'rgba(0, 122, 255, 0.14)' : '#ffffff';
                nativeRow.style.borderRadius = '9px';
                nativeRow.style.display = 'flex';
                nativeRow.style.alignItems = 'center';
                nativeRow.style.gap = '7px';
                const textWrap = nativeRow.querySelector('.bitable-perm-v2-role-menu-text');
                if (textWrap) {
                    textWrap.style.flex = '1';
                    textWrap.style.minWidth = '0';
                }
                const inputWrap = nativeRow.querySelector('.bitable-perm-v2-role-menu-input');
                if (inputWrap) {
                    inputWrap.style.flex = '1';
                    inputWrap.style.minWidth = '0';
                    inputWrap.style.width = 'auto';
                }
                input.style.width = '100%';
                input.style.boxSizing = 'border-box';
            }
            try { input.focus(); input.select?.(); } catch { /* ignore */ }
            let elapsed = 0;
            const finish = () => {
                if (!renamingRoleKey) return;
                renamingRoleKey = '';
                if (nativeRow.isConnected) {
                    if (prevStyle == null) nativeRow.removeAttribute('style');
                    else nativeRow.setAttribute('style', prevStyle);
                    if (currentProfile.enabled) nativeRow.setAttribute(roleHiddenAttribute, '');
                }
                if (customItem && customItem.isConnected) customItem.style.visibility = '';
                lastSignature = '';
                render(true);
            };
            input.addEventListener('keydown', event => {
                if (event.key === 'Escape') {
                    window.setTimeout(finish, 80);
                }
            });
            input.addEventListener('focusout', () => {
                window.setTimeout(() => {
                    if (renamingRoleKey && document.activeElement !== input) finish();
                }, 260);
            });
            const watch = () => {
                if (!renamingRoleKey) return;
                if (!nativeRow.isConnected || !nativeRow.querySelector('.bitable-perm-v2-role-menu-input')) {
                    finish();
                    return;
                }
                elapsed += 150;
                if (elapsed >= 30000) {
                    finish();
                    return;
                }
                window.setTimeout(watch, 150);
            };
            window.setTimeout(watch, 150);
        };

        const waitForNativeRename = (nativeRow, key) => {
            let tries = 0;
            const probe = () => {
                const input = nativeRow?.querySelector?.('.bitable-perm-v2-role-menu-input input');
                if (input) {
                    beginNativeRename(nativeRow, key, input);
                    return;
                }
                if (tries < 20) {
                    tries += 1;
                    window.setTimeout(probe, 50);
                }
            };
            window.setTimeout(probe, 30);
        };

        const openNativeMenuAt = (trigger, moreBtn, nativeRow, key) => {
            moreBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            let tries = 0;
            const tick = () => {
                const menu = findOpenMenu();
                if (menu) {
                    positionMenuAt(menu, trigger);
                    if (!menu.dataset.fbeRenameHooked) {
                        menu.dataset.fbeRenameHooked = '1';
                        menu.addEventListener('click', event => {
                            const item = event.target?.closest?.('.ud__menu-normal-item, [role="menuitem"]');
                            const label = (item?.innerText || '').replace(/\s+/g, ' ').trim();
                            if (/^(rename|重命名)/i.test(label)) waitForNativeRename(nativeRow, key);
                        }, true);
                    }
                    if (tries < 6) {
                        tries += 1;
                        window.setTimeout(tick, 60);
                    }
                    return;
                }
                if (tries < 20) {
                    tries += 1;
                    window.setTimeout(tick, 40);
                }
            };
            window.setTimeout(tick, 0);
        };

        const render = (force = false) => {
            if (!currentProfile.enabled) return false;
            if (renamingRoleKey) return true;
            const section = findSection();
            if (!section) return false;
            const { box, rows } = section;
            const keys = [];
            const rowById = new Map();
            const nameById = new Map();
            for (const { row, id, name } of rows) {
                if (rowById.has(id)) continue;
                rowById.set(id, row);
                nameById.set(id, name);
                keys.push(id);
            }
            const org = syncRoleOrg(readOrg(), keys);

            let host = document.getElementById(roleOrgHostId);
            const hostReady = Boolean(host) && host.parentElement === box;
            const allHidden = rows.every(item => item.row.hasAttribute(roleHiddenAttribute));
            const signature = JSON.stringify({
                keys,
                names: keys.map(key => nameById.get(key)),
                selected: keys.map(key => rowById.get(key)?.classList?.contains('isSelected') === true),
                org: { order: org.order, folders: org.folders },
                editing,
                allHidden,
            });

            // 数据没变就不重建，避免冲掉「确认删除？」、输入框和进行中的拖拽。
            if (!force && hostReady && signature === lastSignature) return true;
            if (drag) return true;
            const active = document.activeElement;
            if (!force && hostReady && active && host.contains(active) && active.tagName === 'INPUT') return true;
            lastSignature = signature;

            if (!hostReady) {
                host?.remove();
                host = document.createElement('div');
                host.id = roleOrgHostId;
                host.setAttribute('data-fbe-ui', '1');
                box.insertBefore(host, rows[0].row);
            }

            const persist = next => {
                GM_setValue(roleOrgKey, syncRoleOrg(next, keys));
                render(true);
            };

            for (const { row } of rows) row.setAttribute(roleHiddenAttribute, '');
            const layout = roleLayout(keys, org);
            host.innerHTML = '';

            const toolbar = document.createElement('div');
            toolbar.className = 'fbe-role-toolbar';
            const addBtn = document.createElement('button');
            addBtn.type = 'button';
            addBtn.className = 'fbe-role-btn is-primary';
            addBtn.textContent = '＋ 新建目录';
            addBtn.addEventListener('click', () => {
                const input = document.createElement('input');
                input.className = 'fbe-role-input';
                input.placeholder = '目录名称，回车确认';
                addBtn.replaceWith(input);
                input.focus();
                let done = false;
                const commit = () => {
                    if (done) return;
                    done = true;
                    const next = syncRoleOrg(readOrg(), keys);
                    if (createRoleFolder(next, input.value)) persist(next);
                    else render(true);
                };
                input.addEventListener('keydown', event => {
                    if (event.key === 'Enter') { event.preventDefault(); commit(); }
                    if (event.key === 'Escape') { event.preventDefault(); done = true; render(true); }
                });
                input.addEventListener('blur', commit, { once: true });
            });
            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.className = 'fbe-role-btn' + (editing ? ' is-primary' : '');
            editBtn.textContent = editing ? '保存' : '编辑';
            editBtn.addEventListener('click', () => {
                if (editing) {
                    const next = syncRoleOrg(readOrg(), keys);
                    for (const folder of next.folders) {
                        const draft = drafts.get(folder.id);
                        if (draft && draft !== folder.name) renameRoleFolder(next, folder.id, draft);
                    }
                    drafts.clear();
                    editing = false;
                    persist(next);
                } else {
                    editing = true;
                    render(true);
                }
            });
            toolbar.append(addBtn, editBtn);
            host.append(toolbar);

            const makeRoleItem = (key, containerKey) => {
                const native = rowById.get(key);
                const item = document.createElement('div');
                item.className = 'fbe-role-item';
                item.draggable = true;
                item.dataset.roleId = key;
                if (native?.classList?.contains('isSelected')) item.classList.add('is-selected');
                item.title = `${nameById.get(key) || key}（拖拽可排序或放入目录）`;
                const label = document.createElement('span');
                label.className = 'fbe-role-item-name';
                label.textContent = nameById.get(key) || key;
                item.append(label);

                const moreBtn = native?.querySelector?.(moreSelector);
                if (moreBtn) {
                    const more = document.createElement('button');
                    more.type = 'button';
                    more.className = 'fbe-role-item-more';
                    more.textContent = '⋯';
                    more.title = '更多操作';
                    more.addEventListener('click', event => {
                        event.stopPropagation();
                        openNativeMenuAt(more, moreBtn, native, key);
                    });
                    item.append(more);
                }

                item.addEventListener('click', () => {
                    if (!native) return;
                    native.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
                });
                item.addEventListener('dragstart', event => {
                    drag = { kind: 'role', key };
                    event.dataTransfer?.setData('text/plain', key);
                    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
                    item.classList.add('is-dragging');
                });
                item.addEventListener('dragend', () => {
                    drag = null;
                    item.classList.remove('is-dragging');
                    clearDropMarks(host);
                });
                item.addEventListener('dragover', event => {
                    if (!drag) return;
                    event.preventDefault();
                    event.stopPropagation();
                    clearDropMarks(host);
                    const rect = item.getBoundingClientRect();
                    item.classList.add(event.clientY < rect.top + rect.height / 2 ? 'is-drop-before' : 'is-drop-after');
                });
                item.addEventListener('drop', event => {
                    if (!drag) return;
                    event.preventDefault();
                    event.stopPropagation();
                    const rect = item.getBoundingClientRect();
                    const before = event.clientY < rect.top + rect.height / 2;
                    const next = syncRoleOrg(readOrg(), keys);
                    if (drag.kind === 'role') {
                        const list = containerKey === 'root'
                            ? next.order
                            : next.folders.find(folder => folder.id === containerKey)?.roles ?? [];
                        const at = list.indexOf(key);
                        const index = at < 0 ? list.length : (before ? at : at + 1);
                        insertRoleIntoOrg(next, drag.key, {
                            type: containerKey === 'root' ? 'root' : 'folder',
                            id: containerKey,
                            index,
                        });
                    } else if (drag.kind === 'folder') {
                        moveRoleFolder(next, drag.id, layout.folders.findIndex(folder => folder.id === containerKey) + (before ? 0 : 1));
                    }
                    drag = null;
                    persist(next);
                });
                return item;
            };

            const makeDropZone = (element, apply) => {
                element.addEventListener('dragover', event => {
                    if (!drag) return;
                    event.preventDefault();
                    clearDropMarks(host);
                    element.classList.add('is-drop-target');
                });
                element.addEventListener('drop', event => {
                    if (!drag) return;
                    event.preventDefault();
                    event.stopPropagation();
                    const current = drag;
                    drag = null;
                    apply(current);
                });
            };

            for (const folder of layout.folders) {
                const folderEl = document.createElement('div');
                folderEl.className = 'fbe-role-folder';

                const head = document.createElement('div');
                head.className = 'fbe-role-folder-head';
                head.draggable = true;

                if (!editing) {
                    const caret = document.createElement('span');
                    caret.className = 'fbe-role-caret';
                    caret.textContent = folder.collapsed ? '▸' : '▾';
                    const nameEl = document.createElement('span');
                    nameEl.className = 'fbe-role-folder-name';
                    nameEl.textContent = folder.name;
                    const count = document.createElement('span');
                    count.className = 'fbe-role-folder-count';
                    count.textContent = String(folder.roles.length);
                    head.append(caret, nameEl, count);
                } else {
                    const input = document.createElement('input');
                    input.className = 'fbe-role-input';
                    input.value = drafts.has(folder.id) ? drafts.get(folder.id) : folder.name;
                    input.addEventListener('input', () => drafts.set(folder.id, input.value));
                    input.addEventListener('keydown', keyEvent => {
                        if (keyEvent.key === 'Enter') {
                            keyEvent.preventDefault();
                            drafts.set(folder.id, input.value);
                            editBtn.click();
                        }
                        if (keyEvent.key === 'Escape') keyEvent.stopPropagation();
                    });
                    input.addEventListener('click', event => event.stopPropagation());
                    const del = document.createElement('button');
                    del.type = 'button';
                    del.className = 'fbe-role-delete';
                    del.textContent = '删除';
                    del.addEventListener('click', event => {
                        event.stopPropagation();
                        if (del.dataset.confirm !== '1') {
                            del.dataset.confirm = '1';
                            del.textContent = '确认删除';
                            return;
                        }
                        const next = syncRoleOrg(readOrg(), keys);
                        if (removeRoleFolder(next, folder.id)) {
                            drafts.delete(folder.id);
                            persist(next);
                        }
                    });
                    head.append(input, del);
                }

                head.addEventListener('click', () => {
                    if (editing) return;
                    const next = syncRoleOrg(readOrg(), keys);
                    if (toggleRoleFolder(next, folder.id)) persist(next);
                });
                head.addEventListener('dragstart', event => {
                    if (editing) { event.preventDefault(); return; }
                    drag = { kind: 'folder', id: folder.id };
                    event.dataTransfer?.setData('text/plain', folder.id);
                    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
                });
                head.addEventListener('dragend', () => {
                    drag = null;
                    clearDropMarks(host);
                });
                head.addEventListener('dragover', event => {
                    if (!drag) return;
                    event.preventDefault();
                    event.stopPropagation();
                    clearDropMarks(host);
                    if (drag.kind === 'folder') {
                        const rect = head.getBoundingClientRect();
                        head.classList.add(event.clientY < rect.top + rect.height / 2 ? 'is-drop-before' : 'is-drop-after');
                    } else {
                        folderEl.classList.add('is-drop-target');
                    }
                });
                head.addEventListener('drop', event => {
                    if (!drag) return;
                    event.preventDefault();
                    event.stopPropagation();
                    const rect = head.getBoundingClientRect();
                    const before = event.clientY < rect.top + rect.height / 2;
                    const next = syncRoleOrg(readOrg(), keys);
                    if (drag.kind === 'folder') {
                        moveRoleFolder(next, drag.id, layout.folders.findIndex(f => f.id === folder.id) + (before ? 0 : 1));
                    } else {
                        insertRoleIntoOrg(next, drag.key, { type: 'folder', id: folder.id });
                    }
                    drag = null;
                    persist(next);
                });

                const body = document.createElement('div');
                body.className = 'fbe-role-folder-body';
                body.hidden = folder.collapsed === true;
                if (folder.roles.length === 0) {
                    const empty = document.createElement('div');
                    empty.className = 'fbe-role-empty';
                    empty.textContent = '把角色拖到这里';
                    body.append(empty);
                } else {
                    for (const key of folder.roles) body.append(makeRoleItem(key, folder.id));
                }
                makeDropZone(body, current => {
                    if (current.kind !== 'role') return;
                    const next = syncRoleOrg(readOrg(), keys);
                    insertRoleIntoOrg(next, current.key, { type: 'folder', id: folder.id });
                    persist(next);
                });

                folderEl.append(head, body);
                host.append(folderEl);
            }

            const rootTitle = document.createElement('div');
            rootTitle.className = 'fbe-role-section-title';
            rootTitle.textContent = `未分类（${layout.root.length}）`;
            host.append(rootTitle);

            const rootEl = document.createElement('div');
            rootEl.className = 'fbe-role-root';
            for (const key of layout.root) rootEl.append(makeRoleItem(key, 'root'));
            makeDropZone(rootEl, current => {
                if (current.kind !== 'role') return;
                const next = syncRoleOrg(readOrg(), keys);
                insertRoleIntoOrg(next, current.key, { type: 'root' });
                persist(next);
            });
            host.append(rootEl);

            const note = document.createElement('div');
            note.className = 'fbe-role-note';
            note.textContent = editing ? '编辑模式下可改名或删除目录，完成后点「保存」。' : '拖拽可排序，拖到目录上可归类；点「编辑」可改名/删除目录。';
            host.append(note);
            return true;
        };

        let scanTimer = 0;
        const schedule = () => {
            if (!currentProfile.enabled || scanTimer) return;
            scanTimer = window.setTimeout(() => {
                scanTimer = 0;
                try {
                    render(false);
                } catch {
                    // 渲染失败时恢复原生列表，避免影响后台使用。
                    for (const node of document.querySelectorAll(`[${roleHiddenAttribute}]`)) {
                        node.removeAttribute(roleHiddenAttribute);
                    }
                    document.getElementById(roleOrgHostId)?.remove();
                    lastSignature = '';
                }
            }, 300);
        };

        syncRoleOrganizer = () => {
            if (currentProfile.enabled) return schedule();
            clearTimeout(scanTimer);
            scanTimer = 0;
            document.querySelectorAll(`[${roleHiddenAttribute}]`).forEach(row => row.removeAttribute(roleHiddenAttribute));
            document.getElementById(roleOrgHostId)?.remove();
            lastSignature = '';
        };
        ensureStyles();
        schedule();
        new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
        window.setInterval(schedule, 2000);
        if (typeof GM_addValueChangeListener === 'function') {
            GM_addValueChangeListener(roleOrgKey, () => schedule());
        }
    }

    if (document.body) {
        installObserversAndListeners();
        installCustomRoleOrganizer();
    } else {
        document.addEventListener('DOMContentLoaded', () => {
            installObserversAndListeners();
            installCustomRoleOrganizer();
        }, { once: true });
    }
})();
