// ==UserScript==
// @name         【蚂蚁脚本】115批量解压
// @namespace    http://tampermonkey.net/
// @version      2026.12.12.9
// @description  根据压缩包内容选择解压文件、自动命名，可逐一解压 115 文件列表中勾选的压缩包。首次读取失败可先使用预解压。
// @author       apwep
// @match        https://115.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=115.com
// @grant        none
// @updateURL   https://huntian0727.github.io/userscript-hub/userscripts/115-smart-extract.meta.js
// @downloadURL https://huntian0727.github.io/userscript-hub/userscripts/115-smart-extract.user.js
// ==/UserScript==

(function() {
    'use strict';

    const preUpzip_timeout = 10 * 1000;

    var style = `
.topfloat-cell-fix {
    position: fixed;
    top: 66px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 1000000010;
}

.topfloat-cell-fix .unzip-suc,.topfloat-cell-fix .unzip-error {
    position: relative;
    padding: 8px 40px 8px 44px;
    border-radius: 0 0 6px 6px;
}

.topfloat-cell-fix .unzip-suc i,.topfloat-cell-fix .unzip-error i {
    position: absolute;
    top: 50%;
    display: block
}

.topfloat-cell-fix .unzip-suc .cont,.topfloat-cell-fix .unzip-error .cont {
    font-size: 14px;
    line-height: 20px
}

.topfloat-cell-fix .unzip-suc .cont a,.topfloat-cell-fix .unzip-error .cont a {
    color: #2777F8
}

.topfloat-cell-fix .unzip-suc .close,.topfloat-cell-fix .unzip-error .close {
    position: absolute;
    top: 50%;
    right: 10px;
    width: 16px;
    height: 16px;
    margin-top: -8px;
    background-image: url(//cdnres.115.com/site/static/style_v11.2/frame/images/icon_popup_close.svg?_vh=3dc6ade_72);
    background-repeat: no-repeat;
    background-size: auto 100%;
    background-position-x: -16px;
    opacity: .2
}

.topfloat-cell-fix .unzip-suc .close:hover,.topfloat-cell-fix .unzip-error .close:hover {
    opacity: .5
}

.topfloat-cell-fix .unzip-suc {
    background: #FFECC5;
    box-shadow: 0 2px 10px 0 rgba(225,214,192,.4)
}

.topfloat-cell-fix .unzip-suc .icon-crown {
    left: 15px;
    width: 18px;
    height: 14px;
    margin-top: -8px;
    background-image: url(//cdnres.115.com/site/static/style_v11.2/frame/images/icon_crown.svg?_vh=3d39ed8_72);
    background-repeat: no-repeat
}

.topfloat-cell-fix .unzip-suc .cont {
    color: rgba(146,76,26,.7)
}

.topfloat-cell-fix .unzip-error {
    background: #FFE9E6;
    box-shadow: 0 2px 10px 0 rgba(233,71,47,.1)
}

.topfloat-cell-fix .unzip-error .icon-warn {
    left: 16px;
    width: 16px;
    height: 16px;
    margin-top: -8px;
    background-image: url(//cdnres.115.com/site/static/style_v11.2/frame/images/icon_warn.svg?_vh=cff798b_72);
    background-repeat: no-repeat
}

.topfloat-cell-fix .unzip-error .cont {
    color: #FF4B30
}



.topfloat-cell-fix{overflow:auto!important;max-height:800px!important}
.topfloat-cell-fix .unzip-suc .percent, .topfloat-cell-fix .unzip-error .percent {
    position: absolute;
    top: 50%;
    right: 10px;
    width: auto;
    height: 16px;
    line-height:16px;
    margin-top: -8px;
    color: rgba(146, 76, 26, .7);
    cursor:auto;
}
.topfloat-cell-fix .unzip-suc .unfinished{
color:#FF4B30;
}
.topfloat-cell-fix .unzip-suc .cont {
    padding-right:30px;
}
.topfloat-cell-fix .unzip-index{
    text-align:center;
    left: 15px;
    width: 18px;
    height: 14px;
    margin-top: -8px;
    color: rgba(146, 76, 26, .7);
    font-size: 14px;
    line-height: 16px;
}


.topfloat-cell-fix{overflow:auto!important;max-height:800px!important}
.topfloat-cell-fix .unzip-index{
    text-align:center;
    left: 15px;
    width: 18px;
    height: 14px;
    margin-top: -8px;
    color: rgba(146, 76, 26, .7);
    font-size: 14px;
    line-height: 16px;
}
.topfloat-cell-fix .info{
    color: rgba(146, 76, 26, .7);
}
.topfloat-cell-fix .content{
    color: rgb(0,0,0,.7);font-weight:600;
}

.topfloat-cell-fix .unzip-suc .icon-warn {
    left: 16px;
    width: 16px;
    height: 16px;
    margin-top: -8px;
    background-image: url(//cdnres.115.com/site/static/style_v11.2/frame/images/icon_warn.svg?_vh=cff798b_72);
    background-repeat: no-repeat
}
.topfloat-cell-fix .unzip-suc .cont2{
color:#FF4B30;
}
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
    if (!progressDocument.getElementById(styleId)) {
        const progressStyle = progressDocument.createElement("style");
        progressStyle.id = styleId;
        progressStyle.textContent = style;
        (progressDocument.head || progressDocument.body).appendChild(progressStyle);
    }
    let win;
    const archiveButton = "[data-115-smart-extract]";
    document.addEventListener("mouseover", event => {
        const row = event.target?.closest?.(".list-contents li");
        if (!row?.getAttribute("pick_code")) return;
        const actions = row.querySelector(".file-opr");
        if (actions && !actions.querySelector(archiveButton)) {
            actions.prepend(createtag(
                '<a href="#" role="button" class="unzip" data-115-smart-extract>' +
                '<i></i><div style="background:white"><span>解压缩</span></div></a>'
            ));
        }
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
    let processingExtractions = false;
    let unziplist = new Map();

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

    function request115(operation, url, data, type = "GET") {
        return new Promise((resolve, reject) => {
            $.ajax({
                url,
                type,
                data,
                xhrFields: {withCredentials: true},
                dataType: "JSON",
                traditional: false,
                timeout: 20000,
                success: resolve,
                error: (xhr, status) => {
                    let detail = "无法连接 115";
                    if (status === "timeout") detail = "请求超时";
                    else if (xhr?.status >= 400) detail = "HTTP " + xhr.status;
                    else if (status === "parsererror") detail = "115 返回了无法读取的响应";
                    reject(new Error(operation + "失败：" + detail));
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

    async function readArchiveDirectory(pickCode, path = "") {
        const entries = [];
        const seenMarkers = new Set();
        let marker = "";
        do {
            const response = requireSuccess(await request115("读取压缩包目录", "//webapi.115.com/files/extract_info", {
                pick_code: pickCode,
                file_name: path,
                paths: "文件",
                page_count: 999,
                next_marker: marker
            }), "无法读取压缩包目录，请先尝试预解压");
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

    async function* searchCloudItems(cid, query, operation, type) {
        let offset = 0;
        // 用网盘的文件名搜索查询目标，避免为了检查重名逐页读取原目录。
        while (true) {
            const response = requireSuccess(await request115(operation, "//webapi.115.com/files/search", {
                aid: 1,
                cid,
                search_value: query,
                cur: 1,
                offset,
                limit: 115,
                format: "json",
                ...(type == null ? {} : {type})
            }), operation + "失败，115 未返回有效结果");
            const items = Array.isArray(response.data) ? response.data : response.data?.list;
            const total = +(response.count ?? response.data?.count ?? -1);
            const responseOffset = +(response.offset ?? response.data?.offset ?? offset);
            if (!(total >= 0 && total < 2 ** 53 && total % 1 === 0) ||
                responseOffset !== offset || (!Array.isArray(items) && total !== 0)) {
                throw new Error(operation + "失败，115 返回的搜索结果不完整");
            }
            const entries = Array.isArray(items) ? items : [];
            for (const item of entries) yield item;
            offset += entries.length;
            if (offset >= total) return undefined;
            if (!entries.length || offset >= 10000) {
                throw new Error(operation + "失败，无法完整读取同名搜索结果");
            }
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
        for await (const item of searchCloudItems(cid, name, operation)) {
            const entry = cloudSearchEntry(item);
            if (entry.name !== name) continue;
            if (entry.parent == null || !entry.id) {
                throw new Error(operation + "失败，同名搜索结果缺少上级目录或文件编号");
            }
            if (String(entry.parent) === String(cid)) return entry;
        }
    }

    async function findCloudArchives(cid) {
        const archives = [];
        for await (const item of searchCloudItems(cid, ".", "查找当前目录的压缩包", 5)) {
            const {isFile, name, id, parent, pickCode} = cloudSearchEntry(item);
            if (isFile && id && pickCode && name && String(parent) === String(cid) && !name.includes("无法云解压")) {
                archives.push({pick_code: pickCode, file_name: name, cid, fid: id});
            }
        }
        return archives;
    }

    async function assertOutputAvailable(cid, name) {
        if (await findOutputByName(cid, name)) {
            throw new Error("目标目录已有同名文件或文件夹「" + name + "」，请先处理重名");
        }
    }

    function isCloudFile(entry) {
        return Boolean(entry.fid && entry.fid !== "0");
    }

    async function waitForVisibleResult(findResult, attempts = 16) {
        for (let attempt = 0; attempt < attempts; attempt++) {
            const result = await findResult();
            if (result) return result;
            if (attempt + 1 < attempts) await extractionDelay(1000);
        }
        return undefined;
    }

    async function readStagedOutput(cid, source) {
        // 临时目录只接收一个视频，文件列表可直接按目录编号读取。
        const response = requireSuccess(await request115("读取临时目录中的解压视频",
            "//webapi.115.com/files/medialist", {
                cid, aid: 1, cur: 1, type: -1, limit: 2, offset: 0
            }), "无法读取解压视频");
        const items = Array.isArray(response.data) ? response.data : response.data?.list;
        const count = +(response.count ?? response.data?.count ?? -1);
        if (count === 0 && (items == null || items.length === 0)) return undefined;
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
        const response = await request115("提交云解压任务", "//webapi.115.com/files/add_extract_file", {
            pick_code: pickCode,
            to_pid: cid,
            paths,
            extract_file: entries.filter(entry => !entry.isFolder).map(entry => entry.name),
            extract_dir: entries.filter(entry => entry.isFolder).map(entry => entry.name)
        }, "POST");
        try {
            requireSuccess(response, "115 未接受解压任务");
        } catch (error) {
            error.extractionRejected = response?.state === false || response?.state === 0;
            throw error;
        }
        const extractId = response.data?.extract_id;
        if (!extractId) throw new Error("115 未返回解压任务编号，请检查目标目录");
        onProgress("115 正在解压");
        await waitForNativeExtraction(extractId, onProgress);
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
            const stallTimeout = 5 * 60 * 1000;
            let deadline = Date.now() + stallTimeout;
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
                if (Date.now() >= deadline) {
                    finish(new Error("115 云解压进度长时间未更新，任务可能仍在运行"));
                    return;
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
                    deadline = Date.now() + stallTimeout;
                }
                pollTimer = setTimeout(poll, 1000);
            };
            worker.onerror = () => finish(new Error("无法启动 115 原生解压进度组件"));
            poll();
        });
    }

    async function extractArchive(archive, onProgress) {
        const {cid, pick_code: pickCode, file_name: archiveName} = archive;
        const entries = await readArchiveDirectory(pickCode);
        const plan = planExtraction(archiveName, entries);
        // 新建包名文件夹时由 115 处理重名，只接受成功新建的目录编号。
        if (!plan.wrap) await assertOutputAvailable(cid, plan.outputName);

        const emptyFolders = [];
        collectEmptyFolders(plan.entries, emptyFolders);
        const releasable = plan.entries.filter(entry => !entry.isFolder || entry.hasFiles);
        const temporaryName = plan.rename ? "解压临时-" + crypto.randomUUID() : "";
        const folderName = plan.wrap ? plan.outputName : temporaryName;
        const targetCid = folderName ? await addDir(cid, folderName) : cid;
        let releaseAttempted = false;
        let completionStatus = 100;
        try {
            if (plan.rename && await readStagedOutput(targetCid, plan.entries[0])) {
                throw new Error("新建的临时目录里已有文件，请检查目录后重试");
            }
            if (releasable.length) {
                releaseAttempted = true;
                await releaseArchiveEntries(pickCode, targetCid, releasable, onProgress, plan.paths);
            }
            await ensureEmptyFolders(targetCid, emptyFolders);
            if (plan.rename) {
                onProgress("正在整理结果");
                const source = plan.entries[0];
                const output = await waitForVisibleResult(() => readStagedOutput(targetCid, source));
                if (!output) throw new Error("尚未在临时目录中确认完整的解压结果");
                await assertOutputAvailable(cid, plan.outputName);
                if (output.name !== plan.outputName) {
                    requireSuccess(await rename(output.id, plan.outputName), "重命名解压结果失败");
                }
                requireSuccess(await request115("将结果移回原目录", "//webapi.115.com/files/move", {
                    pid: cid,
                    fid: output.id
                }, "POST"), "无法把重命名后的结果移到原目录");
                const confirmed = await waitForVisibleResult(async () => {
                    const destination = await findOutputByName(cid, plan.outputName, "确认结果已移回原目录");
                    if (!destination) return false;
                    if (String(destination.id) !== String(output.id)) {
                        throw new Error("原目录里的同名条目与本次解压结果不符");
                    }
                    return true;
                });
                if (!confirmed) throw new Error("已提交移回操作，115 尚未确认原目录中的结果");
                if (!await waitForVisibleResult(() => removeEmptyOutputFolder(cid, targetCid), 3)) {
                    console.warn("解压结果已移回，无法清理临时目录", temporaryName);
                    completionStatus = "已解压，临时目录待清理";
                }
            }
        } catch (error) {
            if (folderName) {
                // 提交请求后即使进度查询失败，云端也可能仍在写入目标目录。
                const removed = (!releaseAttempted || error.extractionRejected) &&
                    await removeEmptyOutputFolder(cid, targetCid);
                if (!removed) error.message += "。已创建的目标目录「" + folderName + "」可在网盘中查看";
            }
            throw error;
        }

        if (plan.allEntries && archive.fid) {
            try {
                requireSuccess(await deleteFiles(cid, [archive.fid]), "无法将原压缩包移入回收站");
            } catch (error) {
                console.warn(archiveName, error);
                return "已解压，原包保留";
            }
        }
        return completionStatus;
    }

    async function removeEmptyOutputFolder(parent, cid) {
        try {
            const response = await request115("检查临时目录是否为空", "//webapi.115.com/category/get", {aid: 1, cid});
            const count = response.count ?? response.data?.count;
            const folderCount = response.folder_count ?? response.data?.folder_count;
            if (response.state === false || response.state === 0 ||
                ![0, "0"].includes(count) || ![0, "0"].includes(folderCount)) return false;
            requireSuccess(await deleteFiles(parent, [cid]), "无法清理空的解压目录");
            return true;
        } catch (error) {
            console.warn("空目录检查或清理失败", error);
            return false;
        }
    }

    function showExtractionProgress(message) {
        const body = progressDocument.body || document.body;
        body.querySelector("[data-115-extract-progress]")?.remove();
        body.insertAdjacentHTML(
            "beforeend",
            '<div class="topfloat-cell-fix" data-115-extract-progress>' +
            '<div class="unzip-suc"><i class="icon-crown"></i><div class="cont">' +
            message + '</div><a href="javascript:;" class="close"></a></div>' +
            createUnzipProgressList() + '</div>'
        );
    }

    function escapeProgressName(name) {
        return name.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    function createUnzipProgressList() {
        let html = "";
        let index = 0;
        for (const {name, status, errorMessage} of unziplist.values()) {
            const value = typeof status === "number" ? status + "%" : status;
            html += '<div class="unzip-suc"><i class="unzip-index">' + ++index +
                '.</i><div class="cont" style="cursor:pointer">' + escapeProgressName(name) +
                '</div><a href="javascript:;" class="percent' + (status === 100 ? "" : " unfinished") +
                '">(' + value + ')</a>' +
                (errorMessage ? '<div class="cont2">' + escapeProgressName(errorMessage) + '</div>' : "") +
                '</div>';
        }
        return html;
    }


    function showNativeExtractionError(error) {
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
                                                showComplainModal(item, data)
                                            }
                                        }
                                    })
                                }
                            }
                        };
                        const modalUrl = "//cdnres.115.com/site/static/components_vue/common/FileComplaintListModal.html";
                        const html_url = typeof __uri === "function" ? __uri(modalUrl) : modalUrl;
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
        if (error.code === 990028 && typeof $.showContentDG === "function") {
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

    async function queueExtractions(archives) {
        if (!processingExtractions) unziplist = new Map();
        for (const archive of archives) {
            if (!archive.pick_code || extractQueue.has(archive.pick_code)) continue;
            pcDomlist.set(archive.file_name, archive);
            extractQueue.set(archive.pick_code, archive);
            unziplist.set(archive.pick_code, {name: archive.file_name, status: "排队中"});
        }
        if (processingExtractions) {
            showExtractionProgress("正在检查和解压压缩包");
            return;
        }
        if (!extractQueue.size) return;
        processingExtractions = true;
        try {
            for (const [pickCode, archive] of extractQueue) {
                const item = unziplist.get(pickCode);
                item.status = "检查中";
                try {
                    showExtractionProgress("正在检查和解压压缩包");
                    item.status = await extractArchive(archive, percent => {
                        item.status = percent;
                        showExtractionProgress("正在解压压缩包");
                    });
                } catch (error) {
                    item.status = "失败";
                    const reason = [51017, 51018].includes(error.code) ? "115 检测到违规内容。" : "";
                    item.errorMessage = reason + error.message;
                    if (!showNativeExtractionError(error)) {
                        window.alert("「" + archive.file_name + "」\n" + item.errorMessage);
                    }
                } finally {
                    extractQueue.delete(pickCode);
                }
            }
            showExtractionProgress("本次解压处理结束");
        } finally {
            processingExtractions = false;
        }
    }

    progressDocument.addEventListener("click", event => {
        const close = event.target?.closest?.(".topfloat-cell-fix .close");
        if (close) close.closest(".topfloat-cell-fix").remove();
        const label = event.target?.closest?.(".topfloat-cell-fix .cont");
        const archive = label && pcDomlist.get(label.textContent);
        if (archive) progressDocument.defaultView?.Core?.FileAPI?.OpenRAR(archive);
    });

    const pcDomlist = new Map();
    const batchButton = createtag(
        '<button type="button" id="115-smart-extract-batch-button" title="逐一解压勾选的压缩包" ' +
        'style="position:fixed;right:24px;bottom:32px;z-index:1000000000;min-height:36px;' +
        'padding:0 14px;border:1px solid #3264d3;border-radius:8px;background:#2455c4;' +
        'color:#fff;cursor:pointer;font:600 14px/1.4 sans-serif;white-space:nowrap">批量解压</button>'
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
    function mountControls() {
        // 115 勾选文件后可能隐藏或替换普通工具栏，批量按钮挂在文件页文档上。
        const fileList = document.querySelector(".list-contents, .list-thumb, #js_data_list");
        if (fileList && batchButton.parentNode !== document.body) document.body.appendChild(batchButton);
        if (!fileList && batchButton.parentNode === document.body) batchButton.remove();

        const toolbar = document.querySelector(".left-tvf");
        if (toolbar && preButton.parentNode !== toolbar) toolbar.appendChild(preButton);
    }
    mountControls();
    new MutationObserver(mountControls).observe(document.body, {childList: true, subtree: true});
    let unzipPreWait=false;
    //预解压进度
    let unzipPrelist= new Map();
    function waitUnzipPre(domObj) {
        if (unzipPreWait) {
            console.log("预解压等待中:"+domObj.file_name)
            setTimeout(function(){waitUnzipPre(domObj)}, 1000);
        } else {
            pushExtract(domObj);
        }
    }
    preButton.addEventListener("click", function(){
        unzipPrelist = new Map();
        let lis = document.querySelectorAll(".list-contents li");
        let cid = 0;
        if(lis.length!=0){
            if(lis[0].getAttribute("file_type")==0){
                cid = lis[0].getAttribute("p_id");
            }else{
                cid = lis[0].getAttribute("cid");
            }
        }
        multiPushExtract(cid)
    });
    async function multiPushExtract(cid) {
        try {
            for (const archive of await findCloudArchives(cid)) {
                const domObj = {...archive, zipfilename: archive.file_name};
                pcDomlist.set(archive.file_name, domObj);
                unzipPrelist.set(archive.file_name, 0);
                waitUnzipPre(domObj);
            }
        } catch (error) {
            window.alert(error.message);
        }
    }
    function createUnzipPreProgressList(){
        let unzipliststr="";
            let index=0;
            for (let [key, value] of unzipPrelist) {
                index++;
                unzipliststr+=`<div class="unzip-suc"><i class="unzip-index">${index}.</i><div class="cont" style="cursor:pointer">${escapeProgressName(key)}</div><a href="javascript:;" class="percent${value!=100?" unfinished":""}">(${value}${/\d+/.test(value)?"%":""})</a></div>`;
            }
        return unzipliststr;
    }
    function pushExtract(param) {
        let bt = new Date().getTime();
        unzipPreWait=true;
        win = win || window;
        var worker = new win.Worker("/static/plug/main_2014_wl/bg_unzip.js");
        worker.postMessage({
            type: "start",
            data: {
                pick_code: param.pick_code
            }
        });
        worker.onmessage = function(e) {
            console.log(`push_extract:【${param.zipfilename}】`,e.data.data)
            let et = new Date().getTime();
            let oldname = param.zipfilename;
            let newname = `${oldname.substring(0, oldname.lastIndexOf("."))}（无法云解压）${oldname.substring(oldname.lastIndexOf("."))}`;
            if(et-bt>preUpzip_timeout){
                console.log(`超时:${et-bt}。【${param.zipfilename}】`)
                unzipPreWait=false;
                unzipPrelist.set(param.zipfilename,"超时");
                var sucTip = `
                                <div class="topfloat-cell-fix">
                                <div class="unzip-suc"><i class="icon-crown"></i><div class="cont">尊贵的VIP会员，正在预解压中，预解压进度100%之后的压缩包才能正式解压！</div><a href="javascript:;" class="close"></a></div>
                                ${createUnzipPreProgressList()}
                                </div>`;
                $("body", top.document).find(".topfloat-cell-fix").remove();
                $("body", top.document).append(sucTip);
            }else{
                if (e.data.type === "update") {
                    var data = e.data.data;
                    var unzipStatus = data.unzip_status;
                    var progress = data.progress;
                    if (unzipStatus == 0) {
                        unzipPrelist.set(param.zipfilename,progress);
                        $.ajax({
                            url: "//webapi.115.com/files/push_extract",
                            type: "post",
                            data: {
                                pick_code: param.pick_code,
                            },
                            xhrFields: {withCredentials: true},
                            dataType: "JSON",
                            success: function(rs) {
                                console.log(`push_extract_post:【${param.zipfilename}】`,rs)
                                if (rs.state) {
                                    setTimeout(function() {
                                        worker.postMessage({
                                            type: "start",
                                            data: {
                                                pick_code: param.pick_code
                                            }
                                        })
                                    }, 1000)
                                }
                            },
                            error: function() {
                            }
                        })

                    } else if (unzipStatus == 1) {
                        unzipPrelist.set(param.zipfilename,progress);
                        sucTip = `
                                <div class="topfloat-cell-fix">
                                <div class="unzip-suc"><i class="icon-crown"></i><div class="cont">尊贵的VIP会员，正在预解压中，预解压进度100%之后的压缩包才能正式解压！</div><a href="javascript:;" class="close"></a></div>
                                ${createUnzipPreProgressList()}
                                </div>`;
                        $("body", top.document).find(".topfloat-cell-fix").remove();
                        $("body", top.document).append(sucTip);
                        setTimeout(function() {
                            worker.postMessage({
                                type: "start",
                                data: {
                                    pick_code: param.pick_code
                                }
                            })
                        }, 1000)
                    } else {
                        if (unzipStatus == 2) {
                            worker.terminate();
                            unzipPrelist.set(param.zipfilename,"损坏");
                            if(oldname.indexOf("无法云解压")==-1){
                                rename(param.fid, newname).catch(error => console.warn(error));
                            }
                            sucTip = `
                                <div class="topfloat-cell-fix">
                                <div class="unzip-suc"><i class="icon-crown"></i><div class="cont">尊贵的VIP会员，正在预解压中，预解压进度100%之后的压缩包才能正式解压！</div><a href="javascript:;" class="close"></a></div>
                                ${createUnzipPreProgressList()}
                                </div>`;
                            $("body", top.document).find(".topfloat-cell-fix").remove();
                            $("body", top.document).append(sucTip);
                            unzipPreWait=false;
                        } else {
                            if (unzipStatus == 3) {
                                worker.terminate();
                                unzipPrelist.set(param.zipfilename,"解压失败，请重试");
                                sucTip = `
                                <div class="topfloat-cell-fix">
                                <div class="unzip-suc"><i class="icon-crown"></i><div class="cont">尊贵的VIP会员，正在预解压中，预解压进度100%之后的压缩包才能正式解压！</div><a href="javascript:;" class="close"></a></div>
                                ${createUnzipPreProgressList()}
                                </div>`;
                                $("body", top.document).find(".topfloat-cell-fix").remove();
                                $("body", top.document).append(sucTip);
                                unzipPreWait=false;
                            } else {
                                if (unzipStatus == 6) {
                                    worker.terminate();
                                    let res = localStorage.getItem("secret")||"";
                                    if(!param.mm){
                                        if(!res){
                                            res = prompt(`请输入解压密码（${param.zipfilename}）：`,"");
                                            if(res){
                                                push_extract_mm(res);
                                            }else{
                                                unzipPrelist.set(param.zipfilename,"无密码");
                                                sucTip = `
                                                <div class="topfloat-cell-fix">
                                                <div class="unzip-suc"><i class="icon-crown"></i><div class="cont">尊贵的VIP会员，正在预解压中，预解压进度100%之后的压缩包才能正式解压！</div><a href="javascript:;" class="close"></a></div>
                                                ${createUnzipPreProgressList()}
                                                </div>`;
                                                $("body", top.document).find(".topfloat-cell-fix").remove();
                                                $("body", top.document).append(sucTip);
                                            }
                                        }else{
                                            push_extract_mm(res);
                                        }
                                    }else{
                                        unzipPrelist.set(param.zipfilename,"密码错误");
                                        sucTip = `
                                        <div class="topfloat-cell-fix">
                                        <div class="unzip-suc"><i class="icon-crown"></i><div class="cont">尊贵的VIP会员，正在预解压中，预解压进度100%之后的压缩包才能正式解压！</div><a href="javascript:;" class="close"></a></div>
                                        ${createUnzipPreProgressList()}
                                        </div>`;
                                        $("body", top.document).find(".topfloat-cell-fix").remove();
                                        $("body", top.document).append(sucTip);
                                        let res = prompt(`密码有误，请输入正确的解压密码（${param.zipfilename}）：`,param.mm);
                                        push_extract_mm(res)
                                    }
                                    function push_extract_mm(res){
                                        if(res){
                                            $.ajax({
                                                url: "//webapi.115.com/files/push_extract",
                                                type: "post",
                                                data: {
                                                    pick_code: param.pick_code,
                                                    secret: res
                                                },
                                                xhrFields: {withCredentials: true},
                                                dataType: "JSON",
                                                async: false,
                                                success: function(rs) {
                                                    if(rs.state){
                                                        if(rs.data.unzip_status==1){
                                                            localStorage.setItem("secret",res);
                                                            param.mm=res;
                                                            pushExtract(param);
                                                        }
                                                    }
                                                }
                                            })
                                        }else{
                                            sucTip = `
                                <div class="topfloat-cell-fix">
                                <div class="unzip-suc"><i class="icon-crown"></i><div class="cont">尊贵的VIP会员，正在预解压中，预解压进度100%之后的压缩包才能正式解压！</div><a href="javascript:;" class="close"></a></div>
                                ${createUnzipPreProgressList()}
                                </div>`;
                                            $("body", top.document).find(".topfloat-cell-fix").remove();
                                            $("body", top.document).append(sucTip);
                                        }
                                    }
                                    unzipPreWait=false;
                                } else {
                                    if (unzipStatus == 7) {
                                        worker.terminate();
                                        if(oldname.indexOf("无法云解压")==-1){
                                            rename(param.fid, newname).catch(error => console.warn(error));
                                        }
                                        unzipPrelist.set(param.zipfilename,"失败");
                                        sucTip = `
                                <div class="topfloat-cell-fix">
                                <div class="unzip-suc"><i class="icon-crown"></i><div class="cont">尊贵的VIP会员，正在预解压中，预解压进度100%之后的压缩包才能正式解压！</div><a href="javascript:;" class="close"></a></div>
                                ${createUnzipPreProgressList()}
                                </div>`;
                                        $("body", top.document).find(".topfloat-cell-fix").remove();
                                        $("body", top.document).append(sucTip);
                                        unzipPreWait=false;
                                    } else {
                                        console.log(param.zipfilename,"成功！！！")
                                        worker.terminate();
                                        unzipPrelist.set(param.zipfilename,progress);
                                        sucTip = `
                                <div class="topfloat-cell-fix">
                                <div class="unzip-suc"><i class="icon-crown"></i><div class="cont">尊贵的VIP会员，正在预解压中，预解压进度100%之后的压缩包才能正式解压！</div><a href="javascript:;" class="close"></a></div>
                                ${createUnzipPreProgressList()}
                                </div>`;
                                        $("body", top.document).find(".topfloat-cell-fix").remove();
                                        $("body", top.document).append(sucTip);
                                        unzipPreWait=false;
                                    }
                                }
                            }
                        }
                    }
                } else {
                    if (e.data.type === "error") {
                        worker.terminate();
                        unzipPrelist.set(param.zipfilename,"解压失败，请重试");
                        sucTip = `
                                <div class="topfloat-cell-fix">
                                <div class="unzip-suc"><i class="icon-crown"></i><div class="cont">尊贵的VIP会员，正在预解压中，预解压进度100%之后的压缩包才能正式解压！</div><a href="javascript:;" class="close"></a></div>
                                ${createUnzipPreProgressList()}
                                </div>`;
                        $("body", top.document).find(".topfloat-cell-fix").remove();
                        $("body", top.document).append(sucTip);
                        unzipPreWait=false;
                    }
                }
            }
        }


    }


    //快捷键
	//键盘事件监听
	document.onkeydown = function(event) {
		console.log(event.keyCode);
		var tag=document.activeElement;
		if(null == event) {
			event = window.event;
		}

        //if(event.keyCode == 81 &&  event.altKey) {
        //后退
		if(event.keyCode == 8) {
			event.preventDefault();//取消默认行为
			event.stopPropagation();//取消冒泡
			let flist = $(".file-path a");
            flist[flist.length-2].click();
		}
        //翻页
		if(event.keyCode == 33) {
			event.preventDefault();//取消默认行为
			event.stopPropagation();//取消冒泡
			let flist = $(".list-contents");
            const pageHeight = flist.height()-60;
            flist.scrollTop(flist.scrollTop() - pageHeight);
		}
        if(event.keyCode == 34) {
			event.preventDefault();//取消默认行为
			event.stopPropagation();//取消冒泡
			let flist = $(".list-contents");
            const pageHeight = flist.height()-60;
            flist.scrollTop(flist.scrollTop() + pageHeight);
		}
	}



})();
