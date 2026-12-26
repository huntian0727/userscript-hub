// ==UserScript==
// @name         飞书管理后台 · 我的常用
// @namespace    feishu-admin-favorites.local
// @version      0.20.4
// @description  飞书后台辅助工具，支持 AI 额度查询、用量日志与策略日志筛选、邮件日志详情快速预览与全量状态筛选、技能管理与插件管理四级菜单嵌入豆包开放平台页面、一键检查更新、常用入口、侧栏管理、GitHub 自动同步及开发者后台的自动版本发布。
// @match        https://baili-pharm.feishu.cn/admin*
// @match        https://admin.doubao.com/*
// @match        https://open.feishu.cn/app*
// @run-at       document-idle
// @sandbox      DOM
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      api.github.com
// @connect      huntian0727.github.io
// @updateURL   https://huntian0727.github.io/userscript-hub/userscripts/feishu-admin-favorites.meta.js
// @downloadURL https://huntian0727.github.io/userscript-hub/userscripts/feishu-admin-favorites.user.js
// ==/UserScript==

(() => {
    'use strict';

    if (location.origin === 'https://open.feishu.cn') {
        if (location.pathname === '/app' || location.pathname.startsWith('/app/')) installVersionRelease();
        return;
    }

    const storageKey = 'favorites';
    const positionKey = 'launcherPosition';
    const menuKey = 'hiddenSidebarMenus';
    const menuFilterKey = 'sidebarFilteringEnabled';
    const connectionKey = 'githubConnection';
    const baselineKey = 'githubSyncBaseline';
    const autoSyncConfigKey = 'githubAutoSyncConfig';
    const autoSyncStateKey = 'githubAutoSyncState';
    const autoSyncLockKey = 'githubAutoSyncLock';
    const hitLogPageSizeKey = 'hitLogPageSize';
    const hitLogFetchSettingsKey = 'hitLogFetchSettings';
    const defaultGitHubRepo = 'huntian0727/personal-sync';
    const githubFile = 'projects/feishu-admin-favorites/config.json';
    const legacyGitHubFile = 'feishu-admin-favorites.json';
    const backupFormat = 'feishu-admin-favorites';
    const backupSizeLimit = 1024 * 1024;
    const defaults = [
        { name: 'AI 限额管理', path: '/admin/aibilling/quota-manage?tab=member' },
    ];
    const hostId = 'feishu-admin-favorites';

    const doubaoAdmin = 'https://admin.doubao.com';
    const adminOrigins = new Set(['https://baili-pharm.feishu.cn', doubaoAdmin]);

    function adminPath(value) {
        if (typeof value !== 'string' || !value.trim()) return null;
        try {
            const url = new URL(value, location.origin);
            if (!adminOrigins.has(url.origin)) return null;
            if (url.username || url.password) return null;
            if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
                return url.pathname + url.search + url.hash;
            }
            // 两个后台共享收藏，豆包独有的路径需要保留域名。
            return url.origin === doubaoAdmin && !/^\/accounts(?:\/|$)/.test(url.pathname) ? url.href : null;
        } catch {
            return null;
        }
    }

    function menuKeyForUrl(key) {
        if (typeof key !== 'string' || !key.startsWith('url:')) return key;
        const path = adminPath(key.slice(4));
        return path ? `url:${path}` : key;
    }

    function sameSiteEndpoint(value, endpoint) {
        try {
            const url = new URL(value, document.baseURI);
            return url.origin === location.origin && url.pathname.replace(/\/$/, '') === endpoint;
        } catch {
            return false;
        }
    }

    if (!adminPath(location.href) || document.getElementById(hostId)) return;

    const datePresetPending = 'data-feishu-usage-preset-pending';
    const datePresetTransition = 'data-feishu-usage-preset-transition';
    const datePresetStyle = document.createElement('style');
    datePresetStyle.textContent = `
        [${datePresetPending}] .ud__picker-dropdown, .ud__picker-dropdown[${datePresetTransition}] {
            visibility: hidden !important; pointer-events: none !important;
        }
    `;

    installQuotaLookup();
    installUsagePresets();
    installUsageLogDefaults();
    installEmailLogPreview();
    installEmailLogStatusFilter();
    installHitLogDecisionFilter();
    installDeviceOldDeepLink();
    installDoubaoConsoleTabs();

    function releaseAppPath(path) {
        return /^\/app\/cli_[a-z\d_-]+(?=\/|$)/i.exec(path)?.[0] ?? null;
    }

    function installVersionRelease() {
        const panelId = 'feishu-auto-version-release';
        if (document.getElementById(panelId)) return;

        const settingsKey = `${panelId}:settings`;
        const panelPositionKey = `${panelId}:position`;

        function previousAppValue(setting) {
            const prefix = `${panelId}:${setting}:`;
            const key = Object.keys(localStorage).find(item => {
                if (!item.startsWith(prefix)) return false;
                const path = item.slice(prefix.length);
                return releaseAppPath(path) === path;
            });
            return key ? localStorage.getItem(key) : null;
        }

        const legacyEnabled = previousAppValue('enabled') === 'true';
        const previousSettings = previousAppValue('settings');
        const previousPosition = previousAppValue('position');
        const readSettings = () => JSON.parse(localStorage.getItem(settingsKey) ?? previousSettings ?? 'null') ??
            { create: legacyEnabled, save: legacyEnabled, publish: legacyEnabled };
        const readPosition = () => JSON.parse(localStorage.getItem(panelPositionKey) ?? previousPosition ?? 'null');

        let mountedApp = null;
        let unmount = null;
        function updateApp() {
            const appPath = releaseAppPath(location.pathname);
            if (appPath === mountedApp) return;
            unmount?.();
            mountedApp = appPath;
            unmount = appPath ? mountVersionRelease(appPath, { panelId, settingsKey, panelPositionKey, readSettings, readPosition }) : null;
        }

        window.navigation?.addEventListener('currententrychange', updateApp);
        window.addEventListener('popstate', updateApp);
        window.setInterval(updateApp, 500);
        updateApp();
    }

    function mountVersionRelease(appPath, preferences) {
        const { panelId, settingsKey, panelPositionKey, readSettings, readPosition } = preferences;
        const versionPath = `${appPath}/version`;
        const createPath = `${versionPath}/create`;
        const lifecycle = new AbortController();
        const { signal } = lifecycle;
        const onTargetApp = () => !signal.aborted && releaseAppPath(location.pathname) === appPath;
        const runKey = `${panelId}:run:${appPath}`;
        const tabKey = `${panelId}:tab`;
        const tabId = sessionStorage.getItem(tabKey) || crypto.randomUUID();
        sessionStorage.setItem(tabKey, tabId);
        const stepLabels = { create: '自动创建', save: '自动保存', publish: '自动申请发布' };
        const stageSteps = { creating: 'create', saving: 'save', submitting: 'publish', confirming: 'publish' };
        const steps = Object.keys(stepLabels);
        const versionPattern = /^\d+\.\d+\.\d+$/;
        const releaseLabels = ['确认发布', '申请线上发布', '申请上线', '提交发布'];
        const publishedLabels = ['已发布', '已上线'];
        const reviewLabels = ['审核中', '审批中', '待审核', '待审批', '待管理员审核', '已提交审核'];
        const readyLabel = '待申请';
        const dialogSelector = '[role="dialog"], [role="alertdialog"], dialog[open], .ud__modal, .semi-modal, .arco-modal, .ant-modal';
        const controlSelector = 'button, a, [role="button"], [role="link"], input[type="submit"], input[type="button"]';
        const stepTimeout = 30_000;
        const stageText = {
            creating: '正在打开创建表单',
            saving: '已点击保存，等待飞书返回版本详情',
            submitting: '已点击发布，等待确认或发布结果',
            confirming: '已提交，等待飞书返回结果',
        };

        const panel = document.createElement('div');
        panel.id = panelId;
        panel.style.cssText = 'position:fixed;left:0;top:0;z-index:9999;width:36px;height:36px;font:13px/1.4 system-ui,sans-serif;touch-action:none;user-select:none';
        const launcher = document.createElement('button');
        launcher.type = 'button';
        launcher.textContent = '版';
        launcher.setAttribute('aria-label', '版本自动化');
        launcher.setAttribute('aria-expanded', 'false');
        launcher.style.cssText = 'display:grid;place-items:center;box-sizing:border-box;width:100%;height:100%;padding:0;border:1px solid #dee0e3;border-radius:10px;background:#fff;color:#1f2329;box-shadow:0 2px 8px #0002;font:600 15px/1 system-ui,sans-serif;cursor:pointer';
        const menu = document.createElement('div');
        menu.id = `${panelId}-settings`;
        menu.hidden = true;
        menu.setAttribute('role', 'group');
        menu.setAttribute('aria-label', '版本自动化设置（所有应用共用）');
        menu.style.cssText = 'position:absolute;box-sizing:border-box;width:min(164px,calc(100vw - 8px));max-height:calc(100vh - 8px);overflow:auto;padding:6px;border:1px solid #dee0e3;border-radius:9px;background:#fff;color:#1f2329;box-shadow:0 4px 16px #0002';
        launcher.setAttribute('aria-controls', menu.id);
        const controls = document.createElement('div');
        controls.style.cssText = 'display:grid;gap:4px';
        const buttons = new Map();
        for (const step of steps) {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.step = step;
            button.style.cssText = 'padding:4px 7px;border:1px solid #dee0e3;border-radius:5px;background:#fff;color:#1f2329;text-align:left;cursor:pointer;font:inherit';
            controls.append(button);
            buttons.set(step, button);
        }
        const status = document.createElement('div');
        status.setAttribute('role', 'status');
        status.style.cssText = 'padding:5px 3px 0;color:#646a73;overflow-wrap:anywhere;font-size:12px';
        menu.append(controls, status);
        panel.append(launcher, menu);
        document.body.append(panel);

        let savedPosition = readPosition();
        let drag = null;
        let suppressClick = false;

        function panelBounds() {
            return {
                maxLeft: Math.max(0, document.documentElement.clientWidth - panel.offsetWidth),
                maxTop: Math.max(0, document.documentElement.clientHeight - panel.offsetHeight),
            };
        }

        function movePanel(left, top, { maxLeft, maxTop } = panelBounds()) {
            panel.style.left = `${clamp(left, maxLeft)}px`;
            panel.style.top = `${clamp(top, maxTop)}px`;
            placeMenu();
        }

        function restorePanelPosition() {
            if (panel.hidden || drag) return;
            const bounds = panelBounds();
            const { maxLeft, maxTop } = bounds;
            movePanel(savedPosition ? maxLeft * savedPosition.x : 24,
                savedPosition ? maxTop * savedPosition.y : maxTop - 24, bounds);
        }

        function placeMenu() {
            if (menu.hidden || panel.hidden) return;
            const { clientWidth, clientHeight } = document.documentElement;
            const { left, top, right, bottom } = panel.getBoundingClientRect();
            const { offsetWidth, offsetHeight } = menu;
            const gap = 6;
            let menuLeft = right + gap;
            let menuTop = top;
            if (menuLeft + offsetWidth > clientWidth) {
                menuLeft = left - gap - offsetWidth;
                if (menuLeft < 0) {
                    menuLeft = left;
                    menuTop = clientHeight - bottom >= top ? bottom + gap : top - gap - offsetHeight;
                }
            }
            menu.style.left = `${clamp(menuLeft, clientWidth - offsetWidth) - left}px`;
            menu.style.top = `${clamp(menuTop, clientHeight - offsetHeight) - top}px`;
        }

        function setMenuOpen(open) {
            menu.hidden = !open;
            launcher.setAttribute('aria-expanded', String(open));
            placeMenu();
        }

        function finishDrag(event) {
            if (drag?.pointerId !== event.pointerId) return;
            const { moved } = drag;
            drag = null;
            if (!moved) return;
            suppressClick = true;
            launcher.style.cursor = 'pointer';
            if (event.type === 'pointerup') {
                const { maxLeft, maxTop } = panelBounds();
                savedPosition = {
                    x: maxLeft ? panel.offsetLeft / maxLeft : (savedPosition?.x ?? 0),
                    y: maxTop ? panel.offsetTop / maxTop : (savedPosition?.y ?? 1),
                };
                localStorage.setItem(panelPositionKey, JSON.stringify(savedPosition));
            }
            restorePanelPosition();
        }

        panel.addEventListener('pointerdown', event => {
            if (!event.isPrimary || event.button !== 0) return;
            suppressClick = false;
            drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY,
                left: panel.offsetLeft, top: panel.offsetTop, moved: false };
            const target = event.target.closest('button') ?? panel;
            target.setPointerCapture(event.pointerId);
        });
        panel.addEventListener('pointermove', event => {
            if (drag?.pointerId !== event.pointerId) return;
            const dx = event.clientX - drag.x;
            const dy = event.clientY - drag.y;
            if (!drag.moved && Math.hypot(dx, dy) < 5) return;
            drag.moved = true;
            launcher.style.cursor = 'grabbing';
            movePanel(drag.left + dx, drag.top + dy);
        });
        for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            panel.addEventListener(eventName, finishDrag);
        }
        window.addEventListener('resize', restorePanelPosition, { signal });
        const menuResize = new ResizeObserver(placeMenu);
        menuResize.observe(menu);
        document.addEventListener('pointerdown', event => {
            if (!menu.hidden && !panel.contains(event.target)) setMenuOpen(false);
        }, { signal });
        document.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || menu.hidden) return;
            const focusInside = panel.contains(document.activeElement);
            setMenuOpen(false);
            if (focusInside) launcher.focus({ preventScroll: true });
        }, { signal });

        function show(message) {
            const settings = readSettings();
            for (const [step, button] of buttons) {
                const active = settings[step] === true;
                const label = `${stepLabels[step]}：${active ? '开' : '关'}`;
                if (button.textContent === label) continue;
                button.textContent = label;
                button.setAttribute('aria-pressed', String(active));
                button.style.background = active ? '#eaf0ff' : '#fff';
                button.style.borderColor = active ? '#3370ff' : '#dee0e3';
            }
            const active = steps.some(step => settings[step]);
            launcher.style.background = active ? '#eaf0ff' : '#fff';
            launcher.style.borderColor = active ? '#3370ff' : '#dee0e3';
            launcher.style.color = active ? '#245bdb' : '#1f2329';
            launcher.title = message ? `版本自动化 · ${message}` : '版本自动化（所有应用共用，可拖动）';
            if (status.textContent !== message) status.textContent = message;
            status.hidden = !message;
        }

        const cleanText = value => value.replace(/[\s，,。*：:]/g, '');
        const content = element => cleanText(element.textContent);
        function visible(element) {
            return Boolean(element?.getClientRects().length) && getComputedStyle(element).visibility === 'visible' &&
                !element.closest('[hidden], [aria-hidden="true"], [inert]');
        }

        function textElements(root, labels) {
            const normalizedLabels = labels.map(cleanText);
            const elements = new Set();
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                if (normalizedLabels.includes(cleanText(node.nodeValue)) && visible(node.parentElement)) elements.add(node.parentElement);
            }
            return [...elements];
        }

        function enabledControl(element) {
            return visible(element) && !element.closest(':disabled, [aria-disabled="true"], [aria-busy="true"]') &&
                getComputedStyle(element).pointerEvents !== 'none';
        }

        function action(root, labels) {
            const controls = [...root.querySelectorAll(controlSelector)].filter(element =>
                labels.includes(cleanText(element.value || element.textContent)) && visible(element));
            if (controls.length) return controls.length === 1 && enabledControl(controls[0]) ? controls[0] : null;

            const clickableText = textElements(root, labels).filter(element => !element.closest(controlSelector) &&
                enabledControl(element) && getComputedStyle(element).cursor === 'pointer');
            return clickableText.length === 1 ? clickableText[0] : null;
        }

        function nearLabel(root, label, find) {
            for (const element of textElements(root, [label])) {
                for (let region = element; region && region !== root; region = region.parentElement) {
                    const match = find(region);
                    if (match) return match;
                }
            }
            return null;
        }

        function createVersionAction() {
            const pendingNotice = '版本发布后，当前修改方可生效';
            const headerAction = nearLabel(document.body, pendingNotice, region => {
                if (content(region) !== '版本发布后当前修改方可生效创建版本') return null;
                return action(region, ['创建版本']);
            });
            if (headerAction) return headerAction;
            if (!textElements(document.body, [pendingNotice]).length) return null;

            // The version list may show the notice without a link in the header.
            return nearLabel(document.body, '版本管理与发布', region => {
                if (!textElements(region, ['版本号']).length || !textElements(region, ['版本状态']).length) return null;
                return action(region, ['创建版本']);
            });
        }

        function versionPanel() {
            return nearLabel(document.body, '版本详情', region => {
                const text = content(region);
                return text.includes('应用版本号') && text.includes('更新说明') && text.includes('权限变更') &&
                    textElements(region, ['返回']).length ? region : null;
            });
        }

        function formVersion(details) {
            if (!details) return null;
            const field = nearLabel(details.parentElement, '应用版本号', region => {
                if (!details.contains(region)) return null;
                const fields = [...region.querySelectorAll('input:not([type]), input[type="text"]')].filter(visible);
                return fields.length === 1 ? fields[0] : null;
            });
            const notes = [...details.querySelectorAll('textarea')].filter(visible);
            if (!field || notes.length !== 1 || !notes[0].value.trim()) return null;
            const version = field.value.trim();
            return versionPattern.test(version) ? version : null;
        }

        function detailsVersion(details) {
            if (!details) return null;
            return nearLabel(details.parentElement, '应用版本号', region =>
                details.contains(region) && /^应用版本号(\d+\.\d+\.\d+)$/.exec(content(region))?.[1]);
        }

        function detailStatus(details, labels) {
            return nearLabel(details.parentElement, '版本详情', region =>
                details.contains(region) && !content(region).includes('应用版本号') &&
                textElements(region, labels).length > 0);
        }

        function getVersionRow(version) {
            if (location.pathname.replace(/\/$/, '') !== versionPath) return null;
            return [...document.querySelectorAll('tr, [role="row"]')].find(row =>
                visible(row) && textElements(row, [version]).length);
        }

        function dialogsOnPage() {
            const dialogs = [...document.querySelectorAll(dialogSelector)].filter(visible);
            return dialogs.filter(element => !dialogs.some(other => other !== element && element.contains(other)));
        }

        function confirmAction(dialogs) {
            if (dialogs.length !== 1) return null;
            const dialog = dialogs[0];
            return action(dialog, releaseLabels) ||
                (/确认发布|申请线上发布|申请上线|提交发布|确认上线/.test(content(dialog)) ? action(dialog, ['确认', '确定']) : null);
        }

        function readRun() {
            return JSON.parse(localStorage.getItem(runKey) || 'null');
        }

        function writeRun(run) {
            localStorage.setItem(runKey, JSON.stringify(run));
        }

        function appPathForLink(link) {
            return link?.origin === location.origin ? releaseAppPath(link.pathname) : null;
        }

        function versionViewMatchesApp() {
            // The previous app's sidebar can still be visible during in-place navigation.
            const sidebarLinks = [...document.querySelectorAll('a[href*="/app/cli_"]')].filter(link =>
                visible(link) && content(link) === '版本管理与发布' && appPathForLink(link));
            return !sidebarLinks.length || sidebarLinks.some(link => appPathForLink(link) === appPath);
        }

        function advance(run, stage, button, extra = {}, step = stageSteps[stage]) {
            const targetApp = appPathForLink(button.closest('a[href]'));
            if (!readSettings()[step] || document.hidden || !onTargetApp() || !enabledControl(button) ||
                (targetApp && targetApp !== appPath)) return;
            // Record the click before navigation or a request can start.
            writeRun({ ...run, ...extra, stage, deadline: Date.now() + stepTimeout });
            show(stageText[stage]);
            button.click();
        }

        function finishRun(run, message, extra = {}) {
            writeRun({ stage: 'finished', lastVersion: run?.lastVersion, lastSubmittedVersion: run?.lastSubmittedVersion,
                ...extra, path: location.pathname, message });
            show(message);
        }

        function saveForm(path, details, run, autoCreated) {
            const version = formVersion(details);
            const save = details && action(details, ['保存']);
            if (!version || !save) return;
            if (autoCreated && textElements(document.body, ['当前修改均已发布']).length) {
                finishRun(run, '当前修改均已发布。可以手动检查创建表单。', { skipSavePath: path });
                return;
            }
            if (version === run.lastVersion) return show(`${version} 已保存，请核对当前版本号`);
            advance(run, 'saving', save, { version });
        }

        function checkRelease() {
            if (!onTargetApp() || document.hidden) return;
            const settings = readSettings();
            if (!steps.some(step => settings[step])) return show('');

            const path = location.pathname.replace(/\/$/, '');
            if ((path === versionPath || path.startsWith(`${versionPath}/`)) && !versionViewMatchesApp()) {
                return show('等待当前应用的版本页面加载');
            }
            const run = readRun();
            const dialogs = dialogsOnPage();
            const onVersionList = path === versionPath;
            const onCreatePage = path === createPath;
            const onDetailsPage = path.startsWith(`${versionPath}/`) && /^\d+$/.test(path.slice(versionPath.length + 1));
            const details = onCreatePage || onDetailsPage ? versionPanel() : null;
            const version = onDetailsPage ? detailsVersion(details) : null;
            const draft = version && detailStatus(details, [readyLabel]);

            if (!run || run.stage === 'finished') {
                const nextRun = { tabId, lastVersion: run?.lastVersion, lastSubmittedVersion: run?.lastSubmittedVersion };
                const message = run?.path === location.pathname ? run.message : '';
                if (run?.skipSavePath && !onCreatePage) finishRun(run, '');
                if (onCreatePage && settings.save && run?.skipSavePath !== path && !dialogs.length) {
                    show('等待创建表单就绪');
                    saveForm(path, details, nextRun, false);
                } else if (draft && settings.publish && version !== nextRun.lastSubmittedVersion) {
                    show('等待「申请发布」按钮就绪');
                    if (!dialogs.length) {
                        const publish = action(details, releaseLabels);
                        if (publish) advance(nextRun, 'submitting', publish, { version, detailPath: path });
                    } else if (run?.pausedPublishPath === path && run.pausedVersion === version) {
                        const confirm = confirmAction(dialogs);
                        if (confirm) advance(nextRun, 'confirming', confirm, { version, detailPath: path });
                    }
                } else if (settings.create && onVersionList && !dialogs.length) {
                    show(message || '等待出现待发布的修改');
                    const entry = createVersionAction();
                    if (entry) advance(nextRun, 'creating', entry);
                } else {
                    show(message || (settings.create && !onVersionList
                        ? '进入「版本管理与发布」列表页后才会自动创建'
                        : '等待到达已启用步骤的页面'));
                }
                return;
            }
            if (run.tabId !== tabId && run.deadline > Date.now()) return show('另一个标签页正在处理发布');
            if (run.stage === 'stopped') return show(run.message);

            const row = run.version ? getVersionRow(run.version) : null;
            const sameVersion = Boolean(version && version === run.version);
            const hasStatus = labels => sameVersion ? detailStatus(details, labels) : Boolean(row && textElements(row, labels).length);
            const published = hasStatus(publishedLabels);
            if (published || hasStatus(reviewLabels)) {
                finishRun(run, `${run.version} ${published ? '已发布' : '已提交，等待审核'}`, {
                    lastVersion: run.stage === 'saving' ? run.version : run.lastVersion,
                    lastSubmittedVersion: run.version,
                });
                return;
            }

            if (run.deadline <= Date.now()) {
                const message = `等待飞书响应超时。请核对版本页，关闭后重新开启相应开关可继续监听。`;
                writeRun({ ...run, stage: 'stopped', message });
                return show(message);
            }

            show(stageText[run.stage]);
            if (run.stage === 'creating' && onCreatePage && details && !dialogs.length) {
                if (settings.save) saveForm(path, details, run, true);
                else finishRun(run, '已打开创建表单，等待手动保存');
                return;
            }

            if (run.stage === 'saving' && hasStatus([readyLabel])) {
                const savedRun = { ...run, lastVersion: run.version };
                if (!settings.publish) {
                    finishRun(savedRun, `${run.version} 已保存，待申请发布`);
                } else if (sameVersion) {
                    const publish = dialogs.length ? confirmAction(dialogs) : action(details, releaseLabels);
                    if (publish) advance(savedRun, dialogs.length ? 'confirming' : 'submitting', publish, { detailPath: path });
                } else if (row && !dialogs.length) {
                    const link = action(row, [run.version, '查看详情', '版本详情']);
                    if (link && run.openedRow !== path) advance(savedRun, 'saving', link, { openedRow: path }, 'publish');
                }
                return;
            }

            if (run.stage === 'submitting' && path === run.detailPath && sameVersion) {
                const confirm = confirmAction(dialogs);
                if (!confirm) return;
                if (settings.publish) advance(run, 'confirming', confirm);
                else finishRun(run, '申请发布已暂停，等待手动确认', { pausedPublishPath: path, pausedVersion: version });
            }
        }

        let scheduled = 0;
        function schedule() {
            if (scheduled || !onTargetApp()) return;
            scheduled = window.setTimeout(async () => {
                scheduled = 0;
                if (!onTargetApp()) return;
                try {
                    if (navigator.locks) await navigator.locks.request(runKey, { ifAvailable: true }, lock => {
                        if (lock) checkRelease();
                    });
                    else show('此浏览器无法协调多标签页发布');
                } catch (error) {
                    console.error('[飞书自动发布]', error);
                    show('自动发布遇到错误，请核对版本页');
                }
            }, 180);
        }

        panel.addEventListener('click', async event => {
            if (!onTargetApp() || (suppressClick && event.detail !== 0)) return;
            const button = event.target.closest('button');
            if (button === launcher) {
                setMenuOpen(menu.hidden);
                return;
            }
            const step = button?.dataset.step;
            if (menu.hidden || !steps.includes(step) || !navigator.locks) return;
            await navigator.locks.request(runKey, {}, () => navigator.locks.request(settingsKey, {}, () => {
                if (!onTargetApp()) return;
                const settings = readSettings();
                settings[step] = !settings[step];
                localStorage.setItem(settingsKey, JSON.stringify(settings));
                const run = readRun();
                if (settings[step] && (run?.stage === 'stopped' || (step === 'save' && run?.skipSavePath))) {
                    finishRun(run, '');
                } else show('');
            }));
            schedule();
        });

        const pageObserver = new MutationObserver(records => {
            if (records.some(record => !panel.contains(record.target))) schedule();
        });
        pageObserver.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true,
            attributeFilter: ['class', 'style', 'href', 'disabled', 'hidden', 'aria-disabled', 'aria-hidden', 'aria-busy'] });
        window.addEventListener('storage', event => {
            if ([settingsKey, runKey, null].includes(event.key)) schedule();
            if (event.key === panelPositionKey || event.key === null) {
                savedPosition = readPosition();
                restorePanelPosition();
            }
        }, { signal });
        document.addEventListener('visibilitychange', schedule, { signal });
        window.addEventListener('popstate', schedule, { signal });
        const periodicCheck = window.setInterval(() => {
            if (steps.some(step => readSettings()[step])) schedule();
        }, 1000);
        show('');
        restorePanelPosition();
        schedule();
        return () => {
            lifecycle.abort();
            window.clearTimeout(scheduled);
            window.clearInterval(periodicCheck);
            menuResize.disconnect();
            pageObserver.disconnect();
            panel.remove();
        };
    }

    function findDatePreset(picker, label) {
        if (!picker.classList.contains('ud__picker-open')) return null;
        const anchor = picker.getBoundingClientRect();
        const matches = [];
        for (const dropdown of document.querySelectorAll('.ud__picker-dropdown')) {
            if (!dropdown.getClientRects().length || /(?:^|\s)ud-slide-up-leave(?:\s|-|$)/.test(dropdown.className)) continue;
            const button = [...dropdown.querySelectorAll('.ud__picker__footer__range__preset-btn')]
                .find(element => !element.matches(':disabled, [aria-disabled="true"]') && element.textContent.trim() === label);
            if (!button) continue;
            const box = dropdown.getBoundingClientRect();
            const distance = Math.min(Math.abs(box.top - anchor.bottom), Math.abs(box.bottom - anchor.top));
            matches.push({ dropdown, button, distance });
        }
        return matches.sort((first, second) => first.distance - second.distance)[0];
    }

    function chooseDatePreset(input, label, active) {
        const picker = input?.closest('.ud__picker');
        const body = document.body;
        if (!picker || input.disabled || !active() || body.hasAttribute(datePresetPending)) return Promise.resolve(false);
        if (!datePresetStyle.isConnected) document.head.append(datePresetStyle);
        body.setAttribute(datePresetPending, '');

        return new Promise(resolve => {
            const started = performance.now();
            function choose() {
                if (!active() || !picker.isConnected || performance.now() - started > 1000) {
                    body.removeAttribute(datePresetPending);
                    resolve(false);
                    return;
                }
                const match = findDatePreset(picker, label);
                if (!match) {
                    requestAnimationFrame(choose);
                    return;
                }
                match.dropdown.setAttribute(datePresetTransition, '');
                match.button.click();
                body.removeAttribute(datePresetPending);
                window.setTimeout(() => match.dropdown.removeAttribute(datePresetTransition), 300);
                requestAnimationFrame(() => resolve(true));
            }
            if (!picker.classList.contains('ud__picker-open')) {
                input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }));
            }
            requestAnimationFrame(choose);
        });
    }

    function installUsagePresets() {
        const labels = ['近一周', '近一月', '近三月', '近半年', '近一年'];
        const cards = new Map();
        const onUsagePage = () => location.pathname.replace(/\/$/, '') === '/admin/aibilling/usage-overview';
        let frame = 0;

        const style = document.createElement('style');
        style.textContent = `
            [data-feishu-usage-preset-host] { flex-wrap: wrap; gap: 4px 12px; align-items: center; }
            [data-feishu-usage-presets] {
                display: flex; flex-wrap: wrap; align-items: center; gap: 2px 4px;
                width: var(--feishu-usage-filter-width); max-width: 100%; margin-inline-start: auto;
            }
            [data-feishu-usage-presets][data-feishu-usage-preset-standalone] { margin-block-start: 8px; }
            [data-feishu-usage-presets] button {
                height: 24px; min-width: 0; padding: 0 8px; font-size: 13px;
            }
            [data-feishu-usage-presets] button[aria-pressed="true"] {
                background: var(--ud-token-primary-fill-solid-01, #eaf0ff);
            }
        `;

        function currentRange(filters) {
            const start = filters.querySelector('.ud__picker-input-start');
            const end = filters.querySelector('.ud__picker-input-end');
            return start && end ? `${start.value}|${end.value}` : null;
        }

        function refreshPressed(card) {
            const current = currentRange(card.filters);
            for (const button of card.toolbar.querySelectorAll('button')) {
                const pressed = card.selected?.label === button.textContent && card.selected.range === current;
                button.setAttribute('aria-pressed', String(pressed));
            }
        }

        async function applyPreset(card, button, label) {
            const input = card.filters.querySelector('.ud__picker-input-start');
            if (!await chooseDatePreset(input, label, onUsagePage) || !button.isConnected) return;
            button.focus({ preventScroll: true });
            card.selected = { label, range: currentRange(card.filters) };
            refreshPressed(card);
        }

        function createToolbar(filters, divider) {
            const toolbar = document.createElement('div');
            toolbar.setAttribute('data-feishu-usage-presets', '');
            toolbar.setAttribute('role', 'group');
            toolbar.setAttribute('aria-label', '时间范围快捷选项');
            const features = divider.previousElementSibling;
            const host = features?.matches('[class*="enableFeatureWrap-"]') ? features : null;
            const card = { filters, toolbar, host };
            for (const label of labels) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'ud__button ud__button--text ud__button--text-primary ud__button--size-md';
                button.textContent = label;
                button.addEventListener('click', () => applyPreset(card, button, label));
                toolbar.append(button);
            }
            if (host) {
                host.setAttribute('data-feishu-usage-preset-host', '');
                host.append(toolbar);
            } else {
                toolbar.setAttribute('data-feishu-usage-preset-standalone', '');
                divider.before(toolbar);
            }
            resize.observe(filters);
            return card;
        }

        function refresh() {
            frame = 0;
            const active = onUsagePage();
            for (const [section, card] of cards) {
                if (active && section.isConnected && card.filters.isConnected && card.toolbar.isConnected) continue;
                card.toolbar.remove();
                card.host?.removeAttribute('data-feishu-usage-preset-host');
                resize.unobserve(card.filters);
                cards.delete(section);
            }
            if (!active) return;
            if (!style.isConnected) document.head.append(style);
            for (const section of document.querySelectorAll('[class*="usageWrap-"]')) {
                const filters = section.querySelector('[class*="usageTop-"]');
                const divider = section.previousElementSibling;
                if (!filters?.querySelector('.ud__picker-input-start') || !divider?.matches('[class*="splitLine-"]')) continue;
                if (!cards.has(section)) cards.set(section, createToolbar(filters, divider));
                const card = cards.get(section);
                card.toolbar.style.setProperty('--feishu-usage-filter-width', `${filters.offsetWidth}px`);
                refreshPressed(card);
            }
        }

        function schedule() {
            if (!frame && (onUsagePage() || cards.size)) frame = requestAnimationFrame(refresh);
        }

        const resize = new ResizeObserver(schedule);
        new MutationObserver(schedule).observe(document.body, {
            subtree: true, childList: true, attributes: true, attributeFilter: ['value'],
        });
        window.addEventListener('popstate', schedule);
        schedule();
    }

    function installUsageLogDefaults() {
        const organization = '百利天恒集团';
        const modalSelector = '.ud__modal[role="dialog"]';
        const autoPickerAttribute = 'data-feishu-usage-log-auto-picker';
        const onLogPage = () => location.pathname.replace(/\/$/, '') === '/admin/aibilling/usage-log';
        const visible = element => Boolean(element?.getClientRects().length) && getComputedStyle(element).visibility === 'visible';
        let visit = null;
        let frame = 0;

        const style = document.createElement('style');
        style.textContent = `[${autoPickerAttribute}] { opacity: 0 !important; pointer-events: none !important; }`;

        function enabledButton(scope, label) {
            return scope && [...scope.querySelectorAll('button')].find(button =>
                button.textContent.trim() === label && visible(button) && !button.matches(':disabled, [aria-disabled="true"]'));
        }

        function active(state) {
            return visit === state && onLogPage() && state.form.isConnected && !state.cancelled;
        }

        function waitFor(state, read, timeout = 6000) {
            const deadline = performance.now() + timeout;
            return new Promise(resolve => {
                function check() {
                    if (!active(state) || performance.now() >= deadline) {
                        resolve(null);
                        return;
                    }
                    const value = read();
                    if (value) resolve(value);
                    else window.setTimeout(check, 40);
                }
                check();
            });
        }

        function organizationRow(row) {
            return [...row.querySelectorAll('[class*="title_"]')].some(label => label.textContent.trim() === organization);
        }

        function organizationCheckbox(dialog) {
            const rows = [...dialog.querySelectorAll('[role="tree"] [role="treeitem"]')].filter(row => visible(row) && organizationRow(row));
            return rows.length === 1 && rows[0].querySelector('input[type="checkbox"]:not(:disabled)');
        }

        function selectedRows(dialog) {
            return [...dialog.querySelectorAll('[class*="selected-area_"] [class*="entity-item_"]')];
        }

        function onlyOrganization(dialog) {
            const rows = selectedRows(dialog);
            return rows.length === 1 && organizationRow(rows[0]);
        }

        async function setMemberMode(state) {
            const readMode = () => state.object.querySelector('.ai-billing-log-entity-select .ud__select__selector__selectItem')?.textContent.trim();
            if (readMode() === '成员') return true;
            const trigger = state.object.querySelector('.ai-billing-log-entity-select .ud__select__selector');
            if (!trigger) return false;
            trigger.click();
            const option = await waitFor(state, () => [...document.querySelectorAll('.ud__select__dropdown .ud__select__list__item')]
                .find(element => visible(element) && element.textContent.trim() === '成员'));
            if (!option) return false;
            option.click();
            return Boolean(await waitFor(state, () => readMode() === '成员'));
        }

        function displayedMemberPicker(object) {
            return [...object.querySelectorAll('.admin__entity-picker-select')].find(visible);
        }

        function displayedOrganization(object) {
            const picker = displayedMemberPicker(object);
            return picker && [...picker.querySelectorAll('.ud__tag')].some(tag => visible(tag) && tag.textContent.trim() === organization);
        }

        async function setOrganization(state) {
            if (!await setMemberMode(state) || !active(state)) return false;
            const picker = await waitFor(state, () => displayedMemberPicker(state.object));
            const opener = picker?.querySelector('button[class*="edit-icon_"]');
            if (!opener) return false;
            const previous = new Set(document.querySelectorAll(modalSelector));
            opener.click();
            const dialog = await waitFor(state, () => [...document.querySelectorAll(modalSelector)].find(el =>
                !previous.has(el) && visible(el) && [...el.querySelectorAll('[class*="modal__title"]')]
                    .some(title => title.textContent.trim() === '请选择')));
            if (!dialog) return false;
            state.dialog = dialog;
            const portal = dialog.closest('.ud__dialog__root');
            if (portal?.querySelectorAll('[role="dialog"]').length === 1) {
                if (!style.isConnected) document.head.append(style);
                portal.setAttribute(autoPickerAttribute, '');
                state.portal = portal;
            }
            if (!onlyOrganization(dialog)) {
                let checkbox = await waitFor(state, () => organizationCheckbox(dialog));
                if (!checkbox) return false;
                if (selectedRows(dialog).length) {
                    const clear = enabledButton(dialog, '清空');
                    if (!clear) return false;
                    clear.click();
                    checkbox = await waitFor(state, () => !selectedRows(dialog).length && organizationCheckbox(dialog));
                    if (!checkbox) return false;
                }
                if (!checkbox.checked) checkbox.click();
                if (!await waitFor(state, () => onlyOrganization(dialog))) return false;
            }
            const confirm = await waitFor(state, () => enabledButton(dialog, '确定'));
            if (!confirm) return false;
            confirm.click();
            return Boolean(await waitFor(state, () => !visible(dialog) && displayedOrganization(state.object)));
        }

        async function initialize(state) {
            try {
                if (!await setOrganization(state)) return;
                const start = state.form.querySelector('.ud__picker-input-start');
                if (!await chooseDatePreset(start, '近一周', () => active(state))) return;
                const query = await waitFor(state, () => {
                    const end = state.form.querySelector('.ud__picker-input-end');
                    return start.value && end?.value && displayedOrganization(state.object) && enabledButton(state.form, '查询');
                });
                if (query && active(state)) query.click();
            } finally {
                state.done = true;
                if (state.dialog && visible(state.dialog) && active(state)) enabledButton(state.dialog, '取消')?.click();
                state.portal?.removeAttribute(autoPickerAttribute);
            }
        }

        function refresh() {
            frame = 0;
            if (!onLogPage()) {
                visit = null;
                return;
            }
            if (visit || [...document.querySelectorAll(modalSelector)].some(visible)) return;
            const object = document.querySelector('label[title="对象"]')?.closest('.ud__form__item');
            const form = object?.closest('[class*="filterWrap-"]');
            if (!form?.querySelector('.ud__picker-input-start') || !enabledButton(form, '查询')) return;
            visit = { form, object };
            void initialize(visit).catch(error => console.warn('飞书后台助手：用量日志自动查询未完成。', error.message));
        }

        function schedule() {
            if (!frame && (onLogPage() || visit)) frame = requestAnimationFrame(refresh);
        }

        function preserveManualFilters(event) {
            if (event.isTrusted && visit && !visit.done && (visit.form.contains(event.target) || visit.dialog?.contains(event.target))) {
                visit.cancelled = true;
                visit.portal?.removeAttribute(autoPickerAttribute);
            }
        }

        new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
        document.addEventListener('pointerdown', preserveManualFilters, true);
        document.addEventListener('keydown', preserveManualFilters, true);
        window.addEventListener('popstate', schedule);
        window.addEventListener('pageshow', event => {
            if (event.persisted && onLogPage()) {
                visit = null;
                schedule();
            }
        });
        schedule();
    }

    function installEmailLogPreview() {
        const pagePath = '/admin/email/tools/sendAndReceiveLog';
        const onEmailLogPage = () => location.pathname.replace(/\/$/, '') === pagePath;
        const previewAttr = 'data-feishu-email-preview';
        const attachmentsRowAttr = 'data-feishu-email-attachments-row';
        const attachmentsOpenAttr = 'data-feishu-email-attachments-open';
        const nativeToggleAttr = 'data-feishu-email-native-toggle';
        const customAttr = 'data-feishu-email-custom';
        const attachmentsWrapAttr = 'data-feishu-email-attachments-wrap';
        const attachmentsToggleAttr = 'data-feishu-email-attachments-toggle';
        const selectedRowAttr = 'data-feishu-email-selected';
        const styleId = 'feishu-email-log-preview-style';
        const style = document.createElement('style');
        style.id = styleId;
        style.textContent = `
            .ud__drawer__root[${previewAttr}] .ud__drawer__content__wrapper {
                left: 0 !important;
                right: auto !important;
                transform: translateX(0) !important;
                width: min(680px, 56.7%) !important;
                max-width: 100% !important;
                border-radius: 10px 0 0 10px;
                box-shadow: 10px 0 26px rgba(38, 53, 83, .10);
            }
            .ud__drawer__root[${previewAttr}] [${attachmentsRowAttr}]:not([${attachmentsOpenAttr}]) {
                display: none !important;
            }
            .ud__drawer__root[${previewAttr}] [${nativeToggleAttr}] { display: none !important; }
            .ud__drawer__root[${previewAttr}] [${attachmentsWrapAttr}] {
                display: flex; justify-content: center; margin: 6px 0 2px;
            }
            .ud__drawer__root[${previewAttr}] [${attachmentsToggleAttr}] {
                display: inline-flex; align-items: center; gap: 4px;
            }
            tr[${selectedRowAttr}] > td:nth-child(5),
            tr[${selectedRowAttr}] > td:nth-child(6) {
                background: #eef4ff !important;
            }
        `;
        let frame = 0;
        let selectedRow = null;
        let activeRecord = null;

        function rowLabel(row) {
            return row?.children?.[0]?.textContent?.trim() ?? '';
        }

        function findDrawer() {
            const roots = [...document.querySelectorAll('.ud__drawer__root')];
            const titled = roots.find(root => {
                if (!root.classList.contains('ud__drawer-open')) return false;
                const title = root.querySelector('.ud__drawer__header__title')?.textContent?.trim() ?? '';
                return /email record details|邮件记录详情|郵件記錄詳情/i.test(title);
            });
            if (titled) return titled;
            return roots.find(root => root.classList.contains('ud__drawer-open') &&
                root.querySelector('.ud__drawer__content .ud__row')) ?? null;
        }

        function findNativeToggle(content) {
            const buttons = [...content.querySelectorAll('button')].filter(button =>
                !button.closest(`[${customAttr}]`) &&
                !button.closest('.ud__collapse') &&
                button.textContent.trim());
            return buttons.find(button =>
                /show more|fold|expand|collapse|展开|更多|收起|折叠/i.test(button.textContent.trim())) ?? buttons[0] ?? null;
        }

        function updateAttachmentToggle(button, row) {
            const open = Boolean(activeRecord?.attachmentsOpen);
            const count = row?.children?.[1]?.textContent?.trim() || '0';
            const label = button.querySelector('[data-feishu-email-attachments-label]');
            if (label) {
                label.textContent = activeRecord?.chinese
                    ? `${open ? '收起' : '展开'}附件（${count}）`
                    : `${open ? 'Hide' : 'Show'} attachments (${count})`;
            }
            const icon = button.querySelector('[data-feishu-email-attachments-icon]');
            if (icon) icon.style.transform = open ? 'rotate(180deg)' : '';
        }

        function ensureAttachmentsToggle(content, attachmentsRow) {
            const fields = attachmentsRow.parentElement;
            if (!fields) return;
            let wrap = content.querySelector(`[${attachmentsWrapAttr}]`);
            if (wrap && wrap.parentElement !== fields) {
                wrap.remove();
                wrap = null;
            }
            if (!wrap) {
                wrap = document.createElement('div');
                wrap.setAttribute(attachmentsWrapAttr, '');
                wrap.setAttribute(customAttr, 'attachments');
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'ud__button ud__button--text ud__button--text-default ud__button--size-md';
                button.setAttribute(attachmentsToggleAttr, '');
                button.setAttribute('aria-expanded', 'false');
                const label = document.createElement('span');
                label.setAttribute('data-feishu-email-attachments-label', '');
                const icon = document.createElement('span');
                icon.setAttribute('data-feishu-email-attachments-icon', '');
                icon.style.display = 'inline-flex';
                icon.style.marginLeft = '4px';
                icon.style.transition = 'transform .12s ease';
                icon.innerHTML = '<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" data-icon="DownOutlined"><path d="M2.293 7.707a1 1 0 0 1 1.414 0L12 16l8.293-8.293a1 1 0 1 1 1.414 1.414l-8.293 8.293a2 2 0 0 1-2.828 0L2.293 9.121a1 1 0 0 1 0-1.414Z" fill="currentColor"/></svg>';
                button.append(label, icon);
                button.addEventListener('click', event => {
                    event.preventDefault();
                    event.stopPropagation();
                    const currentContent = button.closest('.ud__drawer__content');
                    const row = currentContent?.querySelector(`[${attachmentsRowAttr}]`);
                    if (!row || !activeRecord) return;
                    activeRecord.attachmentsOpen = !activeRecord.attachmentsOpen;
                    row.toggleAttribute(attachmentsOpenAttr, activeRecord.attachmentsOpen);
                    updateAttachmentToggle(button, row);
                });
                wrap.append(button);
                for (const stale of content.querySelectorAll(`[${attachmentsWrapAttr}]`)) {
                    if (stale !== wrap) stale.remove();
                }
                fields.append(wrap);
            }
            const button = wrap.querySelector(`[${attachmentsToggleAttr}]`);
            if (button) {
                button.setAttribute('aria-expanded', String(Boolean(activeRecord?.attachmentsOpen)));
                updateAttachmentToggle(button, attachmentsRow);
            }
        }

        function clearSelectedRow() {
            if (selectedRow?.isConnected) selectedRow.removeAttribute(selectedRowAttr);
            for (const row of document.querySelectorAll(`[${selectedRowAttr}]`)) {
                row.removeAttribute(selectedRowAttr);
            }
            selectedRow = null;
        }

        function markSelectedRow(row) {
            if (selectedRow === row && row.hasAttribute(selectedRowAttr)) return;
            clearSelectedRow();
            selectedRow = row;
            row.setAttribute(selectedRowAttr, '');
        }

        function apply() {
            frame = 0;
            if (!onEmailLogPage()) {
                clearSelectedRow();
                activeRecord = null;
                if (style.isConnected) style.remove();
                return;
            }
            if (!style.isConnected) document.head.append(style);
            const root = findDrawer();
            if (!root) {
                clearSelectedRow();
                activeRecord = null;
                return;
            }
            root.setAttribute(previewAttr, '');
            const content = root.querySelector('.ud__drawer__content');
            if (!content) return;
            const rows = [...content.querySelectorAll('.ud__row')];
            if (!rows.length) return;

            const basic = rows.slice(0, 6);
            const signature = basic
                .map(row => `${rowLabel(row)}|${row.children?.[1]?.textContent?.trim() ?? ''}`)
                .join('\n');
            if (!activeRecord || activeRecord.signature !== signature) {
                activeRecord = {
                    signature,
                    autoClicked: false,
                    recipientHandled: false,
                    attachmentsOpen: false,
                    chinese: /[\u4e00-\u9fff]/.test(basic.map(rowLabel).join('')),
                };
            }

            const expanded = rows.length >= 9 ||
                rows.some(row => /^(?:Message ID|Email size|Attachments|邮件\s*ID|邮件大小|附件)$/i.test(rowLabel(row)));
            if (!expanded) {
                if (activeRecord.autoClicked) return;
                const toggle = findNativeToggle(content);
                if (!toggle) return;
                activeRecord.autoClicked = true;
                toggle.click();
                window.setTimeout(schedule, 80);
                return;
            }

            const nativeToggle = findNativeToggle(content);
            if (nativeToggle) {
                const wrapper = nativeToggle.parentElement;
                const target = wrapper && !wrapper.querySelector('.ud__row') ? wrapper : nativeToggle;
                if (!target.hasAttribute(nativeToggleAttr)) target.setAttribute(nativeToggleAttr, '');
            }

            const attachmentsRow = rows[rows.length - 1];
            attachmentsRow.setAttribute(attachmentsRowAttr, '');
            attachmentsRow.toggleAttribute(attachmentsOpenAttr, Boolean(activeRecord.attachmentsOpen));
            ensureAttachmentsToggle(content, attachmentsRow);

            if (!activeRecord.recipientHandled) {
                const headers = [...content.querySelectorAll('.ud__collapse-header')];
                if (headers.length) {
                    activeRecord.recipientHandled = true;
                    for (const header of headers) {
                        if (header.getAttribute('aria-expanded') === 'true') header.click();
                    }
                }
            }
        }

        function schedule() {
            if (!frame) frame = requestAnimationFrame(apply);
        }

        document.addEventListener('click', event => {
            if (!onEmailLogPage()) return;
            const target = event.target;
            if (!target || typeof target.closest !== 'function') return;
            const row = target.closest('tbody.ud__table-tbody tr[data-row-key]');
            if (!row || target.closest('input, button, a, label')) return;
            markSelectedRow(row);
            schedule();
        }, true);

        new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
        window.addEventListener('popstate', schedule);
        window.addEventListener('pageshow', event => {
            if (event.persisted) schedule();
        });
        schedule();
    }

    function installEmailLogStatusFilter() {
        const pagePath = '/admin/email/tools/sendAndReceiveLog';
        const onEmailLogPage = () => location.pathname.replace(/\/$/, '') === pagePath;
        const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
        const rowAttr = 'data-feishu-email-status-row';
        const controlAttr = 'data-feishu-email-status-control';
        const menuAttr = 'data-feishu-email-status-menu';
        const optionAttr = 'data-feishu-email-status-option';
        const panelAttr = 'data-feishu-email-bulk-panel';
        const nativeHiddenAttr = 'data-feishu-email-bulk-native-hidden';
        const styleId = 'feishu-email-log-status-filter-style';
        const SCAN_PAGE_SIZE = 100;
        const SCAN_CONCURRENCY = 10;
        const SCAN_MAX_TOTAL = 10000;
        const SCAN_TIMEOUT = 20000;
        const ROW_HEIGHT = 46;
        const checkIcon = '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="m5 12.5 4.2 4.2L19 7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        const arrowIcon = '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M2.293 7.707a1 1 0 0 1 1.414 0L12 16l8.293-8.293a1 1 0 1 1 1.414 1.414l-8.293 8.293a2 2 0 0 1-2.828 0L2.293 9.121a1 1 0 0 1 0-1.414Z" fill="currentColor"/></svg>';
        const style = document.createElement('style');
        style.id = styleId;
        style.textContent = `
            .feishu-email-status-wrap { position: relative; width: 240px; max-width: 100%; }
            .feishu-email-status-control {
                display: flex; align-items: center; justify-content: space-between; gap: 8px;
                height: 32px; padding: 0 10px; border: 1px solid #d0d5dd; border-radius: 6px;
                background: #fff; color: #1f2329; font-size: 14px; line-height: 30px;
                cursor: pointer; user-select: none; white-space: nowrap;
            }
            .feishu-email-status-control:hover { border-color: #3370ff; }
            .feishu-email-status-control:focus-visible { outline: 2px solid #3370ff; outline-offset: 1px; }
            .feishu-email-status-value { overflow: hidden; text-overflow: ellipsis; }
            .feishu-email-status-arrow { display: inline-flex; flex: none; color: #8a929e; }
            .feishu-email-status-arrow svg { width: 12px; height: 12px; }
            .feishu-email-status-control[aria-expanded="true"] .feishu-email-status-arrow { transform: rotate(180deg); }
            .feishu-email-status-menu {
                position: absolute; top: calc(100% + 4px); left: 0; z-index: 1200;
                width: 240px; max-height: 280px; overflow-y: auto; padding: 4px 0;
                background: #fff; border: 1px solid #e4e7ed; border-radius: 8px;
                box-shadow: 0 6px 20px rgba(31, 35, 41, .12);
            }
            .feishu-email-status-menu[hidden] { display: none !important; }
            .feishu-email-status-option {
                display: flex; align-items: center; gap: 8px; width: 100%;
                padding: 7px 12px; border: 0; background: transparent; color: #1f2329;
                font: inherit; font-size: 13px; line-height: 20px; text-align: left;
                white-space: nowrap; cursor: pointer;
            }
            .feishu-email-status-option:hover { background: #f5f6f8; }
            .feishu-email-status-option.is-selected { color: #3370ff; background: #f0f5ff; }
            .feishu-email-status-option.is-all { border-bottom: 1px solid #eef0f4; margin-bottom: 2px; border-radius: 4px 4px 0 0; }
            .feishu-email-status-check { display: inline-flex; width: 14px; height: 14px; flex: none; color: #3370ff; }
            .feishu-email-status-check svg { width: 14px; height: 14px; }
            [${nativeHiddenAttr}] { display: none !important; }
            .feishu-email-bulk-panel { margin: 14px 0 0; padding: 0 0 4px; border-top: 1px solid #eef0f4; color: #1f2329; }
            .feishu-email-bulk-panel[hidden] { display: none !important; }
            .feishu-email-bulk-head {
                display: flex; align-items: center; justify-content: space-between; gap: 12px;
                flex-wrap: wrap; padding: 10px 0 10px;
            }
            .feishu-email-bulk-title strong { display: block; font-size: 13px; font-weight: 600; }
            .feishu-email-bulk-subtitle { display: block; margin-top: 2px; color: #6b7280; font-size: 12px; }
            .feishu-email-bulk-tools { display: flex; align-items: center; gap: 10px; }
            .feishu-email-bulk-progress { display: flex; align-items: center; gap: 8px; color: #3370ff; font-size: 12px; white-space: nowrap; }
            .feishu-email-bulk-progress[hidden] { display: none !important; }
            .feishu-email-bulk-bar { width: 120px; height: 6px; border-radius: 99px; background: #e8eefc; overflow: hidden; }
            .feishu-email-bulk-bar span { display: block; height: 100%; width: 0; background: #3370ff; border-radius: 99px; transition: width .2s ease; }
            .feishu-email-bulk-retry {
                height: 28px; padding: 0 14px; border: 1px solid #d0d5dd; border-radius: 6px;
                background: #fff; color: #1f2329; font: inherit; font-size: 12px; cursor: pointer;
            }
            .feishu-email-bulk-retry:hover { border-color: #3370ff; color: #3370ff; }
            .feishu-email-bulk-retry[hidden] { display: none !important; }
            .feishu-email-bulk-scroll { overflow-x: auto; border-radius: 8px; }
            .feishu-email-bulk-inner { min-width: 900px; }
            .feishu-email-bulk-thead, .feishu-email-bulk-row {
                display: grid; grid-template-columns: 150px minmax(210px, 1.6fr) minmax(180px, 1.1fr) minmax(180px, 1.1fr) 120px;
                align-items: center; column-gap: 12px; padding: 0 14px; min-width: 0;
            }
            .feishu-email-bulk-thead {
                height: 40px; background: #fafbfc; border-top: 1px solid #eef0f4; border-bottom: 1px solid #eef0f4;
                color: #4b5563; font-size: 12px; font-weight: 500; white-space: nowrap; box-sizing: border-box;
            }
            .feishu-email-bulk-body {
                position: relative; height: 480px; max-height: 60vh; min-height: 300px;
                overflow-y: auto; border-bottom: 1px solid #eef0f4; box-sizing: border-box;
            }
            .feishu-email-bulk-spacer { position: relative; }
            .feishu-email-bulk-rows { position: absolute; top: 0; left: 0; right: 0; }
            .feishu-email-bulk-row {
                height: ${ROW_HEIGHT}px; border-bottom: 1px solid #f0f2f5; box-sizing: border-box;
                background: #fff; font-size: 13px; cursor: pointer;
            }
            .feishu-email-bulk-row:hover { background: #f7f9fc; }
            .feishu-email-bulk-row > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
            .feishu-email-bulk-time { color: #4b5563; font-size: 12px; font-variant-numeric: tabular-nums; }
            .feishu-email-bulk-status { display: inline-flex; align-items: center; gap: 6px; }
            .feishu-email-bulk-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: #bbbfc4; }
            .feishu-email-bulk-status.success .feishu-email-bulk-dot { background: #34c724; }
            .feishu-email-bulk-status.error .feishu-email-bulk-dot { background: #f54a45; }
            .feishu-email-bulk-status.warning .feishu-email-bulk-dot { background: #ff8800; }
            .feishu-email-bulk-message {
                display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
                height: 100%; padding: 20px; color: #6b7280; font-size: 13px; text-align: center; box-sizing: border-box;
            }
            .feishu-email-bulk-message[hidden] { display: none !important; }
        `;
        let frame = 0;
        let host = null;
        let filterRoot = null;
        let language = 'en';
        let panelEl = null;
        let panelWindowKey = '';
        let panelResetKey = '';
        let virtualFrame = 0;
        const rowRecords = new WeakMap();
        let activeDetailXhr = null;
        let detailPanel = null;
        let detailRow = null;
        let internalSearchClick = false;
        let headerRefreshRequest = null;
        let headerRefreshPromise = null;
        let displayRows = [];
        let lastSearch = null;
        let bulkCache = null;
        let scan = null;
        let scanSeq = 0;
        const selected = new Set();
        const observed = new Set();

        function normalize(value) {
            return String(value || '').trim().toLowerCase();
        }

        function isChinese() {
            return language === 'zh';
        }

        function recordStatus(row) {
            return String(row?.status || '').trim().replace(/\s+/g, ' ');
        }

        function nativeRowStatus(row) {
            const cell = row.querySelector('td:nth-child(6)');
            const text = cell?.querySelector('.ud__badge__text')?.textContent?.trim() || cell?.textContent?.trim() || '';
            return text.replace(/\s+/g, ' ');
        }

        function allOptions() {
            return [...observed].map(text => ({ id: text, label: text }));
        }

        function formItemLabel(item) {
            const label = item?.querySelector('.ud__form__item__label label');
            const raw = label?.getAttribute('title') || label?.textContent || item?.querySelector('.ud__form__item__label')?.textContent || '';
            return raw.replace(/\s*\*\s*$/, '').replace(/[:：]\s*$/, '').trim();
        }

        function findFormHost() {
            const item = [...document.querySelectorAll('.ud__form__item')].find(element =>
                /^(?:Message ID|邮件\s*ID|消息\s*ID)$/i.test(formItemLabel(element)));
            const candidate = item?.parentElement;
            if (!candidate || !candidate.querySelector('.ud__picker-input-start')) return null;
            return candidate;
        }

        function closeMenu() {
            const row = host?.querySelector(`[${rowAttr}]`);
            const button = row?.querySelector(`[${controlAttr}]`);
            const menu = row?.querySelector(`[${menuAttr}]`);
            if (button) button.setAttribute('aria-expanded', 'false');
            if (menu) menu.hidden = true;
        }

        function renderMenu(row) {
            const menu = row?.querySelector(`[${menuAttr}]`);
            if (!menu) return;
            const fragment = document.createDocumentFragment();
            const makeOption = (id, label, checked, extraClass = '') => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'feishu-email-status-option' + (checked ? ' is-selected' : '') + (extraClass ? ` ${extraClass}` : '');
                button.setAttribute(optionAttr, id);
                button.setAttribute('role', 'option');
                button.setAttribute('aria-selected', String(checked));
                const check = document.createElement('span');
                check.className = 'feishu-email-status-check';
                check.innerHTML = checked ? checkIcon : '';
                const text = document.createElement('span');
                text.textContent = label;
                button.append(check, text);
                return button;
            };
            fragment.append(makeOption('__all__', isChinese() ? '全部状态' : 'All statuses', selected.size === 0, 'is-all'));
            for (const option of allOptions()) {
                fragment.append(makeOption(option.id, option.label, selected.has(option.id)));
            }
            menu.replaceChildren(fragment);
        }

        function syncControl(row) {
            if (!row) return;
            const value = row.querySelector('.feishu-email-status-value');
            if (!value) return;
            const selectedLabels = [...selected];
            let text;
            if (!selectedLabels.length) text = isChinese() ? '全部状态' : 'All statuses';
            else if (selectedLabels.length === 1) text = selectedLabels[0];
            else text = isChinese()
                ? `${selectedLabels[0]} 等 ${selectedLabels.length} 项`
                : `${selectedLabels[0]} +${selectedLabels.length - 1}`;
            if (value.textContent !== text) value.textContent = text;
            value.title = text;
            const menu = row.querySelector(`[${menuAttr}]`);
            const button = row.querySelector(`[${controlAttr}]`);
            if (menu && button) menu.hidden = button.getAttribute('aria-expanded') !== 'true';
        }

        function openMenu(row) {
            const button = row.querySelector(`[${controlAttr}]`);
            const menu = row.querySelector(`[${menuAttr}]`);
            if (!button || !menu) return;
            button.setAttribute('aria-expanded', 'true');
            menu.hidden = false;
            renderMenu(row);
        }

        function observeStatuses(statuses) {
            let discovered = false;
            for (const status of statuses) {
                if (status && !observed.has(status)) {
                    observed.add(status);
                    discovered = true;
                }
            }
            if (discovered) {
                const row = host?.querySelector(`[${rowAttr}]`);
                const button = row?.querySelector(`[${controlAttr}]`);
                if (row && button?.getAttribute('aria-expanded') === 'true') renderMenu(row);
                else if (row) syncControl(row);
            }
        }

        function observeNativeStatuses() {
            const statuses = [...document.querySelectorAll('tbody.ud__table-tbody tr[data-row-key]')]
                .map(nativeRowStatus)
                .filter(Boolean);
            observeStatuses(statuses);
        }

        function formatTimestamp(value) {
            const date = new Date(Number(value) * 1000);
            if (Number.isNaN(date.getTime())) return '';
            const pad = part => String(part).padStart(2, '0');
            return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
        }

        function statusTone(statusType) {
            const type = Number(statusType);
            if ([1, 3, 4].includes(type)) return 'success';
            if ([2, 5, 12].includes(type)) return 'error';
            if ([7, 8, 10, 11].includes(type)) return 'warning';
            return 'missing';
        }

        function buildBulkRow(row, index) {
            const element = document.createElement('div');
            element.className = 'feishu-email-bulk-row';
            rowRecords.set(element, row);
            if (detailRow === row) element.style.background = '#e1eaff';
            element.setAttribute('data-feishu-bulk-row', String(index));
            const time = document.createElement('span');
            time.className = 'feishu-email-bulk-time';
            time.textContent = formatTimestamp(row.createdTimeStamp);
            const subject = document.createElement('span');
            subject.textContent = row.subject || '';
            subject.title = row.subject || '';
            const sender = document.createElement('span');
            sender.textContent = row.sender || '';
            sender.title = row.sender || '';
            const recipient = document.createElement('span');
            recipient.textContent = row.recipient || '';
            recipient.title = row.recipient || '';
            const status = document.createElement('span');
            status.className = `feishu-email-bulk-status ${statusTone(row.statusType)}`;
            const dot = document.createElement('i');
            dot.className = 'feishu-email-bulk-dot';
            const text = document.createElement('span');
            text.textContent = row.status || '';
            status.append(dot, text);
            element.append(time, subject, sender, recipient, status);
            return element;
        }

        function findResultCount() {
            return [...document.querySelectorAll('div,span')].find(element =>
                element.children.length === 0 &&
                /\d/.test(element.textContent || '') &&
                /(?:results?\s*found|找到\s*\d+\s*条|\d+\s*条(?:结果|记录|数据))/i.test((element.textContent || '').trim()));
        }

        function findContentParts() {
            const resultBar = findResultCount()?.parentElement ?? null;
            const tableWrapper = [...document.querySelectorAll('.ud__table-wrapper')].find(wrapper =>
                wrapper.querySelector('tbody.ud__table-tbody tr[data-row-key]') || wrapper.querySelector('.ud__pagination')) ?? null;
            const tableArea = tableWrapper?.parentElement ?? null;
            const filterArea = filterRoot?.parentElement ?? null;
            const contentRoot = filterArea?.parentElement ?? null;
            return { resultBar, tableArea, contentRoot };
        }

        function createBulkPanel() {
            const panel = document.createElement('section');
            panel.setAttribute(panelAttr, '');
            panel.className = 'feishu-email-bulk-panel';
            panel.hidden = true;
            panel.innerHTML = `
                <div class="feishu-email-bulk-head">
                    <div class="feishu-email-bulk-title">
                        <strong data-feishu-bulk-title></strong>
                        <span class="feishu-email-bulk-subtitle" data-feishu-bulk-subtitle></span>
                    </div>
                    <div class="feishu-email-bulk-tools">
                        <div class="feishu-email-bulk-progress" data-feishu-bulk-progress hidden>
                            <div class="feishu-email-bulk-bar"><span data-feishu-bulk-bar></span></div>
                            <span data-feishu-bulk-progress-text></span>
                        </div>
                        <button type="button" class="feishu-email-bulk-retry" data-feishu-bulk-retry hidden></button>
                    </div>
                </div>
                <div class="feishu-email-bulk-scroll">
                    <div class="feishu-email-bulk-inner">
                        <div class="feishu-email-bulk-thead">
                            <span data-col="time"></span>
                            <span data-col="subject"></span>
                            <span data-col="sender"></span>
                            <span data-col="recipient"></span>
                            <span data-col="status"></span>
                        </div>
                        <div class="feishu-email-bulk-body" data-feishu-bulk-body>
                            <div class="feishu-email-bulk-spacer" data-feishu-bulk-spacer>
                                <div class="feishu-email-bulk-rows" data-feishu-bulk-rows></div>
                            </div>
                            <div class="feishu-email-bulk-message" data-feishu-bulk-message hidden></div>
                        </div>
                    </div>
                </div>
            `;
            panel.addEventListener('click', event => {
                const target = event.target;
                if (!(target instanceof Element)) return;
                if (target.closest('[data-feishu-bulk-retry]')) {
                    retryBulkScan();
                    return;
                }
                const rowElement = target.closest('[data-feishu-bulk-row]');
                if (!rowElement) return;
                const row = rowRecords.get(rowElement);
                if (row) openBulkDetail(row);
            });
            panel.addEventListener('scroll', event => {
                const target = event.target;
                if (target instanceof Element && target.matches('[data-feishu-bulk-body]')) scheduleBulkWindow(panel);
            }, true);
            return panel;
        }

        function ensureBulkPanel(show) {
            const { resultBar, tableArea, contentRoot } = findContentParts();
            if (resultBar) resultBar.toggleAttribute(nativeHiddenAttr, show);
            if (tableArea) tableArea.toggleAttribute(nativeHiddenAttr, show);
            if (!show) {
                if (panelEl) panelEl.hidden = true;
                return null;
            }
            if (!contentRoot) return null;
            if (!panelEl) panelEl = createBulkPanel();
            if (!panelEl.isConnected || panelEl.parentElement !== contentRoot) {
                if (tableArea && tableArea.parentElement === contentRoot) contentRoot.insertBefore(panelEl, tableArea);
                else contentRoot.append(panelEl);
            }
            panelEl.hidden = false;
            return panelEl;
        }

        function scheduleBulkWindow(panel) {
            if (virtualFrame) return;
            virtualFrame = requestAnimationFrame(() => {
                virtualFrame = 0;
                renderBulkWindow(panel);
            });
        }

        function renderBulkWindow(panel) {
            if (!panel) return;
            const body = panel.querySelector('[data-feishu-bulk-body]');
            const spacer = panel.querySelector('[data-feishu-bulk-spacer]');
            const rowsEl = panel.querySelector('[data-feishu-bulk-rows]');
            const message = panel.querySelector('[data-feishu-bulk-message]');
            if (!body || !spacer || !rowsEl || !message) return;
            const rows = displayRows;
            if (!rows.length) {
                rowsEl.replaceChildren();
                spacer.style.height = '0px';
                message.hidden = false;
                let text;
                if (scan?.error) text = isChinese()
                    ? `获取全部记录失败：${scan.error}`
                    : `Failed to fetch all records: ${scan.error}`;
                else if (!scan || scan.loading || scan.waitingSearch) text = isChinese()
                    ? '正在获取全部记录，请稍候…'
                    : 'Fetching all records, please wait…';
                else text = isChinese()
                    ? `没有符合所选状态的记录（共扫描 ${scan.total || 0} 条）`
                    : `No records match the selected status (scanned ${scan.total || 0})`;
                if (message.textContent !== text) message.textContent = text;
                panelWindowKey = '';
                return;
            }
            message.hidden = true;
            spacer.style.height = `${rows.length * ROW_HEIGHT}px`;
            const viewport = body.clientHeight || 480;
            const scrollTop = body.scrollTop;
            const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 3);
            const end = Math.min(rows.length, Math.ceil((scrollTop + viewport) / ROW_HEIGHT) + 3);
            const key = `${scan?.seq ?? 0}|${scan?.rows?.length ?? 0}|${JSON.stringify([...selected].sort())}|${rows.length}|${start}|${end}`;
            if (panelWindowKey === key) return;
            panelWindowKey = key;
            rowsEl.style.transform = `translateY(${start * ROW_HEIGHT}px)`;
            const fragment = document.createDocumentFragment();
            for (let index = start; index < end; index++) {
                fragment.append(buildBulkRow(rows[index], index));
            }
            rowsEl.replaceChildren(fragment);
        }

        function renderBulkPanel() {
            if (!selected.size) {
                ensureBulkPanel(false);
                return;
            }
            const panel = ensureBulkPanel(true);
            if (!panel) return;
            const wanted = new Set([...selected].map(normalize));
            const sourceRows = scan?.rows || [];
            displayRows = sourceRows.filter(row => wanted.has(normalize(recordStatus(row))));
            if (detailRow && !displayRows.includes(detailRow)) closeBulkDetail();
            const headers = isChinese() ? ['时间', '主题', '发件人', '收件人', '状态'] : ['Time', 'Subject', 'Sender', 'Recipient', 'Status'];
            ['time', 'subject', 'sender', 'recipient', 'status'].forEach((key, index) => {
                const element = panel.querySelector(`[data-col="${key}"]`);
                if (element && element.textContent !== headers[index]) element.textContent = headers[index];
            });
            const body = panel.querySelector('[data-feishu-bulk-body]');
            const resetKey = `${scan?.queryKey ?? ''}|${JSON.stringify([...selected].sort())}`;
            if (panelResetKey !== resetKey && body) {
                panelResetKey = resetKey;
                body.scrollTop = 0;
                panelWindowKey = '';
            }
            const title = panel.querySelector('[data-feishu-bulk-title]');
            const subtitle = panel.querySelector('[data-feishu-bulk-subtitle]');
            const progress = panel.querySelector('[data-feishu-bulk-progress]');
            const bar = panel.querySelector('[data-feishu-bulk-bar]');
            const progressText = panel.querySelector('[data-feishu-bulk-progress-text]');
            const retry = panel.querySelector('[data-feishu-bulk-retry]');
            const loaded = scan?.rows?.length ?? 0;
            const total = scan?.total || 0;
            const percent = total > 0 ? Math.min(100, Math.round(loaded / total * 100)) : 0;
            let titleText;
            let subtitleText = '';
            if (!scan || scan.waitingSearch) {
                titleText = isChinese() ? '正在获取全部记录…' : 'Fetching all records…';
                subtitleText = isChinese() ? '正在等待搜索完成' : 'Waiting for search to finish';
            } else if (scan.error) {
                titleText = isChinese()
                    ? `获取全部记录失败（已加载 ${loaded} / ${total} 条）`
                    : `Failed to fetch all records (${loaded} of ${total} loaded)`;
                subtitleText = scan.error;
            } else if (scan.loading) {
                titleText = isChinese()
                    ? `正在获取全部记录… 已匹配 ${displayRows.length} 条`
                    : `Fetching all records… ${displayRows.length} matched`;
                subtitleText = isChinese()
                    ? `已加载 ${loaded} / ${total} 条`
                    : `Loaded ${loaded} of ${total} records`;
            } else {
                titleText = isChinese()
                    ? `全量筛选结果：共 ${displayRows.length} 条匹配`
                    : `All results: ${displayRows.length} matched`;
                subtitleText = isChinese()
                    ? `已扫描 ${total} 条记录；点击任意行查看详情`
                    : `Scanned ${total} records; click a row to view details`;
            }
            if (title && title.textContent !== titleText) title.textContent = titleText;
            if (subtitle && subtitle.textContent !== subtitleText) subtitle.textContent = subtitleText;
            if (progress) {
                const showProgress = Boolean(scan && !scan.error && (scan.loading || scan.waitingSearch));
                progress.hidden = !showProgress;
                if (showProgress) {
                    if (bar) bar.style.width = `${total > 0 ? percent : 8}%`;
                    const text = total > 0
                        ? `${percent}% · ${loaded}/${total}`
                        : (isChinese() ? '搜索中…' : 'Searching…');
                    if (progressText && progressText.textContent !== text) progressText.textContent = text;
                }
            }
            if (retry) {
                retry.hidden = !scan?.error;
                if (!retry.hidden) {
                    const label = isChinese() ? '重试' : 'Retry';
                    if (retry.textContent !== label) retry.textContent = label;
                }
            }
            renderBulkWindow(panel);
        }

        function queryKey(payload) {
            const keys = ['startTimestamp', 'endTimeStamp', 'messageID', 'sender', 'recipient', 'subject'];
            return JSON.stringify(keys.map(key => payload?.[key] ?? ''));
        }

        function extractSearchResult(status, raw) {
            if (status !== 200 || !raw) return null;
            if (raw.code !== undefined && raw.code !== 0) return null;
            const root = raw.data && typeof raw.data === 'object' ? raw.data : raw;
            if (!root || (root.code !== undefined && root.code !== 0)) return null;
            const list = root.mailLogSearchResultList;
            if (!Array.isArray(list)) return null;
            return {
                rows: list,
                total: Math.min(Number(root.total) || list.length, SCAN_MAX_TOTAL),
            };
        }

        function applyCapturedHeaders(xhr, headers) {
            for (const [name, value] of Object.entries(headers || {})) {
                if (/^(?:content-length|host|origin|referer)$/i.test(name)) continue;
                try {
                    xhr.setRequestHeader(name, value);
                } catch {}
            }
        }

        function wait(ms) {
            return new Promise(resolve => window.setTimeout(resolve, ms));
        }

        function requestScanPageOnce(record, offset, size, seq) {
            return new Promise((resolve, reject) => {
                const xhr = new pageWindow.XMLHttpRequest();
                xhr.__feishuEmailInternal = true;
                const cleanup = () => {
                    if (scan?.seq === seq) scan.reqs.delete(xhr);
                };
                xhr.open('POST', record.url, true);
                applyCapturedHeaders(xhr, record.headers);
                xhr.onload = () => {
                    cleanup();
                    let raw = xhr.response;
                    if (typeof raw === 'string') {
                        try { raw = JSON.parse(raw); } catch { raw = null; }
                    }
                    const result = extractSearchResult(xhr.status, raw);
                    if (!result) {
                        const message = raw?.message || raw?.data?.message || `HTTP ${xhr.status}`;
                        reject(new Error(message));
                        return;
                    }
                    resolve(result);
                };
                xhr.onerror = () => {
                    cleanup();
                    reject(new Error(isChinese() ? '网络错误' : 'Network error'));
                };
                xhr.ontimeout = () => {
                    cleanup();
                    reject(new Error(isChinese() ? '请求超时' : 'Request timed out'));
                };
                xhr.onabort = () => {
                    cleanup();
                    reject(new Error('aborted'));
                };
                xhr.timeout = SCAN_TIMEOUT;
                if (scan?.seq === seq) scan.reqs.add(xhr);
                const payload = { ...record.body, offset, size, deliveryStatusTypes: [0] };
                xhr.send(JSON.stringify(payload));
            });
        }

        function settleHeaderRefresh(ok, value) {
            const request = headerRefreshRequest;
            if (!request) return;
            headerRefreshRequest = null;
            window.clearTimeout(request.timer);
            if (ok) request.resolve(value);
            else request.reject(value instanceof Error ? value : new Error('header refresh failed'));
        }

        function refreshScanHeaders(seq) {
            if (!scan || scan.seq !== seq) return Promise.reject(new Error('cancelled'));
            if (headerRefreshPromise) return headerRefreshPromise;
            headerRefreshPromise = new Promise((resolve, reject) => {
                const button = [...document.querySelectorAll('button')].find(candidate =>
                    filterRoot?.contains(candidate) &&
                    !candidate.disabled &&
                    /^(?:Search|查询)$/i.test(candidate.textContent.trim()));
                if (!button) {
                    reject(new Error('search button unavailable'));
                    return;
                }
                const timer = window.setTimeout(() => {
                    settleHeaderRefresh(false, new Error(isChinese() ? '刷新凭证超时' : 'Credential refresh timed out'));
                }, 8000);
                headerRefreshRequest = { seq, resolve, reject, timer };
                internalSearchClick = true;
                try {
                    button.click();
                } catch (error) {
                    settleHeaderRefresh(false, error);
                } finally {
                    internalSearchClick = false;
                }
            }).finally(() => {
                headerRefreshPromise = null;
            });
            return headerRefreshPromise;
        }

        async function requestScanPage(record, offset, size, seq) {
            let lastError = null;
            for (let attempt = 0; attempt < 4; attempt++) {
                if (!scan || scan.seq !== seq) throw new Error('cancelled');
                try {
                    return await requestScanPageOnce(record, offset, size, seq);
                } catch (error) {
                    lastError = error;
                    if (!scan || scan.seq !== seq || scan.error) throw error;
                    if (attempt === 0) {
                        await wait(250);
                    } else if (attempt === 1) {
                        try { await refreshScanHeaders(seq); } catch {}
                        await wait(250);
                    } else {
                        await wait(400 * attempt);
                    }
                    if (scan) scan.pauseUntil = performance.now() + 150 * attempt;
                }
            }
            throw lastError;
        }

        function disposeScanRequests(current) {
            if (!current?.reqs) return;
            for (const xhr of current.reqs) {
                try { xhr.abort(); } catch {}
            }
            current.reqs.clear();
        }

        function cancelScan() {
            closeBulkDetail();
            scanSeq++;
            if (scan) disposeScanRequests(scan);
            scan = null;
            panelWindowKey = '';
            panelResetKey = '';
            displayRows = [];
        }

        function finishBulkScan() {
            if (!scan) return;
            scan.loading = false;
            scan.done = true;
            bulkCache = { queryKey: scan.queryKey, rows: scan.rows, total: scan.total, fetchedAt: Date.now() };
            observeStatuses(scan.rows.map(recordStatus));
            panelWindowKey = '';
            renderBulkPanel();
        }

        function runBulkWorkers(seq) {
            const current = scan;
            if (!current) return;
            let nextIndex = 0;
            const runOne = async () => {
                while (scan?.seq === seq) {
                    if (scan.pauseUntil > performance.now()) {
                        await wait(scan.pauseUntil - performance.now());
                        if (scan?.seq !== seq) return;
                    }
                    const index = nextIndex++;
                    if (index >= current.offsets.length) return;
                    const offset = current.offsets[index];
                    const pageSize = Math.max(1, Math.min(SCAN_PAGE_SIZE, current.total - offset));
                    try {
                        const result = await requestScanPage(current.record, offset, pageSize, seq);
                        if (!scan || scan.seq !== seq) return;
                        current.addRows(result.rows);
                        current.offsetsDone++;
                        if (result.total && result.total < current.total) current.total = result.total;
                        observeStatuses(result.rows.map(recordStatus));
                        panelWindowKey = '';
                        renderBulkPanel();
                    } catch (error) {
                        if (!scan || scan.seq !== seq) return;
                        if (scan.error) return;
                        scan.error = error?.message || (isChinese() ? '请求失败' : 'Request failed');
                        scan.loading = false;
                        disposeScanRequests(scan);
                        panelWindowKey = '';
                        renderBulkPanel();
                        return;
                    }
                }
            };
            const count = Math.min(SCAN_CONCURRENCY, current.offsets.length);
            const workers = [];
            for (let i = 0; i < count; i++) workers.push(runOne());
            Promise.allSettled(workers).then(() => {
                if (!scan || scan.seq !== seq) return;
                if (scan.error) return;
                finishBulkScan();
            });
        }

        function startBulkScan(record) {
            closeBulkDetail();
            if (!record || !selected.size) return;
            settleHeaderRefresh(false, new Error('cancelled'));
            if (scan) disposeScanRequests(scan);
            const seq = ++scanSeq;
            const page1 = Array.isArray(record.rows) ? record.rows : [];
            const total = Math.min(Number(record.total) || page1.length, SCAN_MAX_TOTAL);
            const rows = [];
            const seen = new Set();
            const addRows = list => {
                for (const row of list || []) {
                    const key = `${row.createdTimeStamp}|${row.messageID}|${row.sender}|${row.recipient}`;
                    if (seen.has(key)) continue;
                    seen.add(key);
                    rows.push(row);
                }
            };
            addRows(page1);
            const offsets = [];
            for (let offset = page1.length; offset < total; offset += SCAN_PAGE_SIZE) offsets.push(offset);
            scan = {
                seq,
                queryKey: record.queryKey,
                record,
                total,
                rows,
                seen,
                addRows,
                offsets,
                offsetsDone: 0,
                reqs: new Set(),
                loading: offsets.length > 0,
                waitingSearch: false,
                done: offsets.length === 0,
                error: null,
                pauseUntil: 0,
            };
            bulkCache = null;
            observeStatuses(rows.map(recordStatus));
            panelWindowKey = '';
            ensureBulkPanel(true);
            renderBulkPanel();
            if (!offsets.length) {
                finishBulkScan();
                return;
            }
            runBulkWorkers(seq);
        }

        function markWaitingForSearch() {
            settleHeaderRefresh(false, new Error('cancelled'));
            if (scan) disposeScanRequests(scan);
            const seq = ++scanSeq;
            scan = {
                seq,
                queryKey: null,
                record: null,
                total: 0,
                rows: [],
                seen: new Set(),
                addRows: () => {},
                offsets: [],
                offsetsDone: 0,
                reqs: new Set(),
                loading: true,
                waitingSearch: true,
                done: false,
                error: null,
            };
            bulkCache = null;
            panelWindowKey = '';
            ensureBulkPanel(true);
            renderBulkPanel();
        }

        function triggerNativeSearch() {
            const button = [...document.querySelectorAll('button')].find(candidate =>
                filterRoot?.contains(candidate) &&
                !candidate.disabled &&
                /^(?:Search|查询)$/i.test(candidate.textContent.trim()));
            if (!button) return false;
            internalSearchClick = true;
            try {
                button.click();
            } finally {
                internalSearchClick = false;
            }
            return true;
        }

        function startWaitingBulk() {
            markWaitingForSearch();
            triggerNativeSearch();
        }

        function retryBulkScan() {
            if (!selected.size) return;
            markWaitingForSearch();
            if (!triggerNativeSearch() && lastSearch) startBulkScan(lastSearch);
        }

        function stopBulk() {
            settleHeaderRefresh(false, new Error('cancelled'));
            cancelScan();
            ensureBulkPanel(false);
            panelWindowKey = '';
            panelResetKey = '';
            displayRows = [];
        }

        function ensureBulkSource() {
            if (!selected.size) {
                stopBulk();
                return;
            }
            if (scan) {
                ensureBulkPanel(true);
                renderBulkPanel();
                return;
            }
            if (!lastSearch) {
                startWaitingBulk();
                return;
            }
            if (bulkCache && bulkCache.queryKey === lastSearch.queryKey) {
                const seq = ++scanSeq;
                scan = {
                    seq,
                    queryKey: lastSearch.queryKey,
                    record: lastSearch,
                    total: bulkCache.total,
                    rows: bulkCache.rows,
                    seen: new Set(),
                    addRows: () => {},
                    offsets: [],
                    offsetsDone: 0,
                    reqs: new Set(),
                    loading: false,
                    waitingSearch: false,
                    done: true,
                    error: null,
                };
                observeStatuses(scan.rows.map(recordStatus));
                panelWindowKey = '';
                ensureBulkPanel(true);
                renderBulkPanel();
                return;
            }
            startBulkScan(lastSearch);
        }

        function detailMatches(row, data) {
            return Boolean(row.messageID?.trim()) && ['messageID', 'sender', 'recipient', 'subject'].every(key =>
                String(row[key] ?? '').trim() === String(data?.[key] ?? '').trim());
        }

        function closeBulkDetail() {
            if (!detailPanel) return;
            const xhr = activeDetailXhr;
            activeDetailXhr = null;
            xhr?.abort();
            detailPanel.remove();
            detailPanel = detailRow = null;
            panelWindowKey = '';
            if (panelEl?.isConnected) scheduleBulkWindow(panelEl);
        }

        function openBulkDetail(row) {
            closeBulkDetail();
            const record = scan?.record;
            if (!record) return;
            document.querySelector('.ud__drawer__root.ud__drawer-open .ud__drawer__close')?.click();
            detailRow = row;
            panelWindowKey = '';
            scheduleBulkWindow(panelEl);
            const panel = detailPanel = document.createElement('aside');
            panel.setAttribute('data-feishu-email-bulk-detail', '');
            panel.style.cssText = 'position:fixed;inset:0 auto 0 0;z-index:2000;width:min(680px,56.7%);box-sizing:border-box;background:white;color:#1f2329;box-shadow:2px 0 24px #172b4d24;padding:24px;overflow:auto;font:14px/1.6 system-ui;overflow-wrap:anywhere';
            const label = (cn, en) => isChinese() ? cn : en;
            const close = document.createElement('button');
            close.textContent = '×';
            close.setAttribute('aria-label', label('关闭','Close'));
            close.style.cssText = 'float:right;border:0;background:transparent;font-size:24px;cursor:pointer';
            close.onclick = closeBulkDetail;
            const title = document.createElement('h2');
            title.style.cssText = 'margin:0 32px 18px 0;font-size:18px';
            title.textContent = row.subject || label('无主题','No subject');
            const body = document.createElement('div');
            panel.append(close, title, body);
            document.body.append(panel);
            const field = (name, value) => {
                const line = document.createElement('div');
                line.style.cssText = 'display:grid;grid-template-columns:28% 1fr;padding:9px 0;border-bottom:1px solid #eff0f1';
                const key = document.createElement('span');
                key.style.color = '#646a73';
                key.textContent = name;
                line.append(key, String(value ?? '—'));
                body.append(line);
            };
            field(label('列表时间','List time'), formatTimestamp(row.createdTimeStamp));
            field(label('发件人','Sender'), row.sender);
            field(label('收件人','Recipient'), row.recipient);
            field(label('状态','Status'), row.status);
            field(label('邮件 ID','Message ID'), row.messageID);
            const notice = document.createElement('p');
            body.append(notice);
            notice.textContent = label('正在核对详情…','Checking details…');
            const fail = () => {
                notice.style.color = '#c22';
                notice.textContent = label('未能核对邮件，仅显示所选行。请重新搜索后再试。','Could not verify details. Only the selected row is shown. Search again to retry.');
            };
            if (!row.messageID?.trim()) return fail();
            const url = new URL(record.url, document.baseURI);
            if (url.origin !== location.origin || !url.pathname.endsWith('/email/mail_log/search')) return fail();
            url.pathname = url.pathname.replace(/search$/, 'get_detail');
            const xhr = activeDetailXhr = new pageWindow.XMLHttpRequest();
            xhr.__feishuEmailInternal = true;
            xhr.open('POST', url.href, true);
            applyCapturedHeaders(xhr, record.headers);
            xhr.timeout = 20000;
            xhr.onloadend = () => {
                if (activeDetailXhr !== xhr || detailPanel !== panel) return;
                activeDetailXhr = null;
                let raw;
                try { raw = JSON.parse(xhr.responseText); } catch { return fail(); }
                const data = raw?.data ?? raw;
                if (xhr.status !== 200 || raw?.code || data?.code || !detailMatches(row, data)) return fail();
                notice.remove();
                field(label('发件 IP','Sender IP'), data.senderIp);
                field(label('邮件大小','Email size'), data.messageSize == null ? '—' : data.messageSize + ' B');
                field(label('详情时间','Detail time'), formatTimestamp(data.createdTimeStamp));
                if (data.lastStatus !== row.status) field(label('最新状态','Latest status'), data.lastStatus);
                const section = (name, lines) => {
                    const block = document.createElement('details');
                    block.style.cssText = 'padding:12px 0;border-bottom:1px solid #eff0f1';
                    const summary = document.createElement('summary');
                    summary.style.cursor = 'pointer';
                    summary.textContent = name;
                    block.append(summary);
                    for (const text of lines) {
                        const p = document.createElement('p');
                        p.textContent = text;
                        block.append(p);
                    }
                    body.append(block);
                };
                section(label('附件','Attachments') + ' (' + (data.attachmentNumber || 0) + ')',
                    (data.attachmentList || []).map(item => item.fileName || item.name || String(item)));
                section(label('收件人详情','Recipient details'), (data.recipientMailLog?.mailLogTextList || []).map(item =>
                    [formatTimestamp(item.createdTimeStamp), item.text].filter(Boolean).join(' · ')));
            };
            xhr.send(JSON.stringify({ messageID: row.messageID, sender: row.sender, recipient: row.recipient, subject: row.subject }));
        }

        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && detailPanel) closeBulkDetail();
        });

        function installSearchCapture() {
            const proto = pageWindow.XMLHttpRequest?.prototype;
            if (!proto || proto.__feishuEmailStatusHook) return;
            proto.__feishuEmailStatusHook = true;
            const open = proto.open;
            const setRequestHeader = proto.setRequestHeader;
            const send = proto.send;
            proto.open = function (method, url) {
                this.__feishuEmailRequest = null;
                if (!this.__feishuEmailInternal && onEmailLogPage()) {
                    try {
                        const parsed = new URL(url, document.baseURI);
                        if (parsed.origin === location.origin && parsed.pathname.endsWith('/email/mail_log/search')) {
                            this.__feishuEmailRequest = { type: 'search', method, url, headers: {} };
                        }
                    } catch {}
                }
                return open.apply(this, arguments);
            };
            proto.setRequestHeader = function (name, value) {
                const info = this.__feishuEmailRequest;
                if (info) info.headers[name] = value;
                return setRequestHeader.apply(this, arguments);
            };
            proto.send = function (body) {
                const info = this.__feishuEmailRequest;
                if (info?.type === 'search' && typeof body === 'string') {
                    let payload = null;
                    try { payload = JSON.parse(body); } catch {}
                    if (payload) {
                        const record = {
                            url: info.url,
                            headers: { ...info.headers },
                            body: payload,
                            queryKey: queryKey(payload),
                        };
                        this.addEventListener('load', () => {
                            if (!onEmailLogPage()) return;
                            let raw = this.response;
                            if (typeof raw === 'string') {
                                try { raw = JSON.parse(raw); } catch { raw = null; }
                            }
                            const result = extractSearchResult(this.status, raw);
                            if (headerRefreshRequest) {
                                if (headerRefreshRequest.seq !== scan?.seq || !result) {
                                    settleHeaderRefresh(false, new Error(raw?.message || raw?.data?.message || `HTTP ${this.status}`));
                                    return;
                                }
                                scan.record.headers = { ...record.headers };
                                scan.record.url = record.url;
                                if (lastSearch && lastSearch.queryKey === scan.queryKey) {
                                    lastSearch.headers = { ...record.headers };
                                }
                                settleHeaderRefresh(true, true);
                                return;
                            }
                            if (!result) {
                                if (selected.size > 0 && scan?.waitingSearch) {
                                    scan.error = raw?.message || raw?.data?.message || `HTTP ${this.status}`;
                                    scan.loading = false;
                                    panelWindowKey = '';
                                    renderBulkPanel();
                                }
                                return;
                            }
                            record.rows = result.rows;
                            record.total = result.total;
                            lastSearch = record;
                            if (selected.size > 0) startBulkScan(record);
                        });
                        this.addEventListener('error', () => {
                            if (!onEmailLogPage()) return;
                            if (headerRefreshRequest) {
                                settleHeaderRefresh(false, new Error(isChinese() ? '搜索请求失败' : 'Search request failed'));
                                return;
                            }
                            if (selected.size > 0 && scan?.waitingSearch) {
                                scan.error = isChinese() ? '搜索请求失败' : 'Search request failed';
                                scan.loading = false;
                                panelWindowKey = '';
                                renderBulkPanel();
                            }
                        });
                    }
                }
                return send.apply(this, arguments);
            };
        }

        function createRow(template, parent) {
            const row = template.cloneNode(true);
            row.setAttribute(rowAttr, '');
            for (const element of row.querySelectorAll('[id]')) element.removeAttribute('id');
            const labelWrap = row.querySelector('.ud__form__item__label');
            const labelText = isChinese() ? '状态' : 'Status';
            if (labelWrap) {
                labelWrap.replaceChildren();
                const label = document.createElement('label');
                label.textContent = labelText;
                label.title = labelText;
                labelWrap.append(label);
            }
            const control = row.querySelector('.ud__form__item__control');
            if (control) {
                control.replaceChildren();
                const wrap = document.createElement('div');
                wrap.className = 'feishu-email-status-wrap';
                const button = document.createElement('div');
                button.className = 'feishu-email-status-control';
                button.setAttribute(controlAttr, '');
                button.setAttribute('role', 'button');
                button.setAttribute('tabindex', '0');
                button.setAttribute('aria-haspopup', 'listbox');
                button.setAttribute('aria-expanded', 'false');
                const value = document.createElement('span');
                value.className = 'feishu-email-status-value';
                const arrow = document.createElement('span');
                arrow.className = 'feishu-email-status-arrow';
                arrow.innerHTML = arrowIcon;
                button.append(value, arrow);
                const menu = document.createElement('div');
                menu.className = 'feishu-email-status-menu';
                menu.setAttribute(menuAttr, '');
                menu.setAttribute('role', 'listbox');
                menu.setAttribute('aria-multiselectable', 'true');
                menu.hidden = true;
                wrap.append(button, menu);
                control.append(wrap);
                button.addEventListener('click', event => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (button.getAttribute('aria-expanded') === 'true') closeMenu();
                    else openMenu(row);
                });
                button.addEventListener('keydown', event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        if (button.getAttribute('aria-expanded') === 'true') closeMenu();
                        else openMenu(row);
                    } else if (event.key === 'Escape') {
                        closeMenu();
                    }
                });
                menu.addEventListener('click', event => {
                    const option = event.target.closest(`button[${optionAttr}]`);
                    if (!option) return;
                    event.preventDefault();
                    event.stopPropagation();
                    const id = option.getAttribute(optionAttr);
                    if (id === '__all__') {
                        selected.clear();
                        closeMenu();
                    } else {
                        if (selected.has(id)) selected.delete(id);
                        else selected.add(id);
                        renderMenu(row);
                    }
                    syncControl(row);
                    if (!selected.size) stopBulk();
                    else ensureBulkSource();
                });
            }
            parent.append(row);
            return row;
        }

        function resetBulk() {
            selected.clear();
            observed.clear();
            lastSearch = null;
            bulkCache = null;
            settleHeaderRefresh(false, new Error('cancelled'));
            cancelScan();
            ensureBulkPanel(false);
            closeMenu();
            const row = host?.querySelector(`[${rowAttr}]`);
            if (row) syncControl(row);
            panelWindowKey = '';
            panelResetKey = '';
            displayRows = [];
        }

        function teardown() {
            selected.clear();
            observed.clear();
            lastSearch = null;
            bulkCache = null;
            settleHeaderRefresh(false, new Error('cancelled'));
            cancelScan();
            if (panelEl) {
                panelEl.remove();
                panelEl = null;
            }
            for (const element of document.querySelectorAll(`[${nativeHiddenAttr}]`)) {
                element.removeAttribute(nativeHiddenAttr);
            }
            host = null;
            filterRoot = null;
            panelWindowKey = '';
            panelResetKey = '';
            displayRows = [];
            if (style.isConnected) style.remove();
        }

        function refresh() {
            frame = 0;
            if (!onEmailLogPage()) {
                teardown();
                return;
            }
            if (!style.isConnected) document.head.append(style);
            const currentHost = findFormHost();
            if (!currentHost) return;
            host = currentHost;
            filterRoot = host.parentElement;
            language = /[\u4e00-\u9fff]/.test(
                [...host.querySelectorAll('.ud__form__item__label')].map(element => element.textContent).join(' '),
            ) ? 'zh' : 'en';
            let row = host.querySelector(`[${rowAttr}]`);
            if (!row) {
                const template = [...host.querySelectorAll('.ud__form__item')].find(item =>
                    /^(?:Message ID|邮件\s*ID|消息\s*ID)/i.test(formItemLabel(item))) ||
                    host.querySelector('.ud__form__item');
                if (!template) return;
                row = createRow(template, host);
            }
            syncControl(row);
            observeNativeStatuses();
            if (selected.size > 0) {
                if (!scan) ensureBulkSource();
                else {
                    ensureBulkPanel(true);
                    renderBulkPanel();
                }
            } else {
                ensureBulkPanel(false);
            }
        }

        function schedule() {
            if (!frame) frame = requestAnimationFrame(refresh);
        }

        document.addEventListener('click', event => {
            if (!onEmailLogPage()) return;
            const target = event.target;
            if (!target || typeof target.closest !== 'function') return;
            if (!target.closest(`[${rowAttr}]`)) closeMenu();
            const button = target.closest('button');
            if (!button || !filterRoot?.contains(button)) return;
            const label = button.textContent.trim();
            if (/^(?:Reset|重置)$/i.test(label)) {
                resetBulk();
                return;
            }
            if (/^(?:Search|查询)$/i.test(label) && selected.size > 0 && !internalSearchClick) {
                markWaitingForSearch();
            }
        }, true);
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape') closeMenu();
        });
        installSearchCapture();
        new MutationObserver(records => {
            if (panelEl && records.every(record => record.target === panelEl || panelEl.contains(record.target))) return;
            schedule();
        }).observe(document.body, { childList: true, subtree: true });
        window.addEventListener('popstate', schedule);
        window.addEventListener('pageshow', event => {
            if (event.persisted) schedule();
        });
        schedule();
    }

    function installHitLogDecisionFilter() {
        const filterAttr = 'data-feishu-hitlog-filter';
        const presetsAttr = 'data-feishu-hitlog-presets';
        const sizeAttr = 'data-feishu-hitlog-pagesize';
        const rowAttr = 'data-feishu-hitlog-row';
        const hiddenAttr = 'data-feishu-hitlog-hidden';
        const nativeHiddenAttr = 'data-feishu-hitlog-native-hidden';
        const bigAttr = 'data-feishu-hitlog-big';
        const emptyAttr = 'data-feishu-hitlog-empty';
        const detailAttr = 'data-feishu-hitlog-detail';
        const userDevicesAttr = 'data-feishu-hitlog-user-devices';
        const endpoint = '/suite/admin/cond_access/query_policy_log';
        const deviceSearchEndpoint = '/suite/admin/device/search';
        const pageSizeOptions = [20, 100, 200, 500, 1000, 2000, 5000, 10000];
        const batchSizeOptions = [100, 200, 500];
        const maxPersistOptions = [20, 100, 200, 500, 10000];
        const defaultFetchSettings = {
            batchSize: 500,
            concurrency: 1,
            delayMinMs: 400,
            delayMaxMs: 800,
            backoffMs: 2500,
            maxPersistedSize: 500,
        };
        const viewPageSize = 200;
        const timePresets = [
            { key: '15m', label: '15分钟', ms: 15 * 60 * 1000 },
            { key: '1h', label: '1小时', ms: 60 * 60 * 1000 },
            { key: '1d', label: '1天', ms: 24 * 60 * 60 * 1000 },
            { key: '3d', label: '3天', ms: 3 * 24 * 60 * 60 * 1000 },
            { key: '7d', label: '7天', ms: 7 * 24 * 60 * 60 * 1000 },
        ];
        const currentPageMode = () => {
            const path = location.pathname.replace(/\/$/, '');
            if (path === '/admin/security/condition-access/strategy') return 'access';
            if (path === '/admin/security/condition-access/file-strategy') return 'file';
            return null;
        };
        const onStrategyPage = () => currentPageMode() !== null;
        let activePageMode = null;
        const visible = element => Boolean(element?.getClientRects().length) && getComputedStyle(element).visibility === 'visible';
        const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

        function normalizeFetchSettings(raw) {
            const src = raw && typeof raw === 'object' ? raw : {};
            const clampInt = (val, min, max, fallback) => {
                const n = Math.trunc(Number(val));
                return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
            };
            const batchSize = batchSizeOptions.includes(Number(src.batchSize)) ? Number(src.batchSize) : defaultFetchSettings.batchSize;
            const concurrency = clampInt(src.concurrency, 1, 3, defaultFetchSettings.concurrency);
            const delayMinMs = clampInt(src.delayMinMs, 0, 10000, defaultFetchSettings.delayMinMs);
            const delayMaxMs = Math.max(delayMinMs, clampInt(src.delayMaxMs, 0, 10000, defaultFetchSettings.delayMaxMs));
            const backoffMs = clampInt(src.backoffMs, 0, 30000, defaultFetchSettings.backoffMs);
            const maxPersistedSize = maxPersistOptions.includes(Number(src.maxPersistedSize))
                ? Number(src.maxPersistedSize)
                : defaultFetchSettings.maxPersistedSize;
            return { batchSize, concurrency, delayMinMs, delayMaxMs, backoffMs, maxPersistedSize };
        }

        let fetchSettings = normalizeFetchSettings(GM_getValue(hitLogFetchSettingsKey, defaultFetchSettings));
        const savedSize = Number(GM_getValue(hitLogPageSizeKey, 20));
        let desiredPageSize = pageSizeOptions.includes(savedSize)
            ? Math.min(savedSize, fetchSettings.maxPersistedSize)
            : 20;
        if (!pageSizeOptions.includes(desiredPageSize)) desiredPageSize = 20;

        const denyDecision = '拒绝访问';
        let denyFilterMode = ''; // '' | 'deny' | 'repOnlyDeny'
        let selectedPolicy = '';
        let selectedFileOp = '';
        const learnedDecisionLabels = new Map();
        const learnedEventLabels = new Map();

        let activeTimePreset = null;
        let lastXhrTemplate = null;
        let override = null;
        let requestSeq = 0;
        let loading = false;
        let batchAbort = null;
        let bigData = null;
        let localPage = 1;
        let lastFilteredLogs = [];
        let afterNativeLoad = null;
        let autoTriggered = false;

        let presetsWrap = null;
        let container = null;
        let trigger = null;
        let valueNode = null;
        let repOnlyTrigger = null;
        let repOnlyValueNode = null;
        let policyBox = null;
        let policySelect = null;
        let fileOpBox = null;
        let fileOpSelect = null;
        let clearBtn = null;
        let menu = null;
        let summaryNode = null;
        let resetBtn = null;
        let optionsList = null;
        let pageSizeWrap = null;
        let pageSizeSelect = null;
        let stopBtn = null;
        let exportBtn = null;
        let settingsBtn = null;
        let settingsPopover = null;
        let settingsFields = null;
        let settingsOpen = false;
        let pageSizeStatus = null;
        let emptyBanner = null;
        let bigWrap = null;
        let bigTableHost = null;
        let pagerInfo = null;
        let appendBtn = null;
        let localPagerGroup = null;
        let localPagerInfo = null;
        let localPrevBtn = null;
        let localNextBtn = null;
        let remotePagerGroup = null;
        let pagerInput = null;
        let pagerButtons = {};
        let detailBackdrop = null;
        let menuOpen = false;
        let frame = 0;
        let lastRenderKey = '';
        let lastBigKey = '';

        const style = document.createElement('style');
        style.textContent = `
            [${rowAttr}] { flex-wrap: wrap !important; gap: 8px 12px !important; align-items: center; }
            [${rowAttr}] > :first-child { margin-right: 0 !important; }
            [${hiddenAttr}], [${nativeHiddenAttr}] { display: none !important; }
            [${presetsAttr}], [${filterAttr}], [${sizeAttr}] {
                position: relative; display: inline-flex; align-items: center; font-size: 14px;
            }
            [${presetsAttr}] {
                gap: 4px; height: 32px; padding: 2px;
                border: 1px solid var(--line-border-component, #d0d3d6); border-radius: 6px;
                background: var(--bg-body, #fff); box-sizing: border-box;
            }
            [${presetsAttr}] button {
                height: 26px; padding: 0 8px; border: 0; border-radius: 4px; background: transparent;
                color: var(--text-caption, #646a73); font-size: 13px; cursor: pointer; white-space: nowrap;
            }
            [${presetsAttr}] button:hover { background: var(--fill-hover, #f2f3f5); color: var(--text-title, #1f2329); }
            [${presetsAttr}] button[aria-pressed="true"] {
                background: var(--ud-token-primary-fill-solid-01, #eaf0ff);
                color: var(--ud-token-primary-text-default, #3370ff); font-weight: 500;
            }
            [${filterAttr}] { gap: 8px; flex-wrap: wrap; }
            [${filterAttr}] .feishu-hitlog-deny-btn {
                display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px;
                border: 1px solid var(--line-border-component, #d0d3d6); border-radius: 6px;
                background: var(--bg-body, #fff); color: var(--text-title, #1f2329);
                font-size: 13px; cursor: pointer; user-select: none; white-space: nowrap;
                transition: border-color .15s, background-color .15s, color .15s;
            }
            [${filterAttr}] .feishu-hitlog-deny-btn:hover {
                border-color: #d83931; color: #d83931;
            }
            [${filterAttr}] .feishu-hitlog-deny-btn[aria-pressed="true"] {
                background: #fff0ef; border-color: #d83931; color: #d83931; font-weight: 500;
            }
            [${filterAttr}] .feishu-hitlog-reponly-btn:hover {
                border-color: #de7802; color: #de7802;
            }
            [${filterAttr}] .feishu-hitlog-reponly-btn[aria-pressed="true"] {
                background: #fff7e8; border-color: #de7802; color: #c46800; font-weight: 500;
            }
            [${filterAttr}] .feishu-hitlog-deny-dot {
                width: 7px; height: 7px; border-radius: 50%; background: currentColor; opacity: .45; flex: none;
            }
            [${filterAttr}] .feishu-hitlog-deny-btn[aria-pressed="true"] .feishu-hitlog-deny-dot { opacity: 1; }
            [${filterAttr}] .feishu-hitlog-inline-select {
                display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 8px 0 10px;
                border: 1px solid var(--line-border-component, #d0d3d6); border-radius: 6px;
                background: var(--bg-body, #fff); color: var(--text-title, #1f2329);
                font-size: 13px; box-sizing: border-box; transition: border-color .15s, box-shadow .15s;
            }
            [${filterAttr}] .feishu-hitlog-inline-select:hover {
                border-color: var(--ud-token-primary-border-default, #3370ff);
            }
            [${filterAttr}] .feishu-hitlog-inline-select:focus-within {
                border-color: var(--ud-token-primary-border-default, #3370ff);
                box-shadow: 0 0 0 2px rgba(51, 112, 255, .18);
            }
            [${filterAttr}] .feishu-hitlog-inline-select select {
                border: 0; outline: none; background: transparent; color: inherit; font: inherit;
                cursor: pointer; max-width: 170px;
            }
            [${filterAttr}] .feishu-hitlog-trigger, [${sizeAttr}] .feishu-hitlog-size-box {
                display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 10px 0 12px;
                border: 1px solid var(--line-border-component, #d0d3d6); border-radius: 6px;
                background: var(--bg-body, #fff); color: var(--text-title, #1f2329);
                box-sizing: border-box; transition: border-color .15s, box-shadow .15s;
            }
            [${filterAttr}] .feishu-hitlog-trigger { min-width: 156px; max-width: 280px; cursor: pointer; user-select: none; }
            [${filterAttr}] .feishu-hitlog-trigger:hover, [${sizeAttr}] .feishu-hitlog-size-box:hover {
                border-color: var(--ud-token-primary-border-default, #3370ff);
            }
            [${filterAttr}][data-open="true"] .feishu-hitlog-trigger,
            [${filterAttr}] .feishu-hitlog-trigger:focus-visible,
            [${sizeAttr}] .feishu-hitlog-size-box:focus-within {
                outline: none; border-color: var(--ud-token-primary-border-default, #3370ff);
                box-shadow: 0 0 0 2px rgba(51, 112, 255, .18);
            }
            [${filterAttr}] .feishu-hitlog-label, [${sizeAttr}] .feishu-hitlog-label { color: var(--text-caption, #646a73); flex: none; }
            [${sizeAttr}] { gap: 8px; flex-wrap: wrap; }
            [${sizeAttr}] select { border: 0; outline: none; background: transparent; color: inherit; font: inherit; cursor: pointer; }
            [${sizeAttr}] .feishu-hitlog-action-btn {
                height: 32px; padding: 0 10px; border: 1px solid var(--line-border-component, #d0d3d6); border-radius: 6px;
                background: var(--bg-body, #fff); color: var(--text-title, #1f2329); font-size: 13px; cursor: pointer;
                white-space: nowrap;
            }
            [${sizeAttr}] .feishu-hitlog-action-btn:hover:not(:disabled) {
                border-color: var(--ud-token-primary-border-default, #3370ff); color: #3370ff;
            }
            [${sizeAttr}] .feishu-hitlog-action-btn:disabled { color: var(--text-disabled, #bbbfc4); cursor: default; }
            [${sizeAttr}] .feishu-hitlog-stop-btn { color: #d83931; border-color: #f5b8b4; }
            [${sizeAttr}] .feishu-hitlog-stop-btn:hover { background: #fff0ef; border-color: #d83931; color: #d83931; }
            [${sizeAttr}] .feishu-hitlog-size-status { font-size: 12px; color: var(--text-caption, #646a73); white-space: nowrap; }
            [${sizeAttr}] .feishu-hitlog-size-status:empty { display: none; }
            [${sizeAttr}] .feishu-hitlog-settings-wrap { position: relative; display: inline-flex; }
            [${sizeAttr}] .feishu-hitlog-settings-popover {
                position: absolute; top: calc(100% + 4px); right: 0; z-index: 1060; width: 300px; padding: 12px 14px;
                border-radius: 8px; background: var(--bg-float, #fff); color: var(--text-title, #1f2329);
                box-shadow: 0 4px 16px rgba(31, 35, 41, .16), 0 0 0 1px var(--line-border-card, #dee0e3);
                font-size: 13px;
            }
            [${sizeAttr}] .feishu-hitlog-settings-title { font-weight: 600; margin-bottom: 10px; font-size: 14px; }
            [${sizeAttr}] .feishu-hitlog-settings-grid {
                display: grid; grid-template-columns: 108px minmax(0, 1fr); align-items: center; gap: 8px 10px;
            }
            [${sizeAttr}] .feishu-hitlog-settings-grid label { color: var(--text-caption, #646a73); font-size: 12px; }
            [${sizeAttr}] .feishu-hitlog-settings-grid select,
            [${sizeAttr}] .feishu-hitlog-settings-grid input {
                width: 100%; height: 28px; padding: 0 8px; box-sizing: border-box;
                border: 1px solid var(--line-border-component, #d0d3d6); border-radius: 5px;
                background: var(--bg-body, #fff); color: inherit; font-size: 13px;
            }
            [${sizeAttr}] .feishu-hitlog-delay-pair { display: flex; align-items: center; gap: 4px; }
            [${sizeAttr}] .feishu-hitlog-delay-pair input { min-width: 0; }
            [${sizeAttr}] .feishu-hitlog-settings-foot {
                display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; padding-top: 10px;
                border-top: 1px solid var(--line-divider-default, #eff0f1);
            }
            [${sizeAttr}] .feishu-hitlog-settings-foot button {
                height: 28px; padding: 0 10px; border: 1px solid var(--line-border-component, #d0d3d6);
                border-radius: 5px; background: var(--bg-body, #fff); color: var(--text-title, #1f2329);
                font-size: 12px; cursor: pointer;
            }
            [${sizeAttr}] .feishu-hitlog-settings-foot .feishu-hitlog-save-btn {
                background: #3370ff; border-color: #3370ff; color: #fff;
            }
            [${filterAttr}] .feishu-hitlog-value { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
            [${filterAttr}] .feishu-hitlog-value[data-placeholder="true"] { color: var(--text-placeholder, #8f959e); }
            [${filterAttr}] .feishu-hitlog-clear {
                display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; padding: 0;
                border: 0; border-radius: 50%; background: var(--fill-tag, #eff0f1); color: var(--text-caption, #646a73);
                font-size: 12px; line-height: 1; cursor: pointer; flex: none;
            }
            [${filterAttr}] .feishu-hitlog-clear:hover { background: var(--fill-hover, #dee0e3); color: var(--text-title, #1f2329); }
            [${filterAttr}] .feishu-hitlog-caret { color: var(--text-caption, #8f959e); font-size: 11px; flex: none; transition: transform .15s; }
            [${filterAttr}][data-open="true"] .feishu-hitlog-caret { transform: rotate(180deg); }
            [${filterAttr}] .feishu-hitlog-menu {
                position: absolute; top: calc(100% + 4px); left: 0; z-index: 1050; min-width: 100%; width: max-content;
                max-width: 320px; padding: 6px; border-radius: 8px; background: var(--bg-float, #fff);
                box-shadow: 0 4px 16px rgba(31, 35, 41, .14), 0 0 0 1px var(--line-border-card, #dee0e3);
            }
            [${filterAttr}] [hidden], [${sizeAttr}] [hidden], [${emptyAttr}][hidden], [${bigAttr}][hidden], [${bigAttr}] [hidden], [${detailAttr}][hidden] {
                display: none !important;
            }
            [${filterAttr}] .feishu-hitlog-menu-head {
                display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 4px 8px 6px; margin-bottom: 4px;
                border-bottom: 1px solid var(--line-divider-default, #eff0f1); font-size: 12px; color: var(--text-caption, #646a73);
            }
            [${filterAttr}] .feishu-hitlog-reset {
                padding: 2px 6px; border: 0; border-radius: 4px; background: transparent;
                color: var(--ud-token-primary-text-default, #3370ff); font-size: 12px; cursor: pointer;
            }
            [${filterAttr}] .feishu-hitlog-reset:hover:not(:disabled) { background: var(--ud-token-primary-fill-solid-01, #eaf0ff); }
            [${filterAttr}] .feishu-hitlog-reset:disabled { color: var(--text-disabled, #bbbfc4); cursor: default; }
            [${filterAttr}] .feishu-hitlog-options { display: flex; flex-direction: column; gap: 2px; max-height: 260px; overflow-y: auto; }
            [${filterAttr}] .feishu-hitlog-option {
                display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 5px;
                cursor: pointer; color: var(--text-title, #1f2329); font-size: 13px;
            }
            [${filterAttr}] .feishu-hitlog-option:hover { background: var(--fill-hover, #f5f6f7); }
            [${filterAttr}] .feishu-hitlog-option input { margin: 0; accent-color: #3370ff; cursor: pointer; }
            [${filterAttr}] .feishu-hitlog-option-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            [${filterAttr}] .feishu-hitlog-option-count { font-size: 12px; color: var(--text-caption, #8f959e); flex: none; }
            [${filterAttr}] .feishu-hitlog-no-options { padding: 10px 8px; font-size: 13px; color: var(--text-caption, #8f959e); text-align: center; }
            [${emptyAttr}] {
                display: flex; align-items: center; justify-content: center; gap: 10px; padding: 22px 16px;
                border-bottom: 1px solid var(--line-divider-default, #eff0f1); color: var(--text-caption, #646a73); font-size: 13px;
            }
            [${emptyAttr}] button, [${bigAttr}] .feishu-hitlog-pager button {
                padding: 3px 10px; border: 1px solid var(--line-border-component, #d0d3d6); border-radius: 5px;
                background: var(--bg-body, #fff); color: var(--text-title, #1f2329); font-size: 13px; cursor: pointer;
            }
            [${emptyAttr}] button { color: var(--ud-token-primary-text-default, #3370ff); }
            [${emptyAttr}] button:hover, [${bigAttr}] .feishu-hitlog-pager button:hover:not(:disabled) {
                border-color: var(--ud-token-primary-border-default, #3370ff); color: #3370ff;
            }
            [${bigAttr}] .feishu-hitlog-pager button:disabled { color: var(--text-disabled, #bbbfc4); cursor: default; }
            [${bigAttr}] { display: flex; flex-direction: column; width: 100%; min-height: 0; }
            [${bigAttr}] .feishu-hitlog-table-host {
                overflow: auto; max-height: var(--feishu-hitlog-table-height, calc(100vh - 340px));
                border-bottom: 1px solid var(--line-divider-default, #eff0f1);
            }
            [${bigAttr}] .feishu-hitlog-table-host[data-loading="true"] { opacity: .65; }
            [${bigAttr}] table { width: 100%; min-width: 960px; border-collapse: collapse; table-layout: fixed; font-size: 14px; }
            [${bigAttr}] table.feishu-hitlog-file-table { min-width: 1080px; }
            [${bigAttr}] table.feishu-hitlog-file-table th,
            [${bigAttr}] table.feishu-hitlog-file-table td { padding: 12px 10px; }
            [${bigAttr}] table.feishu-hitlog-file-table th { white-space: nowrap; }
            [${bigAttr}] table.feishu-hitlog-file-table th:last-child,
            [${bigAttr}] table.feishu-hitlog-file-table td:last-child {
                position: sticky; right: 0; box-shadow: -4px 0 8px rgba(31, 35, 41, .06);
            }
            [${bigAttr}] table.feishu-hitlog-file-table th:last-child { z-index: 2; background: var(--bg-body-overlay, #f5f6f7); }
            [${bigAttr}] table.feishu-hitlog-file-table td:last-child { background: var(--bg-body, #fff); }
            [${bigAttr}] table.feishu-hitlog-file-table tbody tr:hover td:last-child { background: var(--fill-hover, #f5f6f7); }
            [${bigAttr}] .feishu-hitlog-policies-cell { display: flex; flex-direction: column; gap: 3px; }
            [${bigAttr}] .feishu-hitlog-policy-row {
                display: inline-flex; align-items: center; gap: 4px; max-width: 100%;
                font-size: 12px; line-height: 1.4;
            }
            [${bigAttr}] .feishu-hitlog-policy-badge {
                flex: none; padding: 0 4px; border-radius: 3px; font-size: 11px; line-height: 16px;
                background: #eaf0ff; color: #3370ff;
            }
            [${bigAttr}] .feishu-hitlog-policy-badge[data-tone="deny"] { background: #fdecec; color: #d83931; }
            [${bigAttr}] .feishu-hitlog-policy-badge[data-tone="reponly-deny"] { background: #fff3dc; color: #c46800; }
            [${bigAttr}] .feishu-hitlog-policy-badge[data-tone="reponly"] { background: #f0f1f5; color: #646a73; }
            [${bigAttr}] .feishu-hitlog-policy-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            [${bigAttr}] .feishu-hitlog-decision-deny { color: #d83931; font-weight: 500; }
            [${bigAttr}] th {
                text-align: left; font-weight: 500; color: var(--text-caption, #646a73); padding: 12px 16px;
                background: var(--bg-body-overlay, #f5f6f7); position: sticky; top: 0; z-index: 1;
            }
            [${bigAttr}] td {
                padding: 14px 16px; color: var(--text-title, #1f2329); border-bottom: 1px solid var(--line-divider-default, #eff0f1);
                overflow: hidden; text-overflow: ellipsis; word-break: break-all;
            }
            [${bigAttr}] tbody tr:hover td { background: var(--fill-hover, #f5f6f7); }
            [${bigAttr}] .feishu-hitlog-user { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; }
            [${bigAttr}] .feishu-hitlog-avatar {
                width: 22px; height: 22px; border-radius: 50%; object-fit: cover; flex: none; background: #eaf0ff; color: #3370ff;
                font-size: 12px; display: inline-flex; align-items: center; justify-content: center;
            }
            [${bigAttr}] .feishu-hitlog-user-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            [${bigAttr}] .feishu-hitlog-link { border: 0; background: none; padding: 0; color: #3370ff; cursor: pointer; font: inherit; }
            [${bigAttr}] .feishu-hitlog-pager {
                display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 14px;
                padding: 12px 0; font-size: 13px; color: var(--text-caption, #646a73); flex: none;
            }
            [${bigAttr}] .feishu-hitlog-pager-group { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 6px; }
            [${bigAttr}] .feishu-hitlog-pager input {
                width: 56px; height: 28px; padding: 0 6px; text-align: center; box-sizing: border-box;
                border: 1px solid var(--line-border-component, #d0d3d6); border-radius: 5px; font: inherit;
            }
            [${detailAttr}] {
                position: fixed; inset: 0; z-index: 2147482000; display: flex; align-items: center; justify-content: center;
                padding: 20px; background: rgba(31, 35, 41, .45);
            }
            [${detailAttr}] .feishu-hitlog-detail-card {
                width: min(680px, 100%); max-height: 82vh; overflow: auto; border-radius: 10px; background: var(--bg-body, #fff);
                color: var(--text-title, #1f2329); box-shadow: 0 12px 36px rgba(31, 35, 41, .24); padding: 18px 20px;
                font-size: 13px; line-height: 1.6;
            }
            [${detailAttr}] .feishu-hitlog-detail-head {
                display: flex; align-items: center; justify-content: space-between; padding-bottom: 12px; margin-bottom: 12px;
                border-bottom: 1px solid var(--line-divider-default, #eff0f1);
            }
            [${detailAttr}] h3 { margin: 0; font-size: 16px; font-weight: 600; }
            [${detailAttr}] .feishu-hitlog-detail-close {
                width: 28px; height: 28px; border: 0; border-radius: 6px; background: transparent; font-size: 18px; cursor: pointer;
            }
            [${detailAttr}] .feishu-hitlog-detail-grid { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 6px 12px; margin-bottom: 14px; }
            [${detailAttr}] .feishu-hitlog-detail-key { color: var(--text-caption, #646a73); }
            [${detailAttr}] .feishu-hitlog-detail-val { word-break: break-all; }
            [${detailAttr}] .feishu-hitlog-policy-item { padding: 8px 10px; border-radius: 6px; margin-bottom: 6px; background: #f5f6f7; }
            [${detailAttr}] pre { margin: 8px 0 0; padding: 10px; border-radius: 6px; overflow: auto; max-height: 240px; font-size: 12px; background: #f5f6f7; }
            [${userDevicesAttr}] {
                margin-top: 20px; padding-top: 16px;
                border-top: 1px solid var(--line-divider-default, #eff0f1);
                font-size: 13px; color: var(--text-title, #1f2329);
            }
            [${userDevicesAttr}] .feishu-hitlog-dev-head {
                display: flex; align-items: center; justify-content: space-between; gap: 8px;
                margin-bottom: 12px;
            }
            [${userDevicesAttr}] .feishu-hitlog-dev-title {
                display: inline-flex; align-items: center; gap: 8px;
                font-size: 14px; font-weight: 600; color: var(--text-title, #1f2329);
                border-left: 3px solid #3370ff; padding-left: 8px; line-height: 1.3;
            }
            [${userDevicesAttr}] .feishu-hitlog-dev-count {
                font-size: 12px; font-weight: 400; color: var(--text-caption, #646a73);
            }
            [${userDevicesAttr}] .feishu-hitlog-dev-more {
                font-size: 12px; color: #3370ff; text-decoration: none;
            }
            [${userDevicesAttr}] .feishu-hitlog-dev-more:hover { text-decoration: underline; }
            [${userDevicesAttr}] table {
                width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 13px;
                border: 1px solid var(--line-divider-default, #eff0f1); border-radius: 6px; overflow: hidden;
            }
            [${userDevicesAttr}] th {
                text-align: left; font-weight: 500; padding: 8px 10px;
                background: var(--bg-body-overlay, #f5f6f7); color: var(--text-caption, #646a73);
                border-bottom: 1px solid var(--line-divider-default, #eff0f1);
            }
            [${userDevicesAttr}] td {
                padding: 8px 10px; border-bottom: 1px solid var(--line-divider-default, #eff0f1);
                word-break: break-all; vertical-align: middle;
            }
            [${userDevicesAttr}] tbody tr:last-child td { border-bottom: 0; }
            [${userDevicesAttr}] .feishu-hitlog-dev-tag {
                display: inline-block; padding: 1px 6px; border-radius: 4px; font-size: 12px; line-height: 18px;
            }
            [${userDevicesAttr}] .feishu-hitlog-dev-tag[data-tone="ok"] { background: #e8f7ed; color: #1f8b4c; }
            [${userDevicesAttr}] .feishu-hitlog-dev-tag[data-tone="bad"] { background: #fdecec; color: #d83931; }
            [${userDevicesAttr}] .feishu-hitlog-dev-tag[data-tone="muted"] { background: #f0f1f5; color: #646a73; }
            [${userDevicesAttr}] .feishu-hitlog-dev-cur {
                display: inline-block; margin-left: 6px; padding: 0 5px; border-radius: 4px;
                font-size: 11px; line-height: 17px; background: #eaf0ff; color: #3370ff;
            }
            [${userDevicesAttr}] .feishu-hitlog-dev-msg {
                padding: 12px; border-radius: 6px; background: var(--bg-body-overlay, #f5f6f7);
                color: var(--text-caption, #646a73); text-align: center;
            }
            [${userDevicesAttr}] .feishu-hitlog-dev-retry {
                margin-left: 8px; padding: 2px 8px; border: 1px solid #d0d3d6; border-radius: 4px;
                background: #fff; color: #3370ff; font-size: 12px; cursor: pointer;
            }
        `;

        function parseContext(log) {
            try {
                const value = JSON.parse(log?.contextParam || '{}');
                return value && typeof value === 'object' ? value : {};
            } catch {
                return {};
            }
        }

        function actionList(log) {
            let actions = Array.isArray(log?.actions) ? log.actions : [];
            if (!actions.length && Array.isArray(log?.enablePolicies)) {
                const executed = log.enablePolicies.find(policy => policy?.isExecuted) ?? log.enablePolicies[0];
                actions = Array.isArray(executed?.decision?.actions) ? executed.decision.actions : [];
            }
            return actions.map(item => (typeof item === 'string' ? item : item?.type ?? JSON.stringify(item)));
        }

        const fileDomainLabels = {
            CCM: '云文档',
            IM: '即时消息',
            Minutes: '妙记',
            Mail: '邮件',
            Drive: '云空间',
            Base: '多维表格',
            Wiki: '知识库',
        };
        const fileOperationLabels = {
            Preview: '查看或预览',
            Download: '下载或导出',
            Print: '打印',
            Copy: '复制',
            Share: '分享或外发',
            Upload: '上传',
            SaveAs: '另存为',
            ScreenCapture: '截屏或录屏',
        };
        const fileTypeLabels = {
            Cloud: '在线文档',
            Local: '本地文件',
            Minutes: '妙记',
        };

        function isFileLog(log) {
            return log?.policyType === 'FILE_PROTECT' || activePageMode === 'file';
        }

        function isDenyEffect(effect) {
            return ['DENY', 'BLOCK', 'REJECT'].includes(String(effect ?? '').toUpperCase());
        }

        function isDenyLog(log) {
            return isDenyEffect(log?.effect);
        }

        function isRepOnlyDenyLog(log) {
            return Array.isArray(log?.repOnlyPolicies) && log.repOnlyPolicies.some(policy => isDenyEffect(policy?.decision?.effect));
        }

        function hitPoliciesOf(log) {
            const list = [];
            for (const policy of log?.enablePolicies ?? []) {
                const name = policy?.policyName || policy?.policyID || '未命名策略';
                list.push({ mode: '生效', name, isDeny: isDenyEffect(policy?.decision?.effect) });
            }
            for (const policy of log?.repOnlyPolicies ?? []) {
                const name = policy?.policyName || policy?.policyID || '未命名策略';
                list.push({ mode: '仅验证', name, isDeny: isDenyEffect(policy?.decision?.effect) });
            }
            return list;
        }

        function fileOperationGroup(log) {
            const raw = String(parseContext(log).FILE_OPERATION ?? '').trim();
            if (!raw) return '';
            return fileOperationLabels[raw] ?? raw;
        }

        function activeScanLabel(mode = denyFilterMode) {
            if (mode === 'repOnlyDeny') return '仅验证阻止';
            return activePageMode === 'file' ? '阻止操作' : denyDecision;
        }

        function matchesScanMode(log, mode = denyFilterMode) {
            if (mode === 'deny') return isDenyLog(log);
            if (mode === 'repOnlyDeny') return isRepOnlyDenyLog(log);
            return true;
        }

        function matchesAllFilters(log) {
            if (denyFilterMode && !matchesScanMode(log, denyFilterMode)) return false;
            if (activePageMode === 'file') {
                if (selectedPolicy && !hitPoliciesOf(log).some(p => p.name === selectedPolicy)) return false;
                if (selectedFileOp === '__non_preview__') {
                    const op = fileOperationGroup(log);
                    if (!op || op === '查看或预览') return false;
                } else if (selectedFileOp && fileOperationGroup(log) !== selectedFileOp) {
                    return false;
                }
            }
            return true;
        }

        function decisionKey(log) {
            const kind = isFileLog(log) ? 'FILE' : 'ACCESS';
            return `${kind}|${String(log?.effect ?? '').toUpperCase()}|${[...new Set(actionList(log))].sort().join(',')}`;
        }

        function eventKey(log) {
            const ctx = parseContext(log);
            if (isFileLog(log)) {
                return `FILE|${ctx.FILE_OP_BIZ_DOMAIN ?? ''}|${ctx.FILE_OPERATION ?? ''}|${ctx.FILE_TYPE ?? ''}`;
            }
            return `ACCESS|${String(ctx.FUNC_SCOPE ?? '')}`;
        }

        function decisionLabel(log) {
            const key = decisionKey(log);
            if (learnedDecisionLabels.has(key)) return learnedDecisionLabels.get(key);
            const [kind, effect, actions] = key.split('|');
            if (kind === 'FILE') {
                if (effect === 'PERMIT') return '允许操作';
                if (isDenyEffect(effect)) return '阻止操作';
                return effect || '-';
            }
            if (effect === 'PERMIT') return actions.includes('ACCESS_MFA') ? '允许访问需验证身份' : actions ? `允许访问（${actions}）` : '允许访问';
            if (isDenyEffect(effect)) return '拒绝访问';
            return effect || '-';
        }

        const terminalLabels = { '1': '桌面端', '2': '网页版', '3': '移动端', '4': '移动端' };

        function clientTypeLabel(log) {
            const raw = parseContext(log).DEVICE_TERMINAL;
            if (raw === undefined || raw === null || raw === '' || String(raw) === '0') return '-';
            return terminalLabels[String(raw)] ?? String(raw);
        }

        function eventLabel(log) {
            const key = eventKey(log);
            if (learnedEventLabels.has(key)) return learnedEventLabels.get(key);
            if (isFileLog(log)) {
                const ctx = parseContext(log);
                const domain = fileDomainLabels[ctx.FILE_OP_BIZ_DOMAIN] ?? ctx.FILE_OP_BIZ_DOMAIN ?? '';
                const op = fileOperationLabels[ctx.FILE_OPERATION] ?? ctx.FILE_OPERATION ?? '';
                const type = fileTypeLabels[ctx.FILE_TYPE] ?? ctx.FILE_TYPE ?? '';
                if (domain && op) return `在${domain}中${op}${type}`;
                return [domain, op, type].filter(Boolean).join(' · ') || '文件操作';
            }
            return key === 'ACCESS|LARK_ADMIN' ? '访问飞书管理后台' : '访问飞书';
        }

        function formatTime(value) {
            let ms = Number(value);
            if (!Number.isFinite(ms) || ms <= 0) return String(value ?? '-');
            if (ms < 1e12) ms *= 1000;
            const date = new Date(ms);
            const pad = number => String(number).padStart(2, '0');
            return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
                `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
        }

        function deviceText(log) {
            const profile = log?.deviceProfile ?? {};
            const value = profile.deviceID || (profile.webDID ? String(profile.webDID) : '') || parseContext(log).DEVICE_ID || '';
            return value && value !== '0' ? value : '-';
        }

        function learnLabels(nativeRows, headers) {
            if (!bigData?.logs?.length || !nativeRows.length) return;
            const column = name => headers.indexOf(name);
            const [eventIndex, decisionIndex, timeIndex] = [column('事件名称'), column('决策'), column('时间')];
            if (decisionIndex < 0 || timeIndex < 0) return;
            nativeRows.forEach((row, index) => {
                const log = bigData.logs[index];
                if (!log || row.cells[timeIndex]?.textContent.trim() !== formatTime(log.evaluateTime)) return;
                const decision = row.cells[decisionIndex]?.textContent.trim();
                if (decision) learnedDecisionLabels.set(decisionKey(log), decision);
                const event = eventIndex >= 0 ? row.cells[eventIndex]?.textContent.trim() : '';
                if (event) learnedEventLabels.set(eventKey(log), event);
            });
        }

        function setStatus(text) {
            if (pageSizeStatus) pageSizeStatus.textContent = text || '';
        }

        function abortableSleep(ms, token) {
            if (!ms || ms <= 0 || token?.cancelled) return Promise.resolve();
            return new Promise(resolve => {
                const timer = window.setTimeout(() => {
                    token?.timers?.delete(timer);
                    resolve();
                }, ms);
                token?.timers?.add(timer);
                token?.resolvers?.add(resolve);
            });
        }

        function randomBatchDelay(cfg) {
            if (!cfg.delayMaxMs) return 0;
            const span = Math.max(0, cfg.delayMaxMs - cfg.delayMinMs);
            return cfg.delayMinMs + (span ? Math.floor(Math.random() * (span + 1)) : 0);
        }

        function isRateLimited(res) {
            if (!res) return false;
            if (res.status === 429) return true;
            const msg = String(res.json?.message || res.json?.msg || '');
            return /429|limit|freq|too many|频繁|限流|过快/i.test(msg);
        }

        function cancelActiveFetch() {
            if (!batchAbort) return;
            batchAbort.cancelled = true;
            for (const timer of batchAbort.timers ?? []) clearTimeout(timer);
            batchAbort.timers?.clear();
            for (const resolve of batchAbort.resolvers ?? []) resolve();
            batchAbort.resolvers?.clear();
            for (const sub of batchAbort.subs) {
                try { sub.abort(); } catch {}
            }
            batchAbort.subs.clear();
            batchAbort = null;
            if (stopBtn) stopBtn.hidden = true;
        }

        function nativePagination() {
            return document.querySelector('.ud__table-pagination');
        }

        function nativeActivePage() {
            const value = Number(nativePagination()?.querySelector('.ud__pagination-item-active')?.textContent.trim());
            return Number.isInteger(value) && value > 0 ? value : 1;
        }

        function clickNativePage(number) {
            const item = [...(nativePagination()?.querySelectorAll('li') ?? [])].find(li => li.textContent.trim() === String(number));
            if (!item) return false;
            (item.querySelector('a, button') ?? item).click();
            return true;
        }

        function readResponse(xhr) {
            try {
                if (xhr.responseType === 'json') return xhr.response;
                return JSON.parse(xhr.responseText);
            } catch {
                return null;
            }
        }

        function sendSubBatch(template, payload, token) {
            return new Promise((resolve, reject) => {
                if (token.cancelled) {
                    reject(new Error('cancelled'));
                    return;
                }
                const NativeXHR = pageWindow.XMLHttpRequest;
                const sub = new NativeXHR();
                sub.__feishuHitLogSub = true;
                token.subs.add(sub);
                sub.open(template.method, template.url, true);
                sub.withCredentials = template.withCredentials;
                for (const [name, value] of template.headers) {
                    try { sub.setRequestHeader(name, value); } catch {}
                }
                const finish = () => token.subs.delete(sub);
                sub.onload = () => {
                    finish();
                    resolve({ status: sub.status, json: readResponse(sub) });
                };
                sub.onerror = () => { finish(); reject(new Error('network')); };
                sub.onabort = () => { finish(); reject(new Error('cancelled')); };
                sub.ontimeout = () => { finish(); reject(new Error('timeout')); };
                sub.send(JSON.stringify(payload));
            });
        }

        async function continueBatchFetch(seq, template, basePayload, logicalPage, targetSize, firstLogs, total, startedAt = performance.now(), scanAll = false) {
            const cfg = { ...fetchSettings };
            const effectiveTarget = scanAll ? Math.max(total, firstLogs.length) : targetSize;
            const batchSize = scanAll ? cfg.batchSize : Math.min(effectiveTarget, cfg.batchSize);
            const batchesPerBlock = Math.max(1, Math.ceil(effectiveTarget / batchSize));
            const firstBackendPage = scanAll ? 1 : (logicalPage - 1) * batchesPerBlock + 1;
            const remainingBudget = scanAll
                ? total
                : Math.min(effectiveTarget, Math.max(0, total - (logicalPage - 1) * effectiveTarget));

            const seenIds = new Set(firstLogs.map(log => log?.logid).filter(Boolean));
            const merged = [...firstLogs];
            let completedBatches = 1;
            let nextBackendPage = firstBackendPage + 1;
            const scanMode = denyFilterMode;
            const scanLabel = activeScanLabel(scanMode);
            const countMatched = list => list.reduce((acc, item) => acc + (matchesScanMode(item, scanMode) ? 1 : 0), 0);

            bigData = {
                logs: merged,
                total,
                page: logicalPage,
                size: effectiveTarget,
                batchSize,
                nextBackendPage,
                template,
                basePayload,
                scanAll,
                exhausted: firstLogs.length < batchSize || merged.length >= total,
            };

            if (merged.length >= remainingBudget || firstLogs.length < batchSize || batchesPerBlock <= 1) {
                loading = false;
                if (stopBtn) stopBtn.hidden = true;
                if (scanAll) {
                    const elapsed = ((performance.now() - startedAt) / 1000).toFixed(1);
                    setStatus(`扫描完成：共 ${merged.length} 条，命中${scanLabel} ${countMatched(merged)} 条（1 批，${elapsed}s）`);
                } else {
                    setStatus('');
                }
                schedule();
                return;
            }

            const token = { cancelled: false, subs: new Set(), timers: new Set(), resolvers: new Set() };
            batchAbort = token;
            if (stopBtn) stopBtn.hidden = false;
            setStatus(scanAll
                ? `扫描${scanLabel}：已拉取 ${merged.length} / ${remainingBudget} 条 · 命中 ${countMatched(merged)} 条…`
                : `已拉取 ${merged.length} / ${remainingBudget} 条…`);

            const nextPages = [];
            for (let offset = 1; offset < batchesPerBlock; offset++) {
                if (offset * batchSize >= remainingBudget) break;
                nextPages.push(firstBackendPage + offset);
            }

            let failed = false;
            let rateLimited = false;
            let reachedEnd = false;
            for (let i = 0; i < nextPages.length && !token.cancelled && !reachedEnd && !failed; i += cfg.concurrency) {
                const delay = randomBatchDelay(cfg);
                if (delay > 0) await abortableSleep(delay, token);
                if (token.cancelled || seq !== requestSeq) break;

                const wave = nextPages.slice(i, i + cfg.concurrency);
                const runWave = () => Promise.all(wave.map(pageNum => {
                    const payload = { ...basePayload, pageSize: batchSize, pageNumber: pageNum };
                    return sendSubBatch(template, payload, token)
                        .then(res => ({ pageNum, res }))
                        .catch(err => ({ pageNum, err }));
                }));

                let results = await runWave();
                if (seq !== requestSeq) return;

                if (!token.cancelled && cfg.backoffMs > 0 && results.some(({ res }) => isRateLimited(res))) {
                    setStatus(`触发限流，退避 ${(cfg.backoffMs / 1000).toFixed(1)}s 后重试…`);
                    await abortableSleep(cfg.backoffMs, token);
                    if (token.cancelled || seq !== requestSeq) break;
                    const retryTargets = results.filter(({ res }) => isRateLimited(res)).map(item => item.pageNum);
                    const retried = await Promise.all(retryTargets.map(pageNum => {
                        const payload = { ...basePayload, pageSize: batchSize, pageNumber: pageNum };
                        return sendSubBatch(template, payload, token)
                            .then(res => ({ pageNum, res }))
                            .catch(err => ({ pageNum, err }));
                    }));
                    if (seq !== requestSeq) return;
                    const byPage = new Map(retried.map(item => [item.pageNum, item]));
                    results = results.map(item => byPage.get(item.pageNum) ?? item);
                }

                results.sort((a, b) => a.pageNum - b.pageNum);
                for (const { pageNum, res, err } of results) {
                    if (err || res?.status !== 200 || res.json?.code !== 0 || !Array.isArray(res.json?.data?.logs)) {
                        if (!token.cancelled) {
                            failed = true;
                            if (isRateLimited(res)) rateLimited = true;
                        }
                        continue;
                    }
                    completedBatches++;
                    nextBackendPage = Math.max(nextBackendPage, pageNum + 1);
                    const chunk = res.json.data.logs;
                    for (const item of chunk) {
                        const id = item?.logid;
                        if (id && seenIds.has(id)) continue;
                        if (id) seenIds.add(id);
                        if (scanAll || merged.length < effectiveTarget) merged.push(item);
                    }
                    if (chunk.length < batchSize) reachedEnd = true;
                }
                bigData = {
                    logs: merged,
                    total,
                    page: logicalPage,
                    size: effectiveTarget,
                    batchSize,
                    nextBackendPage,
                    template,
                    basePayload,
                    scanAll,
                    exhausted: reachedEnd || merged.length >= total,
                };
                lastBigKey = '';
                setStatus(scanAll
                    ? `扫描${scanLabel}：已拉取 ${merged.length} / ${remainingBudget} 条 · 命中 ${countMatched(merged)} 条…`
                    : `已拉取 ${merged.length} / ${remainingBudget} 条…`);
                schedule();
            }

            if (seq !== requestSeq) return;
            loading = false;
            if (batchAbort === token) batchAbort = null;
            if (stopBtn) stopBtn.hidden = true;
            const elapsed = ((performance.now() - startedAt) / 1000).toFixed(1);
            const matchedCount = countMatched(merged);
            if (token.cancelled) setStatus(scanAll ? `已停止：已扫描 ${merged.length} 条，命中${scanLabel} ${matchedCount} 条` : `已停止，保留 ${merged.length} 条`);
            else if (rateLimited) setStatus(scanAll ? `触发限流已熔断：已扫描 ${merged.length} 条，命中${scanLabel} ${matchedCount} 条` : `触发限流已熔断，保留 ${merged.length} 条（建议调大间隔）`);
            else if (failed) setStatus(scanAll ? `部分批次受限：已扫描 ${merged.length} 条，命中${scanLabel} ${matchedCount} 条` : `部分批次受限，已保留 ${merged.length} 条`);
            else setStatus(scanAll ? `扫描完成：共 ${merged.length} 条，命中${scanLabel} ${matchedCount} 条（${completedBatches} 批，${elapsed}s）` : `已拉取 ${merged.length} 条（${completedBatches} 批，${elapsed}s）`);
            schedule();
        }

        async function appendNextBatch() {
            if (!bigData || loading || bigData.exhausted) return;
            const template = bigData.template ?? lastXhrTemplate;
            const basePayload = bigData.basePayload ?? lastXhrTemplate?.payload;
            if (!template || !basePayload) {
                setStatus('请先切换一次时间或拉取条数再追加');
                return;
            }
            const cfg = { ...fetchSettings };
            const batchSize = bigData.batchSize || cfg.batchSize;
            const pageNum = bigData.nextBackendPage || (Math.ceil(bigData.logs.length / batchSize) + 1);
            const token = { cancelled: false, subs: new Set(), timers: new Set(), resolvers: new Set() };
            batchAbort = token;
            const seq = ++requestSeq;
            loading = true;
            if (stopBtn) stopBtn.hidden = false;
            setStatus(`正在追加 +${batchSize} 条…`);
            schedule();
            try {
                const payload = { ...basePayload, pageSize: batchSize, pageNumber: pageNum };
                let res = await sendSubBatch(template, payload, token);
                if (seq !== requestSeq) return;
                if (!token.cancelled && cfg.backoffMs > 0 && isRateLimited(res)) {
                    setStatus(`触发限流，退避 ${(cfg.backoffMs / 1000).toFixed(1)}s 后重试…`);
                    await abortableSleep(cfg.backoffMs, token);
                    if (!token.cancelled && seq === requestSeq) res = await sendSubBatch(template, payload, token);
                }
                if (seq !== requestSeq) return;
                if (res.status === 200 && res.json?.code === 0 && Array.isArray(res.json.data?.logs)) {
                    const chunk = res.json.data.logs;
                    const seenIds = new Set(bigData.logs.map(item => item?.logid).filter(Boolean));
                    let added = 0;
                    for (const item of chunk) {
                        const id = item?.logid;
                        if (id && seenIds.has(id)) continue;
                        if (id) seenIds.add(id);
                        bigData.logs.push(item);
                        added++;
                    }
                    bigData.nextBackendPage = pageNum + 1;
                    bigData.exhausted = chunk.length < batchSize || bigData.logs.length >= bigData.total;
                    lastBigKey = '';
                    setStatus(added ? `已追加 ${added} 条（共 ${bigData.logs.length} 条）` : '没有更多新记录了');
                } else {
                    setStatus(isRateLimited(res) ? '触发限流，请稍后再试' : `追加失败：${res.json?.message || res.json?.msg || `HTTP ${res.status}`}`);
                }
            } catch {
                if (seq !== requestSeq) return;
                setStatus(token.cancelled ? '已取消追加' : '追加失败，请重试');
            } finally {
                if (seq === requestSeq) {
                    loading = false;
                    if (batchAbort === token) batchAbort = null;
                    if (stopBtn) stopBtn.hidden = true;
                    schedule();
                }
            }
        }

        async function runDirectBigFetch(logicalPage) {
            if (!lastXhrTemplate) return false;
            cancelActiveFetch();
            const seq = ++requestSeq;
            const startedAt = performance.now();
            const scanAll = Boolean(denyFilterMode);
            const size = desiredPageSize;
            const batchSize = scanAll ? fetchSettings.batchSize : Math.min(size, fetchSettings.batchSize);
            const batchesPerBlock = Math.max(1, Math.ceil(size / batchSize));
            const firstBackendPage = scanAll ? 1 : (logicalPage - 1) * batchesPerBlock + 1;
            const payload = { ...lastXhrTemplate.payload, pageSize: batchSize, pageNumber: firstBackendPage };
            if (activeTimePreset) {
                payload.evaluateTimeStart = String(activeTimePreset.startMs);
                payload.evaluateTimeEnd = String(activeTimePreset.endMs);
            }
            const token = { cancelled: false, subs: new Set(), timers: new Set(), resolvers: new Set() };
            batchAbort = token;
            loading = true;
            localPage = 1;
            setStatus(scanAll ? `正在扫描最近${activeTimePreset?.label ?? '7天'}的全部${activeScanLabel()}记录…` : `加载中（目标 ${size} 条）…`);
            schedule();
            try {
                const res = await sendSubBatch(lastXhrTemplate, payload, token);
                if (seq !== requestSeq) return true;
                if (batchAbort === token) batchAbort = null;
                if (res.status === 200 && res.json?.code === 0 && Array.isArray(res.json.data?.logs)) {
                    const firstLogs = res.json.data.logs;
                    const total = Number(res.json.data.total) || firstLogs.length;
                    bigData = { logs: firstLogs, total, page: logicalPage, size: scanAll ? total : size, batchSize, nextBackendPage: firstBackendPage + 1, template: lastXhrTemplate, basePayload: payload, scanAll };
                    lastBigKey = '';
                    schedule();
                    void continueBatchFetch(seq, lastXhrTemplate, payload, logicalPage, size, firstLogs, total, startedAt, scanAll);
                } else {
                    loading = false;
                    setStatus(`加载失败：${res.json?.message || res.json?.msg || `HTTP ${res.status}`}`);
                    schedule();
                }
            } catch {
                if (seq !== requestSeq) return true;
                loading = false;
                if (batchAbort === token) batchAbort = null;
                setStatus(token.cancelled ? '已取消加载' : '加载失败，请重试');
                schedule();
            }
            return true;
        }

        function requestThroughPage(logicalPage) {
            cancelActiveFetch();
            override = { pageNumber: logicalPage };
            const target = nativeActivePage() === 1 ? 2 : 1;
            if (clickNativePage(target)) return true;
            override = null;
            return false;
        }

        function triggerBigQuery(logicalPage) {
            if (requestThroughPage(logicalPage)) return true;
            if (lastXhrTemplate) {
                void runDirectBigFetch(logicalPage);
                return true;
            }
            return false;
        }

        function installXhrHook() {
            const proto = pageWindow.XMLHttpRequest?.prototype;
            if (!proto || proto.__feishuHitLogHook) return;
            proto.__feishuHitLogHook = true;
            const open = proto.open;
            const setHeader = proto.setRequestHeader;
            const send = proto.send;
            const headersMap = new WeakMap();

            proto.open = function (method, url) {
                if (!this.__feishuHitLogSub && sameSiteEndpoint(url, endpoint)) {
                    this.__feishuHitLog = { method, url: new URL(url, document.baseURI).href };
                    headersMap.set(this, []);
                } else {
                    this.__feishuHitLog = null;
                }
                return open.apply(this, arguments);
            };
            proto.setRequestHeader = function (name, value) {
                const list = headersMap.get(this);
                if (list) list.push([name, value]);
                return setHeader.apply(this, arguments);
            };
            proto.send = function (body) {
                const info = this.__feishuHitLog;
                if (!info || typeof body !== 'string') return send.apply(this, arguments);
                let payload = null;
                try { payload = JSON.parse(body); } catch {}
                if (!payload || !('pageSize' in payload) || !('pageNumber' in payload)) return send.apply(this, arguments);

                const template = {
                    method: info.method,
                    url: info.url,
                    withCredentials: this.withCredentials,
                    headers: [...(headersMap.get(this) ?? [])],
                    payload: JSON.parse(JSON.stringify(payload)),
                };
                lastXhrTemplate = template;

                afterNativeLoad = null;
                cancelActiveFetch();
                const scanAll = Boolean(denyFilterMode);
                const logicalPage = scanAll ? 1 : (override?.pageNumber ?? 1);
                override = null;
                const size = desiredPageSize;
                const batchSize = scanAll ? fetchSettings.batchSize : Math.min(size, fetchSettings.batchSize);
                const batchesPerBlock = Math.max(1, Math.ceil(size / batchSize));
                const firstBackendPage = scanAll ? 1 : (logicalPage - 1) * batchesPerBlock + 1;

                payload.pageSize = batchSize;
                payload.pageNumber = firstBackendPage;
                if (activeTimePreset) {
                    payload.evaluateTimeStart = String(activeTimePreset.startMs);
                    payload.evaluateTimeEnd = String(activeTimePreset.endMs);
                }
                const sentPayload = JSON.parse(JSON.stringify(payload));
                const seq = ++requestSeq;
                const startedAt = performance.now();
                loading = true;
                localPage = 1;
                setStatus(scanAll ? `正在扫描最近${activeTimePreset?.label ?? '7天'}的全部${activeScanLabel()}记录…` : (size > batchSize ? `加载中 0 / ${size} 条…` : `加载中（${size} 条）…`));
                schedule();

                this.addEventListener('loadend', () => {
                    if (seq !== requestSeq) return;
                    const json = readResponse(this);
                    if (this.status === 200 && json?.code === 0 && Array.isArray(json.data?.logs)) {
                        const firstLogs = json.data.logs;
                        const total = Number(json.data.total) || firstLogs.length;
                        bigData = { logs: firstLogs, total, page: logicalPage, size: scanAll ? total : size, batchSize, nextBackendPage: firstBackendPage + 1, template, basePayload: sentPayload, scanAll };
                        lastBigKey = '';
                        schedule();
                        void continueBatchFetch(seq, template, sentPayload, logicalPage, size, firstLogs, total, startedAt, scanAll);
                    } else {
                        loading = false;
                        setStatus(`加载失败：${json?.message || json?.msg || `HTTP ${this.status}`}`);
                        schedule();
                    }
                }, { once: true });
                return send.call(this, JSON.stringify(payload));
            };
        }

        function setMenuOpen(open) {
            menuOpen = open;
        }

        function clearSelection() {
            if (!denyFilterMode && !selectedPolicy && !selectedFileOp) return;
            denyFilterMode = '';
            selectedPolicy = '';
            selectedFileOp = '';
            cancelActiveFetch();
            localPage = 1;
            lastRenderKey = '';
            lastBigKey = '';
            setStatus('');
            refresh();
        }

        function toggleDenyFilterMode(mode) {
            denyFilterMode = denyFilterMode === mode ? '' : mode;
            localPage = 1;
            lastRenderKey = '';
            lastBigKey = '';
            if (!denyFilterMode) {
                cancelActiveFetch();
                setStatus('');
                refresh();
                return;
            }
            const now = Date.now();
            const targetPreset = (activeTimePreset && timePresets.find(p => p.key === activeTimePreset.key))
                ?? timePresets.find(p => p.key === '7d');
            if (targetPreset) {
                activeTimePreset = { key: targetPreset.key, label: targetPreset.label, startMs: now - targetPreset.ms, endMs: now };
                updatePresetButtons();
            }
            if (!triggerBigQuery(1)) {
                setStatus('请先点一次页面时间或翻页以初始化请求');
                refresh();
            }
        }

        function updatePresetButtons() {
            if (!presetsWrap) return;
            for (const button of presetsWrap.querySelectorAll('button')) {
                const active = activeTimePreset?.key === button.dataset.presetKey;
                button.setAttribute('aria-pressed', String(active));
                button.title = active
                    ? `${formatTime(activeTimePreset.startMs)} ~ ${formatTime(activeTimePreset.endMs)}（再次点击刷新）`
                    : `快捷筛选最近${button.textContent}`;
            }
        }

        function applyTimePreset(preset) {
            const now = Date.now();
            activeTimePreset = { key: preset.key, label: preset.label, startMs: now - preset.ms, endMs: now };
            updatePresetButtons();
            localPage = 1;
            if (!triggerBigQuery(1)) {
                setStatus('请先点一次页面时间或翻页以初始化请求');
            }
        }

        function changePageSize(next) {
            if (!pageSizeOptions.includes(next) || next === desiredPageSize) return;
            desiredPageSize = next;
            if (next <= fetchSettings.maxPersistedSize) {
                GM_setValue(hitLogPageSizeKey, next);
            }
            cancelActiveFetch();
            bigData = null;
            localPage = 1;
            lastBigKey = '';
            if (!triggerBigQuery(1)) setStatus('当前结果不超过 20 条');
            schedule();
        }

        function exportFilteredCsv() {
            const rowsToExport = [];
            if (bigData) {
                for (const log of lastFilteredLogs) {
                    const ctx = parseContext(log);
                    const policies = hitPoliciesOf(log)
                        .map(p => `[${p.mode}${p.isDeny ? ':阻止' : ''}]${p.name}`)
                        .join('; ');
                    rowsToExport.push([
                        log?.userProfile?.name || '-',
                        eventLabel(log),
                        decisionLabel(log),
                        formatTime(log?.evaluateTime),
                        ctx.SOURCE_IP || '-',
                        clientTypeLabel(log),
                        deviceText(log),
                        policies,
                        log?.logid || '',
                    ]);
                }
            } else {
                const nativeRows = [...document.querySelectorAll('.ud__table-container .ud__table-body tbody tr:not(.ud__table-measure-row)')]
                    .filter(row => !row.hasAttribute(hiddenAttr) && row.cells.length >= 6);
                for (const row of nativeRows) {
                    rowsToExport.push([
                        row.cells[0]?.textContent.trim() || '-',
                        row.cells[1]?.textContent.trim() || '-',
                        row.cells[2]?.textContent.trim() || '-',
                        row.cells[3]?.textContent.trim() || '-',
                        row.cells[4]?.textContent.trim() || '-',
                        '-',
                        row.cells[5]?.textContent.trim() || '-',
                        '',
                        '',
                    ]);
                }
            }
            if (!rowsToExport.length) {
                setStatus('当前没有可导出的记录');
                window.setTimeout(() => setStatus(''), 2000);
                return;
            }
            const escapeCell = value => {
                const str = String(value ?? '');
                return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
            };
            const header = ['用户', '事件名称', '决策', '时间', 'IP地址', '客户端类型', '设备', '命中策略', '日志ID'];
            const csv = '\uFEFF' + [header, ...rowsToExport].map(line => line.map(escapeCell).join(',')).join('\r\n') + '\r\n';
            const now = new Date();
            const pad = n => String(n).padStart(2, '0');
            const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
            const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = `${activePageMode === 'file' ? 'feishu-file-hit-log' : 'feishu-hit-log'}-${stamp}.csv`;
            document.body.append(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            setStatus(`已导出 ${rowsToExport.length} 条`);
            window.setTimeout(() => { if (!loading) setStatus(''); }, 2500);
        }

        function ensureControls() {
            if (container) return;

            presetsWrap = document.createElement('div');
            presetsWrap.setAttribute(presetsAttr, '');
            presetsWrap.setAttribute('role', 'group');
            presetsWrap.setAttribute('aria-label', '时间范围快捷选项');
            for (const preset of timePresets) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.dataset.presetKey = preset.key;
                btn.textContent = preset.label;
                btn.setAttribute('aria-pressed', 'false');
                btn.addEventListener('click', () => applyTimePreset(preset));
                presetsWrap.append(btn);
            }

            container = document.createElement('div');
            container.setAttribute(filterAttr, '');
            trigger = document.createElement('button');
            trigger.type = 'button';
            trigger.className = 'feishu-hitlog-deny-btn';
            trigger.setAttribute('aria-pressed', 'false');
            trigger.title = '开启后默认拉取最近 7 天全部记录并筛选阻止/拒绝日志（若已选快捷时间则按所选时间拉取）';
            const dot = document.createElement('span');
            dot.className = 'feishu-hitlog-deny-dot';
            dot.setAttribute('aria-hidden', 'true');
            valueNode = document.createElement('span');
            valueNode.textContent = '仅看拒绝访问';
            trigger.append(dot, valueNode);
            trigger.addEventListener('click', () => toggleDenyFilterMode('deny'));

            repOnlyTrigger = document.createElement('button');
            repOnlyTrigger.type = 'button';
            repOnlyTrigger.className = 'feishu-hitlog-deny-btn feishu-hitlog-reponly-btn';
            repOnlyTrigger.setAttribute('aria-pressed', 'false');
            repOnlyTrigger.hidden = true;
            repOnlyTrigger.title = '开启后默认拉取最近 7 天全部记录并筛选命中「仅验证模式阻止」的试运行日志';
            const repDot = document.createElement('span');
            repDot.className = 'feishu-hitlog-deny-dot';
            repDot.setAttribute('aria-hidden', 'true');
            repOnlyValueNode = document.createElement('span');
            repOnlyValueNode.textContent = '仅看仅验证阻止';
            repOnlyTrigger.append(repDot, repOnlyValueNode);
            repOnlyTrigger.addEventListener('click', () => toggleDenyFilterMode('repOnlyDeny'));

            policyBox = document.createElement('label');
            policyBox.className = 'feishu-hitlog-inline-select';
            policyBox.hidden = true;
            const policyLabel = document.createElement('span');
            policyLabel.className = 'feishu-hitlog-label';
            policyLabel.textContent = '策略';
            policySelect = document.createElement('select');
            policySelect.setAttribute('aria-label', '按命中策略筛选');
            policySelect.add(new Option('全部策略', ''));
            policySelect.addEventListener('change', () => {
                selectedPolicy = policySelect.value;
                localPage = 1;
                lastBigKey = '';
                refresh();
            });
            policyBox.append(policyLabel, policySelect);

            fileOpBox = document.createElement('label');
            fileOpBox.className = 'feishu-hitlog-inline-select';
            fileOpBox.hidden = true;
            const fileOpLabel = document.createElement('span');
            fileOpLabel.className = 'feishu-hitlog-label';
            fileOpLabel.textContent = '操作';
            fileOpSelect = document.createElement('select');
            fileOpSelect.setAttribute('aria-label', '按文件操作行为筛选');
            fileOpSelect.add(new Option('全部操作', ''));
            fileOpSelect.add(new Option('非查看/预览（高危）', '__non_preview__'));
            fileOpSelect.addEventListener('change', () => {
                selectedFileOp = fileOpSelect.value;
                localPage = 1;
                lastBigKey = '';
                refresh();
            });
            fileOpBox.append(fileOpLabel, fileOpSelect);

            container.append(trigger, repOnlyTrigger, policyBox, fileOpBox);

            pageSizeWrap = document.createElement('div');
            pageSizeWrap.setAttribute(sizeAttr, '');
            const box = document.createElement('label');
            box.className = 'feishu-hitlog-size-box';
            const sizeLabel = document.createElement('span');
            sizeLabel.className = 'feishu-hitlog-label';
            sizeLabel.textContent = '拉取';
            pageSizeSelect = document.createElement('select');
            pageSizeSelect.setAttribute('aria-label', '单次拉取条数');
            for (const size of pageSizeOptions) pageSizeSelect.add(new Option(`${size} 条`, String(size)));
            pageSizeSelect.value = String(desiredPageSize);
            box.append(sizeLabel, pageSizeSelect);

            stopBtn = document.createElement('button');
            stopBtn.type = 'button';
            stopBtn.className = 'feishu-hitlog-action-btn feishu-hitlog-stop-btn';
            stopBtn.textContent = '停止';
            stopBtn.hidden = true;
            stopBtn.addEventListener('click', cancelActiveFetch);

            exportBtn = document.createElement('button');
            exportBtn.type = 'button';
            exportBtn.className = 'feishu-hitlog-action-btn';
            exportBtn.textContent = '导出 CSV';
            exportBtn.addEventListener('click', exportFilteredCsv);

            const settingsWrap = document.createElement('div');
            settingsWrap.className = 'feishu-hitlog-settings-wrap';
            settingsBtn = document.createElement('button');
            settingsBtn.type = 'button';
            settingsBtn.className = 'feishu-hitlog-action-btn';
            settingsBtn.textContent = '⚙ 拉取设置';
            settingsBtn.setAttribute('aria-haspopup', 'dialog');
            settingsBtn.setAttribute('aria-expanded', 'false');

            settingsPopover = document.createElement('div');
            settingsPopover.className = 'feishu-hitlog-settings-popover';
            settingsPopover.hidden = true;
            const sTitle = document.createElement('div');
            sTitle.className = 'feishu-hitlog-settings-title';
            sTitle.textContent = '拉取限速与风控参数';
            const sGrid = document.createElement('div');
            sGrid.className = 'feishu-hitlog-settings-grid';

            const batchSel = document.createElement('select');
            for (const n of batchSizeOptions) batchSel.add(new Option(`${n} 条/批`, String(n)));
            const concSel = document.createElement('select');
            concSel.add(new Option('1（串行，最稳）', '1'));
            concSel.add(new Option('2（低并发）', '2'));
            concSel.add(new Option('3（高并发）', '3'));
            const delayPair = document.createElement('div');
            delayPair.className = 'feishu-hitlog-delay-pair';
            const delayMinInput = document.createElement('input');
            delayMinInput.type = 'number';
            delayMinInput.min = '0';
            delayMinInput.max = '10000';
            delayMinInput.step = '50';
            delayMinInput.title = '批间最小等待毫秒数';
            const delaySep = document.createElement('span');
            delaySep.textContent = '~';
            const delayMaxInput = document.createElement('input');
            delayMaxInput.type = 'number';
            delayMaxInput.min = '0';
            delayMaxInput.max = '10000';
            delayMaxInput.step = '50';
            delayMaxInput.title = '批间最大等待毫秒数';
            delayPair.append(delayMinInput, delaySep, delayMaxInput);

            const backoffInput = document.createElement('input');
            backoffInput.type = 'number';
            backoffInput.min = '0';
            backoffInput.max = '30000';
            backoffInput.step = '500';
            backoffInput.title = '遇到 429/限流时等待毫秒数，0 表示不重试直接停止';

            const persistSel = document.createElement('select');
            for (const n of maxPersistOptions) {
                persistSel.add(new Option(n >= 10000 ? '不限制' : `≤ ${n} 条`, String(n)));
            }

            settingsFields = { batchSel, concSel, delayMinInput, delayMaxInput, backoffInput, persistSel };
            const addSettingRow = (labelText, control) => {
                const lb = document.createElement('label');
                lb.textContent = labelText;
                sGrid.append(lb, control);
            };
            addSettingRow('单批条数', batchSel);
            addSettingRow('并发请求数', concSel);
            addSettingRow('批间间隔 (ms)', delayPair);
            addSettingRow('限流退避 (ms)', backoffInput);
            addSettingRow('默认记住上限', persistSel);

            const sFoot = document.createElement('div');
            sFoot.className = 'feishu-hitlog-settings-foot';
            const sReset = document.createElement('button');
            sReset.type = 'button';
            sReset.textContent = '恢复默认';
            const sSave = document.createElement('button');
            sSave.type = 'button';
            sSave.className = 'feishu-hitlog-save-btn';
            sSave.textContent = '保存';
            sFoot.append(sReset, sSave);
            settingsPopover.append(sTitle, sGrid, sFoot);
            settingsWrap.append(settingsBtn, settingsPopover);

            const syncSettingsForm = () => {
                batchSel.value = String(fetchSettings.batchSize);
                concSel.value = String(fetchSettings.concurrency);
                delayMinInput.value = String(fetchSettings.delayMinMs);
                delayMaxInput.value = String(fetchSettings.delayMaxMs);
                backoffInput.value = String(fetchSettings.backoffMs);
                persistSel.value = String(fetchSettings.maxPersistedSize);
            };
            const setSettingsOpen = open => {
                settingsOpen = open;
                settingsPopover.hidden = !open;
                settingsBtn.setAttribute('aria-expanded', String(open));
                if (open) syncSettingsForm();
            };
            settingsBtn.addEventListener('click', () => setSettingsOpen(!settingsOpen));
            sReset.addEventListener('click', () => {
                fetchSettings = { ...defaultFetchSettings };
                GM_setValue(hitLogFetchSettingsKey, fetchSettings);
                syncSettingsForm();
                setStatus('已恢复默认拉取参数');
            });
            sSave.addEventListener('click', () => {
                fetchSettings = normalizeFetchSettings({
                    batchSize: batchSel.value,
                    concurrency: concSel.value,
                    delayMinMs: delayMinInput.value,
                    delayMaxMs: delayMaxInput.value,
                    backoffMs: backoffInput.value,
                    maxPersistedSize: persistSel.value,
                });
                GM_setValue(hitLogFetchSettingsKey, fetchSettings);
                if (desiredPageSize > fetchSettings.maxPersistedSize) {
                    GM_setValue(hitLogPageSizeKey, fetchSettings.maxPersistedSize);
                }
                setSettingsOpen(false);
                setStatus(`已保存：${fetchSettings.batchSize}/批 · 并发${fetchSettings.concurrency} · 间隔${fetchSettings.delayMinMs}~${fetchSettings.delayMaxMs}ms`);
                schedule();
            });
            settingsWrap._close = () => setSettingsOpen(false);

            pageSizeStatus = document.createElement('span');
            pageSizeStatus.className = 'feishu-hitlog-size-status';
            pageSizeStatus.setAttribute('role', 'status');
            pageSizeWrap.append(box, stopBtn, exportBtn, settingsWrap, pageSizeStatus);

            pageSizeSelect.addEventListener('change', () => changePageSize(Number(pageSizeSelect.value)));
        }

        function ensureEmptyBanner() {
            if (emptyBanner) return emptyBanner;
            emptyBanner = document.createElement('div');
            emptyBanner.setAttribute(emptyAttr, '');
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = '清空筛选';
            button.addEventListener('click', clearSelection);
            emptyBanner.append(document.createElement('span'), button);
            return emptyBanner;
        }

        function pagerButton(text, handler) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = text;
            button.addEventListener('click', handler);
            return button;
        }

        function goToRemotePage(number) {
            if (!bigData || loading) return;
            const pages = Math.max(1, Math.ceil(bigData.total / bigData.size));
            const target = Math.min(Math.max(1, Math.trunc(number) || 1), pages);
            if (target === bigData.page) return;
            if (!triggerBigQuery(target)) setStatus('无法翻页，请刷新页面后重试');
        }

        function goToLocalPage(number) {
            const pages = Math.max(1, Math.ceil(lastFilteredLogs.length / viewPageSize));
            const target = Math.min(Math.max(1, Math.trunc(number) || 1), pages);
            if (target === localPage) return;
            localPage = target;
            lastBigKey = '';
            refresh();
        }

        function ensureBigWrap() {
            if (bigWrap) return bigWrap;
            bigWrap = document.createElement('div');
            bigWrap.setAttribute(bigAttr, '');
            bigTableHost = document.createElement('div');
            bigTableHost.className = 'feishu-hitlog-table-host';

            const pager = document.createElement('div');
            pager.className = 'feishu-hitlog-pager';
            pagerInfo = document.createElement('span');

            localPagerGroup = document.createElement('div');
            localPagerGroup.className = 'feishu-hitlog-pager-group';
            localPagerInfo = document.createElement('span');
            localPrevBtn = pagerButton('上一屏', () => goToLocalPage(localPage - 1));
            localNextBtn = pagerButton('下一屏', () => goToLocalPage(localPage + 1));
            localPagerGroup.append(localPagerInfo, localPrevBtn, localNextBtn);

            remotePagerGroup = document.createElement('div');
            remotePagerGroup.className = 'feishu-hitlog-pager-group';
            pagerInput = document.createElement('input');
            pagerInput.type = 'number';
            pagerInput.min = '1';
            pagerInput.setAttribute('aria-label', '跳转批次页码');
            pagerInput.addEventListener('keydown', event => {
                if (event.key === 'Enter') goToRemotePage(Number(pagerInput.value));
            });
            pagerButtons = {
                first: pagerButton('首页', () => goToRemotePage(1)),
                prev: pagerButton('上一批', () => goToRemotePage(bigData.page - 1)),
                next: pagerButton('下一批', () => goToRemotePage(bigData.page + 1)),
                last: pagerButton('末页', () => goToRemotePage(Infinity)),
                jump: pagerButton('跳转', () => goToRemotePage(Number(pagerInput.value))),
            };
            appendBtn = pagerButton(`+追加 ${fetchSettings.batchSize} 条`, () => void appendNextBatch());
            remotePagerGroup.append(appendBtn, pagerButtons.first, pagerButtons.prev, pagerInput, pagerButtons.next, pagerButtons.last, pagerButtons.jump);

            pager.append(pagerInfo, localPagerGroup, remotePagerGroup);
            bigWrap.append(bigTableHost, pager);
            return bigWrap;
        }

        function syncBigTableHeight() {
            if (!bigWrap || bigWrap.hidden || !bigTableHost) return;
            const top = bigWrap.getBoundingClientRect().top;
            const pagerHeight = bigWrap.querySelector('.feishu-hitlog-pager')?.offsetHeight || 56;
            const available = Math.max(240, Math.floor(window.innerHeight - top - pagerHeight - 24));
            bigTableHost.style.setProperty('--feishu-hitlog-table-height', `${available}px`);
        }

        function renderBigTable(filteredLogs) {
            ensureBigWrap();
            const { logs, total, page, size } = bigData;
            const remotePages = Math.max(1, Math.ceil(total / size));
            const localPages = Math.max(1, Math.ceil(filteredLogs.length / viewPageSize));
            if (localPage > localPages) localPage = localPages;

            const isFile = activePageMode === 'file';
            const timeTag = activeTimePreset ? ` · 最近${activeTimePreset.label}` : '';
            const hasAnyFilter = Boolean(denyFilterMode || (isFile && (selectedPolicy || selectedFileOp)));
            const filterTag = hasAnyFilter
                ? `${denyFilterMode ? activeScanLabel() : '筛选'}命中 ${filteredLogs.length} / `
                : '';
            pagerInfo.textContent = `${filterTag}已加载 ${logs.length} 条（总计 ${total} 条${timeTag}）${bigData.scanAll ? '' : ` · 第 ${page}/${remotePages} 批`}`;

            localPagerGroup.hidden = localPages <= 1;
            if (localPages > 1) {
                localPagerInfo.textContent = `当前视图 ${localPage}/${localPages} 页（每屏 ${viewPageSize} 条）`;
                localPrevBtn.disabled = localPage <= 1;
                localNextBtn.disabled = localPage >= localPages;
            }

            remotePagerGroup.hidden = remotePages <= 1 && Boolean(bigData.exhausted);
            if (appendBtn) {
                const nextChunk = bigData.batchSize || fetchSettings.batchSize;
                appendBtn.textContent = `+追加 ${nextChunk} 条`;
                appendBtn.hidden = Boolean(bigData.exhausted) || logs.length >= total;
                appendBtn.disabled = loading;
            }
            pagerInput.max = String(remotePages);
            if (document.activeElement !== pagerInput) pagerInput.value = String(page);
            pagerButtons.first.disabled = pagerButtons.prev.disabled = loading || page <= 1;
            pagerButtons.next.disabled = pagerButtons.last.disabled = loading || page >= remotePages;
            pagerButtons.jump.disabled = loading;
            bigTableHost.dataset.loading = String(loading);

            const start = (localPage - 1) * viewPageSize;
            const pageSlice = filteredLogs.slice(start, start + viewPageSize);
            const key = `${activePageMode}|${denyFilterMode}|${selectedPolicy}|${selectedFileOp}|${page}|${size}|${logs.length}|${filteredLogs.length}|${localPage}|${pageSlice[0]?.logid ?? ''}|${pageSlice[pageSlice.length - 1]?.logid ?? ''}|${learnedDecisionLabels.size}|${learnedEventLabels.size}`;
            if (key === lastBigKey) return;
            lastBigKey = key;

            const columns = isFile
                ? [['用户', '104px'], ['事件名称', '175px'], ['决策', '86px'], ['命中策略', '195px'], ['时间', '150px'], ['IP 地址', '128px'], ['客户端类型', '88px'], ['设备', '144px'], ['操作', '52px']]
                : [['用户', '135px'], ['事件名称', '165px'], ['决策', '155px'], ['时间', '175px'], ['IP 地址', '145px'], ['客户端类型', '110px'], ['设备', '166px'], ['操作', '66px']];
            const table = document.createElement('table');
            if (isFile) table.className = 'feishu-hitlog-file-table';
            const colgroup = document.createElement('colgroup');
            const headRow = document.createElement('tr');
            for (const [title, width] of columns) {
                const col = document.createElement('col');
                col.style.width = width;
                colgroup.append(col);
                const th = document.createElement('th');
                th.textContent = title;
                headRow.append(th);
            }
            const thead = document.createElement('thead');
            thead.append(headRow);
            const tbody = document.createElement('tbody');
            for (const log of pageSlice) {
                const row = document.createElement('tr');
                const name = log?.userProfile?.name || '-';
                const userCell = document.createElement('td');
                const user = document.createElement('span');
                user.className = 'feishu-hitlog-user';
                const avatarUrl = log?.userProfile?.avatarURL;
                let avatar;
                if (typeof avatarUrl === 'string' && /^https:\/\//i.test(avatarUrl)) {
                    avatar = document.createElement('img');
                    avatar.src = avatarUrl;
                    avatar.alt = '';
                    avatar.loading = 'lazy';
                } else {
                    avatar = document.createElement('span');
                    avatar.textContent = name.slice(0, 1);
                }
                avatar.className = 'feishu-hitlog-avatar';
                const nameNode = document.createElement('span');
                nameNode.className = 'feishu-hitlog-user-name';
                nameNode.textContent = name;
                nameNode.title = name;
                user.append(avatar, nameNode);
                userCell.append(user);

                const makeTextCell = (text, extraClass = '') => {
                    const cell = document.createElement('td');
                    cell.textContent = text;
                    cell.title = text;
                    if (extraClass) cell.className = extraClass;
                    return cell;
                };

                const eventCell = makeTextCell(eventLabel(log));
                const decisionCell = makeTextCell(decisionLabel(log), isDenyLog(log) ? 'feishu-hitlog-decision-deny' : '');
                const tailCells = [formatTime(log?.evaluateTime), parseContext(log).SOURCE_IP || '-', clientTypeLabel(log), deviceText(log)]
                    .map(text => makeTextCell(text));

                const actionCell = document.createElement('td');
                const detail = document.createElement('button');
                detail.type = 'button';
                detail.className = 'feishu-hitlog-link';
                detail.textContent = '详情';
                detail.addEventListener('click', () => openDetail(log));
                actionCell.append(detail);

                if (isFile) {
                    const policyCell = document.createElement('td');
                    const policies = hitPoliciesOf(log);
                    if (!policies.length) {
                        policyCell.textContent = '-';
                    } else {
                        const wrap = document.createElement('div');
                        wrap.className = 'feishu-hitlog-policies-cell';
                        const titles = [];
                        for (const p of policies) {
                            const line = document.createElement('div');
                            line.className = 'feishu-hitlog-policy-row';
                            const badge = document.createElement('span');
                            badge.className = 'feishu-hitlog-policy-badge';
                            if (p.mode === '生效') {
                                badge.dataset.tone = p.isDeny ? 'deny' : 'ok';
                                badge.textContent = p.isDeny ? '阻止' : '生效';
                            } else {
                                badge.dataset.tone = p.isDeny ? 'reponly-deny' : 'reponly';
                                badge.textContent = p.isDeny ? '仅验证阻止' : '仅验证';
                            }
                            const pName = document.createElement('span');
                            pName.className = 'feishu-hitlog-policy-name';
                            pName.textContent = p.name;
                            line.append(badge, pName);
                            wrap.append(line);
                            titles.push(`[${badge.textContent}] ${p.name}`);
                        }
                        policyCell.title = titles.join('\n');
                        policyCell.append(wrap);
                    }
                    row.append(userCell, eventCell, decisionCell, policyCell, ...tailCells, actionCell);
                } else {
                    row.append(userCell, eventCell, decisionCell, ...tailCells, actionCell);
                }
                tbody.append(row);
            }
            table.append(colgroup, thead, tbody);
            bigTableHost.replaceChildren(table);
            bigTableHost.scrollTop = 0;
            bigTableHost.scrollLeft = 0;
        }

        function closeDetail() {
            if (detailBackdrop) detailBackdrop.hidden = true;
        }

        function readNativeTableProps() {
            try {
                const table = (pageWindow.document ?? document).querySelector('.ud__table');
                if (!table) return null;
                const fiberKey = Object.keys(table).find(key => key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$'));
                if (!fiberKey) return null;
                let fiber = table[fiberKey];
                for (let depth = 0; fiber && depth < 30; depth++, fiber = fiber.return) {
                    const props = fiber.memoizedProps;
                    if (Array.isArray(props?.columns) && props.columns.length) return props;
                }
                return null;
            } catch {
                return null;
            }
        }

        function openNativeDetail(log) {
            try {
                const columns = readNativeTableProps()?.columns;
                if (!Array.isArray(columns) || !columns.length) return false;
                const actionColumn = columns.find(col => col?.key === 'action' || col?.title === '操作') ?? columns[columns.length - 1];
                if (typeof actionColumn?.render !== 'function') return false;
                const findClick = node => {
                    if (!node || typeof node !== 'object') return null;
                    if (typeof node.props?.onClick === 'function') return node.props.onClick;
                    const children = node.props?.children;
                    if (Array.isArray(children)) {
                        for (const child of children) {
                            const handler = findClick(child);
                            if (handler) return handler;
                        }
                    } else if (children && typeof children === 'object') {
                        return findClick(children);
                    }
                    return null;
                };
                const handler = findClick(actionColumn.render(undefined, log, 0));
                if (!handler) return false;
                handler({ preventDefault() {}, stopPropagation() {} });
                return true;
            } catch {
                return false;
            }
        }

        const ownershipLabels = { '0': '未知', '1': '企业设备', '2': '个人设备' };
        const credibilityLabels = { '0': '未知', '1': '可信', '2': '不可信' };
        const userDevicesCache = new Map();
        const inflightDeviceQueries = new Map();
        let detailMountSeq = 0;

        function fetchUserDevices(uid, forceRefresh = false) {
            const key = String(uid ?? '').trim();
            if (!key) return Promise.resolve([]);
            const cached = userDevicesCache.get(key);
            if (!forceRefresh && cached && Date.now() - cached.time < 120000) {
                return Promise.resolve(cached.list);
            }
            if (!forceRefresh && inflightDeviceQueries.has(key)) {
                return inflightDeviceQueries.get(key);
            }
            const promise = new Promise((resolve, reject) => {
                const NativeXHR = pageWindow.XMLHttpRequest;
                const xhr = new NativeXHR();
                xhr.__feishuHitLogSub = true;
                xhr.open('POST', new URL(deviceSearchEndpoint, location.origin).href, true);
                xhr.withCredentials = true;
                let hasCsrf = false;
                let hasContentType = false;
                let hasRequestedWith = false;
                for (const [name, value] of lastXhrTemplate?.headers ?? []) {
                    if (/^x-passport-dpop$/i.test(name)) continue;
                    if (/^x-csrf-token$/i.test(name)) hasCsrf = true;
                    if (/^content-type$/i.test(name)) hasContentType = true;
                    if (/^x-requested-with$/i.test(name)) hasRequestedWith = true;
                    try { xhr.setRequestHeader(name, value); } catch {}
                }
                if (!hasContentType) xhr.setRequestHeader('Content-Type', 'application/json;charset=UTF-8');
                if (!hasRequestedWith) xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
                if (!hasCsrf) {
                    const csrf = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]+)/)?.[1];
                    if (csrf) xhr.setRequestHeader('X-Csrf-Token', decodeURIComponent(csrf));
                }
                xhr.onload = () => {
                    const json = readResponse(xhr);
                    if (xhr.status === 200 && json?.code === 0 && Array.isArray(json.data?.list)) {
                        const list = json.data.list.filter(item =>
                            !item?.lastLoginUser?.uid || String(item.lastLoginUser.uid) === key);
                        userDevicesCache.set(key, { list, time: Date.now() });
                        resolve(list);
                    } else {
                        reject(new Error(json?.message || json?.msg || `HTTP ${xhr.status}`));
                    }
                };
                xhr.onerror = () => reject(new Error('网络请求失败'));
                xhr.ontimeout = () => reject(new Error('请求超时'));
                xhr.send(JSON.stringify({ userIDList: [key], pageSize: 100 }));
            }).finally(() => {
                inflightDeviceQueries.delete(key);
            });
            inflightDeviceQueries.set(key, promise);
            return promise;
        }

        function createUserDevicesSection(log) {
            const uid = log?.userProfile?.uid || parseContext(log).USER_ID || '';
            const currentDid = deviceText(log);
            const section = document.createElement('div');
            section.setAttribute(userDevicesAttr, '');

            const head = document.createElement('div');
            head.className = 'feishu-hitlog-dev-head';
            const title = document.createElement('div');
            title.className = 'feishu-hitlog-dev-title';
            title.textContent = '该用户设备列表（最后登录）';
            const count = document.createElement('span');
            count.className = 'feishu-hitlog-dev-count';
            title.append(count);

            const more = document.createElement('a');
            more.className = 'feishu-hitlog-dev-more';
            more.href = new URL('/admin/security/terminal-security/device_old', location.origin).href;
            more.target = '_blank';
            more.rel = 'noopener noreferrer';
            more.textContent = '设备管理 ↗';
            head.append(title, more);

            const body = document.createElement('div');
            section.append(head, body);

            const renderMessage = (text, canRetry = false) => {
                const box = document.createElement('div');
                box.className = 'feishu-hitlog-dev-msg';
                box.textContent = text;
                if (canRetry) {
                    const retry = document.createElement('button');
                    retry.type = 'button';
                    retry.className = 'feishu-hitlog-dev-retry';
                    retry.textContent = '重试';
                    retry.addEventListener('click', () => load(true));
                    box.append(retry);
                }
                body.replaceChildren(box);
            };

            const load = (force = false) => {
                if (!uid) {
                    count.textContent = '';
                    renderMessage('当前日志缺少用户 ID，无法查询设备');
                    return;
                }
                count.textContent = '';
                renderMessage('正在查询该用户的最后登录设备…');
                fetchUserDevices(uid, force).then(list => {
                    if (!section.isConnected) return;
                    count.textContent = `（${list.length} 台）`;
                    if (!list.length) {
                        renderMessage('未查到最后登录为该用户的设备');
                        return;
                    }
                    const table = document.createElement('table');
                    const colgroup = document.createElement('colgroup');
                    for (const width of ['42%', '20%', '20%', '18%']) {
                        const col = document.createElement('col');
                        col.style.width = width;
                        colgroup.append(col);
                    }
                    const thead = document.createElement('thead');
                    const hr = document.createElement('tr');
                    for (const label of ['设备名称', '设备归属', '设备状态', '操作']) {
                        const th = document.createElement('th');
                        th.textContent = label;
                        hr.append(th);
                    }
                    thead.append(hr);
                    const tbody = document.createElement('tbody');
                    for (const item of list) {
                        const params = new URLSearchParams();
                        if (uid) params.set('uid', String(uid));
                        if (item?.id) params.set('id', String(item.id));
                        if (item?.did) params.set('did', String(item.did));
                        const detailHref = new URL(`/admin/security/terminal-security/device_old#feishu-device-detail&${params.toString()}`, location.origin).href;

                        const tr = document.createElement('tr');
                        const tdName = document.createElement('td');
                        const nameLink = document.createElement('a');
                        nameLink.className = 'feishu-hitlog-dev-more';
                        nameLink.href = detailHref;
                        nameLink.target = '_blank';
                        nameLink.rel = 'noopener noreferrer';
                        nameLink.textContent = item?.deviceName || '-';
                        nameLink.title = '在新标签页打开该设备的详情页';
                        tdName.append(nameLink);
                        if (item?.did && String(item.did) === currentDid) {
                            const cur = document.createElement('span');
                            cur.className = 'feishu-hitlog-dev-cur';
                            cur.textContent = '当前';
                            tdName.append(cur);
                        }
                        const tdOwner = document.createElement('td');
                        tdOwner.textContent = ownershipLabels[String(item?.deviceOwnership)] ?? String(item?.deviceOwnership ?? '-');

                        const tdStatus = document.createElement('td');
                        const credCode = String(item?.deviceCredibility ?? '');
                        const tag = document.createElement('span');
                        tag.className = 'feishu-hitlog-dev-tag';
                        tag.dataset.tone = credCode === '1' ? 'ok' : credCode === '2' ? 'bad' : 'muted';
                        tag.textContent = credibilityLabels[credCode] ?? (credCode || '-');
                        tdStatus.append(tag);

                        const tdAction = document.createElement('td');
                        const detailLink = document.createElement('a');
                        detailLink.className = 'feishu-hitlog-dev-more';
                        detailLink.href = detailHref;
                        detailLink.target = '_blank';
                        detailLink.rel = 'noopener noreferrer';
                        detailLink.textContent = '详情 ↗';
                        tdAction.append(detailLink);

                        tr.append(tdName, tdOwner, tdStatus, tdAction);
                        tbody.append(tr);
                    }
                    table.append(colgroup, thead, tbody);
                    body.replaceChildren(table);
                }).catch(error => {
                    if (!section.isConnected) return;
                    renderMessage(`查询设备失败：${error.message}`, true);
                });
            };

            load(false);
            return section;
        }

        function mountDevicesInNativeDrawer(log) {
            const seq = ++detailMountSeq;
            const started = performance.now();
            function locate() {
                if (seq !== detailMountSeq || performance.now() - started > 3000) return;
                const dialog = [...document.querySelectorAll('[role="dialog"], .ud__drawer, .ud__modal')]
                    .find(el => visible(el) && el.textContent.includes('日志详情') && el.textContent.includes('日志基本信息'));
                if (!dialog) {
                    requestAnimationFrame(locate);
                    return;
                }
                const target = dialog.querySelector('.ud__drawer-body, .ud__drawer__body, .ud__modal-body, .ud__modal__body') ??
                    [...dialog.querySelectorAll('div')].find(el => el.textContent.includes('日志基本信息') && getComputedStyle(el).overflowY === 'auto') ??
                    dialog;
                dialog.querySelector(`[${userDevicesAttr}]`)?.remove();
                target.append(createUserDevicesSection(log));
            }
            requestAnimationFrame(locate);
        }

        function openDetail(log) {
            if (openNativeDetail(log)) {
                mountDevicesInNativeDrawer(log);
                return;
            }
            if (!detailBackdrop) {
                detailBackdrop = document.createElement('div');
                detailBackdrop.setAttribute(detailAttr, '');
                detailBackdrop.addEventListener('click', event => {
                    if (event.target === detailBackdrop) closeDetail();
                });
                document.body.append(detailBackdrop);
            }
            const context = parseContext(log);
            const card = document.createElement('div');
            card.className = 'feishu-hitlog-detail-card';
            card.setAttribute('role', 'dialog');
            card.setAttribute('aria-label', '策略命中日志详情');
            const head = document.createElement('div');
            head.className = 'feishu-hitlog-detail-head';
            const title = document.createElement('h3');
            title.textContent = '策略命中日志详情';
            const close = document.createElement('button');
            close.type = 'button';
            close.className = 'feishu-hitlog-detail-close';
            close.setAttribute('aria-label', '关闭');
            close.textContent = '×';
            close.addEventListener('click', closeDetail);
            head.append(title, close);
            const grid = document.createElement('div');
            grid.className = 'feishu-hitlog-detail-grid';
            const fields = [
                ['用户', log?.userProfile?.name || '-'], ['事件名称', eventLabel(log)], ['决策', decisionLabel(log)],
                ['时间', formatTime(log?.evaluateTime)], ['IP 地址', context.SOURCE_IP || '-'], ['设备', deviceText(log)],
                ['设备系统', context.DEVICE_OS || '-'], ['设备归属', context.DEVICE_OWNERSHIP || '-'], ['日志 ID', log?.logid || '-'],
            ];
            for (const [key, value] of fields) {
                const keyNode = document.createElement('div');
                keyNode.className = 'feishu-hitlog-detail-key';
                keyNode.textContent = key;
                const valueNode = document.createElement('div');
                valueNode.className = 'feishu-hitlog-detail-val';
                valueNode.textContent = value;
                grid.append(keyNode, valueNode);
            }
            card.append(head, grid);
            const policies = [
                ...(log?.enablePolicies ?? []).map(policy => ['生效', policy]),
                ...(log?.repOnlyPolicies ?? []).map(policy => ['仅上报', policy]),
            ];
            for (const [mode, policy] of policies) {
                const item = document.createElement('div');
                item.className = 'feishu-hitlog-policy-item';
                const actions = policy?.decision?.actions?.length ? ` · ${policy.decision.actions.join(', ')}` : '';
                item.textContent = `[${mode}] ${policy?.policyName || policy?.policyID || '未命名策略'}（${policy?.isExecuted ? '已执行' : '未执行'} · ${policy?.decision?.effect ?? '-'}${actions}）`;
                card.append(item);
            }
            const raw = document.createElement('details');
            const summary = document.createElement('summary');
            summary.textContent = '原始日志 JSON';
            summary.style.cursor = 'pointer';
            const pre = document.createElement('pre');
            pre.textContent = JSON.stringify(log, null, 2);
            raw.append(summary, pre);
            card.append(raw);
            detailBackdrop.replaceChildren(card);
            detailBackdrop.hidden = false;
            close.focus();
        }

        function findContext() {
            const timeRange = document.querySelector('.universe-abs__filter__time-range');
            if (!timeRange || !visible(timeRange)) return null;
            let slot = timeRange;
            let filterRow = null;
            while (slot.parentElement && slot.parentElement !== document.body) {
                const parent = slot.parentElement;
                if (getComputedStyle(parent).display.includes('flex') && parent.querySelector('.auc__admin-user-search-container')) {
                    filterRow = parent;
                    break;
                }
                slot = parent;
            }
            if (!filterRow) return null;
            const nativeTable = filterRow.parentElement?.querySelector('.ud__table-container');
            if (!nativeTable) return null;
            const headers = [...nativeTable.querySelectorAll('thead tr:first-child th')].map(th => th.textContent.trim());
            const decisionIndex = headers.indexOf('决策');
            if (decisionIndex < 0) return null;
            const nativeBlock = nativeTable.closest('.ud__loading__container') ?? nativeTable;
            return { filterRow, slot, nativeTable, nativeBlock, headers, decisionIndex };
        }

        function teardown(forget) {
            setMenuOpen(false);
            closeDetail();
            cancelActiveFetch();
            container?.parentElement?.removeAttribute(rowAttr);
            presetsWrap?.remove();
            container?.remove();
            pageSizeWrap?.remove();
            emptyBanner?.remove();
            bigWrap?.remove();
            for (const node of document.querySelectorAll(`[${nativeHiddenAttr}], [${hiddenAttr}]`)) {
                node.removeAttribute(nativeHiddenAttr);
                node.removeAttribute(hiddenAttr);
            }
            lastRenderKey = '';
            lastBigKey = '';
            if (forget) {
                denyFilterMode = '';
                selectedPolicy = '';
                selectedFileOp = '';
                activeTimePreset = null;
                bigData = null;
                localPage = 1;
                lastFilteredLogs = [];
                autoTriggered = false;
            }
        }

        function syncFileSelectOptions(logs) {
            if (activePageMode !== 'file' || !policySelect || !fileOpSelect) return;
            const policyCounts = new Map();
            const opCounts = new Map();
            let nonPreviewCount = 0;
            for (const log of logs) {
                const seenPolicy = new Set();
                for (const p of hitPoliciesOf(log)) {
                    if (seenPolicy.has(p.name)) continue;
                    seenPolicy.add(p.name);
                    policyCounts.set(p.name, (policyCounts.get(p.name) ?? 0) + 1);
                }
                const op = fileOperationGroup(log);
                if (op) {
                    opCounts.set(op, (opCounts.get(op) ?? 0) + 1);
                    if (op !== '查看或预览') nonPreviewCount++;
                }
            }
            const policyEntries = [...policyCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'));
            const policySig = policyEntries.map(([k, v]) => `${k}:${v}`).join('|');
            if (policySelect.dataset.sig !== policySig) {
                policySelect.dataset.sig = policySig;
                policySelect.replaceChildren(new Option('全部策略', ''));
                for (const [name, count] of policyEntries) {
                    policySelect.add(new Option(`${name} (${count})`, name));
                }
                if (selectedPolicy && !policyCounts.has(selectedPolicy)) {
                    policySelect.add(new Option(`${selectedPolicy} (0)`, selectedPolicy));
                }
            }
            if (policySelect.value !== selectedPolicy) policySelect.value = selectedPolicy;

            const opEntries = [...opCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'));
            const opSig = `${nonPreviewCount}|` + opEntries.map(([k, v]) => `${k}:${v}`).join('|');
            if (fileOpSelect.dataset.sig !== opSig) {
                fileOpSelect.dataset.sig = opSig;
                fileOpSelect.replaceChildren(
                    new Option('全部操作', ''),
                    new Option(`非查看/预览（高危 ${nonPreviewCount}）`, '__non_preview__'),
                );
                for (const [op, count] of opEntries) {
                    fileOpSelect.add(new Option(`${op} (${count})`, op));
                }
                if (selectedFileOp && selectedFileOp !== '__non_preview__' && !opCounts.has(selectedFileOp)) {
                    fileOpSelect.add(new Option(`${selectedFileOp} (0)`, selectedFileOp));
                }
            }
            if (fileOpSelect.value !== selectedFileOp) fileOpSelect.value = selectedFileOp;
        }

        function renderMenu(_counts, matched, total) {
            const isFile = activePageMode === 'file';
            const denyLabel = isFile ? '仅看阻止操作' : '仅看拒绝访问';
            trigger.setAttribute('aria-pressed', String(denyFilterMode === 'deny'));
            valueNode.textContent = denyFilterMode === 'deny'
                ? `${denyLabel} (${matched}/${total})`
                : denyLabel;

            repOnlyTrigger.hidden = !isFile;
            policyBox.hidden = !isFile;
            fileOpBox.hidden = !isFile;
            if (isFile) {
                repOnlyTrigger.setAttribute('aria-pressed', String(denyFilterMode === 'repOnlyDeny'));
                repOnlyValueNode.textContent = denyFilterMode === 'repOnlyDeny'
                    ? `仅看仅验证阻止 (${matched}/${total})`
                    : '仅看仅验证阻止';
            }
        }

        function refresh() {
            frame = 0;
            const mode = currentPageMode();
            if (!mode) {
                teardown(true);
                activePageMode = null;
                return;
            }
            if (activePageMode && activePageMode !== mode) {
                teardown(true);
                lastXhrTemplate = null;
            }
            activePageMode = mode;
            const context = findContext();
            if (!context) {
                teardown(false);
                return;
            }
            if (!style.isConnected) document.head.append(style);
            ensureControls();
            const { filterRow, slot, nativeTable, nativeBlock, headers, decisionIndex } = context;
            filterRow.setAttribute(rowAttr, '');
            if (slot.nextElementSibling !== presetsWrap) slot.after(presetsWrap);
            if (presetsWrap.nextElementSibling !== container) presetsWrap.after(container);
            if (container.nextElementSibling !== pageSizeWrap) container.after(pageSizeWrap);
            if (pageSizeSelect.value !== String(desiredPageSize)) pageSizeSelect.value = String(desiredPageSize);
            updatePresetButtons();

            const nativeRows = [...(nativeTable.querySelector('.ud__table-body') ?? nativeTable).querySelectorAll('tbody tr')]
                .filter(row => !row.matches('.ud__table-measure-row') && row.cells.length > decisionIndex);

            if (!bigData && !loading && desiredPageSize === 20) {
                const props = readNativeTableProps();
                if (Array.isArray(props?.dataSource) && props.dataSource.length) {
                    bigData = {
                        logs: props.dataSource,
                        total: Number(props.pagination?.total) || props.dataSource.length,
                        page: Number(props.pagination?.current) || 1,
                        size: 20,
                    };
                    lastBigKey = '';
                }
            }

            if (desiredPageSize > 20 && !bigData && !loading && !autoTriggered && nativeRows.length) {
                autoTriggered = true;
                triggerBigQuery(1);
            }

            const counts = new Map();
            const filtering = Boolean(denyFilterMode || (mode === 'file' && (selectedPolicy || selectedFileOp)));
            let matched = 0;
            let totalLoaded = 0;

            if (bigData) {
                learnLabels(nativeRows, headers);
                syncFileSelectOptions(bigData.logs);
                nativeBlock.setAttribute(nativeHiddenAttr, '');
                ensureBigWrap();
                if (nativeBlock.nextElementSibling !== bigWrap) nativeBlock.after(bigWrap);
                bigWrap.hidden = false;

                const filtered = [];
                for (const log of bigData.logs) {
                    if (!filtering || matchesAllFilters(log)) filtered.push(log);
                }
                lastFilteredLogs = filtered;
                matched = filtered.length;
                totalLoaded = bigData.logs.length;

                renderBigTable(filtered);
                syncBigTableHeight();

                if (filtering && !matched && totalLoaded > 0) {
                    const banner = ensureEmptyBanner();
                    const filterName = denyFilterMode ? `「${activeScanLabel()}」` : '当前筛选条件';
                    banner.firstElementChild.textContent = loading
                        ? `正在扫描中（已拉取 ${totalLoaded} 条），暂未发现${filterName}记录…`
                        : `已扫描 ${totalLoaded} 条记录，未发现匹配${filterName}的日志`;
                    if (banner.previousElementSibling !== bigTableHost) bigTableHost.after(banner);
                    banner.hidden = false;
                } else if (emptyBanner) {
                    emptyBanner.hidden = true;
                }
            } else {
                nativeBlock.removeAttribute(nativeHiddenAttr);
                if (bigWrap) bigWrap.hidden = true;
                lastFilteredLogs = [];
                totalLoaded = nativeRows.length;
                const nativeDenyText = mode === 'file' ? '阻止操作' : denyDecision;
                for (const row of nativeRows) {
                    const decision = row.cells[decisionIndex]?.textContent.trim() ?? '';
                    const show = denyFilterMode !== 'deny' || decision === nativeDenyText;
                    if (show) matched++;
                    if (row.hasAttribute(hiddenAttr) === show) row.toggleAttribute(hiddenAttr, !show);
                }
                if (denyFilterMode === 'deny' && !matched && totalLoaded > 0) {
                    const banner = ensureEmptyBanner();
                    banner.firstElementChild.textContent = `当前页 ${totalLoaded} 条记录中未发现「${nativeDenyText}」日志`;
                    if (banner.previousElementSibling !== nativeBlock) nativeBlock.after(banner);
                    banner.hidden = false;
                } else if (emptyBanner) {
                    emptyBanner.hidden = true;
                }
            }

            renderMenu(counts, matched, totalLoaded);
        }

        function schedule() {
            if (!frame && (onStrategyPage() || container?.isConnected)) frame = requestAnimationFrame(refresh);
        }

        installXhrHook();
        new MutationObserver(records => {
            if (records.some(record => {
                const target = record.target instanceof Element ? record.target : record.target.parentElement;
                return !target?.closest(`[${presetsAttr}], [${filterAttr}], [${sizeAttr}], [${emptyAttr}], [${bigAttr}], [${detailAttr}], [${userDevicesAttr}]`);
            })) schedule();
        }).observe(document.body, { subtree: true, childList: true, characterData: true });
        document.addEventListener('pointerdown', event => {
            if (menuOpen && !container.contains(event.target)) setMenuOpen(false);
            if (settingsOpen && settingsPopover && !settingsPopover.parentElement?.contains(event.target)) {
                settingsPopover.parentElement?._close?.();
            }
            if (event.isTrusted && activeTimePreset && event.target.closest?.('.universe-abs__filter__time-range')) {
                activeTimePreset = null;
                updatePresetButtons();
            }
        }, true);
        document.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            if (detailBackdrop && !detailBackdrop.hidden) closeDetail();
            else if (settingsOpen) {
                settingsPopover?.parentElement?._close?.();
                settingsBtn?.focus();
            } else if (menuOpen) {
                setMenuOpen(false);
                trigger.focus();
            }
        });
        GM_addValueChangeListener(hitLogPageSizeKey, (_key, _old, value, remote) => {
            if (remote && pageSizeOptions.includes(Number(value))) changePageSize(Number(value));
        });
        GM_addValueChangeListener(hitLogFetchSettingsKey, (_key, _old, value, remote) => {
            if (!remote) return;
            fetchSettings = normalizeFetchSettings(value);
            schedule();
        });
        window.addEventListener('popstate', schedule);
        window.addEventListener('hashchange', schedule);
        window.addEventListener('resize', syncBigTableHeight);
        schedule();
    }

    function installDeviceOldDeepLink() {
        const hashPrefix = '#feishu-device-detail';
        const onDeviceOldPage = () => location.pathname.replace(/\/$/, '') === '/admin/security/terminal-security/device_old';
        const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
        let runSeq = 0;

        function readDeviceTableProps() {
            try {
                const table = (pageWindow.document ?? document).querySelector('.ud__table');
                if (!table) return null;
                const fiberKey = Object.keys(table).find(key => key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$'));
                if (!fiberKey) return null;
                let fiber = table[fiberKey];
                for (let depth = 0; fiber && depth < 30; depth++, fiber = fiber.return) {
                    const props = fiber.memoizedProps;
                    if (Array.isArray(props?.columns) && props.columns.length) return props;
                }
                return null;
            } catch {
                return null;
            }
        }

        function findDetailClick(node) {
            if (!node || typeof node !== 'object') return null;
            if (typeof node.props?.onClick === 'function') {
                const children = node.props?.children;
                if (children === '详情' || (Array.isArray(children) && children.includes('详情'))) {
                    return node.props.onClick;
                }
            }
            const children = node.props?.children;
            if (Array.isArray(children)) {
                for (const child of children) {
                    const fn = findDetailClick(child);
                    if (fn) return fn;
                }
            } else if (children && typeof children === 'object') {
                return findDetailClick(children);
            }
            return null;
        }

        function queryDeviceRecord(uid, id, did) {
            return new Promise(resolve => {
                if (!uid) {
                    resolve(null);
                    return;
                }
                const NativeXHR = pageWindow.XMLHttpRequest;
                const xhr = new NativeXHR();
                xhr.open('POST', new URL('/suite/admin/device/search', location.origin).href, true);
                xhr.withCredentials = true;
                xhr.setRequestHeader('Content-Type', 'application/json;charset=UTF-8');
                xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
                const csrf = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]+)/)?.[1];
                if (csrf) xhr.setRequestHeader('X-Csrf-Token', decodeURIComponent(csrf));
                xhr.onload = () => {
                    try {
                        const json = JSON.parse(xhr.responseText);
                        const list = Array.isArray(json?.data?.list) ? json.data.list : [];
                        const match = list.find(item => (id && String(item?.id) === id) || (did && String(item?.did) === did));
                        resolve(match ?? null);
                    } catch {
                        resolve(null);
                    }
                };
                xhr.onerror = () => resolve(null);
                xhr.ontimeout = () => resolve(null);
                xhr.send(JSON.stringify({ userIDList: [uid], pageSize: 100 }));
            });
        }

        async function openTargetDevice() {
            if (!onDeviceOldPage() || !location.hash.startsWith(hashPrefix)) return;
            const params = new URLSearchParams(location.hash.slice(hashPrefix.length).replace(/^&/, ''));
            const uid = params.get('uid') || '';
            const id = params.get('id') || '';
            const did = params.get('did') || '';
            if (!id && !did) return;

            const seq = ++runSeq;
            const deadline = performance.now() + 8000;
            let props = null;
            while (seq === runSeq && onDeviceOldPage() && performance.now() < deadline) {
                props = readDeviceTableProps();
                if (props?.columns?.length && Array.isArray(props.dataSource) && props.dataSource.length) break;
                await new Promise(resolve => window.setTimeout(resolve, 120));
            }
            if (seq !== runSeq || !onDeviceOldPage() || !props?.columns?.length) return;

            const actionColumn = props.columns.find(col => col?.key === 'action' || col?.title === '操作') ?? props.columns[props.columns.length - 1];
            if (typeof actionColumn?.render !== 'function') return;

            let record = (props.dataSource ?? []).find(item => (id && String(item?.id) === id) || (did && String(item?.did) === did));
            if (!record) record = await queryDeviceRecord(uid, id, did);
            if (seq !== runSeq || !onDeviceOldPage() || !record) return;

            const handler = findDetailClick(actionColumn.render(undefined, record, 0));
            if (!handler) return;
            handler({ preventDefault() {}, stopPropagation() {} });
            try {
                history.replaceState(null, '', location.pathname + location.search);
            } catch {}
        }

        window.addEventListener('hashchange', () => void openTargetDevice());
        window.addEventListener('popstate', () => void openTargetDevice());
        void openTargetDevice();
    }

    function installDoubaoConsoleTabs() {
        const routeConfigs = {
            '/admin/ask/doubao/builtin-skill': {
                targetUrl: 'https://open.doubao.com/console/skills',
                tabLabel: '豆包开放平台技能',
                barTitle: '豆包开放平台 · 技能列表',
            },
            '/admin/ask/doubao/skill-packages': {
                targetUrl: 'https://open.doubao.com/console/plugins',
                tabLabel: '豆包开放平台插件',
                barTitle: '豆包开放平台 · 插件列表',
            },
        };
        const styleId = 'feishu-doubao-console-skills-style';
        const activeAttr = 'data-feishu-doubao-console-active';
        const tabAttr = 'data-feishu-doubao-console-tab';
        const tabBtnAttr = 'data-feishu-doubao-console-tab-btn';
        const panelAttr = 'data-feishu-doubao-console-panel';
        const routeAttr = 'data-feishu-doubao-console-route';
        const boundOverflows = new WeakSet();
        let timer = 0;

        const currentRoutePath = () => location.pathname.replace(/\/$/, '');
        const currentRouteConfig = () => {
            const path = currentRoutePath();
            return routeConfigs[path] ? { path, ...routeConfigs[path] } : null;
        };

        function ensureStyle() {
            if (document.getElementById(styleId)) return;
            const style = document.createElement('style');
            style.id = styleId;
            style.textContent = `
                [${tabBtnAttr}] {
                    position: relative;
                    cursor: pointer;
                    user-select: none;
                    transition: color 0.15s ease;
                }
                [${tabBtnAttr}]:hover {
                    color: #3370ff !important;
                }
                [${activeAttr}="true"] .ud__tabs__tab:not([${tabBtnAttr}]) {
                    color: #646a73 !important;
                    font-weight: 400 !important;
                }
                [${activeAttr}="true"] .ud__tabs__tab-bar-ink {
                    opacity: 0 !important;
                }
                [${activeAttr}="true"] [${tabBtnAttr}] {
                    color: #3370ff !important;
                    font-weight: 500 !important;
                }
                [${activeAttr}="true"] [${tabBtnAttr}]::after {
                    content: "";
                    position: absolute;
                    left: 0;
                    right: 0;
                    bottom: 0;
                    height: 2px;
                    background: #3370ff;
                    border-radius: 1px;
                }
                [${activeAttr}="true"] > :not(.ud__tabs):not([${panelAttr}]) {
                    display: none !important;
                }
                [${panelAttr}] {
                    display: none;
                    flex: 1 1 auto;
                    min-height: calc(100vh - 158px);
                    flex-direction: column;
                    margin: 0 -20px;
                    background: #fff;
                }
                [${activeAttr}="true"] > [${panelAttr}] {
                    display: flex;
                }
                [${panelAttr}] .feishu-doubao-bar {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 12px;
                    height: 40px;
                    padding: 0 20px;
                    background: #f7f8fa;
                    border-bottom: 1px solid #dee0e3;
                    font-size: 12px;
                    color: #646a73;
                    flex-shrink: 0;
                }
                [${panelAttr}] .feishu-doubao-bar-left {
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    min-width: 0;
                }
                [${panelAttr}] .feishu-doubao-bar-title {
                    font-weight: 500;
                    color: #1f2329;
                    white-space: nowrap;
                }
                [${panelAttr}] .feishu-doubao-bar-url {
                    color: #8f959e;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                }
                [${panelAttr}] .feishu-doubao-bar-actions {
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    flex-shrink: 0;
                }
                [${panelAttr}] .feishu-doubao-btn {
                    height: 26px;
                    padding: 0 10px;
                    border: 1px solid #d0d3d6;
                    border-radius: 6px;
                    background: #fff;
                    color: #1f2329;
                    font-size: 12px;
                    line-height: 24px;
                    cursor: pointer;
                    text-decoration: none;
                    display: inline-flex;
                    align-items: center;
                    gap: 4px;
                }
                [${panelAttr}] .feishu-doubao-btn:hover {
                    border-color: #3370ff;
                    color: #3370ff;
                }
                [${panelAttr}] .feishu-doubao-tip {
                    padding: 10px 20px;
                    background: #f0f4ff;
                    border-bottom: 1px solid #d6e4ff;
                    color: #1f2329;
                    font-size: 12px;
                    line-height: 1.6;
                }
                [${panelAttr}] .feishu-doubao-tip[hidden] {
                    display: none;
                }
                [${panelAttr}] .feishu-doubao-tip code {
                    padding: 1px 5px;
                    border-radius: 4px;
                    background: rgba(51, 112, 255, 0.1);
                    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
                }
                [${panelAttr}] .feishu-doubao-frame-wrap {
                    flex: 1 1 auto;
                    min-height: 600px;
                    height: calc(100vh - 198px);
                    display: flex;
                    flex-direction: column;
                }
                [${panelAttr}] iframe {
                    width: 100%;
                    height: 100%;
                    flex: 1 1 auto;
                    border: 0;
                    background: #fff;
                }
            `;
            (document.head ?? document.documentElement).appendChild(style);
        }

        function ensureIframeLoaded(panel) {
            const wrap = panel.querySelector('.feishu-doubao-frame-wrap');
            if (!wrap) return null;
            const targetUrl = panel.dataset.targetUrl || '';
            if (!targetUrl) return null;
            let iframe = wrap.querySelector('iframe');
            if (!iframe) {
                iframe = document.createElement('iframe');
                iframe.src = targetUrl;
                iframe.title = panel.dataset.tabLabel || '豆包开放平台';
                iframe.allow = 'clipboard-read; clipboard-write';
                iframe.referrerPolicy = 'strict-origin-when-cross-origin';
                wrap.appendChild(iframe);
            }
            return iframe;
        }

        function setConsoleActive(container, active) {
            if (!container) return;
            if (active) {
                container.setAttribute(activeAttr, 'true');
                const panel = container.querySelector(`:scope > [${panelAttr}]`);
                if (panel) ensureIframeLoaded(panel);
            } else {
                container.removeAttribute(activeAttr);
            }
            const btn = container.querySelector(`[${tabBtnAttr}]`);
            if (btn) btn.setAttribute('aria-selected', active ? 'true' : 'false');
        }

        function buildPanel(container, config) {
            const panel = document.createElement('div');
            panel.setAttribute(panelAttr, '1');
            panel.setAttribute(routeAttr, config.path);
            panel.dataset.targetUrl = config.targetUrl;
            panel.dataset.tabLabel = config.tabLabel;

            const bar = document.createElement('div');
            bar.className = 'feishu-doubao-bar';

            const left = document.createElement('div');
            left.className = 'feishu-doubao-bar-left';
            const title = document.createElement('span');
            title.className = 'feishu-doubao-bar-title';
            title.textContent = config.barTitle;
            const urlText = document.createElement('span');
            urlText.className = 'feishu-doubao-bar-url';
            urlText.textContent = config.targetUrl;
            left.append(title, urlText);

            const actions = document.createElement('div');
            actions.className = 'feishu-doubao-bar-actions';

            const reloadBtn = document.createElement('button');
            reloadBtn.type = 'button';
            reloadBtn.className = 'feishu-doubao-btn';
            reloadBtn.textContent = '刷新页面';
            reloadBtn.addEventListener('click', () => {
                const iframe = ensureIframeLoaded(panel);
                if (iframe) iframe.src = config.targetUrl;
            });

            const openLink = document.createElement('a');
            openLink.className = 'feishu-doubao-btn';
            openLink.href = config.targetUrl;
            openLink.target = '_blank';
            openLink.rel = 'noopener noreferrer';
            openLink.textContent = '新窗口打开';

            const tip = document.createElement('div');
            tip.className = 'feishu-doubao-tip';
            tip.hidden = true;
            tip.innerHTML = '若下方显示空白或提示拒绝连接，是因为 <code>open.doubao.com</code> 返回了 <code>X-Frame-Options: SAMEORIGIN</code>。请在浏览器扩展（如 ModHeader / Header Editor）中移除 <code>https://open.doubao.com/*</code> 的 <code>x-frame-options</code> 响应头，然后点击右上角「刷新页面」。';

            const tipBtn = document.createElement('button');
            tipBtn.type = 'button';
            tipBtn.className = 'feishu-doubao-btn';
            tipBtn.textContent = '白屏/跨域配置';
            tipBtn.addEventListener('click', () => {
                tip.hidden = !tip.hidden;
            });

            actions.append(reloadBtn, openLink, tipBtn);
            bar.append(left, actions);

            const frameWrap = document.createElement('div');
            frameWrap.className = 'feishu-doubao-frame-wrap';

            panel.append(bar, tip, frameWrap);
            container.appendChild(panel);
            return panel;
        }

        function deriveTabClass(overflow) {
            const sample = overflow.querySelector(`.ud__tabs__tab:not([${tabBtnAttr}])`);
            if (!sample) return 'ud__tabs__tab ud__tabs__tab--line ud-typography-title-5';
            const classes = [...sample.classList].filter(name => name !== 'ud__tabs__tab--active' && name !== 'ud-typography-title-4');
            if (!classes.includes('ud-typography-title-5')) classes.push('ud-typography-title-5');
            return classes.join(' ');
        }

        function sync() {
            const config = currentRouteConfig();
            if (!config) {
                document.querySelectorAll(`[${activeAttr}="true"]`).forEach(el => el.removeAttribute(activeAttr));
                return;
            }
            const tabBar = document.querySelector('.ud__tabs[class*="primaryTabs-"]') ??
                document.querySelector('[class*="managementModule-"] > .ud__tabs');
            const overflow = tabBar?.querySelector('.ud__overflow');
            const container = tabBar?.parentElement;
            if (!tabBar || !overflow || !container) return;

            ensureStyle();

            if (!boundOverflows.has(overflow)) {
                boundOverflows.add(overflow);
                overflow.addEventListener('click', event => {
                    const nativeTab = event.target?.closest?.(`.ud__tabs__tab:not([${tabBtnAttr}])`);
                    if (nativeTab) setConsoleActive(container, false);
                });
            }

            const existingPanel = container.querySelector(`:scope > [${panelAttr}]`);
            if (existingPanel && existingPanel.getAttribute(routeAttr) !== config.path) {
                existingPanel.remove();
                container.removeAttribute(activeAttr);
            }
            const existingTab = overflow.querySelector(`[${tabAttr}]`);
            if (existingTab && existingTab.getAttribute(routeAttr) !== config.path) {
                existingTab.remove();
                container.removeAttribute(activeAttr);
            }

            if (!container.querySelector(`:scope > [${panelAttr}]`)) {
                buildPanel(container, config);
            }

            if (!overflow.querySelector(`[${tabAttr}]`)) {
                const nativeItems = [...overflow.querySelectorAll(`:scope > .ud__overflow__item:not([${tabAttr}])`)];
                const item = document.createElement('div');
                item.className = 'ud__overflow__item';
                item.setAttribute(tabAttr, '1');
                item.setAttribute(routeAttr, config.path);
                item.style.order = String(nativeItems.length);

                const holder = document.createElement('div');
                const btn = document.createElement('div');
                btn.className = deriveTabClass(overflow);
                btn.style.marginRight = '28px';
                btn.setAttribute('role', 'tab');
                btn.setAttribute('tabindex', '0');
                btn.setAttribute('aria-selected', container.getAttribute(activeAttr) === 'true' ? 'true' : 'false');
                btn.setAttribute(tabBtnAttr, '1');
                btn.textContent = config.tabLabel;

                const activate = event => {
                    event.preventDefault();
                    event.stopPropagation();
                    setConsoleActive(container, true);
                };
                btn.addEventListener('click', activate);
                btn.addEventListener('keydown', event => {
                    if (event.key === 'Enter' || event.key === ' ') activate(event);
                });

                holder.appendChild(btn);
                item.appendChild(holder);

                const ink = overflow.querySelector(':scope > .ud__tabs__tab-bar-ink');
                if (ink) overflow.insertBefore(item, ink);
                else overflow.appendChild(item);
            }
        }

        function schedule() {
            if (timer) return;
            timer = window.setTimeout(() => {
                timer = 0;
                sync();
            }, 60);
        }

        const observer = new MutationObserver(() => {
            if (currentRouteConfig()) schedule();
        });
        if (document.body) {
            observer.observe(document.body, { childList: true, subtree: true });
        }
        window.navigation?.addEventListener('currententrychange', schedule);
        window.addEventListener('popstate', schedule);
        window.addEventListener('hashchange', schedule);
        sync();
    }

    function installQuotaLookup() {
        const buttons = 'button, [role="button"], a, input[type="button"], input[type="submit"]';
        const dialogs = 'dialog, [role="dialog"], [aria-modal="true"], .ud__modal, .arco-modal, .ant-modal, [data-quota-inline]';
        const selectControls = 'select, button, [role="combobox"], [aria-haspopup="listbox"], .ud__select, input';
        const scrollStyles = ['overflow-x', 'overflow-y', 'padding-right'];
        const geometryStyles = ['top', 'left', 'width'];
        const prefix = 'data-quota-';
        const defaultFeatures = ['豆包工作室', '豆包工作'];
        const compactText = value => (value ?? '').replace(/[\s\u200b-\u200f\ufeff]+/g, '');
        const textOf = element => compactText(element?.textContent);
        const controlName = element => textOf(element) || compactText(element?.getAttribute('aria-label')) || compactText(element?.value);
        const visible = element => element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible';
        const isQuotaPage = () => /^(\/admin\/aibilling\/quota-manage)\/?$/.test(location.pathname) &&
            [null, 'member'].includes(new URLSearchParams(location.search).get('tab'));
        const unavailable = new WeakSet();
        let opener = null;
        let lookup = null;
        let frame = 0;

        const styles = document.createElement('style');
        styles.textContent = `
            [data-quota-layer] {
                pointer-events: none !important; overflow: visible !important;
                transform: none !important; translate: none !important;
                filter: none !important; contain: none !important; will-change: auto !important;
                background: transparent !important; box-shadow: none !important; backdrop-filter: none !important;
                opacity: 1 !important;
            }
            [data-quota-layer]::before, [data-quota-layer]::after { content: none !important; }
            [data-quota-mask], [data-quota-skip], [data-quota-result]:not([data-quota-result-ready]) { display: none !important; }
            [data-quota-scroll] {
                overflow-x: var(--quota-overflow-x) !important;
                overflow-y: var(--quota-overflow-y) !important;
                padding-right: var(--quota-padding-right) !important;
            }
            [data-quota-inline] {
                position: fixed !important; right: auto !important; bottom: auto !important;
                display: block !important; box-sizing: border-box !important;
                min-width: 0 !important; max-width: none !important; min-height: 0 !important;
                height: auto !important; margin: 0 !important;
                transform: none !important; translate: none !important; pointer-events: none !important;
                padding: 0 !important; background: transparent !important; box-shadow: none !important;
                border: 0 !important; overflow: visible !important;
            }
            [data-quota-inline-wrapper] {
                display: block !important; width: 100% !important;
                margin: 0 !important; padding: 0 !important; flex: initial !important;
                min-width: 0 !important; max-width: 100% !important; overflow: visible !important;
                background: transparent !important;
            }
            [data-quota-caption] {
                position: absolute !important; width: 1px !important; height: 1px !important;
                padding: 0 !important; margin: -1px !important; overflow: hidden !important;
                clip-path: inset(50%) !important; white-space: nowrap !important;
            }
            [data-quota-fields] {
                display: grid !important; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
                align-items: center; gap: 6px !important; padding: 0 !important; margin: 0 !important;
                background: transparent !important;
            }
            [data-quota-field] { min-width: 0 !important; margin: 0 !important; pointer-events: auto !important; }
            [data-quota-field].ud__form__item { display: block !important; }
            [data-quota-field] > .ud__form__item__label { display: none !important; }
            [data-quota-field] > .ud__form__item__control { width: 100% !important; margin: 0 !important; }
            [data-quota-field] :is(div, input, select, [role="combobox"]) {
                min-width: 0 !important; max-width: 100% !important; box-sizing: border-box;
            }
            [data-quota-controls] {
                display: grid !important; grid-template-columns: minmax(0, 1fr) !important;
                align-items: center; gap: 6px !important; padding: 0 !important; margin: 0 !important;
                min-width: 0 !important; background: transparent !important;
            }
            [data-quota-fields][data-quota-controls] {
                grid-template-columns: minmax(0, 2fr) minmax(0, 3fr) !important;
            }
            [data-quota-controls] > [data-quota-result] { grid-column: 1 / -1; }
            [data-quota-field-column] { min-width: 0 !important; margin: 0 !important; }
            [data-quota-query], [data-quota-query-column] { display: none !important; }
            [data-quota-result-ready] {
                margin: 6px 0 0 !important; padding: 10px !important; border-radius: 8px !important;
                max-height: min(45vh, 360px); overflow: auto; pointer-events: auto !important;
                background: var(--bg-body, #fff) !important;
                box-shadow: 0 0 0 1px var(--line-border-card, #dee0e3), 0 4px 16px #1f232923 !important;
            }
        `;

        function branch(ancestor, element) {
            while (element && element.parentElement !== ancestor) element = element.parentElement;
            return element;
        }

        function commonParent(first, second) {
            while (first && !first.contains(second)) first = first.parentElement;
            return first;
        }

        function mark(element, name) {
            if (!element) return;
            const attribute = prefix + name;
            if (element.hasAttribute(attribute)) return;
            element.setAttribute(attribute, '');
            lookup.marks.push([element, attribute]);
        }

        function coveringLayers() {
            const width = window.innerWidth;
            const height = window.innerHeight;
            const stacks = [[4, 4], [width - 5, 4], [4, height - 5], [width - 5, height - 5]]
                .flatMap(([x, y]) => document.elementsFromPoint(x, y));
            // Some portaled masks have generated class names and ignore pointer events.
            const overlays = document.querySelectorAll('div, section, [class*="mask" i], [class*="backdrop" i], [class*="overlay" i]');
            const layers = new Map();
            for (const element of new Set([...stacks, ...overlays])) {
                if (element === document.body || element === document.documentElement) continue;
                const rect = element.getBoundingClientRect();
                if (rect.width < width * .82 || rect.height < height * .82) continue;
                const css = getComputedStyle(element);
                if (css.visibility !== 'visible' || !/^(fixed|absolute)$/.test(css.position)) continue;
                layers.set(element, [css.backgroundColor, css.backgroundImage, css.opacity, css.backdropFilter].join('|'));
            }
            return layers;
        }

        function pageScrollStyles(element) {
            const css = getComputedStyle(element);
            return scrollStyles.map(property => css.getPropertyValue(property));
        }

        function findOpener() {
            const matchesEntry = element => controlName(element) === '验证规则' && !element.closest(dialogs) && visible(element);
            const button = [...document.querySelectorAll(buttons)].find(matchesEntry);
            if (button) return button;
            const labels = [...document.querySelectorAll('div, span')].filter(element =>
                element.childElementCount === 0 && matchesEntry(element));
            const label = labels.find(element =>
                element.closest('[tabindex], [class*="button" i]') || getComputedStyle(element).cursor === 'pointer');
            return label?.closest('[tabindex], [class*="button" i]') ?? label;
        }

        function findDialog() {
            for (const query of document.querySelectorAll(buttons)) {
                if (controlName(query) !== '查询' || !visible(query)) continue;
                const candidates = [];
                for (let parent = query.parentElement; parent && !parent.contains(lookup.trigger); parent = parent.parentElement) {
                    candidates.push(parent);
                }
                const shells = candidates.filter(element => element.matches(dialogs));
                for (const dialog of [...shells, ...candidates.filter(element => !element.matches(dialogs))]) {
                    const content = textOf(dialog);
                    if (!/验证规则|规则验证/.test(content) || !content.includes('AI功能')) continue;
                    if (!dialog.matches(dialogs)) {
                        const css = getComputedStyle(dialog);
                        if (parseFloat(css.borderRadius) <= 0 ||
                            ['transparent', 'rgba(0, 0, 0, 0)'].includes(css.backgroundColor)) continue;
                    }
                    const labels = [...dialog.querySelectorAll('label, div, span, p, strong')];
                    const feature = labels.findLast(element => /^AI功能[:：*＊]*$/.test(textOf(element)));
                    const subject = labels.findLast(element => /^验证对象[:：*＊]*$/.test(textOf(element))) ??
                        dialog.querySelector('input[placeholder*="搜索成员"]');
                    if (feature && subject) return { dialog, query, feature, subject };
                }
            }
            return null;
        }

        function placeInline() {
            if (!lookup?.dialog) return;
            const { dialog, trigger, compact } = lookup;
            if (!compact) return;
            const anchor = trigger.getBoundingClientRect();
            const width = Math.min(320, window.innerWidth - 16);
            const beside = anchor.left >= width + 16;
            const left = beside ? anchor.left - width - 8 : Math.max(8, anchor.right - width);
            const top = beside ? anchor.top + (anchor.height - 32) / 2 : anchor.bottom + 6;
            for (const [index, value] of [top, left, width].entries()) {
                dialog.style.setProperty(geometryStyles[index], value + 'px', 'important');
            }
        }

        function clearBackdrop(dialog) {
            const backdrop = coveringLayers();
            for (let layer = dialog.parentElement; layer && layer !== document.body && !layer.contains(lookup.trigger);
                layer = layer.parentElement) {
                for (const sibling of layer.children) {
                    if (!sibling.contains(dialog) && /mask|backdrop|overlay/i.test(sibling.getAttribute('class') ?? '') &&
                        !lookup.baseline.has(sibling)) backdrop.set(sibling, 'modal-mask');
                }
                const css = getComputedStyle(layer);
                if (css.position !== 'static' || css.transform !== 'none' || css.overflow !== 'visible' || css.opacity !== '1') {
                    mark(layer, 'layer');
                }
            }
            for (const [element, signature] of backdrop) {
                if (lookup.baseline.get(element) === signature || element.contains(lookup.trigger) || dialog.contains(element)) continue;
                if (element.contains(dialog)) {
                    mark(element, 'layer');
                } else if (!/watermark/i.test(`${element.id} ${element.getAttribute('class') ?? ''}`) &&
                    !textOf(element) && !element.querySelector('button, input, [role="dialog"], canvas, [class*="watermark" i]')) {
                    mark(element, 'mask');
                }
            }
        }

        function openInline(match) {
            const { dialog, feature, subject, query } = match;
            clearBackdrop(dialog);
            for (const [element, before] of lookup.scrollBaseline) {
                if (pageScrollStyles(element).every((value, index) => value === before[index])) continue;
                mark(element, 'scroll');
                scrollStyles.forEach((property, index) => element.style.setProperty('--quota-' + property, before[index]));
            }

            const fields = commonParent(feature.parentElement, subject);
            const featureField = feature.closest('.ud__form__item') ?? branch(fields, feature);
            const subjectField = subject.closest('.ud__form__item') ?? branch(fields, subject);
            const row = commonParent(fields, query);
            const queryColumn = branch(row, query);
            mark(fields, 'fields');
            mark(featureField, 'field');
            mark(subjectField, 'field');
            mark(row, 'controls');
            if (row !== fields) mark(branch(row, fields), 'field-column');
            if (queryColumn && !queryColumn.contains(feature) && !queryColumn.contains(subject)) mark(queryColumn, 'query-column');
            mark(query, 'query');
            mark(feature, 'caption');
            if (!subject.matches('input')) mark(subject, 'caption');
            for (let wrapper = row; wrapper !== dialog; wrapper = wrapper.parentElement) {
                mark(wrapper.parentElement, 'inline-wrapper');
            }
            const protectedNodes = [featureField, subjectField, feature, subject, query].filter(Boolean);
            const chrome = dialog.querySelectorAll('header, h1, h2, h3, [role="heading"], p, div, span, button, [role="button"]');
            for (const element of chrome) {
                if (protectedNodes.some(node => element.contains(node) || node.contains(element))) continue;
                const text = textOf(element);
                if (/^(?:[×✕✖])?(?:验证规则|规则验证)(?:可查询(?:成员|应用)[^×✕✖]{0,40})?[×✕✖]?$/.test(text) ||
                    /^可查询(?:成员|应用)[^。]{1,40}[。]?$/.test(text) || isCloseControl(element)) {
                    mark(element, 'skip');
                }
            }
            mark(dialog, 'inline');
            const geometry = geometryStyles.map(property => [dialog.style.getPropertyValue(property), dialog.style.getPropertyPriority(property)]);
            Object.assign(lookup, match, { featureField, subjectField, queryColumn, protectedNodes, geometry, modal: dialog.getAttribute('aria-modal') });
            if (lookup.modal === 'true') dialog.setAttribute('aria-modal', 'false');
            placeInline();
            resize.observe(dialog);
            // A portal can insert its mask at the end of the opening animation.
            const current = lookup;
            window.setTimeout(() => {
                if (lookup !== current || !current.compact) return;
                clearBackdrop(dialog);
                if (!inlineControlsVisible(current)) {
                    unavailable.add(current.trigger);
                    restorePresentation();
                    lookup = null;
                    closeDialog(dialog);
                    console.warn('飞书后台助手：无法显示行内额度查询，已恢复飞书页面。');
                }
            }, 260);
        }

        function inlineControlsVisible(current) {
            const feature = featureControls()[0] ?? current.featureField;
            const member = current.subjectField?.querySelector('input:not([type="hidden"]), [role="combobox"]') ?? current.subjectField;
            return [feature, member].every(element => {
                if (!element || !visible(element) || element.closest('[inert]') ||
                    element.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false) return false;
                const box = element.getBoundingClientRect();
                return box.width > 16 && box.height > 12 && box.right > 0 && box.left < window.innerWidth &&
                    box.bottom > 0 && box.top < window.innerHeight;
            });
        }

        function forEachResult(visit) {
            const { dialog, queryColumn, protectedNodes } = lookup;
            const seen = new Set();
            for (let wrapper = queryColumn; wrapper && wrapper !== dialog; wrapper = wrapper.parentElement) {
                for (const result of wrapper.parentElement.children) {
                    if (result === wrapper || seen.has(result) || result.hasAttribute(prefix + 'skip') ||
                        protectedNodes.some(node => result.contains(node) || node.contains(result))) continue;
                    const text = textOf(result);
                    if (result.hasAttribute(prefix + 'result') || /^(验证结果|选择条件[，,]查询)/.test(text) ||
                        /(?:^|[\s_-])(?:result|results)(?:$|[\s_-])/i.test(result.getAttribute('class') ?? '')) {
                        seen.add(result);
                        visit(result);
                    }
                }
            }
        }

        function updateResult() {
            forEachResult(result => {
                mark(result, 'result');
                const text = textOf(result);
                const updated = lookup.resultBefore?.get(result) !== text || lookup.resultsChanged?.has(result);
                const ready = lookup.resultRequested && updated && Boolean(text) && !/^选择条件[，,]查询/.test(text);
                result.toggleAttribute(prefix + 'result-ready', Boolean(ready));
            });
        }

        function isMemberOption(target) {
            const { subjectField, featureField, dialog } = lookup;
            const option = target.closest('[role="option"], [role="treeitem"], [data-option-index], ' +
                '[class*="option-item" i], [class*="select-option" i], [class*="select__option" i], ' +
                '.ud__select__list__item, [class*="member-item" i], [class*="search-result-item" i]');
            if (!option || featureField?.contains(option) || option.closest('[aria-disabled="true"], [disabled]')) return false;
            if (subjectField?.contains(option)) return true;
            if (!subjectField || dialog.contains(option)) return false;
            const menu = option.closest('[role="listbox"], [role="tree"], [class*="dropdown" i], [class*="option-list" i]') ?? option;
            const field = subjectField.getBoundingClientRect();
            const popup = menu.getBoundingClientRect();
            return popup.width > 0 && popup.left < field.right && popup.right > field.left &&
                (Math.abs(popup.top - field.bottom) < 48 || Math.abs(popup.bottom - field.top) < 48);
        }

        function querySelectedMember() {
            const { query } = lookup;
            const ready = !query.matches(':disabled, [aria-disabled="true"], [data-disabled="true"]');
            const becameReady = ready && lookup.memberReady === false;
            lookup.memberReady = ready;
            // Feishu only enables the original query after it accepts the selected member.
            if (!ready || !lookup.memberInteracted || (!becameReady && !lookup.memberPicked)) return;
            lookup.memberInteracted = false;
            lookup.memberPicked = false;
            query.click();
        }

        function restorePresentation() {
            const { dialog, geometry, modal, marks } = lookup;
            resize.disconnect();
            for (const [element, attribute] of marks) {
                element.removeAttribute(attribute);
                if (attribute === prefix + 'result') element.removeAttribute(prefix + 'result-ready');
                if (attribute === prefix + 'scroll') {
                    for (const property of scrollStyles) element.style.removeProperty('--quota-' + property);
                }
            }
            if (dialog) {
                geometry?.forEach(([value, priority], index) => dialog.style.setProperty(geometryStyles[index], value, priority));
                if (modal === 'true') dialog.setAttribute('aria-modal', modal);
            }
            marks.length = 0;
            lookup.compact = false;
        }

        function featureControls() {
            const { feature, subject, dialog } = lookup;
            const follows = Node.DOCUMENT_POSITION_FOLLOWING;
            const candidates = [...dialog.querySelectorAll(selectControls + ', div, span')].filter(element =>
                (feature.compareDocumentPosition(element) & follows) &&
                (element.compareDocumentPosition(subject) & follows) && !element.contains(subject) && visible(element));
            const native = candidates.find(element => element.matches('select'));
            if (native) return [native];
            const placeholder = candidates.findLast(element => /^请选择(?:AI功能)?$/.test(textOf(element)) || defaultFeatures.includes(textOf(element)));
            const trigger = placeholder?.closest('button, [role="combobox"], [aria-haspopup], [aria-expanded], [tabindex], .ud__select__selector, .ud__select, ' +
                '[class*="select-trigger"], [class*="select__trigger"], [class*="select-selector"]');
            const universeSelect = candidates.find(element => element.matches('.ud__select__selector'));
            return [...new Set([universeSelect, trigger, placeholder, candidates.findLast(element => element.matches(selectControls)),
                placeholder?.parentElement].filter(element => candidates.includes(element)))];
        }

        function visibleOptions() {
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            const matches = [];
            while (walker.nextNode()) {
                const name = compactText(walker.currentNode.nodeValue);
                if (!defaultFeatures.includes(name)) continue;
                const element = walker.currentNode.parentElement;
                const rect = element.getBoundingClientRect();
                if (!visible(element) || rect.bottom <= 0 || rect.top >= window.innerHeight || rect.right <= 0 ||
                    rect.left >= window.innerWidth || element.closest('[aria-hidden="true"], [hidden], [inert]')) continue;
                let wrapper = element;
                while (wrapper && getComputedStyle(wrapper).opacity !== '0') wrapper = wrapper.parentElement;
                if (!wrapper) matches.push({ name, element });
            }
            return matches;
        }

        function activate(element) {
            const rect = element.getBoundingClientRect();
            const point = {
                bubbles: true, cancelable: true, composed: true, detail: 1,
                clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2, button: 0,
            };
            element.dispatchEvent(new PointerEvent('pointerdown', { ...point, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
            element.dispatchEvent(new MouseEvent('mousedown', { ...point, buttons: 1 }));
            element.dispatchEvent(new PointerEvent('pointerup', { ...point, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
            element.dispatchEvent(new MouseEvent('mouseup', point));
            element.dispatchEvent(new MouseEvent('click', point));
        }

        function defaultSelection() {
            const current = lookup;
            if (current.userInteracted || current.defaultFinished) return;
            if (current.optionBaseline) {
                const options = visibleOptions().filter(({ element }) => !current.optionBaseline.has(element) &&
                    !element.closest('[aria-disabled="true"], [disabled]'));
                const option = defaultFeatures.map(name => options.find(item => item.name === name)).find(Boolean);
                if (option) {
                    current.defaultFinished = true;
                    activate(option.element.closest('[role="option"], .ud__select__list__item') ?? option.element);
                }
                return;
            }
            const controls = featureControls();
            const [control] = controls;
            if (!control) return;
            if (control instanceof HTMLSelectElement) {
                const options = [...control.options].filter(option => !option.disabled);
                const option = defaultFeatures.map(name => options.find(item => textOf(item) === name)).find(Boolean);
                if (!option) return;
                current.defaultFinished = true;
                if (control.value === option.value) return;
                control.value = option.value;
                control.dispatchEvent(new Event('input', { bubbles: true }));
                control.dispatchEvent(new Event('change', { bubbles: true }));
                return;
            }
            if (defaultFeatures.includes(textOf(control)) || defaultFeatures.includes(compactText(control.value))) {
                current.defaultFinished = true;
                return;
            }
            current.optionBaseline = new Set(visibleOptions().map(({ element }) => element));
            const attempts = [() => activate(control), ...controls.slice(1, 3).map(element => () => activate(element)), () => {
                control.focus({ preventScroll: true });
                control.dispatchEvent(new KeyboardEvent('keydown', {
                    key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, which: 40, bubbles: true, cancelable: true,
                }));
            }];
            for (const [index, attempt] of attempts.entries()) {
                window.setTimeout(() => {
                    if (lookup !== current || current.defaultFinished || current.userInteracted) return;
                    const itemVisible = visibleOptions().some(({ element }) => !current.optionBaseline.has(element));
                    if (!itemVisible && (index === 0 || !control.closest('[aria-expanded="true"]'))) attempt();
                    schedule();
                }, index * 360);
            }
            window.setTimeout(() => {
                if (lookup !== current || current.defaultFinished || current.userInteracted) return;
                current.defaultFinished = true;
                if (control.closest('[aria-expanded="true"]')) activate(control);
            }, 1800);
        }

        function startLookup(trigger, compact) {
            const scrollBaseline = compact ? [document.documentElement, document.body].map(element => [element, pageScrollStyles(element)]) : [];
            const current = { trigger, compact, baseline: compact ? coveringLayers() : null, scrollBaseline, marks: [] };
            lookup = current;
            window.setTimeout(() => {
                if (lookup !== current || current.dialog) return;
                unavailable.add(trigger);
                const nativeDialog = [...document.querySelectorAll(dialogs)].find(dialog =>
                    !dialog.contains(trigger) && visible(dialog) && /验证规则|规则验证/.test(textOf(dialog)));
                lookup = null;
                if (compact && nativeDialog) closeDialog(nativeDialog);
            }, 2400);
        }

        function isCloseControl(element) {
            const label = element.getAttribute('aria-label') || element.getAttribute('title') || textOf(element);
            return /^(关闭|close|×|✕|✖)$/i.test(label) ||
                /(?:modal|dialog)[\w-]*close(?:$|[\s_-])|(?:^|\s)closeIcon-/i.test(element.getAttribute('class') ?? '');
        }

        function closeDialog(dialog) {
            const header = [...dialog.querySelectorAll('.ud__confirm__body > .ud__row')]
                .find(element => /^(验证规则|规则验证)/.test(textOf(element)));
            const close = [...dialog.querySelectorAll('button, [role="button"], [aria-label], [title], [class*="close" i]')]
                .find(element => isCloseControl(element) && visible(element)) ?? header?.querySelector('button.ud__button--icon');
            if (close) activate(close);
            else dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
        }

        function update() {
            frame = 0;
            const onQuotaPage = isQuotaPage();
            if (onQuotaPage) {
                if (!styles.isConnected) document.head.append(styles);
                if (!opener?.isConnected || !visible(opener)) opener = findOpener();
            } else {
                opener = null;
            }
            if (lookup && (!onQuotaPage || lookup.trigger !== opener || (lookup.dialog && !visible(lookup.dialog)))) {
                const { dialog } = lookup;
                restorePresentation();
                lookup = null;
                if (dialog && visible(dialog)) closeDialog(dialog);
                schedule();
                return;
            }
            if (!lookup && opener && !unavailable.has(opener) && !opener.matches(':disabled, [aria-disabled="true"]')) {
                startLookup(opener, true);
                activate(opener);
            }
            if (!lookup) return;
            if (!lookup.dialog) {
                const match = findDialog();
                if (!match) return;
                if (lookup.compact) openInline(match);
                else Object.assign(lookup, match);
            }
            if (lookup.compact) {
                updateResult();
                querySelectedMember();
            }
            defaultSelection();
            placeInline();
        }

        function schedule() {
            if (!frame && (lookup || isQuotaPage())) frame = requestAnimationFrame(update);
        }

        const resize = new ResizeObserver(placeInline);
        new MutationObserver(records => {
            if (lookup?.compact && lookup.resultRequested) {
                for (const record of records) {
                    if (record.type === 'attributes') continue;
                    const target = record.target instanceof Element ? record.target : record.target.parentElement;
                    const result = target?.closest('[data-quota-result]');
                    if (result && lookup.dialog.contains(result)) lookup.resultsChanged.add(result);
                }
            }
            if (records.some(record => record.attributeName !== 'style' || record.target !== lookup?.dialog)) schedule();
        }).observe(document.body, {
            subtree: true, childList: true, characterData: true, attributes: true,
            attributeFilter: ['hidden', 'disabled', 'aria-expanded', 'aria-hidden', 'style', 'class'],
        });
        document.addEventListener('click', event => {
            if (lookup?.compact && lookup.query?.contains(event.target)) {
                lookup.resultBefore = new Map();
                lookup.resultsChanged = new Set();
                forEachResult(result => lookup.resultBefore.set(result, textOf(result)));
                lookup.resultRequested = true;
                schedule();
                return;
            }
            if (lookup?.compact && lookup.memberInteracted && event.isTrusted && isMemberOption(event.target)) {
                lookup.memberPicked = true;
                schedule();
            }
            if (!event.isTrusted || !isQuotaPage() || !opener?.contains(event.target)) return;
            if (lookup?.compact && lookup.dialog) {
                event.preventDefault();
                event.stopPropagation();
                restorePresentation();
            } else if (!lookup) {
                startLookup(opener, false);
                schedule();
            }
        }, true);
        function preserveFeatureChoice(event) {
            if (event.isTrusted && lookup?.dialog && (lookup.featureField ?? featureControls()[0])?.contains(event.target)) {
                lookup.userInteracted = true;
            }
        }
        document.addEventListener('pointerdown', preserveFeatureChoice, true);
        document.addEventListener('keydown', preserveFeatureChoice, true);
        document.addEventListener('pointerdown', event => {
            if (event.isTrusted && lookup?.compact && lookup.subjectField?.contains(event.target)) lookup.memberInteracted = true;
        }, true);
        document.addEventListener('input', event => {
            if (!lookup?.compact || !lookup.subjectField?.contains(event.target)) return;
            if (event.isTrusted) {
                lookup.memberInteracted = true;
                lookup.memberPicked = false;
            }
            lookup.resultRequested = false;
            schedule();
        });
        window.addEventListener('popstate', schedule);
        window.addEventListener('scroll', placeInline, { passive: true, capture: true });
        window.addEventListener('resize', placeInline);
        schedule();
    }

    function favoriteAddress(value) {
        if (typeof value !== 'string') return null;
        const address = value.trim();
        if (address.startsWith('/admin')) return adminPath(address);
        if (!/^https?:\/\//i.test(address)) return null;
        try {
            const url = new URL(address);
            if (url.username || url.password) return null;
            return adminPath(url.href) ?? url.href;
        } catch {
            return null;
        }
    }

    function readFavorites() {
        const saved = GM_getValue(storageKey, defaults);
        if (!Array.isArray(saved)) return defaults;
        return normalizeFavorites(saved);
    }

    function normalizeFavorites(saved) {
        const favorites = [];
        const seen = new Set();
        for (const entry of saved) {
            const path = favoriteAddress(entry?.path);
            const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
            if (!path || !name || seen.has(path)) continue;
            seen.add(path);
            favorites.push({ name, path });
        }
        return favorites;
    }

    const host = document.createElement('div');
    host.id = hostId;
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `
        <style>
            :host { all: initial; }
            * { box-sizing: border-box; }
            [hidden] { display: none !important; }
            .widget {
                --surface: #fff; --subtle: #f5f7fb; --hover: #edf2fb; --line: #dce3ee;
                --text: #202633; --muted: #596477; --accent: #245bdb; --accent-dark: #1749b0;
                --active: #e9f0ff; --link: #1749b0; --off: #79879c;
                position: fixed; left: 0; top: 0; z-index: 2147483000;
                color: var(--text); font: 14px/1.5 system-ui, "Microsoft YaHei", sans-serif;
                color-scheme: light;
            }
            @media (prefers-color-scheme: dark) {
                .widget {
                    --surface: #181e2a; --subtle: #222a39; --hover: #2a3549; --line: #364158;
                    --text: #eef2fb; --muted: #b5c0d3; --accent: #3569df; --accent-dark: #2b57bf;
                    --active: #263d6d; --link: #aac6ff; --off: #65748c;
                    color-scheme: dark;
                }
            }
            button, input { font: inherit; }
            button {
                color: inherit; background: var(--surface); border: 1px solid var(--line);
                padding: 6px 10px; border-radius: 7px; cursor: pointer;
            }
            button:hover:not(:disabled), .favorite:hover { background: var(--hover); }
            button:disabled { opacity: .38; cursor: default; }
            :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
            .toggle {
                writing-mode: vertical-rl; padding: 9px 3px; letter-spacing: 2px;
                border-radius: 8px; color: var(--link); font-weight: 650;
                background: var(--subtle); box-shadow: 0 2px 8px #20263316;
                cursor: grab; touch-action: none; user-select: none;
            }
            .toggle.dragging { cursor: grabbing; }
            .panel {
                position: absolute; left: 0; top: 0; width: 416px;
                overflow: auto; overscroll-behavior: contain;
                border: 1px solid var(--line); border-radius: 14px;
                background: var(--surface); box-shadow: 0 12px 36px #0d19352e;
            }
            header, footer, .setting-row, .section-heading {
                display: flex; gap: 8px; align-items: center;
            }
            .panel-head {
                padding: 15px 16px 11px; background: var(--surface);
                border-bottom: 1px solid var(--line);
            }
            header, .setting-row, .section-heading { justify-content: space-between; }
            header { margin-bottom: 12px; }
            footer { flex-wrap: wrap; }
            h2 { margin: 0; font-size: 17px; font-weight: 700; }
            h3 { margin: 0; font-size: 14px; font-weight: 650; }
            .close {
                width: 30px; height: 30px; padding: 0;
                color: var(--muted); border-color: transparent; font-size: 18px;
            }
            .header-actions { display: flex; align-items: center; gap: 6px; }
            .version-tag { font-size: 12px; color: var(--muted); font-weight: 500; }
            .update-script { padding: 3px 8px; font-size: 12px; line-height: 1.4; }
            .tabs {
                display: flex; gap: 4px; padding: 3px;
                border-radius: 9px; background: var(--subtle);
            }
            .tabs button {
                flex: 1; min-width: 0; padding: 6px 3px; border: 0;
                background: transparent; color: var(--muted); font-size: 13px;
            }
            .tabs button[aria-selected="true"] {
                background: var(--active); color: var(--link); font-weight: 650;
            }
            .panel-body { padding: 15px 16px 16px; }
            ul { list-style: none; margin: 0 0 12px; padding: 0; }
            li + li { margin-top: 6px; }
            .favorite {
                display: flex; justify-content: space-between; gap: 12px;
                color: var(--link); padding: 9px 11px; background: var(--subtle);
                border-radius: 8px; text-decoration: none; overflow-wrap: anywhere;
            }
            .favorite span + span { flex: none; }
            .actions { display: flex; flex-wrap: wrap; gap: 5px; margin: 5px 0 9px; }
            .actions button { padding: 3px 7px; font-size: 12px; }
            .primary { color: #fff; background: var(--accent); border-color: var(--accent); }
            .primary:hover:not(:disabled) { background: var(--accent-dark); }
            form { margin-top: 10px; }
            label { display: block; margin-bottom: 4px; }
            input {
                flex: 1; min-width: 0; padding: 7px 9px; color: inherit;
                background: var(--surface); border: 1px solid var(--line); border-radius: 7px;
            }
            .favorite-form input { width: 100%; margin-bottom: 8px; }
            .empty { color: var(--muted); margin: 0 0 12px; }
            .status {
                color: var(--muted); margin: 12px 0 0; padding-top: 10px;
                border-top: 1px solid var(--line); font-size: 12px; overflow-wrap: anywhere;
            }
            .status:empty { margin: 0; padding: 0; border: 0; }
            .setting-row { margin-bottom: 14px; }
            .setting-row strong { font-weight: 650; }
            .setting-detail, .menu-help, .connection-detail {
                margin: 3px 0 0; color: var(--muted); font-size: 13px; overflow-wrap: anywhere;
            }
            .menu-help { margin: 0 0 12px; }
            button.filter-switch {
                display: inline-flex; align-items: center; flex: 0 0 42px;
                height: 24px; padding: 3px; border: 0; border-radius: 20px;
            }
            button.filter-switch, button.filter-switch:hover:not(:disabled) {
                background: var(--switch-track, var(--off));
            }
            button.filter-switch[aria-checked="true"] {
                justify-content: flex-end; --switch-track: var(--accent);
            }
            .filter-switch::before {
                content: ""; width: 18px; height: 18px; border-radius: 50%; background: #fff;
            }
            .backup-section + .backup-section {
                border-top: 1px solid var(--line); padding-top: 14px; margin-top: 16px;
            }
            .section-heading > div { min-width: 0; }
            .sync-now { flex: none; }
            .local-backup footer { margin-top: 8px; }
            .github-settings { margin-top: 11px; }
            .github-settings summary { cursor: pointer; color: var(--link); }
            .github-form input { width: 100%; margin-bottom: 8px; }
            .github-form a { color: var(--link); }
            .github-help { margin: 0 0 8px; color: var(--muted); font-size: 12px; }
            .conflict-actions { margin-top: 10px; }
            .auto-sync-panel {
                margin-top: 12px; padding-top: 12px;
                border-top: 1px dashed var(--line);
            }
            .auto-sync-row { margin-bottom: 8px; }
            .auto-sync-detail[data-tone="conflict"] { color: #c46800; }
            .auto-sync-detail[data-tone="error"] { color: #d83931; }
            .auto-sync-options {
                display: flex; flex-direction: column; gap: 8px;
                padding: 8px 10px; border-radius: 8px; background: var(--subtle);
                font-size: 13px;
            }
            .auto-sync-interval-row {
                display: flex; align-items: center; justify-content: space-between; gap: 8px;
            }
            .auto-sync-interval-row label { margin: 0; color: var(--muted); }
            .auto-sync-interval-row select {
                padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px;
                background: var(--surface); color: inherit; font: inherit; cursor: pointer;
            }
            .auto-sync-check {
                display: inline-flex; align-items: center; gap: 7px; margin: 0;
                cursor: pointer; color: var(--text); user-select: none;
            }
            .auto-sync-check input { flex: none; margin: 0; width: 14px; height: 14px; accent-color: var(--accent); cursor: pointer; }
            @media (max-width: 370px) {
                .panel-head, .panel-body { padding-inline: 11px; }
            }
        </style>
        <div class="widget">
            <button class="toggle" type="button" aria-expanded="false" aria-controls="panel" title="单击打开，拖动可移动">后台助手</button>
            <section class="panel" id="panel" aria-labelledby="title" hidden>
                <div class="panel-head">
                    <header>
                        <h2 id="title">飞书后台助手</h2>
                        <div class="header-actions">
                            <span class="version-tag"></span>
                            <button class="update-script" type="button" title="检查并更新到最新版本">更新脚本</button>
                            <button class="close" type="button" aria-label="关闭面板">×</button>
                        </div>
                    </header>
                    <div class="tabs" role="tablist" aria-label="后台助手功能">
                        <button type="button" role="tab" id="favorites-tab" aria-controls="favorites-view" aria-selected="true">常用入口</button>
                        <button type="button" role="tab" id="menus-tab" aria-controls="menus-view" aria-selected="false" tabindex="-1">侧栏管理</button>
                        <button type="button" role="tab" id="backup-tab" aria-controls="backup-view" aria-selected="false" tabindex="-1">备份与同步</button>
                    </div>
                </div>
                <div class="panel-body">
                    <div id="favorites-view" role="tabpanel" aria-labelledby="favorites-tab">
                        <ul aria-label="常用功能"></ul>
                        <p class="empty" hidden>还没有常用入口。</p>
                        <footer>
                            <button class="add primary" type="button">收藏当前页</button>
                            <button class="add-link" type="button">添加链接</button>
                            <button class="manage" type="button" aria-pressed="false">管理收藏</button>
                        </footer>
                        <form class="favorite-form" hidden>
                            <label for="favorite-name">入口名称</label>
                            <input id="favorite-name" required maxlength="60">
                            <div class="address-field" hidden>
                                <label for="favorite-address">网页地址</label>
                                <input id="favorite-address" type="url" placeholder="https://…" spellcheck="false" autocomplete="off">
                            </div>
                            <footer>
                                <button class="primary" type="submit">保存</button>
                                <button class="cancel" type="button">取消</button>
                            </footer>
                        </form>
                    </div>
                    <div id="menus-view" role="tabpanel" aria-labelledby="menus-tab" hidden>
                        <div class="menu-overview">
                            <div class="setting-row">
                                <div>
                                    <strong id="filter-label">隐藏侧栏菜单</strong>
                                    <p class="setting-detail" id="filter-detail"></p>
                                </div>
                                <button type="button" class="filter-switch" role="switch" aria-checked="true"
                                    aria-labelledby="filter-label" aria-describedby="filter-detail"></button>
                            </div>
                            <button class="edit-menus" type="button">编辑隐藏规则</button>
                        </div>
                        <div class="menu-editing" hidden>
                            <p class="menu-help"></p>
                            <footer>
                                <button class="save-menus primary" type="button">保存</button>
                                <button class="cancel-menus" type="button">取消</button>
                                <button class="reset-menus" type="button">清空勾选</button>
                            </footer>
                        </div>
                    </div>
                    <div id="backup-view" role="tabpanel" aria-labelledby="backup-tab" hidden>
                        <section class="backup-section">
                            <div class="section-heading">
                                <div>
                                    <h3>GitHub 同步</h3>
                                    <p class="connection-detail"></p>
                                </div>
                                <button class="sync-now primary" type="button">立即同步</button>
                            </div>
                            <div class="auto-sync-panel" hidden>
                                <div class="setting-row auto-sync-row">
                                    <div>
                                        <strong id="auto-sync-label">定时自动同步</strong>
                                        <p class="setting-detail auto-sync-detail" id="auto-sync-detail"></p>
                                    </div>
                                    <button type="button" class="filter-switch auto-sync-switch" role="switch" aria-checked="false"
                                        aria-labelledby="auto-sync-label" aria-describedby="auto-sync-detail"></button>
                                </div>
                                <div class="auto-sync-options" hidden>
                                    <div class="auto-sync-interval-row">
                                        <label for="auto-sync-interval">同步间隔</label>
                                        <select id="auto-sync-interval" class="auto-sync-interval">
                                            <option value="15">每 15 分钟</option>
                                            <option value="30">每 30 分钟</option>
                                            <option value="60">每 1 小时</option>
                                            <option value="360">每 6 小时</option>
                                            <option value="1440">每 24 小时</option>
                                        </select>
                                    </div>
                                    <label class="auto-sync-check">
                                        <input type="checkbox" class="auto-sync-push-change">
                                        <span>本地修改收藏/侧栏后自动推送（8 秒防抖）</span>
                                    </label>
                                </div>
                            </div>
                            <details class="github-settings">
                                <summary>连接设置</summary>
                                <form class="github-form">
                                    <p class="github-help">
                                        使用私有仓库与仅授权给该仓库的细粒度令牌（Contents 读写）。
                                        <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">创建令牌</a>
                                    </p>
                                    <label for="github-repo">私有仓库</label>
                                    <input id="github-repo" type="text" placeholder="所有者/仓库名" required spellcheck="false" autocomplete="off">
                                    <label for="github-token">GitHub 令牌</label>
                                    <input id="github-token" type="password" spellcheck="false" autocomplete="off">
                                    <button type="submit">保存连接</button>
                                </form>
                            </details>
                            <footer class="conflict-actions" hidden>
                                <button class="use-remote" type="button">使用仓库配置</button>
                                <button class="use-local" type="button">上传本机配置</button>
                            </footer>
                        </section>
                        <section class="backup-section local-backup">
                            <h3>本地备份</h3>
                            <footer>
                                <button class="export-backup" type="button">导出备份</button>
                                <button class="import-backup" type="button">导入备份</button>
                                <input class="backup-file" type="file" accept=".json,application/json" hidden>
                            </footer>
                        </section>
                    </div>
                    <p class="status" role="status"></p>
                </div>
            </section>
        </div>`;
    document.body.append(host);

    const widget = root.querySelector('.widget');
    const toggle = root.querySelector('.toggle');
    const panel = root.querySelector('.panel');
    const list = root.querySelector('ul');
    const empty = root.querySelector('.empty');
    const add = root.querySelector('.add');
    const addLink = root.querySelector('.add-link');
    const manage = root.querySelector('.manage');
    const form = root.querySelector('.favorite-form');
    const input = root.querySelector('#favorite-name');
    const addressField = root.querySelector('.address-field');
    const addressInput = root.querySelector('#favorite-address');
    const status = root.querySelector('.status');
    const versionTag = root.querySelector('.version-tag');
    const updateScriptButton = root.querySelector('.update-script');
    const tabs = [...root.querySelectorAll('[role="tab"]')];
    const backupTab = root.querySelector('#backup-tab');
    const editMenus = root.querySelector('.edit-menus');
    const filterSwitch = root.querySelector('.filter-switch');
    const filterDetail = root.querySelector('#filter-detail');
    const resetMenus = root.querySelector('.reset-menus');
    const backupView = root.querySelector('#backup-view');
    const sidebarId = 'admin-aside-outer';
    const menuPathAttribute = 'data-menu-path';
    const menuRow = `[${menuPathAttribute}]`;
    const hiddenAttribute = 'data-feishu-favorites-hidden-menu';
    const checkboxClass = 'feishu-favorites-hide-checkbox';
    const sidebarToggleBarClass = 'feishu-favorites-sidebar-toggle-bar';
    const sidebarToggleClass = 'feishu-favorites-sidebar-toggle';
    const sidebarEyeIcon = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 8s2.3-4.5 6.5-4.5S14.5 8 14.5 8s-2.3 4.5-6.5 4.5S1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="2"/></svg>';
    const sidebarEyeOffIcon = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 2l12 12"/><path d="M6.6 6.6A2 2 0 0 0 9.4 9.4"/><path d="M4.2 4.3C2.6 5.4 1.5 8 1.5 8s2.3 4.5 6.5 4.5c1.3 0 2.4-.3 3.4-.9"/><path d="M9.7 3.7C9.2 3.6 8.6 3.5 8 3.5c4.2 0 6.5 4.5 6.5 4.5s-.6 1.2-1.8 2.4"/></svg>';
    let menuChanges = null;
    let sidebar = null;
    let sidebarToggleBar = null;
    let sidebarToggleButton = null;
    let sidebarToggleIcon = null;
    let sidebarToggleLabel = null;
    let sidebarResizeObserver = null;
    let observedSidebarForResize = null;
    let hiddenNodes = new Set();
    const menuCheckboxes = new Map();
    let managing = false;
    let draft = null;
    let formTrigger = null;
    let position = GM_getValue(positionKey, null);
    let drag = null;
    let suppressClick = false;

    function clamp(value, max, min = 0) {
        return Math.max(min, Math.min(value, max));
    }

    function viewport() {
        return {
            width: document.documentElement.clientWidth,
            height: document.documentElement.clientHeight,
        };
    }

    function widgetBounds() {
        const { width, height } = viewport();
        return {
            maxLeft: Math.max(0, width - widget.offsetWidth),
            maxTop: Math.max(0, height - widget.offsetHeight),
            height,
        };
    }

    function placePanel() {
        if (panel.hidden) return;
        const { width, height } = viewport();
        const gap = 8;
        const anchor = toggle.getBoundingClientRect();
        panel.style.maxWidth = `${Math.max(0, width - 2 * gap)}px`;
        panel.style.maxHeight = `${Math.max(0, height - 2 * gap)}px`;
        const panelWidth = panel.offsetWidth;
        const panelHeight = panel.offsetHeight;
        let left = anchor.right + gap;
        let top = anchor.bottom - panelHeight;
        if (left + panelWidth > width - gap) {
            left = anchor.left - gap - panelWidth;
            if (left < gap) {
                left = anchor.left;
                const below = height - anchor.bottom;
                top = below >= anchor.top ? anchor.bottom + gap : anchor.top - gap - panelHeight;
            }
        }
        if (menuChanges && sidebar) {
            const right = sidebar.getBoundingClientRect().right + gap;
            if (right + panelWidth <= width - gap) left = Math.max(left, right);
            else top = height - gap - panelHeight;
        }
        panel.style.left = `${clamp(left, width - gap - panelWidth, gap) - anchor.left}px`;
        panel.style.top = `${clamp(top, height - gap - panelHeight, gap) - anchor.top}px`;
    }

    function moveWidget(left, top, { maxLeft, maxTop } = widgetBounds()) {
        widget.style.left = `${clamp(left, maxLeft)}px`;
        widget.style.top = `${clamp(top, maxTop)}px`;
        placePanel();
    }

    function restorePosition() {
        const bounds = widgetBounds();
        if (Number.isFinite(position?.x) && Number.isFinite(position?.y)) {
            moveWidget(bounds.maxLeft * position.x, bounds.maxTop * position.y, bounds);
        } else {
            moveWidget(0, bounds.maxTop - (bounds.height <= 480 ? 16 : 88), bounds);
        }
    }

    function finishDrag(event) {
        if (drag?.pointerId !== event.pointerId) return;
        const moved = drag.moved;
        drag = null;
        if (!moved) return;
        toggle.classList.remove('dragging');
        suppressClick = true;
        if (event.type !== 'pointerup') {
            restorePosition();
            return;
        }
        const { maxLeft, maxTop } = widgetBounds();
        position = {
            x: maxLeft ? widget.offsetLeft / maxLeft : (position?.x ?? 0),
            y: maxTop ? widget.offsetTop / maxTop : (position?.y ?? 0),
        };
        GM_setValue(positionKey, position);
        scheduleChangeAutoSync();
    }

    toggle.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        suppressClick = false;
        drag = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            left: widget.offsetLeft,
            top: widget.offsetTop,
            moved: false,
        };
        toggle.setPointerCapture(event.pointerId);
    });
    toggle.addEventListener('pointermove', event => {
        if (drag?.pointerId !== event.pointerId) return;
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!drag.moved) {
            if (Math.hypot(dx, dy) < 5) return;
            drag.moved = true;
            toggle.classList.add('dragging');
        }
        moveWidget(drag.left + dx, drag.top + dy);
    });
    toggle.addEventListener('pointerup', finishDrag);
    toggle.addEventListener('pointercancel', finishDrag);
    toggle.addEventListener('lostpointercapture', finishDrag);

    restorePosition();
    new ResizeObserver(placePanel).observe(panel);
    window.addEventListener('resize', () => {
        if (!drag?.moved) restorePosition();
    });

    function setOpen(open, restoreFocus = false) {
        if (!open && menuChanges) finishMenuEditing();
        if (!backupView.hidden) resetBackupSettings();
        panel.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        if (open) {
            render();
            placePanel();
        }
        if (restoreFocus) toggle.focus();
    }

    function showForm(path, name, editing, trigger) {
        draft = { path, editing };
        formTrigger = trigger;
        status.textContent = '';
        input.value = name.slice(0, input.maxLength);
        addressField.hidden = path !== null;
        addressInput.required = path === null;
        addressInput.value = '';
        form.hidden = false;
        input.focus();
        input.select();
    }

    function closeForm() {
        form.hidden = true;
        draft = null;
        if (formTrigger?.isConnected) formTrigger.focus();
        else manage.focus();
        formTrigger = null;
    }

    function saveFavorites(favorites, message) {
        GM_setValue(storageKey, favorites);
        render();
        status.textContent = message;
        scheduleChangeAutoSync();
    }

    function changePosition(path, step) {
        const favorites = readFavorites();
        const index = favorites.findIndex(entry => entry.path === path);
        const target = index + step;
        if (index < 0 || target < 0 || target >= favorites.length) return;
        const [entry] = favorites.splice(index, 1);
        favorites.splice(target, 0, entry);
        saveFavorites(favorites, '顺序已更新');
        const actions = list.children[target].querySelector('.actions');
        const move = actions.children[step < 0 ? 1 : 2];
        (move.disabled ? actions.firstElementChild : move).focus();
    }

    function action(text, label, listener, disabled = false) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = text;
        button.setAttribute('aria-label', label);
        button.disabled = disabled;
        button.addEventListener('click', listener);
        return button;
    }

    function render() {
        const favorites = readFavorites();
        const rows = favorites.map(({ name, path }, index) => {
            const row = document.createElement('li');
            const link = document.createElement('a');
            link.className = 'favorite';
            link.href = new URL(path, location.origin).href;
            link.title = link.href;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.setAttribute('aria-label', `${name}（在新标签页打开）`);
            const label = document.createElement('span');
            label.textContent = name;
            const icon = document.createElement('span');
            icon.textContent = '↗';
            icon.setAttribute('aria-hidden', 'true');
            link.append(label, icon);
            row.append(link);
            if (managing) {
                const actions = document.createElement('div');
                actions.className = 'actions';
                actions.append(
                    action('改名', `改名 ${name}`, event => showForm(path, name, true, event.currentTarget)),
                    action('上移', `上移 ${name}`, () => changePosition(path, -1), index === 0),
                    action('下移', `下移 ${name}`, () => changePosition(path, 1), index === favorites.length - 1),
                    action('移除', `移除 ${name}`, () => {
                        if (draft?.path === path) closeForm();
                        saveFavorites(readFavorites().filter(entry => entry.path !== path), '已移除入口');
                        manage.focus();
                    }),
                );
                row.append(actions);
            }
            return row;
        });
        list.replaceChildren(...rows);
        empty.hidden = favorites.length > 0;
    }

    // Feishu renders a group heading followed by a container for its child rows.
    function groupWrapper(row) {
        const content = row.nextElementSibling;
        if (row.matches('a[href]') || row.parentElement.firstElementChild !== row ||
            !content || content.matches(menuRow)) return null;
        return content.style.maxHeight || content.querySelector(menuRow) ? row.parentElement : null;
    }

    function hiddenMenuKeys() {
        const saved = GM_getValue(menuKey, []);
        return new Set(Array.isArray(saved) ? saved.map(menuKeyForUrl) : []);
    }

    function menuFilteringIsEnabled() {
        return GM_getValue(menuFilterKey, true) !== false;
    }

    function selectedMenus() {
        const selection = hiddenMenuKeys();
        for (const [key, hide] of menuChanges ?? []) {
            if (hide) selection.add(key);
            else selection.delete(key);
        }
        return selection;
    }

    function updateMenuCheckbox(row, key, name, checked) {
        let checkbox = menuCheckboxes.get(row);
        if (checkbox?.parentElement !== row) {
            checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.className = checkboxClass;
            // Keep checkbox activation separate from Feishu's link and expand handlers.
            checkbox.addEventListener('click', event => event.stopPropagation());
            checkbox.addEventListener('change', () => {
                if (!menuChanges) return;
                menuChanges.set(checkbox.dataset.menuKey, checkbox.checked);
                resetMenus.disabled = selectedMenus().size === 0;
            });
            row.append(checkbox);
            menuCheckboxes.set(row, checkbox);
        }
        checkbox.dataset.menuKey = key;
        checkbox.checked = checked;
        checkbox.setAttribute('aria-label', `隐藏 ${name}`);
        checkbox.title = `隐藏 ${name}`;
    }

    function toggleMenuFiltering() {
        GM_setValue(menuFilterKey, !menuFilteringIsEnabled());
        status.textContent = '';
        refreshSidebar();
        scheduleChangeAutoSync();
    }

    function updateSidebarToggleCollapse() {
        if (!sidebar || !sidebarToggleBar) return;
        const width = sidebar.getBoundingClientRect?.().width ?? sidebar.clientWidth ?? 0;
        const collapsed = width > 0 && width < 120;
        if (collapsed) sidebarToggleBar.setAttribute('data-collapsed', 'true');
        else sidebarToggleBar.removeAttribute('data-collapsed');
    }

    function ensureSidebarToggle(selectionCount, filtering) {
        if (!sidebar) return;
        if (!sidebarToggleBar) {
            sidebarToggleBar = document.createElement('div');
            sidebarToggleBar.className = sidebarToggleBarClass;
            sidebarToggleBar.setAttribute('data-feishu-favorites-sidebar-toggle', '1');
            sidebarToggleButton = document.createElement('button');
            sidebarToggleButton.type = 'button';
            sidebarToggleButton.className = sidebarToggleClass;
            sidebarToggleButton.setAttribute('role', 'switch');
            sidebarToggleIcon = document.createElement('span');
            sidebarToggleIcon.className = `${sidebarToggleClass}-icon`;
            sidebarToggleLabel = document.createElement('span');
            sidebarToggleLabel.className = `${sidebarToggleClass}-label`;
            const track = document.createElement('span');
            track.className = `${sidebarToggleClass}-track`;
            track.setAttribute('aria-hidden', 'true');
            sidebarToggleButton.append(sidebarToggleIcon, sidebarToggleLabel, track);
            sidebarToggleButton.addEventListener('click', event => {
                event.stopPropagation();
                toggleMenuFiltering();
            });
            sidebarToggleBar.append(sidebarToggleButton);
        }
        if (sidebarToggleBar.parentElement !== sidebar) sidebar.append(sidebarToggleBar);
        if (typeof ResizeObserver === 'function' && observedSidebarForResize !== sidebar) {
            sidebarResizeObserver?.disconnect();
            sidebarResizeObserver = new ResizeObserver(() => updateSidebarToggleCollapse());
            sidebarResizeObserver.observe(sidebar);
            observedSidebarForResize = sidebar;
        }
        sidebarToggleBar.hidden = selectionCount === 0;
        sidebarToggleButton.setAttribute('aria-checked', String(filtering));
        const labelText = filtering ? '精简侧栏' : '完整侧栏';
        if (sidebarToggleLabel.textContent !== labelText) sidebarToggleLabel.textContent = labelText;
        const nextIcon = filtering ? sidebarEyeOffIcon : sidebarEyeIcon;
        if (sidebarToggleIcon.dataset.state !== (filtering ? 'on' : 'off')) {
            sidebarToggleIcon.dataset.state = filtering ? 'on' : 'off';
            sidebarToggleIcon.innerHTML = nextIcon;
        }
        const tip = filtering
            ? `精简侧栏 · 已隐藏 ${selectionCount} 条规则，点击显示完整侧栏`
            : `完整侧栏 · 保留 ${selectionCount} 条规则，点击恢复精简侧栏`;
        sidebarToggleButton.title = tip;
        sidebarToggleButton.setAttribute('aria-label', tip);
        updateSidebarToggleCollapse();
    }

    function refreshSidebar() {
        sidebar = document.getElementById(sidebarId);
        const rows = sidebar?.querySelectorAll(menuRow) ?? [];
        const selection = selectedMenus();
        const filtering = menuFilteringIsEnabled();
        const groupKeys = new Map();
        const activeRows = new Set();
        const nextHidden = new Set();

        if (menuChanges || (filtering && selection.size)) {
            for (const row of rows) {
                const group = groupWrapper(row);
                const href = adminPath(row.getAttribute('href'));
                const path = row.getAttribute(menuPathAttribute).trim();
                const name = row.textContent.trim().replace(/\s+/g, ' ');
                if (!name) continue;
                let parent = row.parentElement;
                while (parent !== sidebar && !groupKeys.has(parent)) {
                    parent = parent.parentElement;
                }
                const identity = path && path !== '/' ? (/^https:\/\//i.test(path) ? adminPath(path) ?? path : path) : name;
                const key = href ? `url:${href}` : JSON.stringify([groupKeys.get(parent) ?? '', identity]);
                if (group) groupKeys.set(group, key);

                if (menuChanges) {
                    activeRows.add(row);
                    updateMenuCheckbox(row, key, name, selection.has(key));
                } else if (selection.has(key)) {
                    nextHidden.add(group ?? row);
                }
            }
        }

        for (const [row, checkbox] of menuCheckboxes) {
            if (activeRows.has(row)) continue;
            checkbox.remove();
            menuCheckboxes.delete(row);
        }
        for (const node of hiddenNodes) {
            if (!nextHidden.has(node)) node.removeAttribute(hiddenAttribute);
        }
        for (const node of nextHidden) node.setAttribute(hiddenAttribute, '');
        hiddenNodes = nextHidden;

        filterSwitch.setAttribute('aria-checked', String(filtering));
        filterDetail.textContent = filtering
            ? `已启用 · ${selection.size} 条隐藏规则`
            : `显示完整侧栏 · 保留 ${selection.size} 条规则`;
        ensureSidebarToggle(selection.size, filtering);
        if (menuChanges) {
            const help = rows.length
                ? '在左侧勾选要隐藏的菜单。可以展开分组，单独勾选子菜单。'
                : '请先展开飞书左侧导航，再勾选要隐藏的菜单。';
            const helpText = root.querySelector('.menu-help');
            if (helpText.textContent !== help) helpText.textContent = help;
            resetMenus.disabled = selection.size === 0;
            placePanel();
        }
    }

    function showMenuEditing(editing) {
        root.querySelector('.menu-overview').hidden = editing;
        root.querySelector('.menu-editing').hidden = !editing;
        refreshSidebar();
        placePanel();
    }

    function finishMenuEditing(message = '') {
        menuChanges = null;
        showMenuEditing(false);
        status.textContent = message;
        editMenus.focus();
    }

    const sidebarStyle = document.createElement('style');
    sidebarStyle.textContent = `
        #${sidebarId} [${hiddenAttribute}] { display: none !important; }
        #${sidebarId} .${checkboxClass} {
            display: inline-block; flex: 0 0 15px; inline-size: 15px; block-size: 15px;
            margin: 0 0 0 auto; cursor: pointer; accent-color: #245bdb; align-self: center;
        }
        #${sidebarId} .${sidebarToggleBarClass} {
            position: sticky; bottom: 0; left: 0; right: 0; z-index: 20; flex: 0 0 auto;
            padding: 8px 12px; background: #fff; border-top: 1px solid rgba(31, 35, 41, 0.08);
            box-sizing: border-box;
        }
        #${sidebarId} .${sidebarToggleBarClass}[hidden] { display: none !important; }
        #${sidebarId} .${sidebarToggleClass} {
            display: flex; align-items: center; gap: 8px; width: 100%; height: 32px;
            padding: 0 8px; border: 0; border-radius: 6px; background: transparent;
            color: #4e5969; font: inherit; font-size: 12px; font-weight: 500; line-height: 1;
            cursor: pointer; box-sizing: border-box; transition: background-color 0.15s ease, color 0.15s ease;
        }
        #${sidebarId} .${sidebarToggleClass}:hover { background: rgba(31, 35, 41, 0.06); color: #1f2329; }
        #${sidebarId} .${sidebarToggleClass}:focus-visible { outline: 2px solid #245bdb; outline-offset: -2px; }
        #${sidebarId} .${sidebarToggleClass}-icon { display: inline-flex; flex: 0 0 16px; width: 16px; height: 16px; }
        #${sidebarId} .${sidebarToggleClass}-icon svg { width: 16px; height: 16px; display: block; }
        #${sidebarId} .${sidebarToggleClass}-label { flex: 1 1 auto; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        #${sidebarId} .${sidebarToggleClass}-track {
            position: relative; flex: 0 0 28px; width: 28px; height: 16px; border-radius: 999px;
            background: #d0d3d6; transition: background-color 0.15s ease;
        }
        #${sidebarId} .${sidebarToggleClass}-track::after {
            content: ''; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px;
            border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.18);
            transition: transform 0.15s ease;
        }
        #${sidebarId} .${sidebarToggleClass}[aria-checked="true"] .${sidebarToggleClass}-track { background: #245bdb; }
        #${sidebarId} .${sidebarToggleClass}[aria-checked="true"] .${sidebarToggleClass}-track::after { transform: translateX(12px); }
        #${sidebarId} .${sidebarToggleBarClass}[data-collapsed="true"] { padding: 8px 4px; }
        #${sidebarId} .${sidebarToggleBarClass}[data-collapsed="true"] .${sidebarToggleClass} { justify-content: center; padding: 0; }
        #${sidebarId} .${sidebarToggleBarClass}[data-collapsed="true"] .${sidebarToggleClass}-label,
        #${sidebarId} .${sidebarToggleBarClass}[data-collapsed="true"] .${sidebarToggleClass}-track { display: none; }
    `;
    document.head.append(sidebarStyle);
    refreshSidebar();

    new MutationObserver(records => {
        if (sidebar !== document.getElementById(sidebarId) ||
            records.some(record =>
                sidebar?.contains(record.target) &&
                !(sidebarToggleBar && (record.target === sidebarToggleBar || sidebarToggleBar.contains(record.target)))
            )) refreshSidebar();
    }).observe(document.getElementById('app') ?? document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: [menuPathAttribute, 'href'],
    });

    editMenus.addEventListener('click', () => {
        if (draft) closeForm();
        status.textContent = '';
        menuChanges = new Map();
        showMenuEditing(true);
        root.querySelector('.save-menus').focus();
    });
    filterSwitch.addEventListener('click', toggleMenuFiltering);
    root.querySelector('.cancel-menus').addEventListener('click', () => finishMenuEditing());
    root.querySelector('.save-menus').addEventListener('click', () => {
        GM_setValue(menuKey, [...selectedMenus()]);
        finishMenuEditing('左侧菜单设置已保存');
        scheduleChangeAutoSync();
    });
    resetMenus.addEventListener('click', () => {
        for (const key of selectedMenus()) menuChanges.set(key, false);
        refreshSidebar();
        status.textContent = '已清空勾选，保存后生效。';
    });

    const githubForm = root.querySelector('.github-form');
    const githubSettings = root.querySelector('.github-settings');
    const connectionDetail = root.querySelector('.connection-detail');
    const repoInput = root.querySelector('#github-repo');
    const tokenInput = root.querySelector('#github-token');
    const syncNow = root.querySelector('.sync-now');
    const conflictActions = root.querySelector('.conflict-actions');
    const useRemote = root.querySelector('.use-remote');
    const backupFile = root.querySelector('.backup-file');
    const autoSyncPanel = root.querySelector('.auto-sync-panel');
    const autoSyncSwitch = root.querySelector('.auto-sync-switch');
    const autoSyncDetail = root.querySelector('.auto-sync-detail');
    const autoSyncOptions = root.querySelector('.auto-sync-options');
    const autoSyncInterval = root.querySelector('.auto-sync-interval');
    const autoSyncPushChange = root.querySelector('.auto-sync-push-change');
    const autoSyncIntervals = [15, 30, 60, 360, 1440];
    const defaultAutoSyncConfig = { enabled: false, intervalMinutes: 30, pushOnChange: true };
    const autoSyncTabId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let githubBusy = false;
    let pendingConflict = null;
    let changeSyncTimer = 0;

    function readAutoSyncConfig() {
        const raw = GM_getValue(autoSyncConfigKey, defaultAutoSyncConfig);
        const src = raw && typeof raw === 'object' ? raw : {};
        const interval = Number(src.intervalMinutes);
        return {
            enabled: Boolean(src.enabled),
            intervalMinutes: autoSyncIntervals.includes(interval) ? interval : defaultAutoSyncConfig.intervalMinutes,
            pushOnChange: src.pushOnChange !== false,
        };
    }

    function saveAutoSyncConfig(patch) {
        const next = { ...readAutoSyncConfig(), ...patch };
        GM_setValue(autoSyncConfigKey, next);
        updateGitHubControls();
        placePanel();
        return next;
    }

    function readAutoSyncState() {
        const raw = GM_getValue(autoSyncStateKey, null);
        return raw && typeof raw === 'object' ? raw : {};
    }

    function recordSyncState(lastStatus, lastResult) {
        GM_setValue(autoSyncStateKey, {
            lastSyncAt: Date.now(),
            lastStatus,
            lastResult,
        });
        updateGitHubControls();
    }

    function formatSyncClock(timestamp) {
        const ms = Number(timestamp);
        if (!Number.isFinite(ms) || ms <= 0) return '';
        const d = new Date(ms);
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
        if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) {
            return time;
        }
        return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${time}`;
    }

    function tryAcquireSyncLock(ttlMs = 30000) {
        const now = Date.now();
        const lock = GM_getValue(autoSyncLockKey, null);
        if (lock && lock.owner !== autoSyncTabId && Number(lock.expiresAt) > now) return false;
        GM_setValue(autoSyncLockKey, { owner: autoSyncTabId, expiresAt: now + ttlMs });
        return true;
    }

    function releaseSyncLock() {
        const lock = GM_getValue(autoSyncLockKey, null);
        if (lock?.owner === autoSyncTabId) GM_setValue(autoSyncLockKey, null);
    }

    function scheduleChangeAutoSync() {
        if (changeSyncTimer) {
            clearTimeout(changeSyncTimer);
            changeSyncTimer = 0;
        }
        const config = readAutoSyncConfig();
        if (!config.enabled || !config.pushOnChange || !currentConnection()) return;
        changeSyncTimer = window.setTimeout(() => {
            changeSyncTimer = 0;
            void maybeRunAutoSync('change');
        }, 8000);
    }

    function validPosition(value) {
        return [value?.x, value?.y].every(axis => Number.isFinite(axis) && axis >= 0 && axis <= 1);
    }

    function configuration(favorites, hiddenMenus, launcherPosition, filtering = true) {
        const value = {
            format: backupFormat,
            version: 1,
            favorites,
            hiddenMenus: [...new Set([...hiddenMenus].map(menuKeyForUrl))].sort(),
            position: launcherPosition === null ? null : { x: launcherPosition.x, y: launcherPosition.y },
        };
        // In a version 1 backup an absent switch means filtering is enabled.
        if (!filtering) value.menuFilteringEnabled = false;
        return value;
    }

    function snapshot() {
        const savedPosition = GM_getValue(positionKey, null);
        return configuration(
            readFavorites(), hiddenMenuKeys(), validPosition(savedPosition) ? savedPosition : null, menuFilteringIsEnabled(),
        );
    }

    function parseBackup(text) {
        let value;
        try {
            value = JSON.parse(text);
        } catch {
            throw new Error('文件内容无法解析为 JSON。');
        }
        if (value?.format !== backupFormat || value.version !== 1) {
            throw new Error('请选择飞书后台助手导出的配置文件。');
        }
        if (!Array.isArray(value.favorites) || !Array.isArray(value.hiddenMenus) ||
            value.hiddenMenus.some(key => typeof key !== 'string' || !key) ||
            (value.position !== null && !validPosition(value.position)) ||
            ('menuFilteringEnabled' in value && typeof value.menuFilteringEnabled !== 'boolean')) {
            throw new Error('备份中的配置字段无效。');
        }
        const favorites = normalizeFavorites(value.favorites);
        if (favorites.length !== value.favorites.length &&
            value.favorites.some(entry => !favoriteAddress(entry?.path) || typeof entry?.name !== 'string' || !entry.name.trim())) {
            throw new Error('备份中有无效的收藏入口。');
        }
        return configuration(favorites, value.hiddenMenus, value.position, value.menuFilteringEnabled !== false);
    }

    function applyBackup(value) {
        GM_setValue(storageKey, value.favorites);
        GM_setValue(menuKey, value.hiddenMenus);
        GM_setValue(menuFilterKey, value.menuFilteringEnabled !== false);
        GM_setValue(positionKey, value.position);
        position = value.position;
        if (!drag?.moved) restorePosition();
        refreshSidebar();
        render();
    }

    function repoName(input) {
        const name = input.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '').replace(/\.git$/i, '');
        const match = name.match(/^[a-z0-9][a-z0-9-]*\/([a-z0-9_.-]+)$/i);
        return match && !['.', '..'].includes(match[1]) ? name.toLowerCase() : null;
    }

    function currentConnection() {
        return GM_getValue(connectionKey, null);
    }

    function githubRequest(connection, resource = '', body) {
        const url = `https://api.github.com/repos/${connection.repo}${resource}`;
        return new Promise((resolve, reject) => {
            let timer;
            const failed = () => {
                clearTimeout(timer);
                reject(new Error('连接 GitHub 失败或超时，请重试。'));
            };
            const request = GM_xmlhttpRequest({
                method: body ? 'PUT' : 'GET',
                url,
                headers: {
                    Authorization: `Bearer ${connection.token}`,
                    Accept: 'application/vnd.github+json',
                    'Content-Type': 'application/json',
                    'X-GitHub-Api-Version': '2022-11-28',
                },
                data: body ? JSON.stringify(body) : undefined,
                responseType: 'json',
                anonymous: true,
                nocache: true,
                redirect: 'error',
                onload: response => {
                    clearTimeout(timer);
                    if (response.finalUrl && !response.finalUrl.startsWith('https://api.github.com/')) {
                        reject(new Error('GitHub 请求返回了非预期的地址。'));
                        return;
                    }
                    resolve({ status: response.status, data: response.response });
                },
                onerror: failed,
                onabort: failed,
                ontimeout: failed,
            });
            timer = setTimeout(() => {
                failed();
                request?.abort();
            }, 15000);
        });
    }

    function githubError(code) {
        if (code === 401) return new Error('GitHub 令牌无效或已过期，请重新保存连接。');
        if (code === 403 || code === 404) return new Error('GitHub 拒绝了请求。请检查仓库和令牌的 Contents 读写权限。');
        if (code === 409 || code === 422) return new Error('GitHub 拒绝了写入。请重新同步，并检查仓库是否已初始化、默认分支是否允许写入。');
        return new Error(`GitHub 请求失败（HTTP ${code}）。`);
    }

    async function verifyRepository(connection) {
        const { status: code, data } = await githubRequest(connection);
        if (code !== 200) throw githubError(code);
        if (data?.private !== true || (data.visibility && data.visibility !== 'private')) {
            throw new Error('请选择 GitHub 私有仓库保存配置。');
        }
        if (!data.default_branch || !Number.isSafeInteger(data.id)) {
            throw new Error('无法确认仓库的默认分支。');
        }
        return { branch: data.default_branch, scope: `${data.id}:${data.default_branch}` };
    }

    async function loadRemoteBackup(connection, branch, path) {
        const resource = `/contents/${path}?ref=${encodeURIComponent(branch)}`;
        const { status: code, data } = await githubRequest(connection, resource);
        if (code === 404) return null;
        if (code !== 200) throw githubError(code);
        if (data?.type !== 'file' || data.encoding !== 'base64' || typeof data.content !== 'string' ||
            typeof data.sha !== 'string' || data.size > backupSizeLimit || data.content.length > backupSizeLimit * 1.5) {
            throw new Error('仓库中的配置文件格式无效或超过大小限制。');
        }
        let decoded;
        try {
            const bytes = Uint8Array.from(atob(data.content), character => character.charCodeAt(0));
            if (bytes.length > backupSizeLimit) throw new Error();
            decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        } catch {
            throw new Error('仓库配置文件超过大小限制或编码无效。');
        }
        const value = parseBackup(decoded);
        return { value, json: JSON.stringify(value), sha: data.sha, path };
    }

    async function uploadBackup(connection, branch, local, remote) {
        const bytes = new TextEncoder().encode(JSON.stringify(local, null, 2) + '\n');
        if (bytes.length > backupSizeLimit) throw new Error('当前配置超过 1 MB，无法上传到 GitHub。');
        let binary = '';
        for (let offset = 0; offset < bytes.length; offset += 8192) {
            binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
        }
        const payload = { message: 'Sync Feishu admin preferences', branch, content: btoa(binary) };
        if (remote) payload.sha = remote.sha;
        const { status: code } = await githubRequest(connection, `/contents/${remote?.path ?? githubFile}`, payload);
        if (code !== 200 && code !== 201) throw githubError(code);
    }

    function getSyncAction(localJson, remote, scope) {
        const baseline = GM_getValue(baselineKey, null);
        const previous = baseline?.scope === scope ? baseline.json : null;
        if (!remote) return previous ? 'review' : 'push';
        if (localJson === remote.json) return 'same';
        if (!previous) {
            const defaultJson = JSON.stringify(configuration(defaults, [], null));
            return localJson === defaultJson ? 'pull' : 'review';
        }
        if (previous === localJson) return 'pull';
        if (previous === remote.json) return 'push';
        return 'review';
    }

    function clearConflict() {
        pendingConflict = null;
        conflictActions.hidden = true;
    }

    function resetBackupSettings(preserveConflict = false) {
        const connection = currentConnection();
        tokenInput.value = '';
        if (!preserveConflict) clearConflict();
        repoInput.value = connection?.repo ?? defaultGitHubRepo;
        githubSettings.open = false;
        updateGitHubControls();
    }

    function updateGitHubControls() {
        const connection = currentConnection();
        const edited = tokenInput.value || repoName(repoInput.value) !== connection?.repo;
        connectionDetail.textContent = connection?.repo ?? '尚未连接仓库';
        githubSettings.hidden = !connection && !githubSettings.open;
        for (const field of githubForm.querySelectorAll('input, button[type="submit"]')) {
            field.disabled = githubBusy;
        }
        for (const button of conflictActions.querySelectorAll('button')) button.disabled = githubBusy;
        syncNow.textContent = connection ? '立即同步' : '连接仓库';
        syncNow.disabled = githubBusy || Boolean(connection && edited);

        const config = readAutoSyncConfig();
        const state = readAutoSyncState();
        autoSyncPanel.hidden = !connection;
        autoSyncSwitch.setAttribute('aria-checked', String(config.enabled));
        autoSyncOptions.hidden = !config.enabled;
        autoSyncInterval.value = String(config.intervalMinutes);
        autoSyncPushChange.checked = config.pushOnChange;
        if (!config.enabled) {
            autoSyncDetail.textContent = state.lastSyncAt
                ? `已关闭 · 上次同步 ${formatSyncClock(state.lastSyncAt)}`
                : '已关闭，开启后将按周期自动同步';
            autoSyncDetail.dataset.tone = '';
        } else if (state.lastSyncAt) {
            autoSyncDetail.textContent = `上次同步：${formatSyncClock(state.lastSyncAt)} · ${state.lastResult || '已完成'}`;
            autoSyncDetail.dataset.tone = state.lastStatus || '';
        } else {
            const label = config.intervalMinutes >= 60 ? `${config.intervalMinutes / 60} 小时` : `${config.intervalMinutes} 分钟`;
            autoSyncDetail.textContent = `已启用 · 每 ${label}检查一次`;
            autoSyncDetail.dataset.tone = '';
        }
    }

    async function runGitHub(operation, { silent = false } = {}) {
        if (githubBusy) return;
        githubBusy = true;
        if (!silent) status.textContent = '正在连接 GitHub…';
        updateGitHubControls();
        try {
            await operation();
        } catch (error) {
            const message = error instanceof Error ? error.message : 'GitHub 请求失败。';
            recordSyncState('error', message);
            if (!silent || (!panel.hidden && !backupView.hidden)) status.textContent = message;
        } finally {
            githubBusy = false;
            updateGitHubControls();
        }
    }

    async function syncWithGitHub(choice, { silent = false } = {}) {
        if (githubBusy) return;
        const conflict = pendingConflict;
        if (!silent) clearConflict();
        const connection = currentConnection();
        if (!connection) {
            if (!silent) status.textContent = '请先保存 GitHub 仓库连接。';
            return;
        }
        if (silent) {
            if (document.visibilityState !== 'visible' || pendingConflict) return;
            if (!tryAcquireSyncLock(30000)) return;
        }
        try {
            await runGitHub(async () => {
                const { branch, scope } = await verifyRepository(connection);
                const baseline = GM_getValue(baselineKey, null);
                let remote = await loadRemoteBackup(connection, branch, githubFile);
                if (!remote && !(baseline?.scope === scope && baseline.path === githubFile)) {
                    remote = await loadRemoteBackup(connection, branch, legacyGitHubFile);
                }
                const saved = currentConnection();
                if (saved?.repo !== connection.repo || saved.token !== connection.token) {
                    throw new Error('GitHub 连接已在其他标签页更改，请重新同步。');
                }
                const local = snapshot();
                const localJson = JSON.stringify(local);
                let action = getSyncAction(localJson, remote, scope);
                const path = remote?.path ?? githubFile;
                if (choice && conflict?.scope === scope && conflict.path === path &&
                    conflict.sha === (remote?.sha ?? null) && conflict.localJson === localJson) {
                    action = choice;
                }
                if (action === 'review') {
                    pendingConflict = { localJson, scope, path, sha: remote?.sha ?? null };
                    useRemote.hidden = !remote;
                    conflictActions.hidden = false;
                    const conflictMsg = remote
                        ? '本机和仓库的配置不同，请选择保留哪一份。'
                        : '仓库中的配置文件已移除。可以选择上传本机配置，重新创建文件。';
                    recordSyncState('conflict', '存在配置冲突，需手动选择');
                    if (!silent || (!panel.hidden && !backupView.hidden)) status.textContent = conflictMsg;
                    return;
                }
                if (action === 'pull') applyBackup(remote.value);
                if (action === 'push') await uploadBackup(connection, branch, local, remote);
                GM_setValue(baselineKey, { scope, path, json: action === 'pull' ? remote.json : localJson });
                const resultText = { pull: '已应用仓库配置', push: '已备份到 GitHub', same: '配置一致' }[action];
                recordSyncState('ok', resultText);
                if (!silent || (!panel.hidden && !backupView.hidden)) {
                    status.textContent = { pull: '已应用仓库配置。', push: '已备份到 GitHub。', same: '本机与 GitHub 配置一致。' }[action];
                }
            }, { silent });
        } finally {
            if (silent) releaseSyncLock();
        }
    }

    async function maybeRunAutoSync(reason = 'timer') {
        const config = readAutoSyncConfig();
        if (!config.enabled || !currentConnection() || githubBusy || pendingConflict) return;
        if (document.visibilityState !== 'visible') return;
        if (reason !== 'change') {
            const state = readAutoSyncState();
            const intervalMs = config.intervalMinutes * 60 * 1000;
            if (state.lastSyncAt && Date.now() - Number(state.lastSyncAt) < intervalMs) return;
        }
        await syncWithGitHub(undefined, { silent: true });
    }

    root.querySelector('.export-backup').addEventListener('click', () => {
        const contents = JSON.stringify(snapshot(), null, 2) + '\n';
        const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'feishu-admin-favorites-backup.json';
        backupView.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        status.textContent = '已导出本机配置。';
    });
    root.querySelector('.import-backup').addEventListener('click', () => backupFile.click());
    backupFile.addEventListener('change', async () => {
        const [file] = backupFile.files;
        backupFile.value = '';
        if (!file) return;
        try {
            const value = parseBackup(await file.text());
            if (!window.confirm('用这份备份替换本机的收藏、侧栏设置和标签位置？')) return;
            applyBackup(value);
            clearConflict();
            status.textContent = '已导入并应用到本机。';
        } catch (error) {
            status.textContent = error instanceof Error ? error.message : '无法打开备份文件。';
        }
    });

    githubForm.addEventListener('input', () => {
        clearConflict();
        updateGitHubControls();
    });
    githubForm.addEventListener('submit', event => {
        event.preventDefault();
        const repo = repoName(repoInput.value);
        if (!repo) {
            status.textContent = '请输入 GitHub 仓库链接，或填「所有者/仓库名」。';
            return;
        }
        const saved = currentConnection();
        const token = tokenInput.value.trim() || (saved?.repo === repo ? saved.token : '');
        if (!/^github_pat_[a-z0-9_]+$/i.test(token)) {
            status.textContent = '请填写 GitHub 细粒度令牌。';
            return;
        }
        const connection = { repo, token };
        clearConflict();
        void runGitHub(async () => {
            await verifyRepository(connection);
            GM_setValue(connectionKey, connection);
            tokenInput.value = '';
            repoInput.value = repo;
            githubSettings.open = false;
            status.textContent = '已保存连接，点击「立即同步」检查配置。';
        }).then(() => {
            if (!githubSettings.open && !panel.hidden && !backupView.hidden) syncNow.focus();
        });
    });
    githubSettings.addEventListener('toggle', () => {
        if (githubSettings.open || githubBusy) return;
        tokenInput.value = '';
        repoInput.value = currentConnection()?.repo ?? defaultGitHubRepo;
        updateGitHubControls();
    });
    syncNow.addEventListener('click', () => {
        if (currentConnection()) {
            void syncWithGitHub();
            return;
        }
        githubSettings.hidden = false;
        githubSettings.open = true;
        repoInput.focus();
        placePanel();
    });
    useRemote.addEventListener('click', () => void syncWithGitHub('pull'));
    root.querySelector('.use-local').addEventListener('click', () => void syncWithGitHub('push'));
    autoSyncSwitch.addEventListener('click', () => {
        const next = saveAutoSyncConfig({ enabled: !readAutoSyncConfig().enabled });
        if (next.enabled) {
            status.textContent = '已开启定时自动同步。';
            void maybeRunAutoSync('timer');
        } else {
            if (changeSyncTimer) {
                clearTimeout(changeSyncTimer);
                changeSyncTimer = 0;
            }
            status.textContent = '已关闭定时自动同步。';
        }
    });
    autoSyncInterval.addEventListener('change', () => {
        const minutes = Number(autoSyncInterval.value);
        if (!autoSyncIntervals.includes(minutes)) return;
        saveAutoSyncConfig({ intervalMinutes: minutes });
        status.textContent = `已更新自动同步间隔为每 ${minutes >= 60 ? `${minutes / 60} 小时` : `${minutes} 分钟`}。`;
        void maybeRunAutoSync('timer');
    });
    autoSyncPushChange.addEventListener('change', () => {
        const enabled = autoSyncPushChange.checked;
        saveAutoSyncConfig({ pushOnChange: enabled });
        if (!enabled && changeSyncTimer) {
            clearTimeout(changeSyncTimer);
            changeSyncTimer = 0;
        }
        status.textContent = enabled ? '已开启本地修改后自动推送。' : '已关闭本地修改后自动推送。';
    });

    window.setTimeout(() => void maybeRunAutoSync('timer'), 5000);
    window.setInterval(() => void maybeRunAutoSync('timer'), 60000);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void maybeRunAutoSync('visibility');
    });
    window.addEventListener('online', () => void maybeRunAutoSync('online'));

    function selectTab(tab) {
        if (tab.getAttribute('aria-selected') === 'true') return;
        if (draft) closeForm();
        if (menuChanges) finishMenuEditing();
        if (!backupView.hidden || tab === backupTab) resetBackupSettings(tab === backupTab);
        status.textContent = tab === backupTab && pendingConflict
            ? '自动同步检测到配置冲突，请选择保留哪一份。'
            : '';
        for (const item of tabs) {
            const selected = item === tab;
            item.setAttribute('aria-selected', String(selected));
            item.tabIndex = selected ? 0 : -1;
            root.getElementById(item.getAttribute('aria-controls')).hidden = !selected;
        }
        tab.focus();
        placePanel();
    }

    for (const [index, tab] of tabs.entries()) {
        tab.addEventListener('click', () => selectTab(tab));
        tab.addEventListener('keydown', event => {
            const targets = {
                ArrowLeft: (index + tabs.length - 1) % tabs.length,
                ArrowRight: (index + 1) % tabs.length,
                Home: 0,
                End: tabs.length - 1,
            };
            if (!Object.hasOwn(targets, event.key)) return;
            event.preventDefault();
            selectTab(tabs[targets[event.key]]);
        });
    }

    toggle.addEventListener('click', event => {
        if (!suppressClick || event.detail === 0) setOpen(panel.hidden);
        suppressClick = false;
    });
    root.querySelector('.close').addEventListener('click', () => setOpen(false, true));
    root.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || panel.hidden) return;
        event.preventDefault();
        event.stopPropagation();
        if (menuChanges) finishMenuEditing();
        else if (draft) closeForm();
        else setOpen(false, true);
    });
    document.addEventListener('pointerdown', event => {
        if (!menuChanges && !panel.hidden && !event.composedPath().includes(host)) setOpen(false);
    }, true);

    add.addEventListener('click', () => {
        const path = adminPath(location.href);
        if (!path) {
            status.textContent = '当前页面不在飞书管理后台内。';
            return;
        }
        const existing = readFavorites().find(entry => entry.path === path);
        if (existing) {
            status.textContent = `已收藏为「${existing.name}」`;
            return;
        }
        const title = document.title.trim().replace(/\s*[-–—|｜]\s*(?:飞书|豆包|企业)管理后台\s*$/, '');
        showForm(path, title || '常用页面', false, add);
    });
    addLink.addEventListener('click', () => showForm(null, '', false, addLink));
    manage.addEventListener('click', () => {
        managing = !managing;
        if (!managing && draft?.editing) closeForm();
        manage.setAttribute('aria-pressed', String(managing));
        manage.textContent = managing ? '完成' : '管理收藏';
        render();
    });
    root.querySelector('.cancel').addEventListener('click', closeForm);
    form.addEventListener('submit', event => {
        event.preventDefault();
        if (!draft) return;
        const name = input.value.trim();
        if (!name) {
            status.textContent = '请输入入口名称。';
            input.focus();
            return;
        }
        const { path: savedPath, editing } = draft;
        const path = savedPath ?? favoriteAddress(addressInput.value);
        if (!path) {
            status.textContent = '请输入以 https:// 或 http:// 开头、不含账号密码的网页地址。';
            addressInput.focus();
            return;
        }
        const favorites = readFavorites();
        const existing = favorites.find(entry => entry.path === path);
        if (existing && !editing) {
            status.textContent = `此地址已收藏为「${existing.name}」`;
            return;
        }
        closeForm();
        if (!existing && editing) {
            status.textContent = '此入口已在其他页面移除。';
            return;
        }
        if (existing) existing.name = name;
        else favorites.push({ name, path });
        const message = editing ? '名称已更新' : (savedPath === null ? '已添加链接' : '已收藏当前页');
        saveFavorites(favorites, message);
        if (editing) manage.focus();
    });

    const scriptMetaUrl = 'https://huntian0727.github.io/userscript-hub/userscripts/feishu-admin-favorites.meta.js';
    const scriptDownloadUrl = 'https://huntian0727.github.io/userscript-hub/userscripts/feishu-admin-favorites.user.js';
    const localScriptVersion = typeof GM_info !== 'undefined' && GM_info?.script?.version ? String(GM_info.script.version) : '';
    if (versionTag && localScriptVersion) versionTag.textContent = `v${localScriptVersion}`;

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

    let forceReinstallUntil = 0;
    updateScriptButton?.addEventListener('click', () => {
        if (forceReinstallUntil > Date.now()) {
            forceReinstallUntil = 0;
            window.open(scriptDownloadUrl, '_blank', 'noopener');
            status.textContent = '已打开脚本更新安装页。';
            return;
        }
        updateScriptButton.disabled = true;
        updateScriptButton.textContent = '检查中…';
        status.textContent = '正在检查最新版本…';

        const finish = (message) => {
            updateScriptButton.disabled = false;
            updateScriptButton.textContent = '更新脚本';
            if (message) status.textContent = message;
        };

        GM_xmlhttpRequest({
            method: 'GET',
            url: `${scriptMetaUrl}?t=${Date.now()}`,
            headers: { 'Cache-Control': 'no-cache' },
            timeout: 10000,
            onload: (res) => {
                const match = res.status >= 200 && res.status < 300
                    ? String(res.responseText ?? '').match(/^\/\/\s*@version\s+([^\s]+)/m)
                    : null;
                const remoteVersion = match?.[1]?.trim() ?? '';
                if (!remoteVersion) {
                    window.open(scriptDownloadUrl, '_blank', 'noopener');
                    finish('未能解析远端版本号，已直接打开最新版安装页。');
                    return;
                }
                if (!localScriptVersion || compareScriptVersions(remoteVersion, localScriptVersion) > 0) {
                    window.open(scriptDownloadUrl, '_blank', 'noopener');
                    finish(`发现新版本 v${remoteVersion}，已打开更新安装页。`);
                    return;
                }
                forceReinstallUntil = Date.now() + 8000;
                finish(`当前已是最新版 v${localScriptVersion}（8 秒内再次点击可强制重装）。`);
            },
            onerror: () => {
                window.open(scriptDownloadUrl, '_blank', 'noopener');
                finish('检查版本失败，已直接打开最新版安装页。');
            },
            ontimeout: () => {
                window.open(scriptDownloadUrl, '_blank', 'noopener');
                finish('检查版本超时，已直接打开最新版安装页。');
            }
        });
    });

    GM_addValueChangeListener(storageKey, (_key, _oldValue, _newValue, remote) => {
        if (remote && !panel.hidden) render();
    });
    GM_addValueChangeListener(positionKey, (_key, _oldValue, newValue, remote) => {
        if (!remote) return;
        position = newValue;
        if (!drag?.moved) restorePosition();
    });
    GM_addValueChangeListener(menuKey, (_key, _oldValue, _newValue, remote) => {
        if (remote) refreshSidebar();
    });
    GM_addValueChangeListener(menuFilterKey, (_key, _oldValue, _newValue, remote) => {
        if (remote) refreshSidebar();
    });
    GM_addValueChangeListener(autoSyncConfigKey, (_key, _oldValue, _newValue, remote) => {
        if (remote) updateGitHubControls();
    });
    GM_addValueChangeListener(autoSyncStateKey, (_key, _oldValue, _newValue, remote) => {
        if (remote) updateGitHubControls();
    });
    GM_addValueChangeListener(connectionKey, (_key, _oldValue, _newValue, remote) => {
        if (remote) updateGitHubControls();
    });
})();
