const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {test} = require("node:test");
const vm = require("node:vm");

const script = readFileSync(join(__dirname, "..", "userscripts/115-smart-extract.user.js"), "utf8");
const file = (name) => ({file_name: name, file_category: "1"});
const folder = (name) => ({file_name: name, file_category: 0});
const normalize115Name = (name, isFolder = false) => {
    const safe = name.replace(/[<>"]/g, "_");
    const dot = isFolder ? -1 : safe.lastIndexOf(".");
    const stem = Array.from(dot > 0 ? safe.slice(0, dot) : safe);
    const ext = dot > 0 ? safe.slice(dot) : "";
    return (stem.length > 75 ? stem.slice(0, 75).join("") : stem.join("")) + ext;
};

class FakeElement {
    constructor(tagName) {
        this.tagName = tagName;
        this.children = [];
        this.handlers = new Map();
        this.attributes = new Map();
        this.style = {};
        this.parentNode = null;
        this.isConnected = true;
        this.open = false;
        this.disabled = false;
        this.value = "";
        this._text = "";
    }
    setAttribute(name, value) { this.attributes.set(name, value); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    addEventListener(type, fn) { this.handlers.set(type, fn); }
    dispatch(type, event) { this.handlers.get(type)?.(event); }
    appendChild(node) { node.parentNode = this; this.children.push(node); }
    after(node) {
        const siblings = this.parentNode?.children;
        if (siblings) siblings.splice(siblings.indexOf(this) + 1, 0, node);
        node.parentNode = this.parentNode;
    }
    remove() { this.isConnected = false; }
    focus() {}
    set textContent(value) { this._text = value; }
    get textContent() { return this._text; }
    set innerHTML(html) {
        this._html = html;
        this.onRender?.(html);
        if (this.tagName === "dialog") {
            this.form = new FakeElement("form");
            this.input = new FakeElement("input");
            this.cancel = new FakeElement("button");
            this.cancel.setAttribute("type", "button");
            this.submit = new FakeElement("button");
            this.submit.setAttribute("type", "submit");
            this.form.children.push(this.input, this.submit);
            this.children.push(this.form, this.cancel);
        }
    }
    get innerHTML() { return this._html ?? ""; }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
    querySelectorAll(selector) {
        const matches = [];
        const visit = node => {
            for (const child of node.children) {
                if ((selector === "form" && child.tagName === "form") ||
                    (selector === "input" && child.tagName === "input") ||
                    (selector === '[type="button"]' && child.attributes.get("type") === "button") ||
                    (selector === '[type="submit"]' && child.attributes.get("type") === "submit")) {
                    matches.push(child);
                }
                visit(child);
            }
        };
        visit(this);
        return matches;
    }
    showModal() { this.open = true; }
    close() { this.open = false; this.dispatch("close", {}); }
    reportValidity() { return true; }
}

function startScript(archiveName, index, options = {}) {
    const calls = [];
    const alerts = [];
    const progress = [];
    const workerCalls = [];
    const taskEvents = [];
    const unlocked = new Set();
    const clickHandlers = new Map();
    const parsedControls = new Map();
    const documentHandlers = new Map();
    const cloud = options.cloud ?? new Map([["root", [
        {n: archiveName, fid: "archive", cid: "root", pc: "pc", archive: true},
        ...(options.initial ?? [])
    ]]]);
    let nextId = 0;
    let elapsed = 0;
    let extractedCount = 0;
    let busyReplies = options.busyReplies ?? 0;
    const extractProgress = [...(options.extractProgress ?? [])];
    let progressErrors = options.progressErrors ?? 0;
    let stagedVisibilityReads = options.stagedVisibilityReads ?? 0;
    let destinationVisibilityReads = options.destinationVisibilityReads ?? 0;
    let cleanupVisibilityReads = options.cleanupVisibilityReads ?? 0;
    const newFolderHttpErrors = [...(options.newFolderHttpErrors ?? [])];
    const stagedHttpErrors = [...(options.stagedHttpErrors ?? [])];
    const destinationHttpErrors = [...(options.destinationHttpErrors ?? [])];
    let lastMove;
    let localButton;
    const actions = {
        querySelector: () => localButton,
        prepend: button => { localButton = button; }
    };
    let pendingExtraction;
    const dialogs = [];
    const notices = [];
    const openedUrls = [];
    const trashAnchor = new FakeElement("a");
    trashAnchor.title = "打开清理文件工具";
    trashAnchor.className = "btn-open";
    trashAnchor.parentNode = {children: [trashAnchor]};
    const getId = (entry) => entry.fid || entry.cid;
    function makeFileRow(entry) {
        const selected = () => options.checkedIds ? options.checkedIds.includes(entry.fid) : Boolean(entry.archive);
        const row = {
            getAttribute(key) {
                return {
                    file_type: entry.file_type ?? (entry.fid ? "1" : "0"),
                    cid: options.parentIdOnly ? null : "root",
                    p_id: options.parentIdOnly ? "root" : null,
                    title: options.noArchiveTitle ? null : entry.n,
                    pick_code: entry.pc,
                    file_id: entry.fid
                }[key];
            },
            closest: () => row,
            matches: () => entry.selectedClass ?? selected(),
            getClientRects: () => entry.hidden ? [] : [{}],
            querySelector(selector) {
                if (selector === ".file-opr") return actions;
                if (selector === 'input[type="checkbox"]' && !entry.customSelection) return {checked: selected()};
                return null;
            }
        };
        return row;
    }
    const rows = cloud.get("root").map(makeFileRow);
    const row = rows[0];
    let operationRow = row;

    function copyToCloud(cid, items, itemIndex, prefix = "") {
        const destination = cloud.get(cid);
        for (const item of items) {
            if (Number(item.file_category) === 0) {
                const path = prefix ? prefix + "/" + item.file_name : item.file_name;
                const children = itemIndex[path] ?? [];
                if (!containsFiles(children, path, itemIndex)) continue;
                const id = "dir-" + ++nextId;
                destination.push({n: options.releasedNameTransform?.(item.file_name, true) ?? item.file_name, cid: id});
                cloud.set(id, []);
                copyToCloud(id, children, itemIndex, path);
            } else {
                if (options.omitReleasedNames?.includes(item.file_name)) continue;
                const releasedName = options.releasedNameTransform?.(item.file_name, false) ??
                    options.releasedFileName ?? item.file_name;
                destination.push({n: releasedName, fid: "file-" + ++nextId, cid, s: item.size});
            }
        }
    }

    function containsFiles(items, prefix, itemIndex) {
        return items.some(item => {
            if (Number(item.file_category) === 1) return true;
            const path = prefix + "/" + item.file_name;
            return containsFiles(itemIndex[path] ?? [], path, itemIndex);
        });
    }

    function hidePendingVerificationEntries(entries) {
        if (extractedCount > 0 && (options.verificationVisibilityReads ?? 0) > 0 && !lastMove) {
            options.verificationVisibilityReads--;
            return entries.filter(item => item.archive);
        }
        return entries;
    }

    function $() {}

    class Worker {
        constructor(url) {
            assert.equal(url, "/static/plug/main_2014_wl/bg_unzip.js");
            if (options.workerStartupFailed) throw new Error("Worker blocked");
        }
        postMessage(message) {
            assert.equal(message.type, "unZip");
            assert.equal(message.data.extract_id, "task");
            workerCalls.push(message);
            setImmediate(() => {
                if (options.progressFailed || progressErrors-- > 0) {
                    this.onmessage({data: {type: "error"}});
                    return;
                }
                const percent = extractProgress.shift() ?? "100";
                elapsed += options.elapsedPerPoll ?? 0;
                if (+percent === 100) {
                    taskEvents.push(["finished", pendingExtraction.pickCode]);
                    copyToCloud(pendingExtraction.cid, pendingExtraction.items, pendingExtraction.itemIndex, pendingExtraction.sourcePath);
                    extractedCount++;
                }
                this.onmessage({data: {type: "update", data: {percent}}});
            });
        }
        terminate() {}
    }

    $.ajax = ({url, data, type, success, error}) => {
        calls.push({url, data, type});
        const path = url.split(".com")[1];
        const itemIndex = options.indexByPickCode?.[data.pick_code] ?? index;
        let response = {state: true};
        if (path === "/files/extract_info") {
            if (options.preview?.[data.pick_code] && !unlocked.has(data.pick_code)) {
                success({state: false, message: "压缩包尚未预解压"});
                return;
            }
            const page = itemIndex[data.file_name + "|" + data.next_marker] ?? itemIndex[data.file_name];
            response = Array.isArray(page) ? {state: true, data: {list: page}} : page;
        } else if (path === "/files/push_extract") {
            const result = options.preview[data.pick_code](type, data);
            if (result.httpError) {
                error({status: result.httpError}, "error");
                return;
            }
            if (type === "GET" && result === 4) unlocked.add(data.pick_code);
            response = typeof result === "number" ?
                {state: true, data: {extract_status: {unzip_status: result}}} : result;
        } else if (path === "/files/search") {
            const delayedError = lastMove && destinationHttpErrors.shift();
            if (delayedError) {
                error({status: delayedError}, "error");
                return;
            }
            if ((options.incompleteNameSearch || (options.rejectLongQuery && data.search_value.length > 20)) &&
                data.type !== 5) {
                success({state: true, data: {}});
                return;
            }
            if (options.rejectSearch || (extractedCount > 0 && options.rejectSearchAfterExtract)) {
                error({status: 405}, "error");
                return;
            }
            const entries = cloud.get(String(data.cid));
            assert.ok(entries, "search is scoped to a real folder");
            let hits = entries.filter(item => item.n.includes(data.search_value) && (data.type !== 5 || item.archive));
            if (lastMove && data.cid === lastMove.destination && destinationVisibilityReads > 0) {
                destinationVisibilityReads--;
                hits = hits.filter(item => item !== lastMove.item);
            }
            hits = hidePendingVerificationEntries(hits);
            hits = hits.map(item => options.nestedSearchEnvelope ? {
                name: item.n, file_type: item.fid ? "1" : "0", file_id: getId(item), parent_id: data.cid, pick_code: item.pc
            } : {...item, ...(item.fid ? {cid: data.cid} : {pid: data.cid})});
            hits.unshift(...(options.externalSearchHits ?? []));
            const size = options.cloudPageSize ?? data.limit;
            const page = hits.slice(data.offset, data.offset + size);
            if (options.nestedSearchEnvelope) {
                response = {state: true, data: {count: hits.length, list: page, offset: data.offset}};
            } else {
                response = {state: true, count: String(hits.length), data: page, offset: data.offset};
            }
        } else if (path === "/files") {
            assert.equal(type, "GET");
            assert.equal(data.cur, 1);
            assert.equal(data.show_dir, 1);
            const entries = hidePendingVerificationEntries(cloud.get(String(data.cid)));
            assert.ok(entries, "directory is scoped to the requested parent");
            const limit = options.cloudPageSize ?? data.limit;
            const page = entries.slice(data.offset, data.offset + limit).map(entry => ({
                ...entry, ...(entry.fid ? {cid: data.cid} : {pid: data.cid})
            }));
            response = options.listingResponse?.(data, page) ??
                {state: true, count: entries.length, offset: data.offset, data: page};
        } else if (path === "/natsort/files.php") {
            error({status: 405}, "error");
            return;
        } else if (path === "/files/medialist") {
            assert.equal(data.cur, 1);
            assert.equal(data.type, -1);
            const delayedError = (pendingExtraction ? stagedHttpErrors : newFolderHttpErrors).shift();
            if (delayedError) {
                error({status: delayedError}, "error");
                return;
            }
            if (options.rejectStagingRead) {
                error({status: 405}, "error");
                return;
            }
            const entries = cloud.get(String(data.cid));
            assert.ok(entries, "cloud folder exists " + data.cid);
            let filtered = entries.filter(entry => entry.fid);
            if (pendingExtraction?.cid === data.cid && !lastMove && filtered.length && stagedVisibilityReads > 0) {
                stagedVisibilityReads--;
                filtered = [];
            }
            response = {state: true, count: String(filtered.length), data: filtered.slice(0, data.limit)};
        } else if (path === "/category/get") {
            const entries = cloud.get(String(data.cid));
            assert.ok(entries, "folder stats are scoped to a real folder");
            const delayed = lastMove && data.cid === lastMove.source && cleanupVisibilityReads-- > 0;
            response = {
                state: true,
                count: String(delayed ? 1 : entries.filter(entry => entry.fid).length),
                folder_count: String(entries.filter(entry => !entry.fid).length)
            };
        } else if (path === "/files/add") {
            const parent = cloud.get(String(data.pid));
            assert.ok(parent, "cloud parent exists");
            const existing = parent.find(item => item.n === data.cname);
            if (existing) {
                success({state: false, errno: 20004, cid: getId(existing), error: "该目录名称已存在。"});
                return;
            }
            const id = "dir-" + ++nextId;
            parent.push({n: data.cname, cid: id});
            cloud.set(id, []);
            response.cid = id;
        } else if (path === "/files/add_extract_file" && type === "POST") {
            taskEvents.push(["submitted", data.pick_code]);
            assert.ok(data.paths === "文件" || data.paths.startsWith("文件/"));
            if (options.submitTimeout) {
                error({status: 0}, "timeout");
                return;
            }
            if (options.submitRejected) {
                response = {state: false, message: "提交被拒绝"};
            } else if (busyReplies > 0) {
                busyReplies--;
                response = {state: false, message: "已有文件正在解压中，请稍后再试"};
            } else {
                const selection = new Set([...data.extract_file, ...data.extract_dir]);
                const sourcePath = data.paths.slice("文件/".length);
                const roots = itemIndex[sourcePath] ?? [
                    ...(itemIndex[sourcePath + "|"]?.data.list ?? []),
                    ...(itemIndex[sourcePath + "|page2"]?.data.list ?? [])
                ];
                pendingExtraction = {
                    cid: String(data.to_pid), itemIndex, sourcePath, pickCode: data.pick_code,
                    items: roots.filter(item => selection.has(item.file_name))
                };
                response.data = {extract_id: "task"};
            }
        } else if (path === "/files/batch_rename") {
            if (options.renameRejected) {
                response = {state: false, message: "改名被拒绝"};
            } else {
                const [id, name] = Object.entries(data.files_new_name)[0];
                const match = [...cloud.values()].flat().find(entry => getId(entry) === id);
                assert.ok(match && !match.archive);
                match.n = options.releasedNameTransform?.(name, false) ?? name;
            }
        } else if (path === "/files/move") {
            if (options.moveTimeout) {
                error({status: 0}, "timeout");
                return;
            }
            if (!options.moveWithoutEffect) {
                const [sourceId, source] = [...cloud].find(([, entries]) => entries.some(entry => getId(entry) === data.fid));
                const [moved] = source.splice(source.findIndex(entry => getId(entry) === data.fid), 1);
                cloud.get(String(data.pid)).push(moved);
                lastMove = {source: sourceId, destination: data.pid, item: moved};
                if (options.addUnexpectedFolderAfterMove) {
                    source.push({n: "其他目录", cid: "unexpected-folder"});
                    cloud.set("unexpected-folder", []);
                }
            }
            if (options.moveAppliedButTimedOut) {
                error({status: 0}, "timeout");
                return;
            }
        } else if (path === "/rb/clean") {
            assert.equal(type, "POST");
            if (options.cleanError) {
                error({status: 500}, "error");
                return;
            }
            response = options.cleanResult ? options.cleanResult(String(data.password)) : {state: true};
        } else if (path === "/rb/delete") {
            if (options.rejectArchiveDelete && data.fid[0] === "archive") {
                success({state: false, message: "删除被拒绝"});
                return;
            }
            const parent = cloud.get(String(data.pid));
            const index = parent.findIndex(entry => getId(entry) === data.fid[0]);
            assert.ok(index >= 0, "delete target exists");
            parent.splice(index, 1);
        } else {
            assert.fail("unexpected API " + path);
        }
        success(response);
    };

    const toolbar = {isConnected: true, appendChild(node) { node.parentNode = this; }};
    let queueButton;
    let progressPanel;
    const document = {
        body: {
            appendChild(node) {
                node.parentNode = this;
                if (node.id === "smart-extract-queue-button") queueButton = node;
                if (node.id === "smart-extract-queue-panel") progressPanel = node;
            }
        },
        getElementById: () => null,
        addEventListener(event, fn, capture = false) {
            const handlers = documentHandlers.get(event) ?? [];
            handlers.push({fn, capture});
            documentHandlers.set(event, handlers);
        },
        createElement: (tagName) => {
            const element = new FakeElement(tagName);
            if (tagName === "div") notices.push(element);
            if (tagName === "dialog") dialogs.push(element);
            if (tagName === "section") element.onRender = html => progress.push(html);
            return element;
        },
        querySelectorAll: (selector) =>
            selector === '[title="打开清理文件工具"], .btn-open' ? [trashAnchor] : rows,
        querySelector: (selector) => {
            if (selector === ".left-tvf") return options.withoutToolbar ? null : toolbar;
            if (selector === ".list-contents, .list-thumb, #js_data_list") return document.body;
            if (selector === ".list-contents li") return row;
            return null;
        }
    };
    class DOMParser {
        parseFromString(html) {
            const label = {textContent: "解压缩"};
            const parsedNode = {
                isConnected: true,
                parentNode: {isConnected: true},
                style: {},
                className: "",
                closest: () => operationRow,
                querySelector: () => label,
                addEventListener: (event, fn) => clickHandlers.set(html, fn)
            };
            parsedControls.set(html, parsedNode);
            return {body: {firstChild: parsedNode}};
        }
    }

    const storage = options.storage ?? new Map();
    const localStorage = {
        getItem: key => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
        removeItem: key => storage.delete(key)
    };
    vm.runInNewContext(script, {
        document,
        top: {document},
        window: {
            top: {document},
            alert: value => alerts.push(value),
            open: (...args) => openedUrls.push(args),
            Worker,
            localStorage,
            jQuery: $
        },
        AbortController,
        DOMException,
        DOMParser,
        Date: class extends Date { static now() { return elapsed; } },
        MutationObserver: class { observe() {} },
        setTimeout: (fn, delay) => delay >= 20000 ? setTimeout(fn, delay) : setImmediate(fn),
        clearTimeout: timer => {
            clearTimeout(timer);
            clearImmediate(timer);
        },
        Number: options.numberBinding ?? Number,
        crypto: {randomUUID: () => "test"},
        console
    });
    if (!options.keepQueueClosed) queueButton.dispatch("click");

    function tree(cid = "root") {
        return Object.fromEntries(cloud.get(cid).filter(entry => !entry.archive).map(entry => [
            entry.n, entry.fid ? "file" : tree(entry.cid)
        ]));
    }

    function archiveActionLabel(index = 0) {
        operationRow = rows[index];
        documentHandlers.get("mouseover").find(handler => handler.capture).fn({target: operationRow});
        assert.ok(localButton);
        return localButton.querySelector("span").textContent;
    }

    function clickArchiveButton(index = 0) {
        archiveActionLabel(index);
        const event = {
            stopped: false,
            target: {closest: selector => selector === "[data-115-smart-extract]" ? localButton : null},
            preventDefault() {},
            stopPropagation() { this.stopped = true; }
        };
        documentHandlers.get("click").filter(handler => handler.capture).forEach(handler => handler.fn(event));
        assert.ok(event.stopped);
    }

    function batchButtonNode() {
        const batch = [...clickHandlers].find(([html]) => html.includes("批量解压"));
        return parsedControls.get(batch[0]);
    }

    function clickBatchButton() {
        const batch = [...clickHandlers].find(([html]) => html.includes("批量解压"));
        assert.ok(parsedControls.get(batch[0]).parentNode);
        return batch[1]();
    }

    async function click(single = false) {
        if (single) {
            clickArchiveButton();
        } else {
            await clickBatchButton();
        }
        await waitForQueue();
    }

    async function waitForQueue() {
        const settled = /本次解压处理结束|解压队列已暂停/;
        for (let tick = 0; !settled.test(progress.at(-1)) && tick < 100; tick++) {
            await new Promise(resolve => setImmediate(resolve));
        }
        assert.match(progress.at(-1) ?? "", settled);
    }

    async function clickResumeButton() {
        clickQueueAction(progress.at(-1).includes("data-115-resume-queue") ? "resume" : "resume-1");
        await waitForQueue();
    }

    async function clickPreButton() {
        const pre = [...clickHandlers].find(([html]) => html.includes("unzipallpre"));
        assert.equal(parsedControls.get(pre[0]).parentNode, toolbar);
        return pre[1]();
    }

    function clickSkipButton() {
        assert.match(progress.at(-1), /跳过此包/);
        clickQueueAction("skip-1");
    }

    function clickQueueAction(action) {
        const button = {getAttribute: () => action};
        progressPanel.dispatch("click", {
            target: {closest: selector => selector === "[data-115-queue-action]" ? button : null}
        });
    }

    async function settle() {
        for (let tick = 0; tick < 20; tick++) await new Promise(resolve => setImmediate(resolve));
    }

    function clickRecycleButton() {
        const button = trashAnchor.parentNode.children.find(child =>
            child.attributes?.has("data-115-clear-trash"));
        assert.ok(button, "recycle button mounted");
        button.dispatch("click", {isTrusted: true, stopPropagation() {}});
    }

    function clickOpenRecycleButton(isTrusted = true) {
        const button = trashAnchor.parentNode.children.find(child =>
            child.attributes?.has("data-115-open-trash"));
        assert.ok(button, "open recycle button mounted");
        button.dispatch("click", {isTrusted, stopPropagation() {}});
    }

    function submitRecyclePassword(password) {
        const dialog = dialogs.at(-1);
        assert.ok(dialog?.open, "password dialog open");
        dialog.input.value = password;
        dialog.submit.dispatch("click", {isTrusted: true, preventDefault() {}});
    }

    function noticeText() {
        return notices.at(-1)?.textContent ?? "";
    }

    return {calls, alerts, cloud, storage, progress, tree, click, clickArchiveButton, clickBatchButton,
        clickResumeButton, clickPreButton, clickSkipButton, archiveActionLabel, workerCalls, taskEvents,
        dialogs, notices, openedUrls, clickRecycleButton, clickOpenRecycleButton, submitRecyclePassword, noticeText,
        settle, batchButtonNode, trashAnchor, queueButton, progressPanel, clickQueueAction};
}

const successfulCases = [
    ["同名单文件夹", [folder("电影")], {"电影": [file("原名.mp4"), file("封面.jpg")]},
        {"电影": {"原名.mp4": "file", "封面.jpg": "file"}}, false],
    ["异名单文件夹", [folder("原目录")], {"原目录": [folder("下层")], "原目录/下层": [file("原名.mp4")]},
        {"电影": {"下层": {"原名.mp4": "file"}}}, false],
    ["单个同名视频和 3 个其他文件", [file("电影.mp4"), file("a.txt"), file("b.txt"), file("c.jpg")], {},
        {"电影.mp4": "file"}, false],
    ["单个异名视频和 3 个其他文件", [file("任意长度的原始文件名.MKV"), file("a.txt"), file("b.txt"), file("c.jpg")], {},
        {"电影.MKV": "file"}, false],
    ["单个同名视频和 4 个其他文件", [file("电影.mp4"), file("a"), file("b"), file("c"), file("d")], {},
        {"电影": {"电影.mp4": "file", a: "file", b: "file", c: "file", d: "file"}}, false],
    ["单个异名视频和 4 个其他文件", [file("异名.mp4"), file("a"), file("b"), file("c"), file("d")], {},
        {"电影": {"异名.mp4": "file", a: "file", b: "file", c: "file", d: "file"}}, false],
    ["多个视频和其他文件", [file("01.mp4"), file("02.webm"), file("a"), file("b"), file("c"), file("d")], {},
        {"电影": {"01.mp4": "file", "02.webm": "file"}}, false],
    ["多个文件夹，含空目录", [folder("a"), folder("b")], {a: [folder("a1")], "a/a1": [], b: [file("c")]},
        {"电影": {a: {a1: {}}, b: {c: "file"}}}, false],
    ["单个异名空文件夹", [folder("old")], {old: []}, {"电影": {}}, false],
    ["文件夹和散文件混合，保留全部", [folder("电影"), file("片段.mp4"), file("说明.txt")], {"电影": [file("x")]},
        {"电影": {"电影": {x: "file"}, "片段.mp4": "file", "说明.txt": "file"}}, false],
    ["多视频且没有副文件", [file("a.mp4"), file("b.m4v")], {}, {"电影": {"a.mp4": "file", "b.m4v": "file"}}, false],
    ["只有一个异名视频", [file("a.mov")], {}, {"电影.mov": "file"}, false],
];
for (const [label, root, subdirs, expected, keepsArchive] of successfulCases) {
    test(label, async () => {
        const batch = startScript("电影.zip", {"": root, ...subdirs});
        await batch.click(label === "只有一个异名视频");
        assert.deepEqual(batch.tree(), expected);
        assert.deepEqual(batch.alerts, []);
        assert.equal(batch.cloud.get("root").some(item => item.archive), keepsArchive);
        const archiveDeletes = batch.calls.filter(call =>
            call.url.endsWith("/rb/delete") && call.data.fid[0] === "archive");
        assert.equal(archiveDeletes.length, 1);
        assert.equal(archiveDeletes[0].data.pid, "root");
    });
}

test("解压成功只删除本次源压缩包，同目录其他压缩包保持不变", async () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
        initial: [{n: "其他.zip", fid: "other-archive", pc: "other-pc", cid: "root", archive: true}]
    });
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
    assert.deepEqual(batch.cloud.get("root").filter(item => item.archive).map(item => item.fid), ["other-archive"]);
    const deletes = batch.calls.filter(call => call.url.endsWith("/rb/delete"));
    assert.equal(deletes.length, 1);
    assert.equal(deletes[0].data.pid, "root");
    assert.deepEqual(Array.from(deletes[0].data.fid), ["archive"]);
});

test("Worker 报完成但结果暂不可见时保留原包，刷新后继续整理再删除", async () => {
    const options = {verificationVisibilityReads: 100};
    const first = startScript("电影.zip", {"": [file("电影.mp4")]}, options);
    await first.click(true);
    assert.match(first.progress.at(-1), /已解压，待整理.*尚未确认目标目录中的解压结果.*原压缩包已保留/);
    assert.equal(first.cloud.get("root").some(item => item.archive), true);
    assert.equal(first.calls.filter(call => call.url.endsWith("/rb/delete")).length, 0);
    assert.equal(first.archiveActionLabel(), "继续整理");
    assert.equal(first.taskEvents.filter(([stage]) => stage === "submitted").length, 1);

    const reopened = startScript("电影.zip", {"": [file("电影.mp4")]}, {
        cloud: first.cloud,
        storage: first.storage
    });
    await reopened.click(true);
    assert.deepEqual(reopened.alerts, []);
    assert.deepEqual(reopened.tree(), {"电影.mp4": "file"});
    assert.equal(reopened.cloud.get("root").some(item => item.archive), false);
    assert.equal(reopened.calls.filter(call => call.url.endsWith("/rb/delete")).length, 1);
    assert.equal(reopened.taskEvents.filter(([stage]) => stage === "submitted").length, 0);
    assert.equal(reopened.storage.size, 0);
});

test("目标目录缺少部分解压结果时保留原包且不发起删除", async () => {
    const batch = startScript("电影.zip", {"": [file("a.mp4"), file("b.mp4")]}, {
        omitReleasedNames: ["b.mp4"]
    });
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.match(batch.progress.at(-1), /已解压，待整理.*尚未确认目标目录中的解压结果.*原压缩包已保留/);
    assert.deepEqual(batch.tree(), {"电影": {"a.mp4": "file"}});
    assert.equal(batch.cloud.get("root").some(item => item.archive), true);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete")).length, 0);
    assert.equal(batch.storage.size, 1);
});

test("确认结果时目录接口返回 405 保留原包，恢复后沿用原任务确认并删除", async () => {
    const options = {rejectSearchAfterExtract: true};
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, options);
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.match(batch.progress.at(-1), /已解压，待整理.*确认解压结果失败：HTTP 405/);
    assert.equal(batch.cloud.get("root").some(item => item.archive), true);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete")).length, 0);

    options.rejectSearchAfterExtract = false;
    await batch.clickResumeButton();
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
    assert.equal(batch.cloud.get("root").some(item => item.archive), false);
    assert.equal(batch.taskEvents.filter(([stage]) => stage === "submitted").length, 1);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete")).length, 1);
    assert.equal(batch.storage.size, 0);
});

test("同名搜索不完整时按稳定名称排序一页读取目录，避免大目录分页重复", async () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {incompleteNameSearch: true});
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    const listings = batch.calls.filter(call => call.url.endsWith("/files"));
    assert.ok(listings.length >= 1);
    for (const call of listings) {
        assert.equal(call.data.o, "file_name");
        assert.equal(call.data.asc, 1);
        assert.equal(call.data.natsort, 1);
        assert.equal(call.data.limit, 1150);
    }
    assert.equal(batch.cloud.get("root").some(item => item.archive), false);
});

test("115 替换非法字符并截断超长文件名后，仍确认包名目录内的解压结果并删除原包", async () => {
    const longName = "很长的视频文件名".repeat(12) + ".mp4";
    const batch = startScript("电影.zip", {"": [file('片段<1>"特别版".mp4'), file(longName)]}, {
        releasedNameTransform: name => normalize115Name(name, false)
    });
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(Object.keys(batch.tree()["电影"]), [
        normalize115Name('片段<1>"特别版".mp4', false),
        normalize115Name(longName, false)
    ]);
    assert.equal(batch.cloud.get("root").some(item => item.archive), false);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete")).length, 1);
});

test("包名目录内嵌套子目录的文件被 115 改名后仍按数量和类型确认成功", async () => {
    const batch = startScript("合集.zip", {"": [folder("原目录")], 原目录: [folder("子目录"), file("说明.txt")], "原目录/子目录": [
        file('视频<A>.mp4'),
        file("视频B.mp4")
    ]}, {
        releasedNameTransform: name => normalize115Name(name, false)
    });
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.equal(batch.cloud.get("root").some(item => item.archive), false);
    const output = batch.tree()["合集"];
    assert.equal(output["说明.txt"], "file");
    assert.equal(output["子目录"]["视频_A_.mp4"], "file");
    assert.equal(output["子目录"]["视频B.mp4"], "file");
});

test("单视频直接解压遇到 115 替换文件名中的非法字符时仍确认成功并删除原包", async () => {
    const batch = startScript('电<影>.zip', {"": [file('电<影>.mp4')]}, {
        releasedNameTransform: name => normalize115Name(name, false)
    });
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.tree(), {"电_影_.mp4": "file"});
    assert.equal(batch.cloud.get("root").some(item => item.archive), false);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete")).length, 1);
});

test("单视频改名移回后 115 截断目标文件名时，仍按文件编号确认并删除原包", async () => {
    const archiveName = "长" + "名".repeat(80) + ".zip";
    const outputName = archiveName.replace(/\.zip$/, ".mp4");
    const batch = startScript(archiveName, {"": [file("原名.mp4")]}, {
        releasedNameTransform: name => normalize115Name(name, false)
    });
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.equal(batch.cloud.get("root").some(item => item.archive), false);
    assert.equal(batch.tree()[normalize115Name(outputName, false)], "file");
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete")).length, 2);
});

test("115 只落地部分文件时即使文件名被改名也保留原包", async () => {
    const batch = startScript("电影.zip", {"": [file('片段<1>.mp4'), file("片段<2>.mp4")]}, {
        releasedNameTransform: name => normalize115Name(name, false),
        omitReleasedNames: ['片段<2>.mp4']
    });
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.match(batch.progress.at(-1), /已解压，待整理.*尚未确认目标目录中的解压结果.*原压缩包已保留/);
    assert.equal(batch.cloud.get("root").some(item => item.archive), true);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete")).length, 0);
});

test("原压缩包移入回收站失败时保留原包并提示，不报告为删除成功，继续整理可重试删除", async () => {
    const options = {rejectArchiveDelete: true};
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, options);
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
    assert.equal(batch.cloud.get("root").some(item => item.archive), true);
    assert.match(batch.progress.at(-1), /已解压，原包保留.*删除被拒绝.*继续整理/);
    assert.match(batch.progress.at(-1), /1 个待整理/);
    assert.doesNotMatch(batch.progress.at(-1), /1 个完成/);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete")).length, 1);
    assert.equal(batch.storage.size, 1);

    options.rejectArchiveDelete = false;
    await batch.clickResumeButton();
    assert.deepEqual(batch.alerts, []);
    assert.equal(batch.cloud.get("root").some(item => item.archive), false);
    assert.equal(batch.taskEvents.filter(([stage]) => stage === "submitted").length, 1);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete")).length, 2);
    assert.equal(batch.storage.size, 0);
});

test("单视频清理临时目录后删除原包失败时，继续整理不再检查已清理目录", async () => {
    const options = {rejectArchiveDelete: true};
    const batch = startScript("电影.zip", {"": [file("异名.mp4"), file("说明.xlsx")]}, options);
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
    assert.equal(batch.cloud.get("root").some(item => item.archive), true);
    assert.match(batch.progress.at(-1), /已解压，原包保留.*删除被拒绝.*继续整理/);
    assert.equal(batch.storage.size, 1);
    const categoryCallsBefore = batch.calls.filter(call => call.url.endsWith("/category/get")).length;

    options.rejectArchiveDelete = false;
    await batch.clickResumeButton();
    assert.deepEqual(batch.alerts, []);
    assert.equal(batch.cloud.get("root").some(item => item.archive), false);
    assert.equal(batch.taskEvents.filter(([stage]) => stage === "submitted").length, 1);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/category/get")).length, categoryCallsBefore);
    assert.equal(batch.storage.size, 0);
});

const failures = [
    ["全是文档和图片", {"": [file("a.png"), file("b.txt")]}, /顶层没有视频或文件夹/],
    ["空包", {"": []}, /压缩包为空/],
    ["顶层包含压缩包，优先拒绝", {"": [file("a.mp4"), file("inside.TAR.GZ")]}, /inside.TAR.GZ/],
    ["深层包含分卷压缩包，优先拒绝",
        {"": [folder("a"), file("a.mp4")], a: [folder("b")], "a/b": [file("inside.7z.001")]}, /a\/b\/inside\.7z\.001/],
    ["第二页包含嵌套压缩包",
        {"|": {state: true, data: {list: [file("a.mp4")], next_marker: "page2"}},
         "|page2": {state: true, data: {list: [file("b.rar")]}}}, /b\.rar/],
    ["子目录不可读", {"": [folder("坏目录")], "坏目录": {state: false, message: "目录不可读"}}, /目录不可读/],
    ["分页标记异常",
        {"|": {state: true, data: {list: [file("a.mp4")], next_marker: "page2"}},
         "|page2": {state: true, data: {list: [file("b.mp4")], next_marker: "page2"}}}, /分页标记/],
];
for (const [label, index, message] of failures) {
    test(label, async () => {
        const batch = startScript("电影.zip", index);
        await batch.click();
        assert.match(batch.alerts[0], message);
        assert.deepEqual(batch.calls.filter(call => call.type === "POST"), []);
        assert.equal(batch.cloud.get("root").some(item => item.archive), true);
    });
}

test("目标重名在第二页，跳过该压缩包，已有文件保持完整", async () => {
    const batch = startScript("电影.zip", {"": [file("other.mp4")]}, {
        initial: [
            {n: "电影.mp4.备份", fid: "similar", cid: "root"},
            {n: "电影.mp4", fid: "existing", cid: "root"}
        ],
        cloudPageSize: 1
    });
    await batch.click();
    assert.match(batch.alerts[0], /已有同名/);
    assert.deepEqual(batch.calls.filter(call => call.type === "POST"), []);
    assert.deepEqual(batch.tree(), {"电影.mp4": "file", "电影.mp4.备份": "file"});
});

test("长名称搜索缺少总数时使用短关键词，仍按完整名称和父目录判断", async () => {
    const name = "户外摄影合集✅周末行程 远足与露营记录（第二季）日出全程";
    const batch = startScript(name + ".zip", {"": [file(name + ".mp4")]}, {
        rejectLongQuery: true,
        initial: [{n: "副本" + name + ".mp4", fid: "copy", cid: "root"}],
        externalSearchHits: [{n: name + ".mp4", fid: "other", cid: "child"}]
    });
    await batch.click();
    assert.deepEqual(batch.alerts, []);
    assert.equal(batch.tree()[name + ".mp4"], "file");
    const searches = batch.calls.filter(call => call.url.endsWith("/files/search"));
    assert.equal(searches.length, 4);
    assert.equal(searches[1].data.search_value, Array.from(name).slice(-16).join(""));
    assert.equal(searches[3].data.search_value, Array.from(name).slice(-16).join(""));
    assert.ok(!batch.calls.some(call => call.url.endsWith("/files")));
});

test("搜索结果不完整时直接核对目录，异名视频解压并移回后仍可确认编号", async () => {
    const batch = startScript("电影.zip", {"": [file("短名.mp4"), file("说明.txt")]}, {
        incompleteNameSearch: true, cloudPageSize: 1
    });
    await batch.click();
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
    assert.equal(batch.storage.size, 0);
    assert.equal(batch.taskEvents.filter(([stage]) => stage === "submitted").length, 1);
    assert.ok(batch.calls.some(call => call.url.endsWith("/files") && call.data.offset > 0));
});

for (const existing of [
    {n: "电影.mp4", fid: "existing", cid: "root"},
    {n: "电影.mp4", cid: "existing"}
]) {
    test("搜索缺失时拦截目录第二页的同名" + (existing.fid ? "文件" : "文件夹"), async () => {
        const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
            incompleteNameSearch: true, cloudPageSize: 1, initial: [existing]
        });
        await batch.click();
        assert.match(batch.alerts[0], /目标目录已有同名/);
        assert.ok(!batch.calls.some(call => call.type === "POST"));
    });
}

for (const [label, listingResponse] of [
    ["无总数", () => ({state: true, data: []})],
    ["缺页", () => ({state: true, count: 2, data: []})],
    ["页码不符", (data, page) => ({state: true, count: 1, offset: 1, data: page})],
    ["重复页", () => ({state: true, count: 2, data: [{n: "电影.zip", fid: "archive", cid: "root"}]})],
    ["父目录不符", () => ({state: true, count: 1, data: [{n: "电影.zip", fid: "archive", cid: "other"}]})]
]) {
    test("搜索缺失且备用目录" + label + "时保留源包并停止写入", async () => {
        const batch = startScript("电影.zip", {"": [file("异名.mp4")]}, {
            incompleteNameSearch: true, listingResponse
        });
        await batch.click();
        assert.match(batch.alerts[0], /目录列表不完整/);
        assert.ok(!batch.calls.some(call => call.type === "POST"));
    });
}

test("115 拒绝提交时清理本次创建的空目录并保留源包", async () => {
    const batch = startScript("电影.zip", {"": [file("a.mp4"), file("b.mp4")]}, {submitRejected: true});
    await batch.click();
    assert.match(batch.alerts[0], /提交被拒绝/);
    assert.deepEqual(batch.tree(), {});
    assert.equal(batch.cloud.get("root").some(item => item.archive), true);
});

test("无法查询云端进度时保留可能仍在写入的目录和源包", async () => {
    const batch = startScript("电影.zip", {"": [file("a.mp4"), file("b.mp4")]}, {progressFailed: true});
    await batch.click();
    assert.deepEqual(batch.alerts, []);
    assert.match(batch.progress.at(-1), /已提交，待确认.*原生解压进度查询失败.*已创建的目标目录「电影」/);
    assert.deepEqual(batch.tree(), {"电影": {}});
    assert.equal(batch.cloud.get("root").some(item => item.archive), true);
    assert.equal(batch.workerCalls.length, 3);
});

test("云端进度五分钟未变化后继续等原任务，完成后才提交下一个包", async () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
        extractProgress: [10, 10, 20, 100],
        elapsedPerPoll: 300001,
        initial: [{n: "下一个.zip", fid: "second", pc: "second-pc", archive: true}],
        indexByPickCode: {"second-pc": {"": [file("下一个.mp4")]}}
    });
    await batch.click();
    assert.ok(batch.progress.some(html => html.includes("115 进度暂未更新，继续等待")));
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.taskEvents, [["submitted", "pc"], ["finished", "pc"],
        ["submitted", "second-pc"], ["finished", "second-pc"]]);
});

for (const [name, entries] of [
    ["直接解压", [file("电影.mp4")]],
    ["包名目录", [file("a.mp4"), file("b.mp4")]]
]) {
    test(name + "停滞达到等待上限时暂停整批，继续队列沿用已提交任务", async () => {
        const options = {
            extractProgress: [0, 0, 100],
            elapsedPerPoll: 1200001,
            initial: [{n: "下一个.zip", fid: "second", pc: "second-pc", archive: true}],
            indexByPickCode: {"second-pc": {"": [file("下一个.mp4")]}}
        };
        const batch = startScript("电影.zip", {"": entries}, options);
        await batch.click();
        assert.match(batch.progress.at(-1), /已提交，待确认.*仍在排队|仍在排队.*已提交，待确认/);
        assert.deepEqual(batch.alerts, []);
        assert.deepEqual(batch.taskEvents, [["submitted", "pc"]]);
        assert.equal(batch.archiveActionLabel(), "继续解压");
        assert.equal(JSON.parse(batch.storage.get("115-smart-extract:staging:pc")).extractId, "task");

        options.elapsedPerPoll = 0;
        await batch.clickResumeButton();
        assert.deepEqual(batch.taskEvents, [["submitted", "pc"], ["finished", "pc"],
            ["submitted", "second-pc"], ["finished", "second-pc"]]);
        assert.equal(batch.storage.size, 0);
    });
}

test("115 明确拒绝繁忙时等待并重试同一提交，复用单个目标目录", async () => {
    const batch = startScript("电影.zip", {"": [file("a.mp4"), file("b.mp4")]}, {busyReplies: 2});
    await batch.click();
    assert.ok(batch.progress.some(html => html.includes("115 有任务正在解压，等待空闲")));
    assert.deepEqual(batch.alerts, []);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/files/add")).length, 1);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/files/add_extract_file")).length, 3);
    assert.deepEqual(batch.tree(), {"电影": {"a.mp4": "file", "b.mp4": "file"}});
});

test("115 持续繁忙时暂停，点击继续队列从被拒绝的包开始", async () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
        busyReplies: 5,
        initial: [{n: "下一个.zip", fid: "second", pc: "second-pc", archive: true}],
        indexByPickCode: {"second-pc": {"": [file("下一个.mp4")]}}
    });
    await batch.click();
    assert.match(batch.progress.at(-1), /解压队列已暂停.*等待 115 空闲/);
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.taskEvents, Array.from({length: 5}, () => ["submitted", "pc"]));
    await batch.clickResumeButton();
    assert.deepEqual(batch.taskEvents.slice(5), [["submitted", "pc"], ["finished", "pc"],
        ["submitted", "second-pc"], ["finished", "second-pc"]]);
});

test("重命名失败时保留已解压的视频和原包", async () => {
    const batch = startScript("电影.zip", {"": [file("原名.mp4")]}, {renameRejected: true});
    await batch.click();
    assert.deepEqual(batch.alerts, []);
    assert.match(batch.progress.at(-1), /已解压，待整理.*改名被拒绝/);
    assert.deepEqual(batch.tree(), {"解压临时-test": {"原名.mp4": "file"}});
    assert.equal(batch.cloud.get("root").some(item => item.archive), true);
});

test("批量解压跳过含嵌套压缩包的项目，并继续处理后续项目", async () => {
    const batch = startScript("电影.zip", {"": [file("inner.zip")]}, {
        initial: [{n: "第二个.zip", pc: "pc2", fid: "archive2", cid: "root", archive: true}],
        indexByPickCode: {pc2: {"": [file("第二个.mp4")]}}
    });
    await batch.click();
    assert.equal(batch.alerts.length, 1);
    assert.match(batch.alerts[0], /电影.zip.*\n.*inner.zip/);
    assert.deepEqual(batch.tree(), {"第二个.mp4": "file"});
    assert.deepEqual(batch.cloud.get("root").filter(item => item.archive).map(item => item.fid), ["archive"]);
});

test("页面的 Number 没有静态方法时，目录检查和解压进度仍可运行", async () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4"), file("说明.txt")]}, {
        numberBinding: value => Number(value),
        extractProgress: ["Infinity", "45", "100"]
    });
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
    assert.ok(batch.progress.some(html => html.includes('class="queue-status">45%')));
    assert.ok(batch.progress.at(-1).includes('class="queue-status">100%'));
});

test("顶部工具栏未出现时仍能点击单包解压，并立即显示检查进度", async () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
        withoutToolbar: true,
        parentIdOnly: true
    });
    const pending = batch.click(true);
    assert.match(batch.progress.at(-1), /正在检查和解压压缩包/);
    await pending;
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
});

test("文件行缺少名称时，单包按钮提示错误而不发出请求", () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {noArchiveTitle: true});
    batch.clickArchiveButton();
    assert.match(batch.alerts[0], /无法读取这个压缩包的信息/);
    assert.deepEqual(batch.calls, []);
});

test("115 调整视频名且列表延迟更新时，仍将唯一视频改名后移回并清理临时目录", async () => {
    const batch = startScript("电影.zip", {"": [
        {...file("电影 示例.mp4"), size: "2163123400"},
        file("其他.xlsx")
    ]}, {
        releasedFileName: "电影_示例.mp4",
        newFolderHttpErrors: [404, 503],
        stagedHttpErrors: [503],
        stagedVisibilityReads: 17,
        destinationHttpErrors: [502],
        destinationVisibilityReads: 17,
        cleanupVisibilityReads: 1,
        progressErrors: 1
    });
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
    assert.equal(batch.cloud.get("root").some(item => item.archive), false);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/files/move")).length, 1);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete")).length, 2);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete") && call.data.fid[0] === "archive").length, 1);
});

test("115 返回移动成功却未在原目录显示结果时，保留临时目录与原包并提示", async () => {
    const batch = startScript("电影.zip", {"": [file("原名.mp4")]}, {moveWithoutEffect: true});
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.match(batch.progress.at(-1), /已解压，待整理.*115 尚未确认原目录中的结果/);
    assert.deepEqual(batch.tree(), {"解压临时-test": {"电影.mp4": "file"}});
    assert.equal(batch.cloud.get("root").some(item => item.archive), true);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete")).length, 0);
});

test("单视频经 115 Worker 查询进度，全程只提交一次云解压请求", async () => {
    const batch = startScript("电影.zip", {"": [file("原名.mp4"), file("说明.xlsx")]}, {
        extractProgress: ["27", "64", "100"]
    });
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/files/add_extract_file")).length, 1);
    assert.equal(batch.workerCalls.length, 3);
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
});

test("提交超时和移回超时分别指出失败的操作", async () => {
    const submit = startScript("电影.zip", {"": [file("原名.mp4")]}, {submitTimeout: true});
    await submit.click(true);
    assert.match(submit.alerts[0], /提交云解压任务失败：请求超时/);
    assert.equal(submit.workerCalls.length, 0);

    const move = startScript("电影.zip", {"": [file("原名.mp4")]}, {moveTimeout: true});
    await move.click(true);
    assert.deepEqual(move.alerts, []);
    assert.match(move.progress.at(-1), /已解压，待整理.*将结果移回原目录失败：请求超时/);
    assert.deepEqual(move.tree(), {"解压临时-test": {"电影.mp4": "file"}});
});

test("原生进度组件无法启动时，单独显示原因并保留源包", async () => {
    const batch = startScript("电影.zip", {"": [file("原名.mp4")]}, {workerStartupFailed: true});
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.match(batch.progress.at(-1), /已提交，待确认.*无法启动 115 原生解压进度组件/);
    assert.equal(batch.cloud.get("root").some(item => item.archive), true);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete")).length, 0);
});

test("目录列表全部返回 405 时，单视频仍能读取临时结果、移回并清理", async () => {
    const batch = startScript("电影.zip", {"": [file("异名.mp4"), file("说明.xlsx")]}, {
        nestedSearchEnvelope: true,
        externalSearchHits: [{name: "电影.mp4", file_type: "1", file_id: "elsewhere", parent_id: "child"}]
    });
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
    assert.ok(batch.calls.some(call => call.url.endsWith("/files/search") && call.data.search_value === "电影.mp4"));
    assert.ok(batch.calls.some(call => call.url.endsWith("/files/medialist") && call.data.cid !== "root"));
    assert.ok(batch.calls.some(call => call.url.endsWith("/category/get") && call.data.cid !== "root"));
    assert.ok(!batch.calls.some(call => call.url.endsWith("/natsort/files.php")));
});

test("名称搜索也返回 405 时提示具体阶段，且不创建目录或提交解压", async () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {rejectSearch: true});
    await batch.click(true);
    assert.match(batch.alerts[0], /检查目标目录同名项失败：HTTP 405/);
    assert.deepEqual(batch.calls.filter(call => call.type === "POST"), []);
});

test("临时目录里另有文件夹时保留该目录，即使视频已经成功移回", async () => {
    const batch = startScript("电影.zip", {"": [file("异名.mp4"), file("保留.xlsx")]}, {
        addUnexpectedFolderAfterMove: true
    });
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.tree(), {"电影.mp4": "file", "解压临时-test": {"其他目录": {}}});
    assert.match(batch.progress.at(-1), /临时目录待清理.*临时目录非空（文件 0，文件夹 1）.*继续整理/);
    assert.match(batch.progress.at(-1), /1 个待整理/);
    assert.equal(batch.storage.size, 1);
    assert.ok(!batch.calls.some(call => call.url.endsWith("/rb/delete")));
});

test("提交前确认临时目录可读取，405 时不提交解压并清理空目录", async () => {
    const batch = startScript("电影.zip", {"": [file("异名.mp4")]}, {rejectStagingRead: true});
    await batch.click(true);
    assert.match(batch.alerts[0], /读取临时目录中的解压视频失败：HTTP 405/);
    assert.deepEqual(batch.tree(), {});
    assert.ok(batch.cloud.get("root").some(item => item.archive));
    assert.ok(!batch.calls.some(call => call.url.endsWith("/files/add_extract_file")));
    assert.equal(batch.calls.filter(call => call.url.endsWith("/files/medialist")).length, 1);
});

test("暂时读不到临时目录时只重查三次，耗尽后不提交解压", async () => {
    const batch = startScript("电影.zip", {"": [file("异名.mp4"), file("说明.txt")]}, {
        newFolderHttpErrors: [404, 503, 404, 503]
    });
    await batch.click(true);
    assert.match(batch.alerts[0], /读取临时目录中的解压视频失败：HTTP 404/);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/files/medialist")).length, 3);
    assert.equal(batch.taskEvents.length, 0);
    assert.deepEqual(batch.tree(), {});
});

test("解压后等待耗尽显示待整理，再次整理沿用同一任务", async () => {
    const batch = startScript("电影.zip", {"": [file("异名.mp4"), file("说明.txt")]}, {
        stagedVisibilityReads: 26
    });
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.match(batch.progress.at(-1), /已解压，待整理.*继续整理/);
    assert.deepEqual(batch.tree(), {"解压临时-test": {"异名.mp4": "file"}});
    await batch.clickResumeButton();
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
    assert.equal(batch.taskEvents.filter(([stage]) => stage === "submitted").length, 1);
    assert.equal(batch.cloud.get("root").some(item => item.archive), false);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete") && call.data.fid[0] === "archive").length, 1);
});

test("解压后限流时保留待整理状态，不连续请求或移动", async () => {
    const batch = startScript("电影.zip", {"": [file("异名.mp4"), file("说明.txt")]}, {
        stagedHttpErrors: [429, 429]
    });
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.match(batch.progress.at(-1), /已解压，待整理.*HTTP 429/);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/files/medialist")).length, 2);
    assert.ok(!batch.calls.some(call => call.url.endsWith("/files/move")));
    assert.deepEqual(batch.tree(), {"解压临时-test": {"异名.mp4": "file"}});
});

test("两个视频原名解压到新建的包名目录，不依赖格式不完整的同名搜索", async () => {
    const batch = startScript("电影 ❤️.zip", {"": [file("原名一.mp4"), file("原名二.mp4")]}, {
        incompleteNameSearch: true
    });
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.tree(), {"电影 ❤️": {"原名一.mp4": "file", "原名二.mp4": "file"}});
    assert.ok(!batch.calls.some(call => call.url.endsWith("/files/search") ||
        call.url.endsWith("/files/batch_rename") || call.url.endsWith("/files/move")));
});

test("115 拒绝创建同名文件夹时，停止解压并保留现有目录和源包", async () => {
    const batch = startScript("电影.zip", {"": [file("原名一.mp4"), file("原名二.mp4")]}, {
        initial: [{n: "电影", cid: "existing"}],
        incompleteNameSearch: true
    });
    await batch.click(true);
    assert.match(batch.alerts[0], /已有同名文件夹「电影」/);
    assert.equal(batch.cloud.get("root").find(item => item.n === "电影").cid, "existing");
    assert.ok(batch.cloud.get("root").some(item => item.archive));
    assert.ok(!batch.calls.some(call => call.url.endsWith("/files/add_extract_file") || call.url.endsWith("/rb/delete")));
});

test("批量只解压点击时勾选的压缩包，跳过混选条目并按文件列表顺序执行", async () => {
    const checkedIds = ["archive", "second", "movie", "folder", "hidden"];
    const batch = startScript("第一个.zip", {"": [file("第一个.mp4")]}, {
        checkedIds,
        initial: [
            {n: "未勾选.rar", fid: "unchecked", pc: "unchecked-pc", archive: true, selectedClass: true},
            {n: "混选.mp4", fid: "movie", pc: "movie-pc"},
            {n: "混选文件夹.zip", cid: "folder-dir", fid: "folder", pc: "folder-pc", file_type: "0"},
            {n: "隐藏视图.zip", fid: "hidden", pc: "hidden-pc", archive: true, hidden: true},
            {n: "第二个.7Z", fid: "second", pc: "second-pc", archive: true, customSelection: true}
        ],
        indexByPickCode: {"second-pc": {"": [file("第二个.mp4")]}}
    });
    const pending = batch.click();
    checkedIds.push("unchecked");
    await pending;
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.taskEvents, [
        ["submitted", "pc"], ["finished", "pc"],
        ["submitted", "second-pc"], ["finished", "second-pc"]
    ]);
    assert.deepEqual(batch.calls.filter(call => call.url.endsWith("/files/extract_info")).map(call => call.data.pick_code), ["pc", "second-pc"]);
    assert.deepEqual(Array.from(batch.cloud.get("root").filter(item => item.archive).map(item => item.fid)), ["unchecked", "hidden"]);
    assert.deepEqual(Array.from(batch.calls.filter(call => call.url.endsWith("/rb/delete")).map(call => call.data.fid[0])),
        ["archive", "second"]);
    assert.ok(!batch.calls.some(call => call.url.endsWith("/files/search") && call.data.type === 5));
});

test("连续点击单包即时更新排队数，收起队列后仍显示进度并可展开看结果", async () => {
    const batch = startScript("第一个.zip", {"": [file("第一个.mp4")]}, {
        keepQueueClosed: true,
        extractProgress: [25, 100],
        initial: [
            {n: "第二个.zip", fid: "second", pc: "second-pc", archive: true},
            {n: "第三个.zip", fid: "third", pc: "third-pc", archive: true}
        ],
        indexByPickCode: {
            "second-pc": {"": [file("第二个.mp4")]},
            "third-pc": {"": [file("第三个.mp4")]}
        }
    });
    assert.equal(batch.progressPanel.hidden, true);
    assert.equal(batch.queueButton.textContent, "解压队列");
    batch.queueButton.dispatch("click");
    assert.match(batch.progressPanel.innerHTML, /暂无解压任务/);

    batch.clickArchiveButton(0);
    batch.clickArchiveButton(1);
    batch.clickArchiveButton(1);
    assert.equal(batch.queueButton.textContent, "解压队列 · 1 个处理中 · 1 个排队");
    assert.match(batch.progressPanel.innerHTML, /data-state="active".*第一个.zip.*第二个.zip.*排队中/);
    for (let tick = 0; !batch.queueButton.textContent.includes("25%") && tick < 10; tick++) {
        await new Promise(resolve => setImmediate(resolve));
    }
    assert.match(batch.queueButton.textContent, /解压 25%.*1 个排队/);
    batch.clickQueueAction("collapse");
    assert.equal(batch.queueButton.getAttribute("aria-expanded"), "false");
    await batch.settle();
    assert.equal(batch.progressPanel.hidden, true);
    assert.equal(batch.queueButton.textContent, "解压队列 · 2 个完成");
    batch.queueButton.dispatch("click");
    assert.match(batch.progressPanel.innerHTML, /本次解压处理结束.*第一个.zip.*100%.*第二个.zip.*100%/);

    batch.clickArchiveButton(2);
    assert.match(batch.progressPanel.innerHTML, /2 个完成.*第一个.zip.*第二个.zip.*data-state="active".*第三个.zip/);
    await batch.settle();
    assert.equal(batch.queueButton.textContent, "解压队列 · 3 个完成");
    assert.deepEqual(batch.taskEvents.filter(([stage]) => stage === "submitted"),
        [["submitted", "pc"], ["submitted", "second-pc"], ["submitted", "third-pc"]]);
    assert.equal(batch.cloud.get("root").some(item => item.archive), false);
    assert.deepEqual(Array.from(batch.calls.filter(call => call.url.endsWith("/rb/delete")).map(call => call.data.fid[0])),
        ["archive", "second", "third"]);
});

test("首次预解压无需密码时，只提交一次并等待目录可读", async () => {
    const replies = [0, {state: true}, 1, 4];
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {preview: {pc: () => replies.shift()}});
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
    const preview = batch.calls.filter(call => call.url.endsWith("/files/push_extract"));
    assert.deepEqual(preview.map(call => call.type), ["GET", "POST", "GET", "GET"]);
    assert.ok(preview.every(call => !("secret" in call.data)));
});

test("批量遇到加密包时提示到 115 验证，继续解压其他已勾选的包", async () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
        preview: {pc: () => 6},
        initial: [{n: "下一个.zip", fid: "second", pc: "second-pc", archive: true}],
        indexByPickCode: {"second-pc": {"": [file("下一个.mp4")]}}
    });
    await batch.click();
    assert.match(batch.alerts[0], /请先在 115 的云解压窗口完成验证/);
    assert.deepEqual(batch.calls.filter(call => call.url.endsWith("/files/push_extract"))
        .map(call => call.type), ["GET"]);
    assert.ok(batch.calls.every(call => !("secret" in call.data)));
    assert.deepEqual(batch.taskEvents, [["submitted", "second-pc"], ["finished", "second-pc"]]);
    assert.deepEqual(batch.tree(), {"下一个.mp4": "file"});
    assert.deepEqual(Array.from(batch.cloud.get("root").filter(item => item.archive).map(item => item.fid)), ["archive"]);
    assert.deepEqual(Array.from(batch.calls.filter(call => call.url.endsWith("/rb/delete")).map(call => call.data.fid[0])), ["second"]);
});

test("115 云解压窗口已完成验证时，单包按原规则解压", async () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {preview: {pc: () => 4}});
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.calls.filter(call => call.url.endsWith("/files/push_extract"))
        .map(call => call.type), ["GET"]);
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
});

test("首次预解压的提交被 115 拒绝并要求密码时，提示到云解压窗口验证", async () => {
    const replies = [0, {state: false, message: "请输入解压密码"}];
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {preview: {pc: () => replies.shift()}});
    await batch.click(true);
    assert.match(batch.alerts[0], /请先在 115 的云解压窗口完成验证/);
    assert.ok(batch.calls.every(call => !("secret" in call.data)));
    assert.deepEqual(batch.taskEvents, []);
});

test("查询预解压结果遇到 HTTP 限频时提示并继续下一个勾选包", async () => {
    const replies = [0, {state: true}, {httpError: 429}];
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
        preview: {pc: () => replies.shift()},
        initial: [{n: "下一个.zip", fid: "second", pc: "second-pc", archive: true}],
        indexByPickCode: {"second-pc": {"": [file("下一个.mp4")]}}
    });
    await batch.click();
    assert.match(batch.alerts[0], /查询预解压状态失败.*429/);
    assert.deepEqual(batch.tree(), {"下一个.mp4": "file"});
});

test("跳过仍在预解压的压缩包后，继续解压其他勾选包", async () => {
    const replies = [0, {state: true}];
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
        preview: {pc: () => replies.shift()},
        initial: [{n: "下一个.zip", fid: "second", pc: "second-pc", archive: true}],
        indexByPickCode: {"second-pc": {"": [file("下一个.mp4")]}}
    });
    const pending = batch.click();
    for (let turn = 0; turn < 15 && replies.length; turn++) {
        await Promise.resolve();
    }
    assert.equal(replies.length, 0);
    assert.match(batch.progress.at(-1), /预解压中/);
    batch.clickSkipButton();
    await pending;
    assert.deepEqual(batch.alerts, []);
    assert.match(batch.progress.at(-1), /已跳过/);
    assert.deepEqual(batch.tree(), {"下一个.mp4": "file"});
});

test("单独点击预解压时，加密包只提示验证，普通包可预解压但不释放文件", async () => {
    const replies = [0, {state: true}, 4];
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
        initial: [{n: "下一个.zip", fid: "second", pc: "second-pc", archive: true}],
        preview: {pc: () => 6, "second-pc": () => replies.shift()}
    });
    await batch.clickPreButton();
    assert.deepEqual(batch.alerts, []);
    assert.match(batch.progress.at(-1), /本次预解压处理结束/);
    assert.match(batch.progress.at(-1), /请先在 115 的云解压窗口完成验证/);
    assert.match(batch.progress.at(-1), /100%/);
    assert.ok(batch.calls.every(call => !("secret" in call.data)));
    assert.deepEqual(batch.taskEvents, []);
    assert.deepEqual(batch.tree(), {});
});

test("未勾选、或只勾选非压缩文件时，批量解压提示且不发请求", async () => {
    for (const checkedIds of [[], ["movie"]]) {
        const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
            checkedIds,
            initial: [{n: "电影.mp4", fid: "movie", pc: "movie-pc"}]
        });
        await batch.clickBatchButton();
        assert.deepEqual(batch.alerts, ["请先勾选需要解压的压缩包"]);
        assert.deepEqual(batch.calls, []);
    }
});

test("文件列表有勾选项时，即使普通工具栏不存在也能批量解压", async () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {withoutToolbar: true});
    await batch.click();
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
});

test("改名失败后点击进度里的继续整理，只移回已解压视频", async () => {
    const index = {"": [file("原名.mp4"), file("说明.xlsx")]};
    const options = {renameRejected: true};
    const batch = startScript("电影.zip", index, options);
    await batch.click(true);
    assert.match(batch.progress.at(-1), /继续整理/);
    assert.deepEqual(batch.tree(), {"解压临时-test": {"原名.mp4": "file"}});
    options.renameRejected = false;
    await batch.clickResumeButton();
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
    assert.equal(batch.taskEvents.filter(([stage]) => stage === "submitted").length, 1);
    assert.equal(batch.cloud.get("root").some(item => item.archive), false);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete") && call.data.fid[0] === "archive").length, 1);
    assert.equal(batch.storage.size, 0);
});

test("刷新后识别已生效的移动请求，确认文件位置并清理空临时目录", async () => {
    const index = {"": [file("原名.mp4"), file("说明.xlsx")]};
    const first = startScript("电影.zip", index, {moveAppliedButTimedOut: true});
    await first.click(true);
    assert.deepEqual(first.alerts, []);
    assert.match(first.progress.at(-1), /已解压，待整理.*移回原目录失败：请求超时/);
    assert.deepEqual(first.tree(), {"解压临时-test": {}, "电影.mp4": "file"});

    const reopened = startScript("电影.zip", index, {cloud: first.cloud, storage: first.storage});
    assert.equal(reopened.archiveActionLabel(), "继续整理");
    await reopened.click(true);
    assert.deepEqual(reopened.alerts, []);
    assert.deepEqual(reopened.tree(), {"电影.mp4": "file"});
    assert.ok(!reopened.calls.some(call => /\/files\/(add_extract_file|batch_rename|move)$/.test(call.url)));
    assert.equal(reopened.cloud.get("root").some(item => item.archive), false);
    assert.equal(reopened.calls.filter(call => call.url.endsWith("/rb/delete") && call.data.fid[0] === "archive").length, 1);
    assert.equal(reopened.storage.size, 0);
});

test("临时视频的文件编号改变时停止整理，保留临时目录和源包", async () => {
    const options = {renameRejected: true};
    const batch = startScript("电影.zip", {"": [file("原名.mp4")]}, options);
    await batch.click(true);
    const stagedFolder = batch.cloud.get("root").find(item => item.n.startsWith("解压临时-"));
    batch.cloud.get(stagedFolder.cid)[0].fid = "different-file";
    options.renameRejected = false;
    const beforeRetry = batch.calls.length;
    await batch.clickResumeButton();
    assert.deepEqual(batch.alerts, []);
    assert.match(batch.progress.at(-1), /已解压，待整理.*视频与本次解压记录不符/);
    assert.deepEqual(batch.calls.slice(beforeRetry).filter(call => call.type === "POST"), []);
    assert.ok(batch.cloud.get("root").some(item => item.archive));
});

test("云解压进度查询失败后，继续使用原任务编号等待完成", async () => {
    const options = {progressFailed: true};
    const batch = startScript("电影.zip", {"": [file("原名.mp4")]}, options);
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.match(batch.progress.at(-1), /已提交，待确认.*原生解压进度查询失败/);
    options.progressFailed = false;
    await batch.clickResumeButton();
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
    assert.equal(batch.workerCalls.length, 4);
    assert.equal(batch.taskEvents.filter(([stage]) => stage === "submitted").length, 1);
    assert.equal(batch.cloud.get("root").some(item => item.archive), false);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete") && call.data.fid[0] === "archive").length, 1);
});

test("打开回收站按钮位于清空回收站右侧，批量解压按钮位于打开回收站右侧", () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]});
    const controls = batch.trashAnchor.parentNode.children;
    const recycle = controls.find(node => node.getAttribute?.("data-115-clear-trash") !== null);
    const openRecycle = controls.find(node => node.getAttribute?.("data-115-open-trash") !== null);
    assert.ok(recycle, "清空回收站按钮已挂载");
    assert.ok(openRecycle, "打开回收站按钮已挂载");
    assert.equal(openRecycle.textContent, "打开回收站");
    assert.equal(controls[controls.indexOf(recycle) + 1], openRecycle);
    assert.equal(controls[controls.indexOf(openRecycle) + 1], batch.batchButtonNode());
});

test("点击打开回收站在新标签页打开 115 回收站，非可信点击不触发", () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]});
    batch.clickOpenRecycleButton(false);
    assert.deepEqual(batch.openedUrls, []);
    batch.clickOpenRecycleButton(true);
    assert.deepEqual(batch.openedUrls, [["https://115.com/?tab=rb&mode=wangpan", "_blank", "noopener"]]);
});

test("首次清空回收站时保存安全密钥到本地，之后单击直接清空", async () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]});
    batch.clickRecycleButton();
    assert.equal(batch.dialogs.length, 1);
    assert.equal(batch.dialogs[0].open, true);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/clean")).length, 0);

    batch.submitRecyclePassword("123456");
    await batch.settle();
    assert.equal(batch.storage.get("115-smart-extract:recycle-password"), "123456");
    assert.deepEqual(batch.calls.filter(call => call.url.endsWith("/rb/clean"))
        .map(call => call.data.password), ["123456"]);
    assert.match(batch.noticeText(), /回收站已清空/);

    batch.clickRecycleButton();
    await batch.settle();
    assert.equal(batch.dialogs.length, 1);
    assert.deepEqual(batch.calls.filter(call => call.url.endsWith("/rb/clean"))
        .map(call => call.data.password), ["123456", "123456"]);
});

test("安全密钥已在 115 端修改时，清理失败后可重新输入并保存", async () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
        storage: new Map([["115-smart-extract:recycle-password", "111111"]]),
        cleanResult: password => password === "111111" ?
            {state: false, message: "安全密钥错误"} : {state: true}
    });
    batch.clickRecycleButton();
    await batch.settle();
    assert.match(batch.noticeText(), /安全密钥错误/);
    assert.equal(batch.dialogs.length, 1);
    assert.match(batch.dialogs[0].innerHTML, /清理未完成/);

    batch.submitRecyclePassword("654321");
    await batch.settle();
    assert.equal(batch.storage.get("115-smart-extract:recycle-password"), "654321");
    assert.deepEqual(batch.calls.filter(call => call.url.endsWith("/rb/clean"))
        .map(call => call.data.password), ["111111", "654321"]);
    assert.match(batch.noticeText(), /回收站已清空/);
});

test("非 6 位数字安全密钥不保存，也不发起清空", async () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]});
    batch.clickRecycleButton();
    batch.submitRecyclePassword("12345");
    await batch.settle();
    assert.equal(batch.storage.has("115-smart-extract:recycle-password"), false);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/clean")).length, 0);
    assert.equal(batch.dialogs[0].open, true);
});

test("清空请求失败时提示原因并允许重新输入安全密钥", async () => {
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
        storage: new Map([["115-smart-extract:recycle-password", "123456"]]),
        cleanError: true
    });
    batch.clickRecycleButton();
    await batch.settle();
    assert.match(batch.noticeText(), /清空回收站失败：HTTP 500/);
    assert.equal(batch.dialogs.length, 1);
});
