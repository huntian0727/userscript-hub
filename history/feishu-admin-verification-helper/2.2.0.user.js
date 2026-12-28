// ==UserScript==
// @name         飞书管理后台邮箱验证码助手
// @namespace    local.feishu.admin.verification-helper
// @version      2.2.0
// @description  管理后台二次验证邮箱验证码自动获取与填写（纯飞书收件箱直读，按需后台静默打开邮箱取码并自动关闭）；不会自动提交。
// @author       Local Codex
// @match        https://baili-pharm.feishu.cn/admin/*
// @match        https://baili-pharm.feishu.cn/mail
// @match        https://baili-pharm.feishu.cn/mail/*
// @match        https://baili-pharm.feishu.cn/mail?*
// @match        https://baili-pharm.feishu.cn/next/mail*
// @match        https://www.feishu.cn/mail*
// @match        https://mail.feishu.cn/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_openInTab
// @grant        window.close
// @grant        unsafeWindow
// @updateURL   https://huntian0727.github.io/userscript-hub/userscripts/feishu-admin-verification-helper.meta.js
// @downloadURL https://huntian0727.github.io/userscript-hub/userscripts/feishu-admin-verification-helper.user.js
// ==/UserScript==

(function verificationHelperBootstrap() {
    'use strict';
    const VERIFICATION_CONFIG = Object.freeze({
        tenantOrigin: 'https://baili-pharm.feishu.cn',
        mailPath: '/mail',
        mailPollIntervalMs: 600,
        mailDomDebounceMs: 80,
        mailAutoTabScanIntervalMs: 500,
        mailAutoTabMaxLifeMs: 105000,
        mailCacheMaxAgeMs: 15000,
        mailBackgroundRefreshDelayMs: 3000,
        mailRefreshCooldownMs: 6000,
        timeoutMs: 90000,
        mailClockToleranceMs: 30000,
        mailMinuteToleranceMs: 5000,
        autoTabCloseGraceMs: 5000,
        usedCodeTtlMs: 10 * 60 * 1000,
        initialMailWaitMs: 2000,
        mailHeartbeatIntervalMs: 10000,
        mailHeartbeatTtlMs: 90000,
        bridgeChannel: 'feishu-admin-code-helper-v2',
        preferredSenders: Object.freeze(['lark_passport@service.feishu.cn', 'service.feishu.cn']),
        keys: Object.freeze({
            usedCodes: 'verificationUsedCodes',
            mailHeartbeats: 'verificationMailHeartbeats',
            mailEvent: 'verificationMailEvent',
            mailCommand: 'verificationMailCommand',
        }),
    });

    const MAIL_CODE_RE = /(?:验证码|verification\s*code)[^\d]{0,12}(\d{6})(?!\d)/i;
    const MAIL_EXCLUDED_FOLDER_RE = /^(?:trash|spam|junk|draft|drafts|sent|deleted|outbox|已删除|垃圾邮件|垃圾箱|草稿|草稿箱|已发送)$/i;

    function createNonce() {
        return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }

    function safeGmGet(key, fallback) {
        try {
            return typeof GM_getValue === 'function' ? GM_getValue(key, fallback) : fallback;
        } catch {
            return fallback;
        }
    }

    function safeGmSet(key, value) {
        try {
            if (typeof GM_setValue === 'function') GM_setValue(key, value);
        } catch {
            // Ignore storage write errors in restricted frames.
        }
    }

    function safeGmListen(key, handler) {
        try {
            if (typeof GM_addValueChangeListener === 'function') {
                return GM_addValueChangeListener(key, handler);
            }
        } catch {
            // BroadcastChannel / postMessage fallback remains active.
        }
        return null;
    }

    function extractScalarText(value, depth = 0) {
        if (depth > 5 || value == null) return '';
        if (typeof value === 'string') return value.trim();
        if (typeof value === 'number' || typeof value === 'boolean') return String(value);
        if (Array.isArray(value)) {
            return value
                .map(item => extractScalarText(item, depth + 1))
                .filter(Boolean)
                .join(' ')
                .trim();
        }
        if (typeof value === 'object') {
            const parts = [];
            for (const key of ['address', 'email', 'mailAddress', 'mail_address', 'name', 'displayName', 'display_name', 'text', 'value', 'title', 'label']) {
                if (Object.prototype.hasOwnProperty.call(value, key)) {
                    const part = extractScalarText(value[key], depth + 1);
                    if (part) parts.push(part);
                }
            }
            return [...new Set(parts)].join(' ').trim();
        }
        return '';
    }

    function isFeishuSender(sender) {
        const text = String(sender ?? '').toLowerCase();
        if (!text) return false;
        return VERIFICATION_CONFIG.preferredSenders.some(item => text.includes(item))
            || text.includes('feishu.cn')
            || text.includes('larksuite.com')
            || text.includes('飞书')
            || /\bfeishu\b|\blark\b/i.test(text);
    }

    function extractMailVerificationCode(text, sender = '') {
        const normalized = String(text ?? '').replace(/\s+/g, ' ').trim();
        if (!normalized) return '';
        const primary = normalized.match(MAIL_CODE_RE);
        if (primary) return primary[1];
        if (/(?:验证码|verification\s*code)/i.test(normalized)) {
            const nearAfter = normalized.match(/(?:验证码|verification\s*code).{0,40}?(?:^|[^\d])(\d{6})(?!\d)/i);
            if (nearAfter) return nearAfter[1];
            if (isFeishuSender(sender) || /飞书|feishu|lark/i.test(normalized)) {
                const secondary = normalized.match(/(?:^|[^\d])(\d{6})(?!\d)/);
                if (secondary) return secondary[1];
            }
        }
        return '';
    }

    function normalizeMailFolder(rawFolder) {
        if (rawFolder == null) return '';
        if (Array.isArray(rawFolder)) {
            const items = rawFolder.map(item => extractScalarText(item)).filter(Boolean);
            if (items.some(item => /^inbox$|收件箱|^1$/i.test(item))) return 'INBOX';
            const excluded = items.find(item => MAIL_EXCLUDED_FOLDER_RE.test(item));
            return excluded ?? items[0] ?? '';
        }
        const text = extractScalarText(rawFolder);
        if (/^inbox$|收件箱/i.test(text)) return 'INBOX';
        return text;
    }

    function classifyMailPriority({ sender = '', subject = '', snippet = '', folder = '' } = {}) {
        const folderText = normalizeMailFolder(folder);
        if (folderText && MAIL_EXCLUDED_FOLDER_RE.test(folderText)) return 0;
        const senderLower = String(sender ?? '').toLowerCase();
        const combinedText = `${subject ?? ''} ${snippet ?? ''}`;
        if (senderLower.includes('lark_passport@service.feishu.cn')) return 3;
        if (isFeishuSender(senderLower) || /飞书|feishu|lark/i.test(combinedText)) return 2;
        return 1;
    }

    const MAIL_MONTH_MAP = Object.freeze({
        jan: 1, january: 1,
        feb: 2, february: 2,
        mar: 3, march: 3,
        apr: 4, april: 4,
        may: 5,
        jun: 6, june: 6,
        jul: 7, july: 7,
        aug: 8, august: 8,
        sep: 9, sept: 9, september: 9,
        oct: 10, october: 10,
        nov: 11, november: 11,
        dec: 12, december: 12,
    });
    const MAIL_WEEKDAY_MAP = Object.freeze({
        日: 0, 天: 0, sun: 0, sunday: 0,
        一: 1, mon: 1, monday: 1,
        二: 2, tue: 2, tues: 2, tuesday: 2,
        三: 3, wed: 3, wednesday: 3,
        四: 4, thu: 4, thur: 4, thurs: 4, thursday: 4,
        五: 5, fri: 5, friday: 5,
        六: 6, sat: 6, saturday: 6,
    });
    const MAIL_DATE_HINT_RE = /(?:20\d{2}|\d{1,2}\s*[\/\-月]\s*\d{1,2}|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday|yesterday|days?\s*ago|weeks?\s*ago|months?\s*ago|hours?\s*ago)\b|星期[一二三四五六日天]|周[一二三四五六日天]|前天|大前天|昨天|昨日|天前|周前|月前|小时前)/i;

    function parseMailTimestamp(value, now = Date.now()) {
        if (value == null || value === '') return null;
        if (typeof value === 'number' && Number.isFinite(value)) {
            if (value <= 0) return null;
            const ms = value < 1e11 ? value * 1000 : value;
            return ms > 946684800000 ? { receivedAt: ms, receivedAtUpperBound: ms, exact: true, hasDate: true, dateOnly: false } : null;
        }
        if (value instanceof Date) {
            const ms = value.getTime();
            return Number.isFinite(ms) ? { receivedAt: ms, receivedAtUpperBound: ms, exact: true, hasDate: true, dateOnly: false } : null;
        }
        if (typeof value === 'object') {
            for (const key of ['timestamp', 'time', 'value', 'text', 'date', 'ms', 'seconds']) {
                if (Object.prototype.hasOwnProperty.call(value, key)) {
                    const parsed = parseMailTimestamp(value[key], now);
                    if (parsed) return parsed;
                }
            }
            return null;
        }

        const raw = String(value).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
        if (!raw) return null;
        if (/^\d{10,13}$/.test(raw)) return parseMailTimestamp(Number(raw), now);

        if (/^(?:刚刚|just\s*now)$/i.test(raw)) {
            return { receivedAt: now, receivedAtUpperBound: now, exact: false, hasDate: false, dateOnly: false };
        }
        const secAgo = raw.match(/^(\d{1,3})\s*(?:秒前|secs?\s*ago|seconds?\s*ago)$/i);
        if (secAgo) {
            const ms = now - Number(secAgo[1]) * 1000;
            return { receivedAt: ms, receivedAtUpperBound: ms + 1999, exact: false, hasDate: false, dateOnly: false };
        }
        const minAgo = raw.match(/^(\d{1,3})\s*(?:分钟前|mins?\s*ago|minutes?\s*ago)$/i);
        if (minAgo) {
            const mins = Number(minAgo[1]);
            const ms = now - mins * 60000;
            const upper = now - Math.max(0, mins - 1) * 60000;
            return { receivedAt: ms, receivedAtUpperBound: upper, exact: false, hasDate: false, dateOnly: false };
        }
        const hourAgo = raw.match(/^(\d{1,3})\s*(?:个?小时前|hrs?\s*ago|hours?\s*ago)$/i);
        if (hourAgo) {
            const hours = Number(hourAgo[1]);
            const ms = now - hours * 3600000;
            const upper = now - Math.max(0, hours - 1) * 3600000;
            return { receivedAt: ms, receivedAtUpperBound: upper, exact: false, hasDate: true, dateOnly: false };
        }
        const nowDate = new Date(now);
        const buildLocal = (year, month, day, hour, minute, second, hasSeconds, hasDate = true, dateOnly = false) => {
            if (month < 1 || month > 12 || day < 1 || day > 31) return null;
            if (dateOnly) {
                const startMs = new Date(year, month - 1, day, 0, 0, 0, 0).getTime();
                const endMs = new Date(year, month - 1, day, 23, 59, 59, 999).getTime();
                if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
                return { receivedAt: startMs, receivedAtUpperBound: endMs, exact: false, hasDate: true, dateOnly: true };
            }
            if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) return null;
            const dt = new Date(year, month - 1, day, hour, minute, second, 0);
            if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) return null;
            const ms = dt.getTime();
            if (!Number.isFinite(ms)) return null;
            return {
                receivedAt: ms,
                receivedAtUpperBound: hasSeconds ? ms : ms + 59999,
                exact: hasSeconds,
                hasDate,
                dateOnly: false,
            };
        };

        const daysAgo = raw.match(/^(\d{1,3})\s*(?:天前|days?\s*ago)$/i);
        if (daysAgo) {
            const base = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - Number(daysAgo[1]));
            return buildLocal(base.getFullYear(), base.getMonth() + 1, base.getDate(), 0, 0, 0, false, true, true);
        }
        const weeksAgo = raw.match(/^(\d{1,3})\s*(?:周前|weeks?\s*ago)$/i);
        if (weeksAgo) {
            const base = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - Number(weeksAgo[1]) * 7);
            return buildLocal(base.getFullYear(), base.getMonth() + 1, base.getDate(), 0, 0, 0, false, true, true);
        }
        const monthsAgo = raw.match(/^(\d{1,3})\s*(?:个?月前|months?\s*ago)$/i);
        if (monthsAgo) {
            const base = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - Number(monthsAgo[1]) * 30);
            return buildLocal(base.getFullYear(), base.getMonth() + 1, base.getDate(), 0, 0, 0, false, true, true);
        }

        const adjustHour = (hour, meridiem) => {
            if (!meridiem) return hour;
            const token = meridiem.toLowerCase();
            if ((token === 'pm' || token === '下午' || token === '晚上') && hour < 12) return hour + 12;
            if ((token === 'am' || token === '上午' || token === '凌晨') && hour === 12) return 0;
            return hour;
        };

        const extractClock = text => {
            const match = String(text ?? '').match(/(?:(上午|下午|晚上|凌晨)\s*)?(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?/i);
            if (!match) return null;
            const hour = adjustHour(Number(match[2]), match[1] || match[5]);
            const minute = Number(match[3]);
            const hasSeconds = match[4] != null;
            const second = hasSeconds ? Number(match[4]) : 0;
            if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) return null;
            return { hour, minute, second, hasSeconds };
        };

        // Relative day words with optional time (handles 今天/昨天/前天/大前天/today/yesterday/day before yesterday).
        const relDayMatch = raw.match(/^(大前天|前天|昨天|昨日|今天|今日|day\s+before\s+yesterday|yesterday|today)(?:[\s,，·]+(.*))?$/i);
        if (relDayMatch) {
            const word = relDayMatch[1].toLowerCase().replace(/\s+/g, ' ');
            const offset = word === '大前天' ? 3
                : (word === '前天' || word === 'day before yesterday') ? 2
                : (word === '昨天' || word === '昨日' || word === 'yesterday') ? 1 : 0;
            const base = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - offset);
            const clock = relDayMatch[2] ? extractClock(relDayMatch[2]) : null;
            if (clock) {
                return buildLocal(base.getFullYear(), base.getMonth() + 1, base.getDate(), clock.hour, clock.minute, clock.second, clock.hasSeconds, true, false);
            }
            if (!relDayMatch[2]) {
                return buildLocal(base.getFullYear(), base.getMonth() + 1, base.getDate(), 0, 0, 0, false, true, true);
            }
        }

        // Preserve timezone-aware ISO / RFC 2822 strings via Date.parse when Z or +/-HH:MM is present.
        if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw) && /20\d{2}/.test(raw) && /\d{1,2}:\d{2}/.test(raw)) {
            const parsedIso = Date.parse(raw);
            if (Number.isFinite(parsedIso)) {
                return { receivedAt: parsedIso, receivedAtUpperBound: parsedIso, exact: true, hasDate: true, dateOnly: false };
            }
        }

        // YYYY/MM/DD, YYYY-MM-DD, YYYY.MM.DD, YYYY年MM月DD日 with optional time.
        const fullDate = raw.match(
            /(20\d{2})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?(?:(?:[T\s,，]+(?:[(（]?(?:星期|周)[一二三四五六日天][)）]?\s*)?|\s*[(（](?:星期|周)[一二三四五六日天][)）]\s*)(?:(上午|下午|晚上|凌晨)\s*)?(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?)?/i
        );
        if (fullDate) {
            const year = Number(fullDate[1]);
            const month = Number(fullDate[2]);
            const day = Number(fullDate[3]);
            if (fullDate[5] != null) {
                const hour = adjustHour(Number(fullDate[5]), fullDate[4] || fullDate[8]);
                const minute = Number(fullDate[6]);
                const hasSeconds = fullDate[7] != null;
                const second = hasSeconds ? Number(fullDate[7]) : 0;
                return buildLocal(year, month, day, hour, minute, second, hasSeconds, true, false);
            }
            return buildLocal(year, month, day, 0, 0, 0, false, true, true);
        }

        // MM/DD/YYYY or DD/MM/YYYY with optional time (e.g. "12/26/2026, 5:05 PM").
        const slashFullDate = raw.match(
            /(?:^|[^\d])(\d{1,2})[\/\-](\d{1,2})[\/\-](20\d{2})(?:[\s,，]+(?:(上午|下午|晚上|凌晨)\s*)?(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?)?(?=$|[^\d])/i
        );
        if (slashFullDate) {
            let month = Number(slashFullDate[1]);
            let day = Number(slashFullDate[2]);
            const year = Number(slashFullDate[3]);
            if (month > 12 && day <= 12) [month, day] = [day, month];
            if (slashFullDate[5] != null) {
                const hour = adjustHour(Number(slashFullDate[5]), slashFullDate[4] || slashFullDate[8]);
                const minute = Number(slashFullDate[6]);
                const hasSeconds = slashFullDate[7] != null;
                const second = hasSeconds ? Number(slashFullDate[7]) : 0;
                return buildLocal(year, month, day, hour, minute, second, hasSeconds, true, false);
            }
            return buildLocal(year, month, day, 0, 0, 0, false, true, true);
        }

        // English month names: "Dec 26", "Dec 26, 2026 5:05 PM", "26 Dec 2026 17:05", "Sat, Dec 26, 17:05".
        const monthNamesPattern = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
        const enMonthDay = raw.match(new RegExp(`\\b(${monthNamesPattern})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:[,\\s]+(20\\d{2}))?(?:[\\s,，]+(.+))?$`, 'i'));
        const enDayMonth = !enMonthDay ? raw.match(new RegExp(`(?:^|[^\\d])(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNamesPattern})\\.?(?:[,\\s]+(20\\d{2}))?(?:[\\s,，]+(.+))?$`, 'i')) : null;
        if (enMonthDay || enDayMonth) {
            const monthKey = (enMonthDay ? enMonthDay[1] : enDayMonth[2]).toLowerCase();
            const month = MAIL_MONTH_MAP[monthKey];
            const day = Number(enMonthDay ? enMonthDay[2] : enDayMonth[1]);
            const explicitYear = enMonthDay ? enMonthDay[3] : enDayMonth[3];
            const rest = enMonthDay ? enMonthDay[4] : enDayMonth[4];
            if (month && day >= 1 && day <= 31) {
                const year = explicitYear ? Number(explicitYear) : nowDate.getFullYear();
                const clock = rest ? extractClock(rest) : null;
                let candidate = clock
                    ? buildLocal(year, month, day, clock.hour, clock.minute, clock.second, clock.hasSeconds, true, false)
                    : buildLocal(year, month, day, 0, 0, 0, false, true, true);
                if (!explicitYear && candidate && candidate.receivedAt > now + 86400000) {
                    candidate = clock
                        ? buildLocal(year - 1, month, day, clock.hour, clock.minute, clock.second, clock.hasSeconds, true, false)
                        : buildLocal(year - 1, month, day, 0, 0, 0, false, true, true);
                }
                if (candidate) return candidate;
            }
        }

        // Numeric/Chinese month-day with optional time (handles "12月26日", "12/26", "12-26", "12月26日(周六) 17:05").
        const monthDayTime = raw.match(
            /(?:^|[^\d])(\d{1,2})[\/\-月](\d{1,2})(日)?(?:(?:[\s,，]+(?:[(（]?(?:星期|周)[一二三四五六日天][)）]?\s*)?|\s*[(（](?:星期|周)[一二三四五六日天][)）]\s*)(?:(上午|下午|晚上|凌晨)\s*)?(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?)?(?=$|[^\d\/\-])/i
        );
        if (monthDayTime) {
            const month = Number(monthDayTime[1]);
            const day = Number(monthDayTime[2]);
            const isCnDate = Boolean(monthDayTime[3]) || raw.includes('月');
            const hasTime = monthDayTime[5] != null;
            if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && (isCnDate || hasTime || /^\d{1,2}[\/\-]\d{1,2}$/.test(raw))) {
                const year = nowDate.getFullYear();
                if (hasTime) {
                    const hour = adjustHour(Number(monthDayTime[5]), monthDayTime[4] || monthDayTime[8]);
                    const minute = Number(monthDayTime[6]);
                    const hasSeconds = monthDayTime[7] != null;
                    const second = hasSeconds ? Number(monthDayTime[7]) : 0;
                    let candidate = buildLocal(year, month, day, hour, minute, second, hasSeconds, true, false);
                    if (candidate && candidate.receivedAt > now + 86400000) {
                        candidate = buildLocal(year - 1, month, day, hour, minute, second, hasSeconds, true, false);
                    }
                    if (candidate) return candidate;
                } else {
                    let candidate = buildLocal(year, month, day, 0, 0, 0, false, true, true);
                    if (candidate && candidate.receivedAt > now + 86400000) {
                        candidate = buildLocal(year - 1, month, day, 0, 0, 0, false, true, true);
                    }
                    if (candidate) return candidate;
                }
            }
        }

        // Weekday with optional time (e.g. "周六 17:05", "星期六", "Sat 17:05", "Sat, 5:05 PM").
        const weekdayMatch = raw.match(/^(?:(?:星期|周)([一二三四五六日天])|(mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\.?)(?:[\s,，·]+(.*))?$/i);
        if (weekdayMatch) {
            const targetToken = (weekdayMatch[1] || weekdayMatch[2]).toLowerCase();
            const targetDay = MAIL_WEEKDAY_MAP[targetToken];
            if (targetDay != null) {
                const diff = (nowDate.getDay() - targetDay + 7) % 7;
                const base = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - diff);
                const clock = weekdayMatch[3] ? extractClock(weekdayMatch[3]) : null;
                if (clock) {
                    let candidate = buildLocal(base.getFullYear(), base.getMonth() + 1, base.getDate(), clock.hour, clock.minute, clock.second, clock.hasSeconds, true, false);
                    if (candidate && candidate.receivedAt > now + 5 * 60 * 1000) {
                        base.setDate(base.getDate() - 7);
                        candidate = buildLocal(base.getFullYear(), base.getMonth() + 1, base.getDate(), clock.hour, clock.minute, clock.second, clock.hasSeconds, true, false);
                    }
                    if (candidate) return candidate;
                } else if (!weekdayMatch[3]) {
                    return buildLocal(base.getFullYear(), base.getMonth() + 1, base.getDate(), 0, 0, 0, false, true, true);
                }
            }
        }

        // Bare clock time ONLY when the string contains no date/month/weekday/relative-day token.
        if (!MAIL_DATE_HINT_RE.test(raw)) {
            const dayClock = raw.match(
                /^(?:(上午|下午|晚上|凌晨)\s*)?(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?$/i
            );
            if (dayClock) {
                const hour = adjustHour(Number(dayClock[2]), dayClock[1] || dayClock[5]);
                const minute = Number(dayClock[3]);
                const hasSeconds = dayClock[4] != null;
                const second = hasSeconds ? Number(dayClock[4]) : 0;
                const base = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
                let candidate = buildLocal(base.getFullYear(), base.getMonth() + 1, base.getDate(), hour, minute, second, hasSeconds, false, false);
                if (candidate && candidate.receivedAt > now + 12 * 3600 * 1000) {
                    base.setDate(base.getDate() - 1);
                    candidate = buildLocal(base.getFullYear(), base.getMonth() + 1, base.getDate(), hour, minute, second, hasSeconds, true, false);
                }
                return candidate;
            }
        }

        const isoFallback = Date.parse(raw);
        if (Number.isFinite(isoFallback) && /\d{1,2}:\d{2}/.test(raw)) {
            const hasSeconds = /:\d{2}:\d{2}/.test(raw);
            return {
                receivedAt: isoFallback,
                receivedAtUpperBound: hasSeconds ? isoFallback : isoFallback + 59999,
                exact: hasSeconds,
                hasDate: true,
                dateOnly: false,
            };
        }
        return null;
    }

    function normalizeMailRecord(record, now = Date.now()) {
        if (!record || typeof record !== 'object') return null;
        const sender = extractScalarText(record.sender ?? record.from ?? '');
        const subject = extractScalarText(record.subject ?? record.title ?? '');
        const snippet = extractScalarText(record.snippet ?? record.summary ?? '');
        const folder = normalizeMailFolder(record.folder ?? record.labels ?? '');
        const code = /^\d{6}$/.test(String(record.code ?? '').trim())
            ? String(record.code).trim()
            : extractMailVerificationCode(`${subject} ${snippet}`, sender);
        if (!/^\d{6}$/.test(code)) return null;

        const priority = Number.isFinite(record.priority)
            ? record.priority
            : classifyMailPriority({ sender, subject, snippet, folder });
        if (priority <= 0) return null;

        let receivedAt = Number.isFinite(record.receivedAt) ? record.receivedAt : NaN;
        let receivedAtUpperBound = Number.isFinite(record.receivedAtUpperBound) ? record.receivedAtUpperBound : receivedAt;
        let exact = typeof record.exact === 'boolean'
            ? record.exact
            : (Number.isFinite(receivedAt) && receivedAtUpperBound === receivedAt);
        let hasDate = typeof record.hasDate === 'boolean' ? record.hasDate : false;
        let dateOnly = typeof record.dateOnly === 'boolean' ? record.dateOnly : false;
        if (!Number.isFinite(receivedAt)) {
            const parsed = parseMailTimestamp(record.rawTime ?? record.receivedAt ?? record.createTime, now);
            if (parsed) {
                receivedAt = parsed.receivedAt;
                receivedAtUpperBound = parsed.receivedAtUpperBound;
                exact = parsed.exact === true;
                hasDate = parsed.hasDate === true;
                dateOnly = parsed.dateOnly === true;
            }
        }
        const firstSeenAt = Number.isFinite(record.firstSeenAt) ? record.firstSeenAt : NaN;
        const observedAfterBoot = record.observedAfterBoot === true;
        const listOrder = Number.isFinite(record.listOrder) ? record.listOrder : Number.MAX_SAFE_INTEGER;
        return {
            code,
            sender,
            subject,
            folder,
            priority,
            receivedAt,
            receivedAtUpperBound,
            exact,
            hasDate,
            dateOnly,
            firstSeenAt,
            observedAfterBoot,
            listOrder,
            transport: String(record.transport ?? 'mail'),
            messageId: String(record.messageId ?? ''),
        };
    }

    function mailKey(record) {
        const minute = Number.isFinite(record.receivedAt) ? Math.floor(record.receivedAt / 60000) : 'unknown';
        return [record.messageId || '', minute, record.code].join('|');
    }

    function createMailRequest(requestTime, snapshot) {
        const baseline = new Set();
        if (snapshot?.publishedAt <= requestTime && requestTime - snapshot.publishedAt < VERIFICATION_CONFIG.usedCodeTtlMs
            && Array.isArray(snapshot.records)) {
            for (const record of snapshot.records) baseline.add(mailKey(record));
        }
        return { requestTime, baseline, initial: null, waitUntil: 0, attempted: new Set() };
    }

    function chooseRequestMail(request, records, used, now = Date.now()) {
        const { requestTime, baseline, attempted } = request;
        if (now - requestTime >= VERIFICATION_CONFIG.usedCodeTtlMs) return { hint: '本次请求已满10分钟，请在飞书弹窗重新发码' };
        const list = records.map(r => normalizeMailRecord(r, now)).filter(Boolean);
        for (const r of list) {
            if (r.firstSeenAt < requestTime) baseline.add(mailKey(r));
        }
        if (!request.initial && list.length) {
            request.initial = new Set(list.map(mailKey));
            request.waitUntil = now + VERIFICATION_CONFIG.initialMailWaitMs;
        }
        if (!list.length) return { hint: '' };
        // Never fall through to an older row when the newest one has been tried.
        const record = selectNewestValidMailRecord(list, requestTime, new Set(), VERIFICATION_CONFIG.mailClockToleranceMs, now);
        if (!record) return { hint: '尚无符合本次发码时间的邮件' };
        const key = mailKey(record);
        if (baseline.has(key)) return { hint: '最新邮件在发码前已存在，等待新邮件' };
        if (attempted.has(key) || used.has(key)) return { hint: '最新邮件已尝试填写，等待新邮件' };
        // Never trust an untimestamped or date-only email from the initial inbox batch just because 2s elapsed.
        if ((!Number.isFinite(record.receivedAt) || record.dateOnly) && request.initial.has(key)) {
            return { hint: '最新邮件缺少精确时间且已在首批列表中，等待新邮件' };
        }
        if (request.initial.has(key) && !(record.exact && record.receivedAt >= requestTime)
            && now < request.waitUntil) return { hint: '正在确认首批邮件是否有更新' };
        return { record, hint: '' };
    }

    function pruneUsedCodes(entries, now = Date.now(), ttlMs = VERIFICATION_CONFIG.usedCodeTtlMs) {
        const source = Array.isArray(entries) ? entries : [];
        const keep = [];
        const seen = new Set();
        for (const item of source) {
            const code = String(item?.code ?? '').trim();
            const usedAt = Number(item?.usedAt);
            if (!/^\d{6}$/.test(code) || !Number.isFinite(usedAt)) continue;
            const key = item.key || code;
            if (now - usedAt >= ttlMs || seen.has(key)) continue;
            seen.add(key);
            keep.push(item.key ? { key, code, usedAt } : { code, usedAt });
        }
        return keep.slice(-50);
    }

    function selectNewestValidMailRecord(
        records,
        requestTime,
        usedCodes = new Set(),
        toleranceMs = VERIFICATION_CONFIG.mailClockToleranceMs,
        now = Date.now(),
        minuteToleranceMs = VERIFICATION_CONFIG.mailMinuteToleranceMs
    ) {
        const excluded = usedCodes instanceof Set ? usedCodes : new Set(usedCodes ?? []);
        const normalized = (Array.isArray(records) ? records : [])
            .map((item, idx) => normalizeMailRecord(
                item && typeof item === 'object' && !Number.isFinite(item.listOrder)
                    ? { ...item, listOrder: idx }
                    : item,
                now
            ))
            .filter(Boolean)
            .filter(record => !excluded.has(record.code))
            .filter(record => {
                if (Number.isFinite(record.receivedAt) && Number.isFinite(record.receivedAtUpperBound)) {
                    // Minute-only DOM times (e.g. "09:33") already span +59.999s; avoid stacking another 30s backward window.
                    const effectiveTolerance = record.exact ? toleranceMs : Math.min(toleranceMs, minuteToleranceMs);
                    if (record.receivedAtUpperBound < requestTime - effectiveTolerance) return false;
                    if (record.receivedAt > now + 5 * 60 * 1000) return false;
                    if (Number.isFinite(record.firstSeenAt)
                        && !record.observedAfterBoot
                        && record.firstSeenAt < requestTime - effectiveTolerance) {
                        return false;
                    }
                    return true;
                }
                return record.observedAfterBoot
                    && Number.isFinite(record.firstSeenAt)
                    && record.firstSeenAt >= requestTime - 15000;
            });

        normalized.sort((a, b) => {
            const aTime = Number.isFinite(a.receivedAt) ? a.receivedAt : a.firstSeenAt;
            const bTime = Number.isFinite(b.receivedAt) ? b.receivedAt : b.firstSeenAt;
            if (bTime !== aTime) return bTime - aTime;
            if (!a.exact && !b.exact && a.listOrder !== b.listOrder) return a.listOrder - b.listOrder;
            if (b.priority !== a.priority) return b.priority - a.priority;
            return a.listOrder - b.listOrder;
        });
        return normalized[0] ?? null;
    }

    function findNativeValueSetter(input) {
        let prototype = input;
        while (prototype) {
            const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
            if (descriptor?.set) return descriptor.set;
            prototype = Object.getPrototypeOf(prototype);
        }
        return null;
    }

    function setSingleDigitInput(input, digit) {
        const View = input.ownerDocument?.defaultView ?? globalThis;
        const doc = input.ownerDocument;
        if (doc?.activeElement !== input) input.focus?.();
        if (input.disabled || input.readOnly || input.isConnected === false || input.value) return;
        // Let the browser deliver a single edit to the focused control.
        if (doc?.activeElement === input && typeof doc.execCommand === 'function') {
            let edited = false;
            const onInput = () => { edited = true; };
            input.addEventListener?.('input', onInput, true);
            try {
                if (doc.execCommand('insertText', false, digit)) return;
            } catch {
                // Some engines do not support insertText on tel controls.
            } finally {
                input.removeEventListener?.('input', onInput, true);
            }
            if (edited || input.value || doc.activeElement !== input || input.isConnected === false) return;
        }
        const setter = findNativeValueSetter(input);
        if (setter) setter.call(input, digit);
        else input.value = digit;
        const InputEventCtor = View.InputEvent ?? View.Event;
        input.dispatchEvent?.(new InputEventCtor('input', {
            data: digit,
            inputType: 'insertText',
            bubbles: true,
            composed: true,
        }));
    }

    function fillCodeInputs(inputs, code) {
        if (!Array.isArray(inputs) || ![1, 6].includes(inputs.length) || !/^\d{6}$/.test(code)) return false;
        if (inputs.length === 1) {
            const input = inputs[0];
            const View = input.ownerDocument?.defaultView ?? globalThis;
            input.focus?.();
            input.select?.();
            try {
                if (input.ownerDocument?.execCommand?.('insertText', false, code) === true) {
                    return true;
                }
            } catch {
                // Fall back to the native value setter for ordinary aggregate inputs.
            }
            const setter = findNativeValueSetter(input);
            if (setter) setter.call(input, code);
            else input.value = code;
            const InputEventCtor = View.InputEvent ?? View.Event;
            input.dispatchEvent?.(new InputEventCtor('input', {
                data: code,
                inputType: 'insertText',
                bubbles: true,
                composed: true,
            }));
            input.dispatchEvent?.(new View.Event('change', { bubbles: true, composed: true }));
            input.blur?.();
            return String(input.value) === code;
        }
        const digits = code.split('');
        for (let index = 0; index < inputs.length; index += 1) {
            setSingleDigitInput(inputs[index], digits[index]);
        }
        return inputs.every((input, index) => String(input.value) === digits[index]);
    }

    async function fillCodeInputsAsync(inputs, code, stepDelayMs = 35, enableWaitMs = 400, currentInputs = () => inputs) {
        if (!Array.isArray(inputs) || ![1, 6].includes(inputs.length) || !/^\d{6}$/.test(code)) return false;
        if (inputs.length === 1) return fillCodeInputs(inputs, code);
        const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
        const matches = (boxes, count) => boxes.length === 6 && boxes.every((box, i) =>
            box.isConnected !== false && String(box.value ?? '') === (i < count ? code[i] : ''));
        for (let index = 0; index < 6; index += 1) {
            const deadline = Date.now() + enableWaitMs;
            let boxes = currentInputs();
            while (matches(boxes, index) && (boxes[index].disabled || boxes[index].readOnly)) {
                if (Date.now() >= deadline) return false;
                await sleep(15);
                boxes = currentInputs();
            }
            if (!matches(boxes, index)) return false;
            setSingleDigitInput(boxes[index], code[index]);
            await sleep(index === 5 ? Math.max(150, stepDelayMs) : stepDelayMs);
            if (!matches(currentInputs(), index + 1)) return false;
        }
        return true;
    }

    function selectVerificationInputs(scopedInputs, allInputs = []) {
        const sortByPosition = inputs => inputs.sort((a, b) => {
            const aRect = a.getBoundingClientRect();
            const bRect = b.getBoundingClientRect();
            return Math.abs(aRect.top - bRect.top) > 8 ? aRect.top - bRect.top : aRect.left - bRect.left;
        });
        const visibleAnyState = inputs => sortByPosition(
            [...(inputs ?? [])].filter(input => {
                const rect = input?.getBoundingClientRect?.();
                return rect && rect.width > 0 && rect.height > 0 && input.type !== 'hidden';
            })
        );
        const visible = inputs => visibleAnyState(inputs).filter(input => !input.disabled);

        const choose = inputs => {
            const rawCandidates = [...(inputs ?? [])]
                .filter(input => input && !input.disabled && input.type !== 'hidden');
            const aggregate = rawCandidates.find(input => (
                input.autocomplete === 'one-time-code'
                || Number(input.maxLength) >= 6
            ));
            if (aggregate) return [aggregate];
            const candidates = visible(rawCandidates);
            const movingFeishuInput = candidates.length === 1 && candidates.find(input => (
                /code(?:_|-)box(?:_|-)input/i.test(`${input.name ?? ''} ${input.className ?? ''}`)
                && Number(input.maxLength) !== 1
            ));
            if (movingFeishuInput) return [movingFeishuInput];
            if (candidates.length === 6) return candidates;
            const singleCharacter = candidates.filter(input => (
                input.maxLength === 1
                || input.inputMode === 'numeric'
                || input.autocomplete === 'one-time-code'
            ));
            return singleCharacter.length >= 6 ? singleCharacter.slice(-6) : [];
        };

        // Feishu's 6-box OTP keeps boxes 2-6 disabled until the previous digit is typed.
        // Include disabled exact controls so we select all 6 progressive boxes instead of only box 1.
        const exactFeishuInputs = visibleAnyState(allInputs).filter(input => (
            String(input.type ?? '').toLowerCase() === 'tel'
            && input.name === 'code_box_input_item'
            && (input.classList?.contains?.('base-code-box-input')
                || String(input.className ?? '').split(/\s+/).includes('base-code-box-input'))
        ));
        if (exactFeishuInputs.length >= 6) {
            const lastSix = exactFeishuInputs.slice(-6);
            if (lastSix.some(input => !input.disabled)) return lastSix;
        }
        if (exactFeishuInputs.length === 1 && !exactFeishuInputs[0].disabled) return exactFeishuInputs;

        const namedCodeInputs = visibleAnyState(allInputs).filter(input => input.name === 'code_box_input_item');
        if (namedCodeInputs.length >= 6) {
            const lastSix = namedCodeInputs.slice(-6);
            if (lastSix.some(input => !input.disabled)) return lastSix;
        }
        if (namedCodeInputs.length === 1 && !namedCodeInputs[0].disabled) return namedCodeInputs;

        const scoped = choose(scopedInputs);
        return [1, 6].includes(scoped.length) ? scoped : choose(allInputs);
    }

    class VerificationTaskGate {
        constructor() {
            this.generation = 0;
        }
        start() {
            this.generation += 1;
            return this.generation;
        }
        cancel() {
            this.generation += 1;
        }
        isActive(token) {
            return token === this.generation;
        }
    }

    function extractMailRecordsFromPlainText(text, now = Date.now()) {
        const rawText = String(text ?? '');
        if (!rawText || !/(?:验证码|verification\s*code)/i.test(rawText)) return [];
        const lines = rawText
            .split(/\r?\n/)
            .map(line => line.replace(/\s+/g, ' ').trim())
            .filter(Boolean);
        const records = [];
        for (let i = 0; i < lines.length; i += 1) {
            const line = lines[i];
            const code = extractMailVerificationCode(line);
            if (!code) continue;
            const prevWindow = lines.slice(Math.max(0, i - 3), i);
            const nextWindow = lines.slice(i + 1, Math.min(lines.length, i + 3));
            let bestTime = null;
            for (const candidateLine of [...prevWindow].reverse().concat(nextWindow)) {
                if (candidateLine.length > 64) continue;
                const parsed = parseMailTimestamp(candidateLine, now);
                if (!parsed) continue;
                if (!bestTime || (parsed.hasDate && !bestTime.hasDate) || (parsed.hasDate === bestTime.hasDate && parsed.exact && !bestTime.exact)) {
                    bestTime = parsed;
                }
                if (bestTime.hasDate && bestTime.exact) break;
            }
            const sender = prevWindow.join(' ').slice(0, 160);
            const record = normalizeMailRecord({
                code,
                sender,
                subject: line.slice(0, 200),
                snippet: nextWindow.join(' ').slice(0, 200),
                folder: 'INBOX',
                receivedAt: bestTime?.receivedAt,
                receivedAtUpperBound: bestTime?.receivedAtUpperBound,
                exact: bestTime?.exact,
                hasDate: bestTime?.hasDate,
                dateOnly: bestTime?.dateOnly,
                listOrder: records.length,
                transport: 'mail-text',
            }, now);
            if (record) records.push(record);
        }
        const deduped = new Map();
        for (const record of records) {
            const existing = deduped.get(record.code);
            const existingScore = (Number.isFinite(existing?.receivedAt) ? 10 : 0) + (existing?.priority ?? 0);
            const nextScore = (Number.isFinite(record.receivedAt) ? 10 : 0) + record.priority;
            if (!existing || nextScore > existingScore) deduped.set(record.code, record);
        }
        return [...deduped.values()];
    }

    const verificationCore = {
        VERIFICATION_CONFIG,
        VerificationTaskGate,
        extractMailVerificationCode,
        classifyMailPriority,
        parseMailTimestamp,
        normalizeMailRecord,
        pruneUsedCodes,
        createMailRequest,
        chooseRequestMail,
        mailKey,
        selectNewestValidMailRecord,
        extractMailRecordsFromPlainText,
        fillCodeInputs,
        fillCodeInputsAsync,
        selectVerificationInputs,
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = verificationCore;
    if (typeof globalThis !== 'undefined') globalThis.__FeishuVerificationHelperCore = verificationCore;
    try {
        if (typeof unsafeWindow !== 'undefined') unsafeWindow.__FeishuVerificationHelperCore = verificationCore;
    } catch {}
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    function isVerificationMailPage() {
        const { origin, pathname } = location;
        if (origin === VERIFICATION_CONFIG.tenantOrigin) {
            return pathname === '/mail'
                || pathname.startsWith('/mail/')
                || pathname === '/next/mail'
                || pathname.startsWith('/next/mail/');
        }
        if (origin === 'https://www.feishu.cn') {
            return pathname === '/mail' || pathname.startsWith('/mail/');
        }
        return origin === 'https://mail.feishu.cn';
    }

    function createVerificationBroadcast() {
        try {
            return new BroadcastChannel(VERIFICATION_CONFIG.bridgeChannel);
        } catch {
            return null;
        }
    }

    function installVerificationMailBridge() {
        const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
        const broadcast = createVerificationBroadcast();
        const tabId = `mail-${createNonce()}`;
        const isTopWindow = window.top === window;
        const initialParams = new URLSearchParams(location.search);
        const isAutoMailTab = isTopWindow && initialParams.get('fh_mail_auto') === '1';
        const autoMailSessionId = isAutoMailTab ? (initialParams.get('fh_session') || '') : '';
        function isBetterTimestamp(next, current) {
            if (!next) return false;
            if (!current) return true;
            const rank = item => (item.hasDate ? 2 : 0) + (item.exact ? 2 : (item.dateOnly ? 0 : 1));
            return rank(next) > rank(current);
        }

        const bootStartedAt = Date.now();
        const bootSettledAt = bootStartedAt + 4000;
        let firstNonEmptyMailAt = 0;
        const domSeenAt = new Map();
        const isAfterInitialDomSettle = now => now > bootSettledAt && firstNonEmptyMailAt > 0 && now - firstNonEmptyMailAt > 2500;
        let lastPublishedSignature = '';
        let lastRefreshClickAt = 0;
        let lastHeartbeatAt = 0;

        function isExcludedMailView() {
            const pathAndHash = `${location.pathname} ${location.hash}`.toLowerCase();
            return /\/(?:trash|spam|junk|draft|drafts|sent)(?:[/?#]|$)/.test(pathAndHash);
        }

        function updateHeartbeat(force = false) {
            const now = Date.now();
            if (!force && now - lastHeartbeatAt < 5000) return;
            lastHeartbeatAt = now;
            const raw = safeGmGet(VERIFICATION_CONFIG.keys.mailHeartbeats, {});
            const next = {};
            if (raw && typeof raw === 'object') {
                for (const [id, entry] of Object.entries(raw)) {
                    if (entry && now - Number(entry.updatedAt) < VERIFICATION_CONFIG.mailHeartbeatTtlMs + 30000) {
                        next[id] = entry;
                    }
                }
            }
            next[tabId] = {
                tabId,
                isTopWindow,
                isAutoTab: isAutoMailTab,
                sessionId: autoMailSessionId,
                url: location.href,
                updatedAt: now,
            };
            const trimmedEntries = Object.entries(next)
                .sort((a, b) => Number(b[1].updatedAt) - Number(a[1].updatedAt))
                .slice(0, 8);
            safeGmSet(VERIFICATION_CONFIG.keys.mailHeartbeats, Object.fromEntries(trimmedEntries));
        }

        function removeHeartbeat() {
            const raw = safeGmGet(VERIFICATION_CONFIG.keys.mailHeartbeats, {});
            if (!raw || typeof raw !== 'object' || !raw[tabId]) return;
            const next = { ...raw };
            delete next[tabId];
            safeGmSet(VERIFICATION_CONFIG.keys.mailHeartbeats, next);
        }

        function closeSelfIfAutoTab(targetSessionId = '') {
            if (!isAutoMailTab) return;
            if (targetSessionId && autoMailSessionId && targetSessionId !== autoMailSessionId) return;
            removeHeartbeat();
            try { window.close(); } catch {}
        }

        function collectCandidateMailElements(targetDoc) {
            const matched = new Set();
            const keywordRe = /(?:验证码|verification\s*code)/i;
            const root = targetDoc.body;
            if (!root) return [];

            // Fast path: TreeWalker over text nodes avoids calling getBoundingClientRect on thousands of unrelated nodes.
            try {
                const walker = targetDoc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
                let textNode;
                let visited = 0;
                while ((textNode = walker.nextNode()) && visited < 20000 && matched.size < 160) {
                    visited += 1;
                    const value = textNode.nodeValue;
                    if (!value || value.length < 3 || value.length > 400 || !keywordRe.test(value)) continue;
                    let el = textNode.parentElement;
                    if (!el) continue;
                    // If the 6-digit code sits in a sibling span right next to the keyword, step up 1-2 levels.
                    if (!/\d{6}/.test(el.textContent ?? '') && el.parentElement && (el.parentElement.textContent ?? '').length <= 360) {
                        el = el.parentElement;
                    }
                    matched.add(el);
                }
            } catch {
                // Fallback below covers environments without TreeWalker.
            }

            // Also inspect title / aria-label attributes for visually truncated subject lines.
            for (const el of targetDoc.querySelectorAll('[title], [aria-label]')) {
                if (matched.size >= 160) break;
                const attrText = `${el.getAttribute('title') ?? ''} ${el.getAttribute('aria-label') ?? ''}`;
                if (attrText.length >= 6 && attrText.length <= 360 && keywordRe.test(attrText)) {
                    matched.add(el);
                }
            }

            return [...matched].filter(element => {
                if (!element || element.children.length > 8) return false;
                const rect = element.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0;
            });
        }

        function scanDocumentForMail(targetDoc, now) {
            if (!targetDoc?.body) return [];
            const candidates = [];
            const elements = collectCandidateMailElements(targetDoc);

            for (const element of elements.slice(0, 160)) {
                const ownText = [
                    element.getAttribute?.('title') ?? '',
                    element.textContent ?? '',
                    element.getAttribute?.('aria-label') ?? '',
                ].join(' ').replace(/\s+/g, ' ').trim();
                const code = extractMailVerificationCode(ownText);
                if (!code) continue;

                let row = element;
                for (let depth = 0, cursor = element.parentElement; cursor && depth < 12; depth += 1, cursor = cursor.parentElement) {
                    const rect = cursor.getBoundingClientRect();
                    if (rect.height > 360) break;
                    const text = (cursor.textContent ?? '').replace(/\s+/g, ' ').trim();
                    if (text.length > 1800) break;
                    row = cursor;
                    if (cursor.matches?.('[role="listitem"], [role="option"], [role="row"], li, article, [data-thread-id], [data-message-id]')) {
                        break;
                    }
                }

                const rowText = (row.textContent ?? '').replace(/\s+/g, ' ').trim();
                let bestTime = null;
                const timeNodes = [row, ...row.querySelectorAll('*')].slice(0, 120);
                for (const node of timeNodes) {
                    const attrCandidates = [
                        node.getAttribute?.('datetime'),
                        node.getAttribute?.('title'),
                        node.getAttribute?.('aria-label'),
                    ];
                    for (const attr of attrCandidates) {
                        if (!attr || attr.length > 100) continue;
                        const parsed = parseMailTimestamp(attr, now);
                        if (isBetterTimestamp(parsed, bestTime)) {
                            bestTime = parsed;
                        }
                    }
                    if (node.children?.length > 2) continue;
                    const token = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
                    if (!token || token.length > 48) continue;
                    const parsed = parseMailTimestamp(token, now);
                    if (isBetterTimestamp(parsed, bestTime)) {
                        bestTime = parsed;
                    }
                }

                const seenKey = mailKey({ code, receivedAt: bestTime?.receivedAt });
                if (!domSeenAt.has(seenKey)) {
                    domSeenAt.set(seenKey, {
                        firstSeenAt: now,
                        observedAfterBoot: isAfterInitialDomSettle(now),
                    });
                }
                const seenInfo = domSeenAt.get(seenKey);
                const record = normalizeMailRecord({
                    code,
                    sender: rowText.slice(0, 200),
                    subject: ownText.slice(0, 200),
                    folder: 'INBOX',
                    receivedAt: bestTime?.receivedAt,
                    receivedAtUpperBound: bestTime?.receivedAtUpperBound,
                    exact: bestTime?.exact,
                    hasDate: bestTime?.hasDate,
                    dateOnly: bestTime?.dateOnly,
                    firstSeenAt: seenInfo.firstSeenAt,
                    observedAfterBoot: seenInfo.observedAfterBoot,
                    listOrder: candidates.length,
                    transport: 'mail-dom',
                }, now);
                if (record) candidates.push(record);
            }
            return candidates;
        }

        function scanMailInboxDom() {
            if (!document.body || isExcludedMailView()) return [];
            const now = Date.now();
            const candidates = [...scanDocumentForMail(document, now)];
            const plainRecords = extractMailRecordsFromPlainText(document.body.innerText ?? '', now);
            for (const record of plainRecords) {
                const seenKey = mailKey(record);
                if (!domSeenAt.has(seenKey)) {
                    domSeenAt.set(seenKey, {
                        firstSeenAt: now,
                        observedAfterBoot: isAfterInitialDomSettle(now),
                    });
                }
                const seenInfo = domSeenAt.get(seenKey);
                candidates.push({
                    ...record,
                    firstSeenAt: seenInfo.firstSeenAt,
                    observedAfterBoot: seenInfo.observedAfterBoot,
                });
            }
            for (const frame of document.querySelectorAll('iframe')) {
                try {
                    const frameDoc = frame.contentDocument;
                    if (frameDoc?.body) {
                        candidates.push(...scanDocumentForMail(frameDoc, now));
                        candidates.push(...extractMailRecordsFromPlainText(frameDoc.body.innerText ?? '', now));
                    }
                } catch {
                    // Cross-origin iframes are skipped.
                }
            }

            const deduped = new Map();
            for (const record of candidates) {
                const key = mailKey(record);
                const existing = deduped.get(key);
                const existingScore = (Number.isFinite(existing?.receivedAt) ? 10 : 0) + (existing?.hasDate ? 5 : 0) + (existing?.priority ?? 0);
                const nextScore = (Number.isFinite(record.receivedAt) ? 10 : 0) + (record.hasDate ? 5 : 0) + record.priority;
                if (!existing || nextScore > existingScore) deduped.set(key, record);
            }
            const result = [...deduped.values()];
            if (!firstNonEmptyMailAt && result.length > 0) firstNonEmptyMailAt = now;
            return result;
        }

        function collectAllMailRecords() {
            return scanMailInboxDom()
                .sort((a, b) => {
                    const diff = (b.receivedAt || b.firstSeenAt || 0) - (a.receivedAt || a.firstSeenAt || 0);
                    if (diff !== 0) return diff;
                    return (a.listOrder ?? Number.MAX_SAFE_INTEGER) - (b.listOrder ?? Number.MAX_SAFE_INTEGER);
                })
                .slice(0, 20);
        }

        function publishRecords(force = false) {
            const records = collectAllMailRecords();
            const signature = records.map(r => `${r.code}:${r.receivedAt || 0}:${r.priority}:${r.observedAfterBoot ? 1 : 0}`).join('|');
            if (!force && (!records.length || signature === lastPublishedSignature)) return;
            lastPublishedSignature = signature;
            const payload = {
                channel: VERIFICATION_CONFIG.bridgeChannel,
                type: 'mail-records',
                tabId,
                isTopWindow,
                isAutoTab: isAutoMailTab,
                records,
                nonce: createNonce(),
                publishedAt: Date.now(),
            };
            safeGmSet(VERIFICATION_CONFIG.keys.mailEvent, payload);
            try { broadcast?.postMessage(payload); } catch {}
        }

        function tryRefreshMailInbox(requestTime = 0) {
            const now = Date.now();
            const canRefreshTab = (isAutoMailTab || document.hidden)
                && requestTime > 0
                && now - requestTime >= VERIFICATION_CONFIG.mailBackgroundRefreshDelayMs;
            if (!canRefreshTab || now - lastRefreshClickAt < VERIFICATION_CONFIG.mailRefreshCooldownMs) return;
            const refreshButton = [...document.querySelectorAll('button, [role="button"]')]
                .find(element => {
                    const rect = element.getBoundingClientRect();
                    if (rect.width <= 0 || rect.height <= 0) return false;
                    const label = `${element.getAttribute('aria-label') ?? ''} ${element.getAttribute('title') ?? ''} ${element.textContent ?? ''}`.trim();
                    return /^(?:刷新|收信|refresh|sync)$/i.test(label) || /刷新收件箱|接收新邮件/.test(label);
                });
            if (refreshButton) {
                lastRefreshClickAt = now;
                refreshButton.click();
            }
        }

        updateHeartbeat(true);
        window.setInterval(() => updateHeartbeat(false), VERIFICATION_CONFIG.mailHeartbeatIntervalMs);
        window.addEventListener('beforeunload', removeHeartbeat);
        window.addEventListener('pagehide', removeHeartbeat);
        if (isAutoMailTab) {
            // Hard failsafe so a temporary background tab never lingers even if the admin tab closes unexpectedly.
            window.setTimeout(() => closeSelfIfAutoTab(autoMailSessionId), VERIFICATION_CONFIG.mailAutoTabMaxLifeMs);
        }
        try {
            pageWindow.__fhMailBridgeDebug = () => {
                const records = collectAllMailRecords();
                return {
                    tabId,
                    isTopWindow,
                    isAutoMailTab,
                    url: location.href,
                    recordCount: records.length,
                    records: records.map(r => ({
                        codePrefix: `${r.code.slice(0, 2)}****`,
                        priority: r.priority,
                        transport: r.transport,
                        receivedAt: Number.isFinite(r.receivedAt) ? new Date(r.receivedAt).toLocaleTimeString() : null,
                    })),
                };
            };
        } catch {}

        const startDomObserver = () => {
            publishRecords(true);
            let scanTimer = null;
            new MutationObserver(() => {
                if (scanTimer) return;
                scanTimer = window.setTimeout(() => {
                    scanTimer = null;
                    publishRecords(false);
                }, VERIFICATION_CONFIG.mailDomDebounceMs);
            }).observe(document.documentElement, {
                subtree: true,
                childList: true,
                characterData: true,
            });
            const pollMs = isAutoMailTab ? VERIFICATION_CONFIG.mailAutoTabScanIntervalMs : 3000;
            window.setInterval(() => publishRecords(false), pollMs);
        };

        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startDomObserver, { once: true });
        else startDomObserver();

        function handleScanCommand(requestTime = 0) {
            updateHeartbeat();
            publishRecords(true);
            tryRefreshMailInbox(requestTime);
        }

        safeGmListen(VERIFICATION_CONFIG.keys.mailCommand, (_key, _oldValue, command, remote) => {
            if (!remote || !command) return;
            if (command.type === 'scan') handleScanCommand(Number(command.requestTime) || 0);
            else if (command.type === 'close-auto-mail') closeSelfIfAutoTab(command.sessionId || '');
        });

        broadcast?.addEventListener('message', event => {
            if (event.data?.channel !== VERIFICATION_CONFIG.bridgeChannel) return;
            if (event.data.type === 'scan-mail') handleScanCommand(Number(event.data.requestTime) || 0);
            else if (event.data.type === 'close-auto-mail') closeSelfIfAutoTab(event.data.sessionId || '');
        });

        window.addEventListener('message', event => {
            if (event.origin !== location.origin || event.data?.channel !== VERIFICATION_CONFIG.bridgeChannel) return;
            if (event.data.type === 'scan-mail') handleScanCommand(Number(event.data.requestTime) || 0);
            else if (event.data.type === 'close-auto-mail') closeSelfIfAutoTab(event.data.sessionId || '');
        });
    }

    function installAdminVerificationHelper() {
        const hostOverlayId = 'fh-verification-helper';
        if (document.getElementById(hostOverlayId)) return;

        const gate = new VerificationTaskGate();
        const broadcast = createVerificationBroadcast();
        let task = null;
        let autoMailTab = null;
        let autoMailSessionId = '';
        let autoMailOpenFailed = false;
        let autoMailCloseTimer = null;
        let lastAutoFillAt = 0;
        let fillingInProgress = false;
        let autoRecoveryCount = 0;
        let lastRequestTime = null;
        let mailRequest = null;
        let overlay = null;
        let lastUrl = location.href;
        let dialogWasOpen = false;
        let dialogComplete = false;
        let activeDialogNode = null;
        let statusText = '正在等待新的邮箱验证码…';
        let metaText = '';
        let lastMailRecordCount = 0;
        let lastMailLatestTimeText = '';
        let lastMailSkipHint = '';
        let lastRunSummary = null;

        function formatClock(ms) {
            if (!Number.isFinite(ms)) return '';
            const d = new Date(ms);
            const nowDate = new Date();
            const pad = n => String(n).padStart(2, '0');
            const clock = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
            if (d.getFullYear() === nowDate.getFullYear() && d.getMonth() === nowDate.getMonth() && d.getDate() === nowDate.getDate()) {
                return clock;
            }
            return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${clock}`;
        }

        function formatDuration(ms) {
            if (!Number.isFinite(ms) || ms < 0) return '-';
            return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
        }

        function buildDiagMeta(customNote = '') {
            const bridge = getMailBridgeStatus();
            let mailPart;
            if (bridge.online) {
                const mailLabel = bridge.hasManualTab ? '邮箱页已连' : '后台邮箱已连';
                mailPart = `${mailLabel}(${lastMailRecordCount}封${lastMailLatestTimeText ? `·最新${lastMailLatestTimeText}` : ''})`;
            } else if (autoMailTab) {
                mailPart = '后台静默打开邮箱中…';
            } else {
                mailPart = autoMailOpenFailed ? '后台开邮箱被拦截' : '待连接收件箱';
            }
            const parts = [];
            if (task) parts.push(`已等待 ${formatDuration(Date.now() - task.startedAt)}`);
            parts.push(mailPart);
            if (lastMailSkipHint) parts.push(lastMailSkipHint);
            if (customNote) parts.push(customNote);
            return parts.join(' ｜ ');
        }

        function readUsedCodeSet() {
            const raw = safeGmGet(VERIFICATION_CONFIG.keys.usedCodes, []);
            const pruned = pruneUsedCodes(raw, Date.now());
            if (Array.isArray(raw) && pruned.length !== raw.length) {
                safeGmSet(VERIFICATION_CONFIG.keys.usedCodes, pruned);
            }
            return new Set(pruned.map(item => item.key).filter(Boolean));
        }

        function rememberUsedCode(record) {
            const code = record.code;
            const key = mailKey(record);
            if (!/^\d{6}$/.test(code)) return;
            const raw = safeGmGet(VERIFICATION_CONFIG.keys.usedCodes, []);
            const pruned = pruneUsedCodes(raw, Date.now()).filter(item => item.key !== key);
            pruned.push({ key, code, usedAt: Date.now() });
            safeGmSet(VERIFICATION_CONFIG.keys.usedCodes, pruned.slice(-50));
        }

        function getMailBridgeStatus() {
            const now = Date.now();
            const raw = safeGmGet(VERIFICATION_CONFIG.keys.mailHeartbeats, {});
            const active = [];
            if (raw && typeof raw === 'object') {
                for (const entry of Object.values(raw)) {
                    if (entry && now - Number(entry.updatedAt) <= VERIFICATION_CONFIG.mailHeartbeatTtlMs) {
                        active.push(entry);
                    }
                }
            }
            const hasTopTab = active.some(entry => entry.isTopWindow);
            const hasManualTab = active.some(entry => entry.isTopWindow && !entry.isAutoTab);
            return {
                online: active.length > 0,
                hasTopTab,
                hasManualTab,
                count: active.length,
            };
        }

        function ensureOverlay() {
            if (overlay?.isConnected) return overlay;
            overlay = document.createElement('div');
            overlay.id = hostOverlayId;
            overlay.style.cssText = 'display:none;pointer-events:none;position:fixed;right:20px;bottom:20px;z-index:2147483647;font:13.5px/1.45 system-ui,-apple-system,sans-serif;color:#1f2329;';
            const shadow = overlay.attachShadow({ mode: 'open' });
            shadow.innerHTML = `
                <style>
                    .box{display:none;min-width:260px;max-width:360px;padding:12px 14px;border-radius:10px;background:#fff;box-shadow:0 6px 24px rgba(0,0,0,.18);border:1px solid #dee0e3}
                    .box.show{display:block}
                    .status{word-break:break-word;color:#1f2329}
                    .meta{margin-top:4px;font-size:12px;color:#646a73}
                    .actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:9px}
                    .btn{display:none;padding:5px 11px;border-radius:6px;font-size:12.5px;cursor:pointer;line-height:1.3}
                    .btn.show{display:inline-block}
                    .retry{border:1px solid #3370ff;background:#3370ff;color:#fff}
                    .open-mail{border:1px solid #d0d3d6;background:#fff;color:#1f2329}
                    .open-mail:hover{border-color:#3370ff;color:#3370ff}
                </style>
                <div class="box">
                    <div class="status"></div>
                    <div class="meta"></div>
                    <div class="actions">
                    <button type="button" class="btn retry">重新扫描收件箱</button>
                        <button type="button" class="btn open-mail">打开飞书邮箱</button>
                    </div>
                </div>`;
            shadow.querySelector('.retry').addEventListener('click', () => {
                startPolling(lastRequestTime ?? Date.now(), { isRetry: true, resume: true });
            });
            shadow.querySelector('.open-mail').addEventListener('click', () => {
                window.open(`${VERIFICATION_CONFIG.tenantOrigin}${VERIFICATION_CONFIG.mailPath}`, '_blank', 'noopener');
            });
            document.documentElement.appendChild(overlay);
            return overlay;
        }

        function setStatus(message, meta = '') {
            statusText = message;
            metaText = meta || buildDiagMeta();
            const root = ensureOverlay().shadowRoot;
            root.querySelector('.status').textContent = statusText;
            root.querySelector('.meta').textContent = metaText;
            refreshUi();
        }

        function cancelScheduledAutoMailClose() {
            if (autoMailCloseTimer) {
                window.clearTimeout(autoMailCloseTimer);
                autoMailCloseTimer = null;
            }
        }

        function closeAutoMailTab() {
            cancelScheduledAutoMailClose();
            const sessionId = autoMailSessionId;
            const handle = autoMailTab;
            autoMailTab = null;
            autoMailSessionId = '';
            if (sessionId) {
                const closeCmd = {
                    channel: VERIFICATION_CONFIG.bridgeChannel,
                    type: 'close-auto-mail',
                    sessionId,
                    nonce: createNonce(),
                };
                safeGmSet(VERIFICATION_CONFIG.keys.mailCommand, closeCmd);
                try { broadcast?.postMessage(closeCmd); } catch {}
            }
            try { handle?.close?.(); } catch {}
        }

        function scheduleAutoMailClose(delayMs = VERIFICATION_CONFIG.autoTabCloseGraceMs) {
            cancelScheduledAutoMailClose();
            if (!autoMailTab && !autoMailSessionId) return;
            autoMailCloseTimer = window.setTimeout(() => {
                autoMailCloseTimer = null;
                if (!task) closeAutoMailTab();
            }, delayMs);
        }

        function ensureAutoMailTabIfNeeded() {
            const bridge = getMailBridgeStatus();
            if (bridge.hasManualTab) {
                closeAutoMailTab();
                return false;
            }
            if (bridge.online || autoMailTab) return false;
            if (typeof GM_openInTab !== 'function') {
                autoMailOpenFailed = true;
                return false;
            }
            const sessionId = createNonce();
            autoMailSessionId = sessionId;
            const url = `${VERIFICATION_CONFIG.tenantOrigin}${VERIFICATION_CONFIG.mailPath}?fh_mail_auto=1&fh_session=${encodeURIComponent(sessionId)}`;
            try {
                const handle = GM_openInTab(url, { active: false, insert: true, setParent: true });
                autoMailTab = handle ?? null;
                autoMailOpenFailed = !handle;
                if (handle) {
                    try {
                        handle.onclose = () => {
                            if (autoMailSessionId === sessionId) {
                                autoMailTab = null;
                                autoMailSessionId = '';
                            }
                        };
                    } catch {}
                }
                return Boolean(handle);
            } catch {
                autoMailTab = null;
                autoMailSessionId = '';
                autoMailOpenFailed = true;
                return false;
            }
        }

        function stopPolling({ keepAutoTab = false } = {}) {
            gate.cancel();
            if (task) {
                window.clearInterval(task.mailIntervalId);
                window.clearTimeout(task.timeoutId);
            }
            task = null;
            if (!keepAutoTab) closeAutoMailTab();
        }

        function isVisibleElement(element) {
            if (!element?.isConnected || element.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
            const rect = element.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return false;
            const style = window.getComputedStyle(element);
            return style.display !== 'none' && style.visibility !== 'hidden';
        }

        function findVerificationDialog() {
            const dialogs = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')];
            const titled = dialogs.find(dialog => isVisibleElement(dialog) && (dialog.textContent ?? '').includes('输入邮箱验证码'));
            if (titled) return titled;
            const title = [...document.querySelectorAll('h1,h2,h3,div,span')]
                .find(element => isVisibleElement(element) && (element.textContent ?? '').trim() === '输入邮箱验证码');
            const dialog = title?.closest('[role="dialog"], [aria-modal="true"]') ?? title?.parentElement?.parentElement ?? null;
            return isVisibleElement(dialog) ? dialog : null;
        }

        function readVerificationInputsValue(inputs) {
            if (inputs.length === 1) return String(inputs[0]?.value ?? '').trim();
            if (inputs.length === 6) return inputs.map(input => String(input?.value ?? '').trim()).join('');
            return '';
        }

        function isVerificationFilled(inputs) {
            return /^\d{6}$/.test(readVerificationInputsValue(inputs));
        }

        function findCodeInputs() {
            const dialog = findVerificationDialog();
            const selector = 'input:not([type="hidden"])';
            const scopedInputs = dialog ? dialog.querySelectorAll(selector) : [];
            return selectVerificationInputs(scopedInputs, document.querySelectorAll(selector));
        }

        function applyCodeToInputs(record, sourceLabel, channelKey = sourceLabel) {
            const code = record.code;
            const request = mailRequest;
            if (fillingInProgress) return false;
            const dialog = findVerificationDialog();
            if (!dialog) return false;
            const fillStartedAt = Date.now();
            const inputs = findCodeInputs();
            if (![1, 6].includes(inputs.length)) {
                setStatus(`已从${sourceLabel}读取到验证码，但只找到 ${inputs.length} 个输入框`);
                return false;
            }
            if (readVerificationInputsValue(inputs)) {
                setStatus('已有输入内容，请清空后重试或继续手动输入');
                return false;
            }
            const activeMetrics = task ? { ...task.metrics } : null;
            fillingInProgress = true;
            lastAutoFillAt = 0;
            lastRunSummary = null;
            dialogComplete = true;
            // Lock polling immediately so no 600ms tick can double-fill while progressive digits are entered.
            stopPolling({ keepAutoTab: true });
            scheduleAutoMailClose(VERIFICATION_CONFIG.autoTabCloseGraceMs);
            refreshUi();

            const currentInputs = () => request === mailRequest && findVerificationDialog() === dialog ? findCodeInputs() : [];
            void fillCodeInputsAsync(inputs, code, 35, 400, currentInputs).then(ok => {
                fillingInProgress = false;
                if (request !== mailRequest || findVerificationDialog() !== dialog) return;
                if (!ok) {
                    dialogComplete = false;
                    const boxes = currentInputs();
                    lastRunSummary = { inputCount: boxes.length, filledSlots: boxes.map(box => Boolean(box.value)), status: 'incomplete' };
                    setStatus('填写未完成，请清空残留数字后重新扫描收件箱');
                    return;
                }
                request.attempted.add(mailKey(record));
                rememberUsedCode(record);
                lastAutoFillAt = Date.now();
                const filledAt = Date.now();
                if (activeMetrics) {
                    const summary = {
                        channel: channelKey,
                        sourceLabel,
                        codeTail: code.slice(-2),
                        inputCount: inputs.length,
                        totalMs: filledAt - activeMetrics.startedAt,
                        dialogWaitMs: activeMetrics.dialogReadyAt ? Math.max(0, activeMetrics.dialogReadyAt - activeMetrics.startedAt) : 0,
                        firstMailReplyMs: activeMetrics.firstMailReplyAt ? Math.max(0, activeMetrics.firstMailReplyAt - activeMetrics.startedAt) : null,
                        codeWaitMs: fillStartedAt - activeMetrics.startedAt,
                        fillMs: filledAt - fillStartedAt,
                        finishedAt: new Date(filledAt).toISOString(),
                    };
                    lastRunSummary = summary;
                    try {
                        console.info(
                            `[飞书验证码助手] 已通过 ${sourceLabel}(${channelKey}) 填入 ****${code.slice(-2)}（${inputs.length}框）｜总耗时 ${formatDuration(summary.totalMs)}（弹窗 ${formatDuration(summary.dialogWaitMs)}｜取码 ${formatDuration(summary.codeWaitMs)}｜填框 ${formatDuration(summary.fillMs)}）`,
                            summary
                        );
                    } catch {}
                }
                refreshUi();
            }).catch(() => {
                fillingInProgress = false;
                dialogComplete = false;
                setStatus('验证码自动填写异常，请手动输入');
            });
            return true;
        }

        function handleMailRecords(records) {
            const list = Array.isArray(records) ? records : [];
            lastMailRecordCount = list.length;
            const newestAny = list
                .map(item => normalizeMailRecord(item, Date.now()))
                .filter(Boolean)
                .sort((a, b) => (b.receivedAt || b.firstSeenAt || 0) - (a.receivedAt || a.firstSeenAt || 0))[0];
            lastMailLatestTimeText = newestAny
                ? formatClock(Number.isFinite(newestAny.receivedAt) ? newestAny.receivedAt : newestAny.firstSeenAt)
                : '';

            if (!task || !gate.isActive(task.token)) return false;
            if (!task.metrics.firstMailReplyAt) task.metrics.firstMailReplyAt = Date.now();
            const { record: matched, hint } = chooseRequestMail(mailRequest, list, readUsedCodeSet());
            lastMailSkipHint = hint;
            if (!matched) {
                refreshUi();
                return false;
            }
            return applyCodeToInputs(matched, '飞书收件箱', matched.transport || 'mail');
        }

        function requestMailScan() {
            const reqTime = task?.requestTime ?? Date.now();
            const command = {
                channel: VERIFICATION_CONFIG.bridgeChannel,
                type: 'scan',
                requestTime: reqTime,
                nonce: createNonce(),
            };
            safeGmSet(VERIFICATION_CONFIG.keys.mailCommand, command);
            try {
                broadcast?.postMessage({
                    channel: VERIFICATION_CONFIG.bridgeChannel,
                    type: 'scan-mail',
                    requestTime: reqTime,
                });
            } catch {}
            const cachedMailEvent = safeGmGet(VERIFICATION_CONFIG.keys.mailEvent, null);
            const cacheFresh = cachedMailEvent
                && Date.now() - Number(cachedMailEvent.publishedAt) <= VERIFICATION_CONFIG.mailCacheMaxAgeMs;
            if (cacheFresh && Array.isArray(cachedMailEvent.records) && cachedMailEvent.records.length) {
                handleMailRecords(cachedMailEvent.records);
            }
        }

        function startPolling(requestTime, { isRetry = false, isAutoRecovery = false, resume = false } = {}) {
            if (!mailRequest || (!resume && !isAutoRecovery)) {
                mailRequest = createMailRequest(requestTime, safeGmGet(VERIFICATION_CONFIG.keys.mailEvent, null));
                lastAutoFillAt = 0;
            }
            cancelScheduledAutoMailClose();
            stopPolling({ keepAutoTab: true });
            dialogComplete = false;
            lastRequestTime = requestTime;
            lastMailSkipHint = '';
            if (!isAutoRecovery) autoRecoveryCount = 0;
            const token = gate.start();
            const startedAt = Date.now();
            const mailBridge = getMailBridgeStatus();
            if (!mailBridge.online) {
                lastMailRecordCount = 0;
                lastMailLatestTimeText = '';
                ensureAutoMailTabIfNeeded();
            }
            const dialogAlreadyOpen = Boolean(findVerificationDialog()) && [1, 6].includes(findCodeInputs().length);

            task = {
                token,
                requestTime,
                startedAt,
                metrics: {
                    startedAt,
                    dialogReadyAt: dialogAlreadyOpen ? startedAt : null,
                    firstMailReplyAt: null,
                    codeFoundAt: null,
                    filledAt: null,
                    channel: '',
                },
                mailIntervalId: window.setInterval(() => {
                    if (!gate.isActive(token) || Date.now() - startedAt >= VERIFICATION_CONFIG.timeoutMs) return;
                    const liveMail = getMailBridgeStatus();
                    if (liveMail.hasManualTab && autoMailTab) closeAutoMailTab();
                    requestMailScan();
                    refreshUi();
                }, VERIFICATION_CONFIG.mailPollIntervalMs),
                timeoutId: window.setTimeout(() => {
                    if (!gate.isActive(token)) return;
                    stopPolling();
                    setStatus('90秒内未获取到新验证码，请重新发送', '已关闭后台邮箱，可点击下方按钮重试');
                }, VERIFICATION_CONFIG.timeoutMs),
            };

            if (mailBridge.online) {
                setStatus(
                    isRetry ? '正在重新从飞书收件箱获取验证码…' : '正在从飞书收件箱获取验证码…',
                    '收件箱实时监听中'
                );
            } else if (autoMailTab) {
                setStatus(
                    isRetry ? '正在后台打开飞书邮箱重新获取验证码…' : '正在后台静默获取飞书邮箱验证码…',
                    '填完后自动关闭临时邮箱页，无需手动操作'
                );
            } else {
                setStatus(
                    '后台自动打开飞书邮箱被拦截',
                    '请点击下方按钮打开飞书邮箱后重试'
                );
            }

            requestMailScan();
        }

        safeGmListen(VERIFICATION_CONFIG.keys.mailEvent, (_key, _oldValue, eventData) => {
            if (Array.isArray(eventData?.records)) handleMailRecords(eventData.records);
        });
        let lastMailBridgeOnline = false;
        safeGmListen(VERIFICATION_CONFIG.keys.mailHeartbeats, () => {
            const bridge = getMailBridgeStatus();
            if (bridge.online) {
                if (bridge.hasManualTab && autoMailTab) closeAutoMailTab();
                if (!lastMailBridgeOnline && task && gate.isActive(task.token)) {
                    setStatus('正在从飞书收件箱获取验证码…', '已连上飞书收件箱，等待新邮件');
                    requestMailScan();
                }
            }
            lastMailBridgeOnline = bridge.online;
            refreshUi();
        });

        window.addEventListener('message', event => {
            if (event.origin !== location.origin || event.data?.channel !== VERIFICATION_CONFIG.bridgeChannel) return;
            if (event.data.type === 'mail-records') handleMailRecords(event.data.records);
        });

        broadcast?.addEventListener('message', event => {
            if (event.data?.channel !== VERIFICATION_CONFIG.bridgeChannel) return;
            if (event.data.type === 'mail-records') handleMailRecords(event.data.records);
        });

        document.addEventListener('click', event => {
            const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
            const emailChoice = path.find(element => {
                if (!(element instanceof Element)) return false;
                const text = (element.textContent ?? '').replace(/\s+/g, '').trim();
                return text === '邮箱验证' || (text.startsWith('邮箱验证') && text.length < 80);
            });
            if (emailChoice) {
                startPolling(Date.now());
                return;
            }
            const dialog = findVerificationDialog();
            if (!dialog) return;
            const resendTrigger = path.find(element => {
                if (!(element instanceof Element) || !dialog.contains(element)) return false;
                const text = (element.textContent ?? '').replace(/\s+/g, '').trim();
                return /^(?:重新获取验证码|重新发送|重新获取|发送验证码|获取验证码)$/.test(text);
            });
            if (resendTrigger) {
                startPolling(Date.now(), { isRetry: true });
            }
        }, true);

        function refreshUi() {
            const dialog = findVerificationDialog();
            const hasDialog = Boolean(dialog);
            const inputs = hasDialog ? findCodeInputs() : [];
            const hasCodeBox = hasDialog && [1, 6].includes(inputs.length);

            if (hasCodeBox && dialog !== activeDialogNode) dialogComplete = false;
            activeDialogNode = hasCodeBox ? dialog : null;

            if (hasCodeBox && task && !task.metrics.dialogReadyAt) {
                task.metrics.dialogReadyAt = Date.now();
            }

            const becameOpen = !dialogWasOpen && hasCodeBox;
            const becameClosed = dialogWasOpen && !hasCodeBox;
            dialogWasOpen = hasCodeBox;

            if (becameClosed) {
                stopPolling();
                dialogComplete = false;
                autoRecoveryCount = 0;
            } else if (becameOpen) {
                dialogComplete = false;
                autoRecoveryCount = 0;
                if (!task && !fillingInProgress && !isVerificationFilled(inputs)) {
                    // Dialog appeared directly without clicking an "邮箱验证" entry; auto-start polling.
                    startPolling(Date.now());
                }
            }

            if (hasCodeBox && !dialogComplete && !fillingInProgress && isVerificationFilled(inputs)) {
                lastAutoFillAt = 0;
                dialogComplete = true;
                stopPolling();
            }

            // Auto-recover if Feishu rejects a same-minute older code and clears the inputs.
            if (hasCodeBox && dialogComplete && !task && autoRecoveryCount < 2 && Date.now() - lastAutoFillAt < 20000) {
                const dialogText = dialog.textContent ?? '';
                const hasError = /验证码错误|验证码已失效|验证码已过期/.test(dialogText);
                const inputsEmpty = inputs.every(input => String(input?.value ?? '').trim() === '');
                if (hasError && inputsEmpty) {
                    autoRecoveryCount += 1;
                    dialogComplete = false;
                    startPolling(lastRequestTime ?? Date.now(), { isRetry: true, isAutoRecovery: true });
                    setStatus('飞书未接受本次验证码，正在等待新邮件…');
                }
            }

            const show = hasCodeBox && !dialogComplete;
            const container = ensureOverlay();
            container.style.display = show ? 'block' : 'none';
            container.style.pointerEvents = show ? 'auto' : 'none';
            const root = container.shadowRoot;
            root.querySelector('.status').textContent = statusText;
            root.querySelector('.meta').textContent = buildDiagMeta();
            root.querySelector('.box').classList.toggle('show', show);
            root.querySelector('.retry').classList.toggle('show', show);
            root.querySelector('.open-mail').classList.toggle('show', show && autoMailOpenFailed && !getMailBridgeStatus().online);

            if (location.href !== lastUrl) {
                lastUrl = location.href;
                if (!location.pathname.startsWith('/admin')) {
                    stopPolling();
                    container.style.display = 'none';
                    container.style.pointerEvents = 'none';
                }
            }
        }

        ensureOverlay();
        window.addEventListener('beforeunload', () => closeAutoMailTab());
        window.addEventListener('pagehide', () => closeAutoMailTab());

        const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
        try {
            pageWindow.__fhVerificationDebug = () => ({
                mailBridge: getMailBridgeStatus(),
                autoMailTabActive: Boolean(autoMailTab),
                autoMailOpenFailed,
                lastMailRecordCount,
                lastMailLatestTimeText,
                lastMailSkipHint,
                hasDialog: Boolean(findVerificationDialog()),
                inputCount: findCodeInputs().length,
                taskActive: Boolean(task),
                usedCodeCount: readUsedCodeSet().size,
                lastRunSummary,
            });
        } catch {}

        const observer = new MutationObserver(refreshUi);
        observer.observe(document.documentElement, { subtree: true, childList: true });
        document.addEventListener('input', refreshUi, true);
        document.addEventListener('change', refreshUi, true);
        refreshUi();
        window.setInterval(refreshUi, 1000);
    }

    if (isVerificationMailPage()) {
        installVerificationMailBridge();
        return;
    }
    if (window.top !== window) return;
    if (location.origin === VERIFICATION_CONFIG.tenantOrigin && location.pathname.startsWith('/admin/')) {
        if (document.documentElement) installAdminVerificationHelper();
        else document.addEventListener('DOMContentLoaded', installAdminVerificationHelper, { once: true });
    }
})();
