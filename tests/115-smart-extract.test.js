const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {test} = require("node:test");
const vm = require("node:vm");

const script = readFileSync(join(__dirname, "..", "userscripts/115-smart-extract.user.js"), "utf8");
const file = (name) => ({file_name: name, file_category: "1"});
const folder = (name) => ({file_name: name, file_category: 0});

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
    const extractProgress = [...(options.extractProgress ?? [])];
    let progressErrors = options.progressErrors ?? 0;
    let stagedVisibilityReads = options.stagedVisibilityReads ?? 0;
    let destinationVisibilityReads = options.destinationVisibilityReads ?? 0;
    let cleanupVisibilityReads = options.cleanupVisibilityReads ?? 0;
    let lastMove;
    let localButton;
    const actions = {
        querySelector: () => localButton,
        prepend: button => { localButton = button; }
    };
    let pendingExtraction;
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

    function copyToCloud(cid, items, itemIndex, prefix = "") {
        const destination = cloud.get(cid);
        for (const item of items) {
            if (Number(item.file_category) === 0) {
                const path = prefix ? prefix + "/" + item.file_name : item.file_name;
                const children = itemIndex[path] ?? [];
                if (!containsFiles(children, path, itemIndex)) continue;
                const id = "dir-" + ++nextId;
                destination.push({n: item.file_name, cid: id});
                cloud.set(id, []);
                copyToCloud(id, children, itemIndex, path);
            } else {
                destination.push({n: options.releasedFileName ?? item.file_name, fid: "file-" + ++nextId, cid, s: item.size});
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
                if (+percent === 100) {
                    taskEvents.push(["finished", pendingExtraction.pickCode]);
                    copyToCloud(pendingExtraction.cid, pendingExtraction.items, pendingExtraction.itemIndex, pendingExtraction.sourcePath);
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
            if (options.incompleteNameSearch && data.type !== 5) {
                success({state: true, data: {}});
                return;
            }
            if (options.rejectSearch) {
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
        } else if (path === "/natsort/files.php") {
            error({status: 405}, "error");
            return;
        } else if (path === "/files/medialist") {
            assert.equal(data.cur, 1);
            assert.equal(data.type, -1);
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
                match.n = name;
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
        } else if (path === "/rb/delete") {
            const parent = cloud.get(String(data.pid));
            parent.splice(parent.findIndex(entry => getId(entry) === data.fid[0]), 1);
        } else {
            assert.fail("unexpected API " + path);
        }
        success(response);
    };

    const toolbar = {isConnected: true, appendChild(node) { node.parentNode = this; }};
    let progressPanel;
    let progressClick;
    const document = {
        body: {
            appendChild(node) { node.parentNode = this; },
            querySelector: () => progressPanel,
            insertAdjacentHTML(position, html) {
                progress.push(html);
                progressPanel = {
                    remove() { progressPanel = undefined; },
                    addEventListener(event, fn) { progressClick = fn; }
                };
            }
        },
        getElementById: () => null,
        addEventListener(event, fn, capture = false) {
            const handlers = documentHandlers.get(event) ?? [];
            handlers.push({fn, capture});
            documentHandlers.set(event, handlers);
        },
        createElement: () => ({}),
        querySelectorAll: () => rows,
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
                closest: () => row,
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
    const scriptStorage = options.scriptStorage ?? new Map();
    vm.runInNewContext(script, {
        document,
        top: {document},
        window: {top: {document}, alert: value => alerts.push(value), Worker, localStorage},
        unsafeWindow: {jQuery: $},
        GM_getValue: (key, fallback) => scriptStorage.get(key) ?? fallback,
        GM_setValue: (key, value) => scriptStorage.set(key, value),
        AbortController,
        DOMException,
        DOMParser,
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

    function tree(cid = "root") {
        return Object.fromEntries(cloud.get(cid).filter(entry => !entry.archive).map(entry => [
            entry.n, entry.fid ? "file" : tree(entry.cid)
        ]));
    }

    function archiveActionLabel() {
        documentHandlers.get("mouseover").find(handler => handler.capture).fn({target: row});
        assert.ok(localButton);
        return localButton.querySelector("span").textContent;
    }

    function clickArchiveButton() {
        archiveActionLabel();
        const event = {
            stopped: false,
            target: {closest: selector => selector === "[data-115-smart-extract]" ? localButton : null},
            preventDefault() {},
            stopPropagation() { this.stopped = true; }
        };
        documentHandlers.get("click").filter(handler => handler.capture).forEach(handler => handler.fn(event));
        assert.ok(event.stopped);
    }

    function clickBatchButton() {
        const batch = [...clickHandlers].find(([html]) => html.includes("批量解压"));
        assert.equal(parsedControls.get(batch[0]).parentNode, document.body);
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
        for (let tick = 0; !progress.at(-1)?.includes("本次解压处理结束") && tick < 100; tick++) {
            await new Promise(resolve => setImmediate(resolve));
        }
        assert.match(progress.at(-1) ?? "", /本次解压处理结束/);
    }

    async function clickResumeButton() {
        const resume = {getAttribute: () => "1"};
        const event = {target: {closest: selector => selector === "[data-115-resume-job]" ? resume : null}};
        progressClick(event);
        await waitForQueue();
    }

    async function clickPreButton() {
        const pre = [...clickHandlers].find(([html]) => html.includes("unzipallpre"));
        assert.equal(parsedControls.get(pre[0]).parentNode, toolbar);
        return pre[1]();
    }

    function clickSkipButton() {
        assert.match(progress.at(-1), /跳过此包/);
        const skip = {getAttribute: () => "1"};
        progressClick({target: {closest: selector => selector === "[data-115-skip-preview]" ? skip : null}});
    }

    return {calls, alerts, cloud, storage, progress, tree, click, clickArchiveButton, clickBatchButton,
        clickResumeButton, clickPreButton, clickSkipButton, archiveActionLabel, workerCalls, taskEvents};
}

const successfulCases = [
    ["同名单文件夹", [folder("电影")], {"电影": [file("原名.mp4"), file("封面.jpg")]},
        {"电影": {"原名.mp4": "file", "封面.jpg": "file"}}, false],
    ["异名单文件夹", [folder("原目录")], {"原目录": [folder("下层")], "原目录/下层": [file("原名.mp4")]},
        {"电影": {"下层": {"原名.mp4": "file"}}}, false],
    ["单个同名视频和 3 个其他文件", [file("电影.mp4"), file("a.txt"), file("b.txt"), file("c.jpg")], {},
        {"电影.mp4": "file"}, true],
    ["单个异名视频和 3 个其他文件", [file("任意长度的原始文件名.MKV"), file("a.txt"), file("b.txt"), file("c.jpg")], {},
        {"电影.MKV": "file"}, true],
    ["单个同名视频和 4 个其他文件", [file("电影.mp4"), file("a"), file("b"), file("c"), file("d")], {},
        {"电影": {"电影.mp4": "file", a: "file", b: "file", c: "file", d: "file"}}, false],
    ["单个异名视频和 4 个其他文件", [file("异名.mp4"), file("a"), file("b"), file("c"), file("d")], {},
        {"电影": {"异名.mp4": "file", a: "file", b: "file", c: "file", d: "file"}}, false],
    ["多个视频和其他文件", [file("01.mp4"), file("02.webm"), file("a"), file("b"), file("c"), file("d")], {},
        {"电影": {"01.mp4": "file", "02.webm": "file"}}, true],
    ["多个文件夹，含空目录", [folder("a"), folder("b")], {a: [folder("a1")], "a/a1": [], b: [file("c")]},
        {"电影": {a: {a1: {}}, b: {c: "file"}}}, false],
    ["单个异名空文件夹", [folder("old")], {old: []}, {"电影": {}}, false],
    ["文件夹和散文件混合，保留全部", [folder("电影"), file("片段.mp4"), file("说明.txt")], {"电影": [file("x")]},
        {"电影": {"电影": {x: "file"}, "片段.mp4": "file", "说明.txt": "file"}}, false],
    ["多视频且没有副文件", [file("a.mp4"), file("b.m4v")], {}, {"电影": {"a.mp4": "file", "b.m4v": "file"}}, false],
    ["只有一个异名视频", [file("a.mov")], {}, {"电影.mov": "file"}, false],
];
for (const [label, root, subdirs, expected, retainsArchive] of successfulCases) {
    test(label, async () => {
        const batch = startScript("电影.zip", {"": root, ...subdirs});
        await batch.click(label === "只有一个异名视频");
        assert.deepEqual(batch.tree(), expected);
        assert.deepEqual(batch.alerts, []);
        assert.equal(batch.cloud.get("root").some(item => item.archive), retainsArchive);
    });
}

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
    assert.match(batch.alerts[0], /原生解压进度查询失败/);
    assert.match(batch.alerts[0], /已创建的目标目录「电影」/);
    assert.deepEqual(batch.tree(), {"电影": {}});
    assert.equal(batch.cloud.get("root").some(item => item.archive), true);
    assert.equal(batch.workerCalls.length, 3);
});

test("重命名失败时保留已解压的视频和原包", async () => {
    const batch = startScript("电影.zip", {"": [file("原名.mp4")]}, {renameRejected: true});
    await batch.click();
    assert.match(batch.alerts[0], /改名被拒绝/);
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
    assert.ok(batch.progress.some(html => html.includes("(45%)")));
    assert.ok(batch.progress.at(-1).includes("(100%)"));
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
        stagedVisibilityReads: 5,
        destinationVisibilityReads: 3,
        cleanupVisibilityReads: 1,
        progressErrors: 1
    });
    await batch.click(true);
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
    assert.equal(batch.cloud.get("root").some(item => item.archive), true);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/files/move")).length, 1);
    assert.equal(batch.calls.filter(call => call.url.endsWith("/rb/delete")).length, 1);
});

test("115 返回移动成功却未在原目录显示结果时，保留临时目录与原包并提示", async () => {
    const batch = startScript("电影.zip", {"": [file("原名.mp4")]}, {moveWithoutEffect: true});
    await batch.click(true);
    assert.match(batch.alerts[0], /115 尚未确认原目录中的结果/);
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
    assert.match(move.alerts[0], /将结果移回原目录失败：请求超时/);
    assert.deepEqual(move.tree(), {"解压临时-test": {"电影.mp4": "file"}});
});

test("原生进度组件无法启动时，单独显示原因并保留源包", async () => {
    const batch = startScript("电影.zip", {"": [file("原名.mp4")]}, {workerStartupFailed: true});
    await batch.click(true);
    assert.match(batch.alerts[0], /无法启动 115 原生解压进度组件/);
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
    assert.match(batch.progress.at(-1), /临时目录待清理/);
    assert.ok(!batch.calls.some(call => call.url.endsWith("/rb/delete")));
});

test("提交前确认临时目录可读取，405 时不提交解压并清理空目录", async () => {
    const batch = startScript("电影.zip", {"": [file("异名.mp4")]}, {rejectStagingRead: true});
    await batch.click(true);
    assert.match(batch.alerts[0], /读取临时目录中的解压视频失败：HTTP 405/);
    assert.deepEqual(batch.tree(), {});
    assert.ok(batch.cloud.get("root").some(item => item.archive));
    assert.ok(!batch.calls.some(call => call.url.endsWith("/files/add_extract_file")));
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
    assert.ok(batch.cloud.get("root").some(item => item.fid === "unchecked"));
    assert.ok(!batch.calls.some(call => call.url.endsWith("/files/search") && call.data.type === 5));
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

test("加密包保持密码池顺序和空格，确认最终状态通过后才提交解压", async () => {
    const replies = [6, {state: true}, 1, 6, {state: true}, 1, 4];
    const scriptStorage = new Map([["unzipPasswordSettingsV1", {
        passwords: ["bad", "  Key+#  ", "bad", "untested"], autoTry: true
    }]]);
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
        scriptStorage, preview: {pc: () => replies.shift()}
    });
    await batch.click();
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
    assert.deepEqual(batch.calls.filter(call => call.url.endsWith("/files/push_extract"))
        .map(call => [call.type, call.data.secret]), [
        ["GET", undefined], ["POST", "bad"], ["GET", undefined], ["GET", undefined],
        ["POST", "  Key+#  "], ["GET", undefined], ["GET", undefined]
    ]);
    assert.ok(!batch.progress.some(html => html.includes("  Key+#  ")));
});

test("查询密码结果遇到 HTTP 限频时停止试密码并继续下一个勾选包", async () => {
    const replies = [6, {state: true}, {httpError: 429}];
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
        scriptStorage: new Map([["unzipPasswordSettingsV1", {passwords: ["bad", "untested"]}]]),
        preview: {pc: () => replies.shift()},
        initial: [{n: "下一个.zip", fid: "second", pc: "second-pc", archive: true}],
        indexByPickCode: {"second-pc": {"": [file("下一个.mp4")]}}
    });
    await batch.click();
    assert.deepEqual(batch.calls.filter(call => call.data.secret).map(call => call.data.secret), ["bad"]);
    assert.match(batch.alerts[0], /查询预解压状态失败.*429/);
    assert.deepEqual(batch.tree(), {"下一个.mp4": "file"});
});

test("停止当前包的密码校验后，不再发送下一条密码，继续解压其他勾选包", async () => {
    const replies = [6, {state: true}];
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
        scriptStorage: new Map([["unzipPasswordSettingsV1", {passwords: ["bad", "untested"]}]]),
        preview: {pc: () => replies.shift()},
        initial: [{n: "下一个.zip", fid: "second", pc: "second-pc", archive: true}],
        indexByPickCode: {"second-pc": {"": [file("下一个.mp4")]}}
    });
    const pending = batch.click();
    for (let turn = 0; turn < 15 && !batch.calls.some(call => call.data.secret); turn++) {
        await Promise.resolve();
    }
    assert.match(batch.progress.at(-1), /试密码 1 \/ 2/);
    batch.clickSkipButton();
    await pending;
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual(batch.calls.filter(call => call.data.secret).map(call => call.data.secret), ["bad"]);
    assert.match(batch.progress.at(-1), /已跳过/);
    assert.deepEqual(batch.tree(), {"下一个.mp4": "file"});
});

test("旧版保存的单个密码首次遇到加密包时迁移到油猴存储", async () => {
    const replies = [6, {state: true}, 4];
    const scriptStorage = new Map();
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
        storage: new Map([["secret", "Legacy"]]), scriptStorage, preview: {pc: () => replies.shift()}
    });
    await batch.click();
    assert.deepEqual(batch.alerts, []);
    assert.deepEqual([...scriptStorage.get("unzipPasswordSettingsV1").passwords], ["Legacy"]);
    assert.equal(batch.calls.find(call => call.data.secret).data.secret, "Legacy");
});

test("单独点击预解压使用同一密码池，校验完成后不释放文件", async () => {
    const replies = [6, {state: true}, 4];
    const batch = startScript("电影.zip", {"": [file("电影.mp4")]}, {
        scriptStorage: new Map([["unzipPasswordSettingsV1", {passwords: ["key"]}]]),
        preview: {pc: () => replies.shift()}
    });
    await batch.clickPreButton();
    assert.deepEqual(batch.alerts, []);
    assert.match(batch.progress.at(-1), /本次预解压处理结束/);
    assert.equal(batch.calls.find(call => call.data.secret).data.secret, "key");
    assert.equal(batch.calls.length, 4);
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
    assert.equal(batch.cloud.get("root").some(item => item.archive), true);
    assert.equal(batch.storage.size, 0);
});

test("刷新后识别已生效的移动请求，确认文件位置并清理空临时目录", async () => {
    const index = {"": [file("原名.mp4"), file("说明.xlsx")]};
    const first = startScript("电影.zip", index, {moveAppliedButTimedOut: true});
    await first.click(true);
    assert.match(first.alerts[0], /移回原目录失败：请求超时/);
    assert.deepEqual(first.tree(), {"解压临时-test": {}, "电影.mp4": "file"});

    const reopened = startScript("电影.zip", index, {cloud: first.cloud, storage: first.storage});
    assert.equal(reopened.archiveActionLabel(), "继续整理");
    await reopened.click(true);
    assert.deepEqual(reopened.alerts, []);
    assert.deepEqual(reopened.tree(), {"电影.mp4": "file"});
    assert.ok(!reopened.calls.some(call => /\/files\/(add_extract_file|batch_rename|move)$/.test(call.url)));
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
    assert.match(batch.alerts.at(-1), /视频与本次解压记录不符/);
    assert.deepEqual(batch.calls.slice(beforeRetry).filter(call => call.type === "POST"), []);
    assert.ok(batch.cloud.get("root").some(item => item.archive));
});

test("云解压进度查询失败后，继续使用原任务编号等待完成", async () => {
    const options = {progressFailed: true};
    const batch = startScript("电影.zip", {"": [file("原名.mp4")]}, options);
    await batch.click(true);
    assert.match(batch.alerts[0], /原生解压进度查询失败/);
    options.progressFailed = false;
    await batch.clickResumeButton();
    assert.deepEqual(batch.tree(), {"电影.mp4": "file"});
    assert.equal(batch.workerCalls.length, 4);
    assert.equal(batch.taskEvents.filter(([stage]) => stage === "submitted").length, 1);
});
