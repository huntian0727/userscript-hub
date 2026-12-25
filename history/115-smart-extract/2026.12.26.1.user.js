// ==UserScript==
// @name         115批量解压 · 智能规则版
// @namespace    http://tampermonkey.net/
// @version      2026.12.26.1
// @description  按内容解压和命名，支持逐一解压勾选的压缩包和中断后继续整理；确认解压结果落地后自动删除源压缩包，兼容 115 改名和截断文件名，工具栏可清空或打开回收站，安全密钥本地保存。
// @author       apwep
// @match        https://115.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=115.com
// @grant        none
// @updateURL   https://huntian0727.github.io/userscript-hub/userscripts/115-smart-extract.meta.js
// @downloadURL https://huntian0727.github.io/userscript-hub/userscripts/115-smart-extract.user.js
// ==/UserScript==

(function() {
    'use strict';

    const style = `
#smart-extract-queue-button, .smart-extract-queue {
    box-sizing: border-box;
    color-scheme: light dark;
    color: #e2ebf6;
    color: light-dark(#18243a, #e2ebf6);
    font: 14px/1.45 system-ui, sans-serif;
    z-index: 1000000010;
    position: fixed;
    right: 24px;
}
#smart-extract-queue-button {
    bottom: 78px;
    min-height: 36px;
    padding: 6px 12px;
    color: #fff;
    background: #2455c4;
    border: 1px solid #3564d3;
    border-radius: 8px;
    font-weight: 600;
    cursor: pointer;
}
.smart-extract-queue {
    bottom: 124px;
    width: min(520px, calc(100vw - 48px));
    max-height: max(140px, calc(100vh - 148px));
    overflow: auto;
    border: 1px solid light-dark(#c8d1df, #42506a);
    border-radius: 10px;
    background: #1a2435;
    background: light-dark(#fff, #1a2435);
    box-shadow: 0 10px 26px #0004;
}
.smart-extract-queue[hidden] { display: none; }
.smart-extract-queue header {
    position: sticky;
    top: 0;
    z-index: 1;
    padding: 12px 14px;
    background: inherit;
    border-bottom: 1px solid light-dark(#dbe2ec, #37445a);
}
.smart-extract-queue h2 { margin: 0 0 4px; font: 650 16px/1.35 system-ui, sans-serif; color: inherit; }
.smart-extract-queue p { margin: 4px 0; }
.smart-extract-queue ol { margin: 0; padding: 0; list-style: none; }
.smart-extract-queue li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 4px 10px;
    align-items: start;
    padding: 10px 14px;
    border-bottom: 1px solid light-dark(#e1e7ef, #354258);
}
.smart-extract-queue li[data-state=active] { background: light-dark(#ecf3ff, #283957); }
.smart-extract-queue li:last-child { border-bottom: 0; }
.smart-extract-queue li p { grid-column: 1 / -1; overflow-wrap: anywhere; color: light-dark(#ac2c22, #ffb4a5); }
.smart-extract-queue .queue-file { text-align: left; overflow-wrap: anywhere; min-width: 0; }
.smart-extract-queue .queue-status { max-width: 12em; text-align: right; font-weight: 600; }
.smart-extract-queue button {
    padding: 3px 7px;
    font: inherit;
    color: inherit;
    border: 1px solid light-dark(#c6d1e0, #516180);
    border-radius: 5px;
    background: transparent;
    cursor: pointer;
}
.smart-extract-queue .queue-file { padding: 0; border: 0; }
.smart-extract-queue .queue-action { justify-self: start; grid-column: 1 / -1; }
.smart-extract-queue .queue-collapse { float: right; margin-left: 6px; }
`;

    function createtag(tag){
        const parser = new DOMParser();
        const doc = parser.parseFromString(tag, 'text/html');
        const createdElement = doc.body.firstChild;
        return createdElement;
    }
    let progressDocument = document;
    try {
        progressDocument = window.top.document;
    } catch {
        // 跨源框架可以在自己的文档中显示进度。
    }
    const styleId = "115-smart-extract-progress-style";
    if (!document.getElementById(styleId)) {
        const progressStyle = document.createElement("style");
        progressStyle.id = styleId;
        progressStyle.textContent = style;
        (document.head || document.body).appendChild(progressStyle);
    }
    const archiveButton = "[data-115-smart-extract]";
    document.addEventListener("mouseover", event => {
        const row = event.target?.closest?.(".list-contents li");
        if (!row?.getAttribute("pick_code")) return;
        const actions = row.querySelector(".file-opr");
        if (!actions) return;
        let button = actions.querySelector(archiveButton);
        if (!button) {
            button = createtag(
                '<a href="#" role="button" class="unzip" data-115-smart-extract>' +
                '<i></i><div style="background:white"><span>解压缩</span></div></a>'
            );
            actions.prepend(button);
        }
        const label = button.querySelector("span");
        const job = readStagingJob(archiveFromRow(row));
        const text = job ? (job.kind === "release" && !job.extracted ? "继续解压" : "继续整理") : "解压缩";
        if (label.textContent !== text) label.textContent = text;
    }, true);
    document.addEventListener("click", event => {
        const button = event.target?.closest?.(archiveButton);
        if (!button) return;
        // 在列表处理点击之前接收脚本自己的按钮，列表刷新后也使用同一监听器。
        event.preventDefault();
        event.stopPropagation();
        const archive = archiveFromRow(button.closest(".list-contents li"));
        if (!archive.pick_code || !archive.file_name || !archive.cid) {
            window.alert("无法读取这个压缩包的信息，请刷新文件列表后重试");
            return;
        }
        queueExtractions([archive]).catch(error => window.alert("无法启动解压：" + error.message));
    }, true);

    const videoExtension = /\.(?:mp4|mkv|avi|mov|wmv|rmvb?|m4v|webm|flv|f4v|mpg|mpeg|mpe|m1v|m2v|ts|m2ts|mts|mxf|vob|asf|3gp|3g2|ogv|divx|dat|mp4v|m4s)$/i;
    const archiveExtension = /(?:\.(?:zip|zipx|rar|7z|tar|gz|gzip|tgz|bz2|bzip2|tbz2?|xz|txz|zst|tzst|lz|lz4|lzma|lzh|lha|cab|arj|ace|iso|wim|cpio|z|br|apk|jar|war|ear|xar|sitx?|dmg|pak|[rz]\d{2,3})(?:\.\d{3,})?|\.(?:001|7zip|rzip))$/i;
    const extractQueue = new Map();
    const stagingJobPrefix = "115-smart-extract:staging:";
    const inMemoryStagingJobs = new Map();
    const previewUrl = "//webapi.115.com/files/push_extract";
    let processingMode = "";
    let queueMode = "";
    let queuePaused = false;
    let activePickCode = "";
    let queueMessage = "暂无解压任务";
    let unziplist = new Map();

    function readStagingJob(archive) {
        const key = stagingJobPrefix + archive.pick_code;
        let job = inMemoryStagingJobs.get(key);
        if (!job) {
            try {
                job = JSON.parse(window.localStorage.getItem(key));
            } catch {
                return undefined;
            }
        }
        if (job?.archiveId !== String(archive.fid || "") || job.parentId !== String(archive.cid) ||
            (!job.extractId && !(job.kind === "release" && job.extracted === true)) ||
            !job.targetCid || typeof job.folderName !== "string") return undefined;
        if (job.kind === "release") {
            const inNewFolder = String(job.targetCid) !== job.parentId;
            const validPaths = Array.isArray(job.emptyFolders) && job.emptyFolders.every(path =>
                Array.isArray(path) && path.length && path.every(name =>
                    typeof name === "string" && name && !/[/\\\0]/.test(name) && name !== "." && name !== ".."));
            return Boolean(job.folderName) === inNewFolder && validPaths ? job : undefined;
        }
        if (String(job.targetCid) === job.parentId || !job.folderName.startsWith("解压临时-") ||
            typeof job.outputName !== "string" || !job.outputName ||
            typeof job.source?.name !== "string" || !job.source.name) return undefined;
        return job;
    }

    function writeStagingJob(archive, job) {
        const key = stagingJobPrefix + archive.pick_code;
        try {
            if (job) window.localStorage.setItem(key, JSON.stringify(job));
            else window.localStorage.removeItem(key);
            inMemoryStagingJobs.delete(key);
        } catch {
            if (job) inMemoryStagingJobs.set(key, job);
            else inMemoryStagingJobs.delete(key);
        }
    }

    function archiveFromRow(row) {
        return {
            pick_code: row?.getAttribute("pick_code"),
            file_name: row?.getAttribute("title"),
            cid: row?.getAttribute("cid") || row?.getAttribute("p_id"),
            fid: row?.getAttribute("file_id")
        };
    }

    function getCheckedArchives() {
        const rows = document.querySelectorAll(".list-contents li[file_id], .list-thumb li[file_id], #js_data_list li[file_id]");
        const archives = [];
        for (const row of rows) {
            if (!row.getClientRects().length || row.getAttribute("file_type") === "0") continue;

            const checkbox = row.querySelector('input[type="checkbox"]');
            const checked = checkbox ? checkbox.checked : row.matches('.selected, [aria-selected="true"]');
            if (!checked) continue;

            const archive = archiveFromRow(row);
            if (archive.pick_code && archive.fid && archive.cid && archiveExtension.test(archive.file_name || "")) {
                archives.push(archive);
            }
        }
        return archives;
    }

    function request115(operation, url, data, type = "GET", signal) {
        return new Promise((resolve, reject) => {
            if (signal?.aborted) return reject(signal.reason);
            const $ = window.jQuery || window.$;
            if (typeof $?.ajax !== "function") {
                reject(new Error("115 文件列表尚未初始化，请刷新后重试"));
                return;
            }
            let request;
            const abort = () => {
                reject(signal.reason);
                request?.abort?.();
            };
            const finish = (callback, result) => {
                signal?.removeEventListener("abort", abort);
                callback(result);
            };
            signal?.addEventListener("abort", abort, {once: true});
            request = $.ajax({
                url,
                type,
                data,
                xhrFields: {withCredentials: true},
                dataType: "JSON",
                traditional: false,
                timeout: 20000,
                success: response => finish(resolve, response),
                error: (xhr, status) => {
                    let detail = "无法连接 115";
                    if (status === "timeout") detail = "请求超时";
                    else if (xhr?.status >= 400) detail = "HTTP " + xhr.status;
                    else if (status === "parsererror") detail = "115 返回了无法读取的响应";
                    const reason = new Error(operation + "失败：" + detail);
                    reason.httpStatus = Number(xhr?.status) || 0;
                    reason.requestStatus = status;
                    finish(reject, reason);
                }
            });
        });
    }

    function requireSuccess(response, fallback) {
        if (!response?.state) {
            const error = new Error(response?.message || response?.error || fallback);
            error.code = +(response?.code || response?.errno);
            throw error;
        }
        return response;
    }

    async function readPreviewStatus(pickCode, signal) {
        const response = await request115("查询预解压状态", previewUrl, {pick_code: pickCode}, "GET", signal);
        if (response?.state !== true) throw new Error("115 未能查询预解压状态，请稍后重试");
        const details = response.data?.extract_status;
        const status = String(details?.unzip_status ?? "");
        if (["2", "3", "7"].includes(status)) {
            throw new Error(status === "2" ? "115 报告压缩包已损坏" : "115 预解压失败（状态 " + status + "）");
        }
        if (!["0", "1", "4", "6"].includes(status)) throw new Error("115 返回了无法识别的预解压状态");
        return Number(status);
    }

    async function waitForPreview(pickCode, signal) {
        const deadline = Date.now() + 120000;
        while (Date.now() < deadline) {
            await waitForPreviewPoll(signal);
            const status = await readPreviewStatus(pickCode, signal);
            if (status === 4 || status === 6) return status;
        }
        throw new Error("等待 115 预解压超过 2 分钟，请稍后重试当前压缩包");
    }

    function waitForPreviewPoll(signal) {
        return new Promise((resolve, reject) => {
            if (signal.aborted) return reject(signal.reason);
            const abort = () => {
                clearTimeout(timer);
                reject(signal.reason);
            };
            const timer = setTimeout(() => {
                signal.removeEventListener("abort", abort);
                resolve();
            }, 1000);
            signal.addEventListener("abort", abort, {once: true});
        });
    }

    async function submitPreview(pickCode, signal) {
        const data = {pick_code: pickCode};
        const response = await request115("提交预解压", previewUrl, data, "POST", signal);
        if (response?.state !== true) {
            const message = String(response?.message || response?.error || "");
            if (/^(?:请(?:先)?输入|需要).*密码[。！!]?$/u.test(message)) return 6;
            throw new Error("115 未受理预解压，请稍后重试");
        }
        // POST 只表示已受理，状态 4 表示目录已可读。
        return waitForPreview(pickCode, signal);
    }

    async function prepareArchive(archive, signal, setStatus) {
        const pickCode = archive.pick_code;
        setStatus("预解压中");
        let status = await readPreviewStatus(pickCode, signal);
        if (status === 0) status = await submitPreview(pickCode, signal);
        if (status === 1) status = await waitForPreview(pickCode, signal);
        if (status === 6) {
            throw new Error("该压缩包需要密码。请先在 115 的云解压窗口完成验证，再重试。");
        }
    }

    async function readArchiveDirectory(pickCode, path = "", prepare) {
        const entries = [];
        const seenMarkers = new Set();
        let marker = "";
        do {
            const readPage = () => request115("读取压缩包目录", "//webapi.115.com/files/extract_info", {
                pick_code: pickCode,
                file_name: path,
                paths: "文件",
                page_count: 999,
                next_marker: marker
            });
            let result = await readPage();
            if (!path && !marker && prepare && [false, 0, "0"].includes(result?.state) &&
                ![51017, 51018, 990028].includes(+(result.code || result.errno))) {
                await prepare();
                result = await readPage();
            }
            const response = requireSuccess(result, "无法读取压缩包目录");
            if (!Array.isArray(response.data?.list)) {
                throw new Error("115 返回的压缩包目录不完整");
            }
            for (const item of response.data.list) {
                const name = item.file_name;
                const category = String(item.file_category);
                if (typeof name !== "string" || !name || /[/\\\0]/.test(name) ||
                    name === "." || name === ".." || !["0", "1"].includes(category)) {
                    throw new Error("压缩包包含无法识别的目录条目");
                }
                const isFolder = category === "0";
                if (!isFolder && archiveExtension.test(name)) {
                    throw new Error("包内还有压缩包「" + [path, name].filter(Boolean).join("/") + "」，已跳过解压");
                }
                entries.push({name, isFolder, size: item.size});
            }
            marker = String(response.data.next_marker || "");
            if (marker && seenMarkers.has(marker)) {
                throw new Error("无法完整读取压缩包目录，115 返回了重复的分页标记");
            }
            seenMarkers.add(marker);
        } while (marker);

        for (const entry of entries) {
            if (entry.isFolder) {
                entry.children = await readArchiveDirectory(pickCode, [path, entry.name].filter(Boolean).join("/"));
            }
        }
        return entries;
    }

    function planExtraction(archiveName, entries) {
        const packageName = archiveName.replace(/\.[^.]+$/, "");
        if (!packageName || packageName === "." || packageName === "..") {
            throw new Error("无法识别包名");
        }

        const folders = entries.filter(entry => entry.isFolder);
        const videos = entries.filter(entry => !entry.isFolder && videoExtension.test(entry.name));
        if (folders.length) {
            if (entries.length === 1) {
                const folder = folders[0];
                if (folder.name === packageName) return {entries, outputName: packageName, allEntries: true};
                return {
                    entries: folder.children,
                    paths: "文件/" + folder.name,
                    outputName: packageName,
                    wrap: true,
                    allEntries: true
                };
            }
            return {entries, outputName: packageName, wrap: true, allEntries: true};
        }
        if (videos.length > 1) {
            return {entries: videos, outputName: packageName, wrap: true, allEntries: videos.length === entries.length};
        }
        if (videos.length === 1) {
            if (entries.length - 1 >= 4) {
                return {entries, outputName: packageName, wrap: true, allEntries: true};
            }
            const video = videos[0];
            const outputName = packageName + video.name.slice(video.name.lastIndexOf("."));
            return {entries: videos, outputName, rename: video.name !== outputName, allEntries: entries.length === 1};
        }
        throw new Error(entries.length ? "顶层没有视频或文件夹，已跳过解压" : "压缩包为空，已跳过解压");
    }

    function collectEmptyFolders(entries, emptyFolders, parent = []) {
        // 115 的云解压会跳过空目录，记录这些路径以便补建。
        let hasFiles = false;
        for (const entry of entries) {
            if (!entry.isFolder) {
                hasFiles = true;
                continue;
            }
            const path = [...parent, entry.name];
            if (!entry.children.length) {
                emptyFolders.push(path);
            }
            entry.hasFiles = collectEmptyFolders(entry.children, emptyFolders, path);
            hasFiles = hasFiles || entry.hasFiles;
        }
        return hasFiles;
    }

    async function addDir(pid, name) {
        const response = await request115("创建解压目录", "//webapi.115.com/files/add", {
            pid,
            cname: name
        }, "POST");
        if (+(response?.errno ?? response?.errNo ?? response?.code) === 20004) {
            throw new Error("目标目录已有同名文件夹「" + name + "」，请先处理重名");
        }
        requireSuccess(response, "无法创建文件夹「" + name + "」");
        const cid = response.cid ?? response.id ?? response.data?.cid;
        if (!cid) throw new Error("115 未返回新建文件夹的编号");
        return cid;
    }

    function deleteFiles(pid, ids) {
        return request115("移入回收站", "//webapi.115.com/rb/delete", {
            pid,
            fid: ids,
            ignore_warn: 1
        }, "POST");
    }

    function rename(id, name) {
        return request115("重命名解压文件", "//webapi.115.com/files/batch_rename", {
            files_new_name: {[id]: name}
        }, "POST");
    }

    async function ensureEmptyFolders(cid, paths) {
        const knownFolders = new Map();
        for (const path of paths) {
            let parent = cid;
            for (const name of path) {
                const key = JSON.stringify([String(parent), name]);
                if (!knownFolders.has(key)) {
                    const existing = await findOutputByName(parent, name, "检查空目录");
                    if (existing?.isFile) {
                        throw new Error("无法补建空目录，已有同名文件「" + name + "」");
                    }
                    knownFolders.set(key, existing?.id ?? await addDir(parent, name));
                }
                parent = knownFolders.get(key);
            }
        }
    }

    function extractionDelay(milliseconds) {
        return new Promise(resolve => setTimeout(resolve, milliseconds));
    }

    class IncompleteListingError extends Error {}

    async function* readCloudItems(cid, operation, query, type) {
        const listing = query === undefined;
        const url = listing ? "//webapi.115.com/files" : "//webapi.115.com/files/search";
        // 按名称稳定排序并尽量一页读完，避免大目录按时间排序时分页重复或漏项。
        const params = listing ?
            {show_dir: 1, record_open_time: 0, format: "json", o: "file_name", asc: 1, natsort: 1} :
            {search_value: query, format: "json", ...(type == null ? {} : {type})};
        const limit = listing ? 1150 : 115;
        const incomplete = operation + (listing ? "失败，115 返回的目录列表不完整" : "失败，115 返回的搜索结果不完整");
        const seen = new Set();
        let offset = 0;
        let expectedTotal;
        while (true) {
            const response = requireSuccess(await request115(operation, url, {
                aid: 1, cid, cur: 1, offset, limit, ...params
            }), operation + "失败，115 未返回有效结果");
            const items = Array.isArray(response.data) ? response.data : response.data?.list;
            const count = response.count ?? response.data?.count;
            const responseOffset = response.offset ?? response.data?.offset ?? offset;
            if (!/^\d+$/.test(count) || +count >= 2 ** 53 ||
                !/^\d+$/.test(responseOffset) || +responseOffset !== offset ||
                (expectedTotal !== undefined && expectedTotal !== +count)) {
                throw new IncompleteListingError(incomplete);
            }
            expectedTotal = +count;
            if (!listing && !expectedTotal && items == null) return;
            if (!Array.isArray(items) || items.length > limit || offset + items.length > expectedTotal ||
                (!items.length && offset < expectedTotal)) {
                throw new IncompleteListingError(incomplete);
            }
            for (const item of items) {
                if (!item) throw new IncompleteListingError(incomplete);
                const entry = cloudSearchEntry(item);
                const key = (entry.isFile ? "file:" : "folder:") + entry.id;
                if (typeof entry.name !== "string" || !entry.name || !entry.id || seen.has(key) ||
                    (listing && entry.parent != null && String(entry.parent) !== String(cid))) {
                    throw new IncompleteListingError(incomplete);
                }
                seen.add(key);
                yield entry;
            }
            offset += items.length;
            if (offset === expectedTotal) return;
            if (!listing && offset >= 10000) throw new IncompleteListingError(incomplete);
        }
    }

    function cloudSearchEntry(item) {
        const fileType = item.file_type ?? item.fc;
        const isFile = isCloudFile(item) || String(fileType) === "1";
        return {
            isFile,
            name: item.n ?? item.name ?? item.file_name,
            id: isFile ? item.fid ?? item.file_id : item.file_id ?? item.cid,
            parent: item.parent_id ?? item.pid ?? (isFile ? item.cid : undefined),
            pickCode: item.pc ?? item.pick_code
        };
    }

    async function findOutputByName(cid, name, operation = "检查目标目录同名项") {
        // 长文件名搜索缺页时缩短检索词，始终用完整名称和父目录判断重名。
        const queries = [name];
        const stem = Array.from(name.replace(/\.[^.]+$/, ""));
        if (stem.length > 16) queries.push(stem.slice(-16).join(""));
        for (const query of queries) {
            try {
                for await (const entry of readCloudItems(cid, operation, query)) {
                    if (entry.name !== name) continue;
                    if (entry.parent == null || entry.parent === "") {
                        throw new IncompleteListingError("同名搜索结果缺少上级目录");
                    }
                    if (String(entry.parent) === String(cid)) return entry;
                }
                return;
            } catch (error) {
                if (!(error instanceof IncompleteListingError)) throw error;
            }
        }
        // 搜索无法确认时，按目标目录编号逐页核对，包含文件和文件夹。
        for await (const entry of readCloudItems(cid, operation)) {
            if (entry.name === name) return entry;
        }
    }

    function normalize115Name(name, isFolder = false) {
        // 115 云解压会把 <>" 替换为 _，并把超长文件名截到 75 个字符（文件保留扩展名）。
        const safe = name.replace(/[<>"]/g, "_");
        const dot = isFolder ? -1 : safe.lastIndexOf(".");
        const stem = Array.from(dot > 0 ? safe.slice(0, dot) : safe);
        const ext = dot > 0 ? safe.slice(dot) : "";
        return (stem.length > 75 ? stem.slice(0, 75).join("") : stem.join("")) + ext;
    }

    function cloudNameCandidates(name, isFolder = false) {
        const candidates = [name];
        const normalized = normalize115Name(name, isFolder);
        if (!candidates.includes(normalized)) candidates.push(normalized);
        return candidates;
    }

    async function readCloudFolderChildren(cid, operation) {
        const children = new Map();
        for await (const entry of readCloudItems(cid, operation)) {
            children.set(entry.name, entry);
        }
        return children;
    }

    function summarizeExpectedEntries(entries) {
        const summary = {files: 0, folders: 0, videos: 0};
        for (const entry of entries) {
            if (entry.isFolder) {
                summary.folders++;
                const nested = summarizeExpectedEntries(entry.children ?? []);
                summary.files += nested.files;
                summary.folders += nested.folders;
                summary.videos += nested.videos;
            } else {
                summary.files++;
                if (videoExtension.test(entry.name)) summary.videos++;
            }
        }
        return summary;
    }

    async function summarizeCloudTree(cid, operation) {
        const children = await readCloudFolderChildren(cid, operation);
        const summary = {topLevel: children.size, topFolders: 0, files: 0, folders: 0, videos: 0};
        for (const entry of children.values()) {
            if (entry.isFile) {
                summary.files++;
                if (videoExtension.test(entry.name)) summary.videos++;
            } else {
                summary.topFolders++;
                summary.folders++;
                const nested = await summarizeCloudTree(entry.id, operation);
                summary.files += nested.files;
                summary.folders += nested.folders;
                summary.videos += nested.videos;
            }
        }
        return summary;
    }

    function deliveryMatches(actual, expected, expectedTopLevel, expectedTopFolders) {
        return actual.topLevel >= expectedTopLevel &&
            actual.topFolders >= expectedTopFolders &&
            actual.files >= expected.files &&
            actual.videos >= expected.videos &&
            (expected.files > 0 || actual.folders >= expected.folders);
    }

    async function verifyWrappedOutput(cid, entries, operation) {
        const expected = summarizeExpectedEntries(entries);
        const actual = await summarizeCloudTree(cid, operation);
        return deliveryMatches(actual, expected, entries.length, entries.filter(entry => entry.isFolder).length);
    }

    async function verifyDirectOutput(cid, entries, operation) {
        if (entries.length !== 1) return false;
        const expected = entries[0];
        for (const candidate of cloudNameCandidates(expected.name, expected.isFolder)) {
            const actual = await findOutputByName(cid, candidate, operation);
            if (!actual) continue;
            if (actual.isFile !== !expected.isFolder) {
                throw new Error("目标目录中的「" + candidate + "」类型与解压结果不符，原压缩包已保留");
            }
            if (!expected.isFolder) return true;
            const children = expected.children ?? [];
            const expectedSummary = summarizeExpectedEntries(children);
            const actualSummary = await summarizeCloudTree(actual.id, operation);
            return deliveryMatches(actualSummary, expectedSummary, children.length,
                children.filter(entry => entry.isFolder).length);
        }
        return false;
    }

    function planMatchesReleaseJob(plan, job) {
        if (plan.rename) return false;
        if (plan.wrap) return String(job.targetCid) !== job.parentId && job.folderName === plan.outputName;
        return String(job.targetCid) === job.parentId && job.folderName === "";
    }

    async function verifyReleaseOutput(job, plan) {
        if (!planMatchesReleaseJob(plan, job)) {
            throw new Error("解压任务记录与压缩包内容不符，原压缩包已保留");
        }
        return plan.wrap ?
            verifyWrappedOutput(job.targetCid, plan.entries, "确认解压结果") :
            verifyDirectOutput(job.targetCid, plan.entries, "确认解压结果");
    }

    async function findCloudArchives(cid) {
        const archives = [];
        for await (const entry of readCloudItems(cid, "查找当前目录的压缩包", ".", 5)) {
            const {isFile, name, id, parent, pickCode} = entry;
            if (isFile && id && pickCode && name && String(parent) === String(cid) && !name.includes("无法云解压")) {
                archives.push({pick_code: pickCode, file_name: name, cid, fid: id});
            }
        }
        return archives;
    }

    async function assertOutputAvailable(cid, name, isFolder = false) {
        for (const candidate of cloudNameCandidates(name, isFolder)) {
            if (await findOutputByName(cid, candidate)) {
                throw new Error("目标目录已有同名文件或文件夹「" + candidate + "」，请先处理重名");
            }
        }
    }

    function isCloudFile(entry) {
        return Boolean(entry.fid && entry.fid !== "0");
    }

    function isTemporaryDirectoryRead(error) {
        return [404, 408, 500, 502, 503, 504].includes(error.httpStatus) ||
            error.requestStatus === "timeout" ||
            (error.httpStatus === 0 && error.requestStatus === "error");
    }

    async function waitForVisibleResult(findResult, {
        attempts = 25, waitMs = 40000, retryReadErrors = false
    } = {}) {
        const deadline = Date.now() + waitMs;
        let lastReadError;
        for (let attempt = 0; attempt < attempts; attempt++) {
            try {
                const result = await findResult();
                if (result) return result;
                lastReadError = undefined;
            } catch (error) {
                if (!retryReadErrors || !isTemporaryDirectoryRead(error)) throw error;
                lastReadError = error;
            }
            const remaining = deadline - Date.now();
            if (attempt + 1 >= attempts || remaining <= 0) break;
            await extractionDelay(Math.min(remaining, attempt < 8 ? 1000 : 2000));
            if (Date.now() >= deadline) break;
        }
        if (lastReadError) throw lastReadError;
        return undefined;
    }

    async function readStagedOutput(cid, source, {expectEmpty = false} = {}) {
        // 临时目录只接收一个视频，文件列表可直接按目录编号读取。
        const response = requireSuccess(await request115("读取临时目录中的解压视频",
            "//webapi.115.com/files/medialist", {
                cid, aid: 1, cur: 1, type: -1, limit: 2, offset: 0
            }), "无法读取解压视频");
        const items = Array.isArray(response.data) ? response.data : response.data?.list;
        const count = +(response.count ?? response.data?.count ?? -1);
        if (count === 0 && (items == null || (Array.isArray(items) && items.length === 0))) {
            return expectEmpty ? true : undefined;
        }
        if (expectEmpty && (count > 0 || (Array.isArray(items) && items.length))) {
            throw new Error("新建的临时目录里已有文件，请检查目录后重试");
        }
        if (!Array.isArray(items) || ![0, 1].includes(count) || items.length > 1) {
            throw new Error("临时目录结果不唯一，无法确认要整理的条目");
        }
        if (count !== 1 || items.length !== 1) return undefined;
        const output = items[0];
        const id = output.fid ?? output.file_id;
        const name = output.n ?? output.name ?? output.file_name;
        const parent = output.parent_id ?? output.pid ?? output.cid;
        const size = output.s ?? output.size ?? output.file_size;
        if (!id || !name || (parent != null && String(parent) !== String(cid))) {
            throw new Error("115 未返回临时目录中可确认的视频");
        }
        if (/^\d+$/.test(source.size) && /^\d+$/.test(size) && +source.size !== +size) {
            // 文件列表可能先出现条目，再显示完整大小。
            return undefined;
        }
        return {id, name};
    }

    async function releaseArchiveEntries(pickCode, cid, entries, onProgress, paths = "文件") {
        const data = {
            pick_code: pickCode,
            to_pid: cid,
            paths,
            extract_file: entries.filter(entry => !entry.isFolder).map(entry => entry.name),
            extract_dir: entries.filter(entry => entry.isFolder).map(entry => entry.name)
        };
        const retryDelays = [4000, 8000, 12000, 16000];
        for (let attempt = 0; ; attempt++) {
            const response = await request115("提交云解压任务", "//webapi.115.com/files/add_extract_file", data, "POST");
            const extractId = response?.data?.extract_id;
            try {
                requireSuccess(response, "115 未接受解压任务");
            } catch (error) {
                error.extractionRejected = !extractId && [false, 0].includes(response?.state);
                error.queueBusy = error.extractionRejected && /已有(?:其他)?(?:文件|任务)正在解压/.test(error.message);
                if (!error.queueBusy || attempt >= retryDelays.length) throw error;
                onProgress("115 有任务正在解压，等待空闲");
                await extractionDelay(retryDelays[attempt]);
                continue;
            }
            if (!extractId) throw new Error("115 未返回解压任务编号，请检查目标目录");
            return extractId;
        }
    }

    function waitForNativeExtraction(extractId, onProgress) {
        return new Promise((resolve, reject) => {
            // 沿用 115 原版云解压的 Worker 与消息格式。
            let worker;
            try {
                worker = new window.Worker("/static/plug/main_2014_wl/bg_unzip.js");
            } catch {
                reject(new Error("无法启动 115 原生解压进度组件"));
                return;
            }
            const slowAfter = 5 * 60 * 1000;
            const stallTimeout = 20 * 60 * 1000;
            let lastChange = Date.now();
            let slow = false;
            let previousProgress = -1;
            let failedReads = 0;
            let pollTimer;
            let replyTimer;
            let finished = false;

            function finish(error) {
                if (finished) return;
                finished = true;
                clearTimeout(pollTimer);
                clearTimeout(replyTimer);
                worker.terminate();
                if (error) {
                    error.extractId = extractId;
                    reject(error);
                } else {
                    resolve();
                }
            }

            function poll() {
                if (finished) return;
                const idleTime = Date.now() - lastChange;
                if (idleTime >= stallTimeout) {
                    finish(new Error("115 云解压进度长时间未更新，已保留任务"));
                    return;
                }
                if (!slow && idleTime >= slowAfter) {
                    slow = true;
                    onProgress("115 进度暂未更新，继续等待");
                }
                replyTimer = setTimeout(() => retry(new Error("115 原生解压进度请求超时")), 20000);
                try {
                    worker.postMessage({type: "unZip", data: {extract_id: extractId}});
                } catch {
                    finish(new Error("无法向 115 原生解压组件查询进度"));
                }
            }

            function retry(error) {
                if (++failedReads >= 3) finish(error);
                else pollTimer = setTimeout(poll, 1000);
            }

            worker.onmessage = ({data: reply}) => {
                if (finished || !["update", "error"].includes(reply?.type)) return;
                clearTimeout(replyTimer);
                clearTimeout(pollTimer);
                if (reply.type === "error") {
                    const error = new Error("115 原生解压进度查询失败" +
                        (reply.data?.message ? "：" + reply.data.message : ""));
                    error.code = +(reply.data?.code || reply.data?.errno);
                    if (error.code > 0) finish(error);
                    else retry(error);
                    return;
                }
                const percent = +(reply.data?.percent ?? -1);
                if (!(percent >= 0 && percent < Infinity)) {
                    retry(new Error("115 原生解压组件返回了无效进度"));
                    return;
                }
                if (percent >= 100) {
                    finish();
                    return;
                }
                failedReads = 0;
                if (percent > previousProgress) {
                    try {
                        onProgress(percent);
                    } catch (error) {
                        finish(error);
                        return;
                    }
                    previousProgress = percent;
                    lastChange = Date.now();
                    slow = false;
                }
                pollTimer = setTimeout(poll, slow ? 5000 : 1000);
            };
            worker.onerror = () => finish(new Error("无法启动 115 原生解压进度组件"));
            poll();
        });
    }

    async function confirmStagedDestination(cid, job) {
        for (const candidate of cloudNameCandidates(job.outputName)) {
            const destination = await findOutputByName(cid, candidate, "确认结果已移回原目录");
            if (!destination) continue;
            if (String(destination.id) === String(job.outputId)) return true;
            if (candidate === job.outputName) {
                throw new Error("原目录里的同名条目与本次解压结果不符");
            }
        }
        return false;
    }

    async function finishAcceptedJob(archive, job, onProgress, plan, prepare) {
        if (!job.extracted) {
            onProgress("等待本次云解压完成");
            try {
                await waitForNativeExtraction(job.extractId, onProgress);
            } catch (error) {
                if ([51017, 51018].includes(error.code)) writeStagingJob(archive, null);
                else error.cloudPending = true;
                throw error;
            }
            job.extracted = true;
            writeStagingJob(archive, job);
        }
        if (job.kind === "release") {
            const expectedPlan = plan ?? planExtraction(archive.file_name,
                await readArchiveDirectory(archive.pick_code, "", prepare));
            await ensureEmptyFolders(job.targetCid, job.emptyFolders);
            onProgress("正在确认解压结果");
            const verified = await waitForVisibleResult(
                () => verifyReleaseOutput(job, expectedPlan),
                {retryReadErrors: true}
            );
            if (!verified) {
                throw new Error("尚未确认目标目录中的解压结果，原压缩包已保留，可稍后点「继续整理」");
            }
            const result = await finishArchive(archive, 100);
            if (result.completed) writeStagingJob(archive, null);
            return result;
        }
        return finishStagedJob(archive, job, onProgress);
    }

    async function finishStagedJob(archive, job, onProgress) {
        onProgress("已解压，正在整理");
        const {cid} = archive;
        const staged = await waitForVisibleResult(async () => {
            // 上一次的移动请求可能已生效，先按记录中的编号核对原目录。
            if (job.outputId && await confirmStagedDestination(cid, job)) return {placed: true};
            const output = await readStagedOutput(job.targetCid, job.source);
            return output && {output};
        }, {retryReadErrors: true});
        if (!staged) throw new Error("尚未确认完整的解压结果，可稍后点「继续整理」");
        if (!staged.placed) {
            const {output} = staged;
            if (job.outputId && String(job.outputId) !== String(output.id)) {
                throw new Error("临时目录里的视频与本次解压记录不符");
            }
            job.outputId = output.id;
            writeStagingJob(archive, job);
            await assertOutputAvailable(cid, job.outputName, false);
            if (output.name !== job.outputName) {
                requireSuccess(await rename(output.id, job.outputName), "重命名解压结果失败");
            }
            requireSuccess(await request115("将结果移回原目录", "//webapi.115.com/files/move", {
                pid: cid,
                fid: output.id
            }, "POST"), "无法把重命名后的结果移到原目录");
            if (!await waitForVisibleResult(() => confirmStagedDestination(cid, job), {retryReadErrors: true})) {
                throw new Error("已提交移回操作，115 尚未确认原目录中的结果");
            }
        }

        if (!job.cleaned) {
            let cleanupReason = "";
            const cleaned = await waitForVisibleResult(
                () => removeEmptyOutputFolder(cid, job.targetCid, reason => { cleanupReason = reason; }),
                {attempts: 3}
            );
            if (!cleaned) {
                console.warn("解压结果已移回，无法清理临时目录", job.folderName, cleanupReason);
                return {
                    status: "已解压，临时目录待清理，原包保留",
                    completed: false,
                    resume: true,
                    errorMessage: (cleanupReason || "暂时无法确认临时目录为空或清理失败") +
                        "，目标目录「" + job.folderName + "」与原压缩包已保留，可稍后点「继续整理」"
                };
            }
            job.cleaned = true;
            writeStagingJob(archive, job);
        }
        const result = await finishArchive(archive, 100);
        if (result.completed) writeStagingJob(archive, null);
        return result;
    }

    async function extractArchive(archive, onProgress, prepare) {
        const {cid, pick_code: pickCode, file_name: archiveName} = archive;
        const pending = readStagingJob(archive);
        if (pending) {
            try {
                return await finishAcceptedJob(archive, pending, onProgress, undefined, prepare);
            } catch (error) {
                if (pending.folderName) error.message += "。目标目录「" + pending.folderName + "」可在网盘中查看";
                throw error;
            }
        }

        const entries = await readArchiveDirectory(pickCode, "", prepare);
        const plan = planExtraction(archiveName, entries);
        // 新建包名文件夹时由 115 处理重名，只接受成功新建的目录编号。
        if (!plan.wrap) await assertOutputAvailable(cid, plan.outputName, Boolean(plan.entries[0]?.isFolder));

        const emptyFolders = [];
        collectEmptyFolders(plan.entries, emptyFolders);
        const releasable = plan.entries.filter(entry => !entry.isFolder || entry.hasFiles);
        const temporaryName = plan.rename ? "解压临时-" + crypto.randomUUID() : "";
        const folderName = plan.wrap ? plan.outputName : temporaryName;
        const targetCid = folderName ? await addDir(cid, folderName) : cid;
        let releaseAttempted = false;
        const job = {
            archiveId: String(archive.fid || ""),
            parentId: String(cid),
            targetCid,
            folderName,
            allEntries: plan.allEntries,
            ...(plan.rename ? {source: plan.entries[0], outputName: plan.outputName} :
                {kind: "release", emptyFolders})
        };
        try {
            if (plan.wrap) {
                onProgress("正在确认目标目录");
                if ((await readCloudFolderChildren(targetCid, "确认新建的目标目录为空")).size) {
                    throw new Error("新建的目标目录不是空的，已停止解压并保留原包");
                }
            }
            if (plan.rename) {
                onProgress("正在确认临时目录");
                const ready = await waitForVisibleResult(
                    () => readStagedOutput(targetCid, job.source, {expectEmpty: true}),
                    {attempts: 3, waitMs: 6000, retryReadErrors: true}
                );
                if (!ready) throw new Error("无法确认新建的临时目录为空，请稍后重试");
            }
            if (releasable.length) {
                releaseAttempted = true;
                job.extractId = await releaseArchiveEntries(pickCode, targetCid, releasable, onProgress, plan.paths);
                writeStagingJob(archive, job);
                return await finishAcceptedJob(archive, job, onProgress, plan, prepare);
            }
            await ensureEmptyFolders(targetCid, emptyFolders);
        } catch (error) {
            if (folderName) {
                // 提交请求后即使进度查询失败，云端也可能仍在写入目标目录。
                const removed = (!releaseAttempted || error.extractionRejected) &&
                    await removeEmptyOutputFolder(cid, targetCid);
                if (!removed) error.message += "。已创建的目标目录「" + folderName + "」可在网盘中查看";
            }
            throw error;
        }

        job.extracted = true;
        writeStagingJob(archive, job);
        return finishAcceptedJob(archive, job, onProgress, plan, prepare);
    }

    async function finishArchive(archive, status) {
        if (!archive.fid) {
            return {
                status: "已解压，原包保留",
                completed: false,
                resume: true,
                errorMessage: "无法读取源压缩包的文件编号，原压缩包已保留"
            };
        }
        try {
            requireSuccess(await deleteFiles(archive.cid, [archive.fid]), "无法将原压缩包移入回收站");
        } catch (error) {
            console.warn(archive.file_name, error);
            const reason = error?.message || "无法将原压缩包移入回收站";
            return {
                status: "已解压，原包保留",
                completed: false,
                resume: true,
                errorMessage: reason + "，原压缩包已保留，可稍后点「继续整理」重试删除"
            };
        }
        return {status, completed: true};
    }

    async function removeEmptyOutputFolder(parent, cid, onReason) {
        try {
            const response = await request115("检查临时目录是否为空", "//webapi.115.com/category/get", {aid: 1, cid});
            const count = response.count ?? response.data?.count;
            const folderCount = response.folder_count ?? response.data?.folder_count;
            if (response.state === false || response.state === 0) {
                onReason?.(response.message || response.error || "无法检查临时目录是否为空");
                return false;
            }
            if (![0, "0"].includes(count) || ![0, "0"].includes(folderCount)) {
                onReason?.("临时目录非空（文件 " + (count ?? "未知") + "，文件夹 " + (folderCount ?? "未知") + "）");
                return false;
            }
            requireSuccess(await deleteFiles(parent, [cid]), "无法清理空的解压目录");
            return true;
        } catch (error) {
            console.warn("空目录检查或清理失败", error);
            onReason?.(error?.message || "空目录检查或清理失败");
            return false;
        }
    }

    function setQueuePanelOpen(open) {
        queuePanel.hidden = !open;
        queueButton.setAttribute("aria-expanded", String(open));
        if (open) showExtractionProgress();
    }

    function showExtractionProgress(message = queueMessage) {
        queueMessage = message;
        let waiting = 0;
        let completed = 0;
        let failed = 0;
        let skipped = 0;
        let needsWork = 0;
        for (const item of unziplist.values()) {
            if (item.status === "排队中") waiting++;
            else if (item.completed) completed++;
            else if (item.status === "失败") failed++;
            else if (item.status === "已跳过") skipped++;
            else if (item.status === "已解压，待整理" || item.status === "已解压，原包保留" ||
                item.status === "已解压，临时目录待清理，原包保留") needsWork++;
        }
        const active = unziplist.get(activePickCode);
        const activeLabel = typeof active?.status === "number" ? "解压 " + active.status + "%" : "1 个处理中";
        const current = [queuePaused ? "已暂停" : active ? activeLabel : "", waiting ? waiting + " 个排队" : ""].filter(Boolean);
        const results = [completed ? completed + " 个完成" : "", failed ? failed + " 个失败" : "",
            skipped ? skipped + " 个跳过" : "", needsWork ? needsWork + " 个待整理" : ""].filter(Boolean);
        const summary = current.length ? current : results;
        queueButton.textContent = "解压队列" + (summary.length ? " · " + summary.join(" · ") : "");
        if (queuePanel.hidden) return;
        const counts = [...current, ...results].join(" · ");
        const focused = document.activeElement;
        const focusedAction = focused?.closest("[data-115-extract-progress]") === queuePanel ?
            focused.getAttribute("data-115-queue-action") : null;
        const scrollTop = queuePanel.scrollTop;
        queuePanel.innerHTML =
            '<header><button type="button" class="queue-collapse" data-115-queue-action="collapse">收起</button>' +
            '<h2>解压队列</h2><p>' + message + '</p>' +
            (counts ? '<p>' + counts + '</p>' : '') +
            (queuePaused ? '<button type="button" data-115-resume-queue data-115-queue-action="resume">继续队列</button>' : "") +
            '</header>' + createUnzipProgressList();
        queuePanel.scrollTop = scrollTop;
        if (focusedAction) {
            queuePanel.querySelector('[data-115-queue-action="' + focusedAction + '"]')?.focus({preventScroll: true});
        }
    }

    function escapeProgressName(name) {
        return name.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    function createUnzipProgressList() {
        if (!unziplist.size) return "";
        let html = "<ol>";
        let index = 0;
        for (const [pickCode, {name, status, errorMessage, resumeLabel, skip}] of unziplist) {
            index++;
            const value = typeof status === "number" ? status + "%" : status;
            html += '<li' + (pickCode === activePickCode ? ' data-state="active"' : '') +
                '><button type="button" class="queue-file" data-115-open-archive="' + index +
                '" data-115-queue-action="open-' + index + '">' + escapeProgressName(name) + '</button>' +
                '<span class="queue-status">' + value + '</span>' +
                (errorMessage ? '<p>' + escapeProgressName(errorMessage) + '</p>' : "") +
                (resumeLabel && !queuePaused ? '<button type="button" class="queue-action" data-115-resume-job="' + index +
                    '" data-115-queue-action="resume-' + index + '">' +
                    resumeLabel + '</button>' : "") +
                (skip ? '<button type="button" class="queue-action" data-115-skip-preview="' + index +
                    '" data-115-queue-action="skip-' + index + '">跳过此包</button>' : "") +
                '</li>';
        }
        return html + "</ol>";
    }


    function showNativeExtractionError(error) {
        const $ = window.jQuery || window.$;
        const core = progressDocument.defaultView?.Core;
        if (error.code === 51018 && error.extractId && core?.SimpleFrameDG && core?.Message?.Confirm) {
            core.Message.Confirm({
                text: "部分文件解压失败，含违规内容",
                content: "检测正常的文件可解压成功。",
                confirm_text: "查看",
                callback: function(r) {
                    if (r) {
                        var setting = {
                            data: {
                                sid: error.extractId,
                                showType: "yunUnzip"
                            },
                            methods: {
                                handleItemClick: function(item) {
                                    $.ajax({
                                        url: "//webapi.115.com/files/extract_appeal_check",
                                        type: "post",
                                        data: {
                                            sha1: item.sha1,
                                            content: item.content
                                        },
                                        dataType: "JSON",
                                        success: function(rs) {
                                            if (rs.state) {
                                                let data = rs.data;
                                                data.extract_id = error.extractId;
                                                window.showComplainModal(item, data)
                                            }
                                        }
                                    })
                                }
                            }
                        };
                        const modalUrl = "//cdnres.115.com/site/static/components_vue/common/FileComplaintListModal.html";
                        const html_url = typeof window.__uri === "function" ? window.__uri(modalUrl) : modalUrl;
                        core.SimpleFrameDG.Open("complaint-list", html_url, {
                            title: "申诉列表",
                            width: 700,
                            height: 609,
                            ready: function(win) {
                                win.fileComplainListInit(setting)
                            },
                            is_hide_back: true
                        })
                    }
                }
            })
            return true;
        }
        if (error.code === 990028 && typeof $?.showContentDG === "function") {
            var wrapHtml = '<div class="dialog-box" style="width: 500px;"><div class="dialog-handle"><a href="javascript:;" class="close hover" btn="close">关闭</a></div><div rel="base_content"><div class="newviptip-dialog"><div class="newviptip-header"><div class="center-vip-icon"><s>VIP</s></div></div><div class="newviptip-wrap"><div class="title">存储空间不足</div><div class="title">升级为铂金VIP或者首充黄金VIP可获得额外赠送存储空间，也可以购买空间进行扩容。</div><div class="btn-wrap"><a href="javascript:;" btn="upgrade" class="button btn-upgrade"><span>升级VIP</span></a><a href="javascript:;" btn="buy_space" class="button"><span>购买空间</span></a></div></div></div></div></div>';
            $.showContentDG("", {
                warpHtml: wrapHtml,
                width: 500,
                loaded: function() {
                    var dg = this;
                    dg.warp.find("[btn=upgrade]").on("click", function() {
                        window.open("//vip.115.com/?p=index_info_vip")
                    });
                    dg.warp.find("[btn=buy_space]").on("click", function() {
                        window.open("//vip.115.com/order/mycoupon/?t=space&is_force_spswd=1")
                    })
                }
            })
            return true;
        }
        return false;
    }

    async function queueExtractions(archives, previewOnly = false) {
        const mode = previewOnly ? "预解压" : "解压";
        if (queuePaused && previewOnly) {
            throw new Error("解压队列已暂停，请先继续解压队列");
        }
        if (processingMode && processingMode !== mode) {
            throw new Error("正在" + processingMode + "，请等当前队列结束后再" + mode);
        }
        if (queueMode !== mode) {
            unziplist = new Map();
            queueMode = mode;
        }
        for (const archive of archives) {
            if (!archive.pick_code || extractQueue.has(archive.pick_code)) continue;
            extractQueue.set(archive.pick_code, archive);
            unziplist.delete(archive.pick_code);
            unziplist.set(archive.pick_code, {name: archive.file_name, status: "排队中", archive});
        }
        if (processingMode) {
            showExtractionProgress();
            return;
        }
        if (!extractQueue.size) return;
        queuePaused = false;
        processingMode = mode;
        const progressTitle = previewOnly ? "正在预解压压缩包" : "正在检查和解压压缩包";
        try {
            for (const [pickCode, archive] of extractQueue) {
                const item = unziplist.get(pickCode);
                activePickCode = pickCode;
                item.status = "检查中";
                item.completed = false;
                delete item.errorMessage;
                delete item.resumeLabel;
                try {
                    showExtractionProgress(progressTitle);
                    const prepare = async () => {
                        const controller = new AbortController();
                        item.skip = () => controller.abort();
                        try {
                            await prepareArchive(archive, controller.signal, status => {
                                item.status = status;
                                showExtractionProgress(progressTitle);
                            });
                        } finally {
                            delete item.skip;
                        }
                    };
                    const runExtraction = async () => {
                        if (previewOnly) {
                            await prepare();
                            return 100;
                        }
                        return extractArchive(archive, percent => {
                            item.status = percent;
                            showExtractionProgress("正在解压压缩包");
                        }, prepare);
                    };
                    const locks = window.navigator?.locks;
                    const result = locks ? await locks.request(stagingJobPrefix + pickCode, {ifAvailable: true}, lock => {
                        if (!lock) throw new Error("另一个标签页正在处理这个压缩包");
                        return runExtraction();
                    }) : await runExtraction();
                    if (result && typeof result === "object") {
                        item.status = result.status;
                        item.completed = Boolean(result.completed);
                        if (result.errorMessage) item.errorMessage = result.errorMessage;
                        if (result.resume && readStagingJob(archive)) item.resumeLabel = "继续整理";
                    } else {
                        item.status = result;
                        item.completed = true;
                    }
                } catch (error) {
                    if (error.name === "AbortError") {
                        item.status = "已跳过";
                        continue;
                    }
                    const staging = !previewOnly && readStagingJob(archive);
                    if (staging) item.resumeLabel = staging.kind === "release" && !staging.extracted ? "继续解压" : "继续整理";
                    if (staging?.extracted === true) item.status = "已解压，待整理";
                    else if (error.cloudPending) item.status = "已提交，待确认";
                    else if (error.queueBusy) item.status = "等待 115 空闲";
                    else item.status = "失败";
                    const reason = [51017, 51018].includes(error.code) ? "115 检测到违规内容。" : "";
                    item.errorMessage = reason + error.message;
                    if (error.cloudPending || error.queueBusy) {
                        queuePaused = true;
                        break;
                    }
                    if (!previewOnly && item.status === "失败" && !showNativeExtractionError(error)) {
                        window.alert("「" + archive.file_name + "」\n" + item.errorMessage);
                    }
                } finally {
                    activePickCode = "";
                    if (!queuePaused) extractQueue.delete(pickCode);
                }
            }
            showExtractionProgress(queuePaused ? "解压队列已暂停，后续压缩包仍在排队" : "本次" + mode + "处理结束");
        } finally {
            processingMode = "";
        }
    }

    const queueButton = document.createElement("button");
    queueButton.id = "smart-extract-queue-button";
    queueButton.type = "button";
    queueButton.textContent = "解压队列";
    queueButton.setAttribute("aria-controls", "smart-extract-queue-panel");
    queueButton.setAttribute("aria-expanded", "false");
    const queuePanel = document.createElement("section");
    queuePanel.id = "smart-extract-queue-panel";
    queuePanel.className = "smart-extract-queue";
    queuePanel.hidden = true;
    queuePanel.setAttribute("data-115-extract-progress", "");
    queuePanel.setAttribute("aria-label", "解压队列");
    queueButton.addEventListener("click", () => setQueuePanelOpen(queuePanel.hidden));
    queuePanel.addEventListener("click", event => {
        const control = event.target?.closest?.("[data-115-queue-action]");
        const action = control?.getAttribute("data-115-queue-action");
        if (action === "collapse") {
            setQueuePanelOpen(false);
            queueButton.focus();
        } else if (action === "resume" && queuePaused) {
            queueExtractions([]).catch(error => window.alert(error.message));
        } else if (action) {
            const [kind, index] = action.split("-");
            const item = [...unziplist.values()][+index - 1];
            if (!item) return;
            if (kind === "skip") item.skip?.();
            if (kind === "open") progressDocument.defaultView?.Core?.FileAPI?.OpenRAR(item.archive);
            if (kind === "resume" && item.resumeLabel && readStagingJob(item.archive)) {
                queueExtractions([item.archive]).catch(error => window.alert(error.message));
            }
        }
    });

    const batchButton = createtag(
        '<button type="button" id="115-smart-extract-batch-button" title="逐一解压勾选的压缩包">批量解压</button>'
    );
    batchButton.addEventListener("click", async function() {
        try {
            const archives = getCheckedArchives();
            if (archives.length) await queueExtractions(archives);
            else window.alert("请先勾选需要解压的压缩包");
        } catch (error) {
            window.alert(error.message);
        }
    });

    let unzipbtnPush = `
    <a href="javascript:void(0)" class="button btn-line unzipallpre">
    <i class="icon-operate ifo-share"></i>
    <span>预解压</span>
    <a>
    `;
    const preButton = createtag(unzipbtnPush);

    const recycleCleanUrl = "//webapi.115.com/rb/clean";
    const recycleOpenUrl = "https://115.com/?tab=rb&mode=wangpan";
    const recyclePasswordKey = "115-smart-extract:recycle-password";
    const recyclePasswordPattern = /^[0-9]{6}$/;
    const recycleTrashSelector = "[data-115-clear-trash]";
    const recycleOpenSelector = "[data-115-open-trash]";
    const recycleUncertain = "暂时无法确认清空结果。请先打开回收站查看，再决定是否重试。";
    let recyclePending = false;
    let recycleDialog;
    let recycleButton;
    let openRecycleButton;
    let recycleNotice;
    let recycleNoticeTimer;

    function readRecyclePassword() {
        try {
            const password = window.localStorage.getItem(recyclePasswordKey) || "";
            return recyclePasswordPattern.test(password) ? password : "";
        } catch {
            return "";
        }
    }

    function saveRecyclePassword(password) {
        try {
            window.localStorage.setItem(recyclePasswordKey, password);
        } catch {
            // 本地缓存不可用时仍允许本次清空。
        }
    }

    async function clearRecycleBin(password) {
        const response = await request115("清空回收站", recycleCleanUrl, {password}, "POST");
        if (response?.state === true || response?.state === 1) return;
        if (response?.state === false || response?.state === 0) {
            const message = response.error || response.message || response.msg;
            throw new Error(typeof message === "string" && message ? message : "115 拒绝了清空请求。");
        }
        throw new Error(recycleUncertain);
    }

    function showRecycleNotice(message) {
        if (!recycleNotice?.isConnected) {
            recycleNotice = document.createElement("div");
            recycleNotice.setAttribute("role", "status");
            recycleNotice.style.cssText = "position:fixed;inset:auto 16px 16px auto;z-index:2147483647;" +
                "max-width:min(420px,calc(100vw - 32px));padding:10px 14px;border:1px solid GrayText;" +
                "border-radius:6px;background:Canvas;color:CanvasText;font:14px/1.5 system-ui,sans-serif;";
            document.body.appendChild(recycleNotice);
        }
        recycleNotice.textContent = message;
        clearTimeout(recycleNoticeTimer);
        recycleNoticeTimer = setTimeout(() => recycleNotice?.remove(), 8000);
    }

    async function runRecycleCleanup(password) {
        recyclePending = true;
        if (recycleButton) recycleButton.disabled = true;
        showRecycleNotice("正在清空回收站…");
        let failure;
        try {
            await clearRecycleBin(password);
            showRecycleNotice("回收站已清空。");
        } catch (error) {
            failure = error instanceof Error ? error.message : recycleUncertain;
            showRecycleNotice(failure);
        } finally {
            recyclePending = false;
            if (recycleButton) recycleButton.disabled = false;
        }
        // 安全密钥可能已在 115 端修改，失败后允许重新输入并保存。
        if (failure) showRecyclePasswordDialog(true, failure);
    }

    function showRecyclePasswordDialog(clearAfterSave, hint) {
        if (recyclePending || recycleDialog?.open) return;
        const dialog = document.createElement("dialog");
        dialog.style.cssText = "color-scheme:light dark;color:CanvasText;background:Canvas;" +
            "border:1px solid GrayText;border-radius:8px;padding:20px;width:min(420px,calc(100vw - 40px));" +
            "font:14px/1.6 system-ui,sans-serif;";
        dialog.setAttribute("aria-labelledby", "115-smart-extract-recycle-title");
        dialog.innerHTML =
            '<form autocomplete="off">' +
            '<h2 id="115-smart-extract-recycle-title" style="font-size:17px;margin:0 0 8px">' +
            '设置清空回收站安全密钥</h2>' +
            (hint ? '<p style="margin:0 0 12px">清理未完成：' + escapeProgressName(hint) + '</p>' : "") +
            '<p style="margin:0 0 12px">保存后，点击「清空回收站」会直接永久删除回收站内的所有文件。</p>' +
            '<label style="display:block">115 安全密钥' +
            '<input type="password" inputmode="numeric" required pattern="[0-9]{6}" maxlength="6" ' +
            'title="请输入 6 位数字安全密钥" style="display:block;margin:4px 0 16px;padding:6px"></label>' +
            '<div style="display:flex;gap:10px;justify-content:flex-end">' +
            '<button type="button" autofocus>取消</button>' +
            '<button type="submit" style="border-radius:4px;padding:5px 10px">' +
            (clearAfterSave ? "保存并清空" : "保存") + '</button></div></form>';
        const currentDialog = dialog;
        const form = dialog.querySelector("form");
        const input = dialog.querySelector("input");
        dialog.querySelector('[type="button"]').addEventListener("click", () => currentDialog.close());
        dialog.addEventListener("close", () => {
            input.value = "";
            currentDialog.remove();
            if (recycleDialog === currentDialog) recycleDialog = undefined;
        }, {once: true});
        form.addEventListener("submit", event => event.preventDefault());
        form.querySelector('[type="submit"]').addEventListener("click", event => {
            event.preventDefault();
            if (!event.isTrusted || recyclePending || !form.reportValidity()) return;
            const password = input.value;
            if (!recyclePasswordPattern.test(password)) return;
            saveRecyclePassword(password);
            input.value = "";
            currentDialog.close();
            if (clearAfterSave) void runRecycleCleanup(password);
            else showRecycleNotice("安全密钥已保存。");
        });
        document.body.appendChild(dialog);
        recycleDialog = dialog;
        dialog.showModal();
    }

    function handleRecycleClick(event) {
        event.stopPropagation();
        if (!event.isTrusted || recyclePending || recycleDialog?.open) return;
        const password = readRecyclePassword();
        if (password) void runRecycleCleanup(password);
        else showRecyclePasswordDialog(true);
    }

    function handleOpenRecycleClick(event) {
        event.stopPropagation();
        if (!event.isTrusted) return;
        window.open(recycleOpenUrl, "_blank", "noopener");
    }

    function mountRecycleButton() {
        const anchor = Array.from(document.querySelectorAll('[title="打开清理文件工具"], .btn-open'))
            .find(element => element.title === "打开清理文件工具" ||
                (element.textContent || "").trim() === "清理文件");
        if (!anchor) return;
        if (!document.querySelector(recycleTrashSelector)) {
            recycleButton = document.createElement("button");
            recycleButton.type = "button";
            recycleButton.className = anchor.className;
            recycleButton.style.cssText = "margin-inline-start:6px;white-space:nowrap;cursor:pointer;";
            recycleButton.textContent = "清空回收站";
            recycleButton.title = "永久删除回收站内的所有文件";
            recycleButton.setAttribute("data-115-clear-trash", "");
            recycleButton.disabled = recyclePending;
            recycleButton.addEventListener("click", handleRecycleClick);
            anchor.after(recycleButton);
        } else if (!recycleButton?.isConnected) {
            recycleButton = document.querySelector(recycleTrashSelector);
        }
        const openAnchor = recycleButton?.isConnected ? recycleButton : anchor;
        if (!document.querySelector(recycleOpenSelector)) {
            openRecycleButton = document.createElement("button");
            openRecycleButton.type = "button";
            openRecycleButton.className = anchor.className;
            openRecycleButton.style.cssText = "margin-inline-start:6px;white-space:nowrap;cursor:pointer;";
            openRecycleButton.textContent = "打开回收站";
            openRecycleButton.title = "在新标签页打开 115 回收站";
            openRecycleButton.setAttribute("data-115-open-trash", "");
            openRecycleButton.addEventListener("click", handleOpenRecycleClick);
            openAnchor.after(openRecycleButton);
        } else if (!openRecycleButton?.isConnected) {
            openRecycleButton = document.querySelector(recycleOpenSelector);
        }
    }

    function mountControls() {
        const fileList = document.querySelector(".list-contents, .list-thumb, #js_data_list");
        const toolbar = document.querySelector(".left-tvf");
        if (toolbar && preButton.parentNode !== toolbar) toolbar.appendChild(preButton);
        mountRecycleButton();
        mountBatchButton(fileList, toolbar);
        if (fileList || unziplist.size) {
            if (queueButton.parentNode !== document.body) document.body.appendChild(queueButton);
            if (queuePanel.parentNode !== document.body) document.body.appendChild(queuePanel);
        } else if (queueButton.parentNode) {
            setQueuePanelOpen(false);
            queueButton.remove();
            queuePanel.remove();
        }
    }

    function mountBatchButton(fileList, toolbar) {
        if (!fileList) {
            if (batchButton.parentNode) batchButton.remove();
            return;
        }
        // 批量按钮放在「打开回收站」右侧；工具栏不可用时保留右下角浮动入口。
        const anchor = toolbar && (openRecycleButton?.isConnected ? openRecycleButton :
            recycleButton?.isConnected ? recycleButton :
            Array.from(document.querySelectorAll('[title="打开清理文件工具"], .btn-open'))
                .find(element => element.title === "打开清理文件工具" ||
                    (element.textContent || "").trim() === "清理文件"));
        if (anchor?.parentNode) {
            batchButton.className = anchor.className;
            batchButton.style.cssText = "margin-inline-start:6px;white-space:nowrap;cursor:pointer;";
            if (batchButton.parentNode !== anchor.parentNode ||
                batchButton.previousElementSibling !== anchor) {
                anchor.after(batchButton);
            }
            return;
        }
        batchButton.className = "";
        batchButton.style.cssText = "position:fixed;right:24px;bottom:32px;z-index:1000000000;" +
            "min-height:36px;padding:0 14px;border:1px solid #3264d3;border-radius:8px;background:#2455c4;" +
            "color:#fff;cursor:pointer;font:600 14px/1.4 sans-serif;white-space:nowrap;";
        if (batchButton.parentNode !== document.body) document.body.appendChild(batchButton);
    }
    mountControls();
    new MutationObserver(mountControls).observe(document.body, {childList: true, subtree: true});
    preButton.addEventListener("click", async () => {
        try {
            const row = document.querySelector(".list-contents li");
            const cid = row?.getAttribute("file_type") === "0" ?
                row.getAttribute("p_id") : row?.getAttribute("cid") || "0";
            const archives = await findCloudArchives(cid);
            if (!archives.length) {
                window.alert("当前目录没有可预解压的压缩包");
                return;
            }
            await queueExtractions(archives, true);
        } catch (error) {
            window.alert(error.message);
        }
    });

    document.onkeydown = function(event) {
        if (event.target?.closest?.("input, textarea, [contenteditable]")) return;
        const $ = window.jQuery || window.$;
        if (!$) return;
        if (event.keyCode === 8) {
            const links = $(".file-path a");
            if (links.length < 2) return;
            event.preventDefault();
            event.stopPropagation();
            links[links.length - 2].click();
        }
        if (event.keyCode === 33 || event.keyCode === 34) {
            event.preventDefault();
            event.stopPropagation();
            const list = $(".list-contents");
            const pageHeight = list.height() - 60;
            list.scrollTop(list.scrollTop() + (event.keyCode === 33 ? -pageHeight : pageHeight));
        }
    };

})();
