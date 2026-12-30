// ==UserScript==
// @name         98堂_资源一键快速下载(115)
// @namespace    http://tampermonkey.net/
// @version      1.15.19
// @description  一键115下载、复制主题、统一设置（含下载时同时复制主题、115目录与主题规则）、下载与重命名后自动刷新115目录、新建BT种子任务默认清空勾选并按大小降序、进帖自动预览TXT附件、识别帖子解压密码、查看下载定位、115剪贴板重命名与云解压密码池；兼容98助手及蚂蚁定位脚本
// @author       yelc668
// @match        *://*.115.com/*
// @include      https://www.sehuatang.*
// @include      https://www.weterytrtrr.*
// @include      https://www.qweqwtret.*
// @include      https://www.retreytryuyt.*
// @include      https://www.qwerwrrt.*
// @include      https://www.5aylp.*
// @include      https://dmn12.*
// @include      https://www.0krgb.*
// @include      https://www.1qyqs.*
// @include      https://www.ds5hk.*
// @include      https://sehuatang.*
// @include      https://weterytrtrr.*
// @include      https://qweqwtret.*
// @include      https://retreytryuyt.*
// @include      https://qwerwrrt.*
// @include      https://5aylp.*
// @include      https://jq2t4.*
// @include      https://plwt.*
// @include      https://ds5hk.*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addValueChangeListener
// @grant        GM_xmlhttpRequest
// @grant        GM_notification
// @grant        GM_cookie
// @grant        GM_setClipboard
// @grant        unsafeWindow
// @connect      115.com
// @connect      webapi.115.com
// @connect      *
// @run-at       document-idle
// @updateURL   https://huntian0727.github.io/userscript-hub/userscripts/98tang-115-download.meta.js
// @downloadURL https://huntian0727.github.io/userscript-hub/userscripts/98tang-115-download.user.js
// ==/UserScript==

;(function () {
  const config = {
    botDownloadUrl: GM_getValue('botDownloadUrl', ''),
    signUrl: 'https://115.com/?ct=offline&ac=space&_=',
    addTaskUrl: 'https://115.com/web/lixian/?ct=lixian&ac=add_task_url',
    getUserUrl: 'https://webapi.115.com/offine/downpath',
    folderUrl: 'https://webapi.115.com/files',
  }
  let requireCookieNames = ['UID', 'CID', 'SEID']

  // 每个代码框/附件预览独立绑定链接，普通正文中的链接单独作为本楼补充入口。
  const addonOwnUI = '#tm-115-global-actions, .tm-115-download-actions, .tm-115-post-actions, .tm115-txt-controls, .search_dw, #tm-115-settings, #tm-115-toast, #tm-115-settings-dialog, #tm-115-title-settings'
  const codeContainerSelector = '.blockcode, pre, code'
  const downloadScopes = new Map()
  const pendingWebLinks = new Set()
  const txtAttachmentPreviews = new Map()
  let initialTxtPreviewHandled = false
  const locatorButtons = new WeakSet()
  let lastDownloadLocation = null
  let locatorRevision = 0
  let locatorHighlight = null
  const attachmentPreviewSelector = [
    '.preview-content', '.preview-body', '.txt-content', '.file-content',
    '[class*="preview" i]', '[id*="preview" i]', '.tm115-txt-content', 'pre', 'code'
  ].join(', ')
  const ignoredLinkContainer = 'script,style,textarea,input,select,option,noscript,[contenteditable="true"]'
  let linkScanTimer = null
  const defaultTopicKeywords = '自转\n115\n百度\nGB\n配额\n迅雷\n夸克\nED2K\nBT\nsha1\n破解\n磁力\n磁链'
  const topicBracketPairs = new Map([
    ['【', '】'], ['[', ']'], ['(', ')'], ['（', '）'], ['{', '}'], ['<', '>'],
    ['［', '］'], ['｛', '｝'], ['＜', '＞'], ['《', '》'], ['〈', '〉'],
    ['「', '」'], ['『', '』'], ['〔', '〕'], ['〖', '〗'], ['〘', '〙'],
    ['〚', '〛'], ['｟', '｠'], ['｢', '｣']
  ])
  const topicBracketClosers = new Set(topicBracketPairs.values())
  const maxTxtPreviewBytes = 1024 * 1024
  const txtTooLargeMessage = '附件超过 1 MiB 的预览上限，请点击附件文件名下载'

  function getTxtAttachmentName(link) {
    let url
    try { url = new URL(link.href, location.href) } catch (_) { return '' }
    if (!/^https?:$/.test(url.protocol) ||
        (url.searchParams.get('mod') !== 'attachment' && !/\/attachment\.php$/i.test(url.pathname))) return ''
    const name = [link.textContent, link.getAttribute('title'), link.getAttribute('download')]
      .map((value) => String(value || '').replace(/\s+/g, ' ').trim())
      .find((value) => /\.txt$/i.test(value)) || ''
    return /目录|百度/.test(name) ? '' : name
  }

  function resetTxtAttachmentPreview(record) {
    record.generation++
    clearTimeout(record.retryTimer)
    record.retryTimer = null
    record.request?.abort?.()
    record.request = null
    record.box?.remove()
    record.box = null
    record.slot?.remove()
    record.slot = null
    record.escapeAnchor = null
    record.state = 'closed'
    record.button.textContent = '[预览内容]'
    record.button.title = '预览TXT附件内容'
    record.button.setAttribute('aria-expanded', 'false')
  }

  function initTxtAttachmentPreviews() {
    for (const [link, record] of txtAttachmentPreviews) {
      const name = link.isConnected ? getTxtAttachmentName(link) : ''
      if (!name || !record.controls.isConnected) {
        resetTxtAttachmentPreview(record)
        record.controls.remove()
        if (link.dataset.tm115TxtOwner === '1') {
          delete link.dataset.tm115TxtOwner
          delete link.dataset.hasPreviewBtn
        }
        txtAttachmentPreviews.delete(link)
        continue
      }
      if (record.url !== link.href || record.name !== name) {
        resetTxtAttachmentPreview(record)
        record.url = link.href
        record.name = name
      }
      const anchor = link.closest('.attnm') || link
      if (anchor.nextElementSibling !== record.controls) anchor.insertAdjacentElement('afterend', record.controls)
      if (record.box) placeTxtAttachmentPreview(record)
    }
    document.querySelectorAll('a[href]').forEach((link) => {
      if (link.closest(addonOwnUI + ', .quote, blockquote, .sign, ' + ignoredLinkContainer) || txtAttachmentPreviews.has(link)) return
      const name = getTxtAttachmentName(link)
      // 98助手 3.0.0 也检查这个 DOM 标记；两个脚本无论谁先运行，都只添加一个入口。
      if (!name || link.dataset.hasPreviewBtn) return
      link.dataset.hasPreviewBtn = 'true'
      link.dataset.tm115TxtOwner = '1'
      const controls = document.createElement('span')
      controls.className = 'tm115-txt-controls'
      controls.style.cssText = 'display:inline-block;margin-left:8px;vertical-align:middle;'
      const button = document.createElement('button')
      button.type = 'button'
      button.style.cssText = 'border:0;padding:2px 4px;background:transparent;color:#1677ff;font:inherit;cursor:pointer;'
      controls.appendChild(button)
      const record = { link, name, url: link.href, controls, button, box: null, request: null, generation: 0, state: 'closed' }
      resetTxtAttachmentPreview(record)
      button.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        if (record.state === 'loading' || record.state === 'open') {
          resetTxtAttachmentPreview(record)
          findLinksAndCreateButtons()
        } else {
          initialTxtPreviewHandled = true
          loadTxtAttachmentPreview(record)
        }
      })
      txtAttachmentPreviews.set(link, record)
      // 文件名行自身也可能限高，入口放在该行外，避免长文件名挤掉预览按钮。
      const anchor = link.closest('.attnm') || link
      anchor.insertAdjacentElement('afterend', controls)
    })
  }

  function isForumThreadPage() {
    return /(?:^|\/)thread-\d+|\/viewthread\.php$/i.test(location.pathname) ||
      new URLSearchParams(location.search).get('mod') === 'viewthread'
  }

  function autoOpenFirstTxtAttachment() {
    if (initialTxtPreviewHandled || !isForumThreadPage()) return
    if (hasOpenTxtAttachmentPreview()) {
      initialTxtPreviewHandled = true
      return
    }
    for (const link of document.querySelectorAll('a[href]')) {
      if (link.closest(addonOwnUI + ', .quote, blockquote, .sign, ' + ignoredLinkContainer) ||
          !getTxtAttachmentName(link) || new URL(link.href).origin !== location.origin ||
          !isVisibleAttachmentPreview(link)) continue
      const record = txtAttachmentPreviews.get(link)
      if (record) {
        initialTxtPreviewHandled = true
        if (record.state === 'closed') loadTxtAttachmentPreview(record)
        return
      }
      // 98助手先加载时，沿用它给当前附件添加的按钮，避免生成第二套预览。
      const wrapper = link.parentElement?.nextElementSibling
      const helperButton = link.dataset.hasPreviewBtn && wrapper?.matches('.txt-preview-btn-wrapper') &&
        wrapper.querySelector('.txt-preview-btn')
      if (helperButton) {
        initialTxtPreviewHandled = true
        if (helperButton.textContent.trim() === '[预览内容]') helperButton.click()
        return
      }
    }
  }

  function decodeTxtAttachment(buffer) {
    if (!buffer || (typeof buffer !== 'string' && !buffer.byteLength)) throw new Error('附件内容为空')
    const size = typeof buffer === 'string' ? new Blob([buffer]).size : buffer.byteLength
    if (size > maxTxtPreviewBytes) throw new Error(txtTooLargeMessage)
    let text
    if (typeof buffer === 'string') text = buffer
    else {
      const bytes = new Uint8Array(buffer)
      if (bytes[0] === 255 && bytes[1] === 254) text = new TextDecoder('utf-16le').decode(bytes)
      else if (bytes[0] === 254 && bytes[1] === 255) text = new TextDecoder('utf-16be').decode(bytes)
      else {
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
        catch (_) { text = new TextDecoder('gbk').decode(bytes) }
      }
    }
    text = text.replace(/^\uFEFF/, '')
    if (!text.trim()) throw new Error('附件内容为空')
    const htmlPage = /^\s*(?:<!doctype\s+html|<html\b|<head\b|<body\b)/i.test(text)
    if (htmlPage || /alert_error|alert_info|messagetext/.test(text)) {
      const doc = new DOMParser().parseFromString(text, 'text/html')
      const message = doc.querySelector('.alert_error, .alert_info, .alert_btnleft, #messagetext')?.textContent.trim()
      if (message) throw new Error(message)
      if (htmlPage) throw new Error('返回的是网页，请检查登录状态或附件权限' + (doc.title ? `（${doc.title}）` : ''))
    }
    return text
  }

  async function readTxtPreviewBody(response) {
    if (Number(response.headers?.get('Content-Length')) > maxTxtPreviewBytes) {
      throw new Error(txtTooLargeMessage)
    }
    if (!response.body?.getReader) return response.arrayBuffer()
    const reader = response.body.getReader()
    const chunks = []
    let size = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > maxTxtPreviewBytes) {
          void reader.cancel().catch(() => {})
          throw new Error(txtTooLargeMessage)
        }
        chunks.push(value)
      }
    } finally {
      reader.releaseLock()
    }
    const result = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) {
      result.set(chunk, offset)
      offset += chunk.byteLength
    }
    return result.buffer
  }

  function loadTxtAttachmentPreview(record) {
    if (!record.link.isConnected || record.state === 'loading') return
    record.url = record.link.href
    const url = record.url
    const generation = ++record.generation
    record.state = 'loading'
    record.button.textContent = '[取消加载]'
    record.button.title = '正在加载TXT附件，点击可取消'
    const isCurrent = () => txtAttachmentPreviews.get(record.link) === record && record.link.isConnected &&
      record.link.href === url && record.generation === generation && record.state === 'loading'
    const fail = (message) => {
      if (!isCurrent()) return
      record.request = null
      record.state = 'error'
      record.button.textContent = '[预览失败，点击重试]'
      record.button.title = message
      customNotify('TXT预览失败：' + message)
    }
    const httpMessage = (status) => {
      if (status === 404 || status === 410) return 'HTTP ' + status + '，附件地址可能已失效，请刷新帖子后重试，或点击附件文件名核对'
      if (status === 401 || status === 403) return 'HTTP ' + status + '，请检查登录状态或附件权限'
      if (status === 429) return 'HTTP 429，站点请求限频，请稍后手动重试'
      return 'HTTP ' + status + '，附件服务器暂时不可用，请稍后重试'
    }
    let requestFinished = false
    let oversizedResponse = false
    const showResponse = (response, retry) => {
      if (!isCurrent()) return
      const status = Number(response.status)
      if (!Number.isFinite(status) || status < 200 || status >= 300) {
        const message = httpMessage(status)
        if (status === 0 || status === 404 || status >= 500) retry(message)
        else fail(message)
        return
      }
      let text
      try { text = decodeTxtAttachment(response.response) }
      catch (error) {
        const message = error?.message || String(error)
        if (message === '附件内容为空') retry(message)
        else fail(message)
        return
      }
      record.request = null
      showTxtAttachmentPreview(record, text)
    }
    const recover = (firstMessage) => {
      if (!isCurrent()) return
      record.request = null
      // 偶发404或网络故障仅补取一次，不修改aid或签名，不猜测其他下载地址。
      // 浏览器通道使用当前站点登录会话与禁用缓存的GET；跨源附件仍按原路径手动重试。
      if (typeof fetch !== 'function' || new URL(url).origin !== location.origin) { fail(firstMessage); return }
      record.button.title = '第一次加载失败，正在使用浏览器会话重试；点击可取消'
      record.retryTimer = setTimeout(async () => {
        record.retryTimer = null
        if (!isCurrent()) return
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), 20000)
        record.request = { abort: () => { clearTimeout(timeout); controller.abort() } }
        try {
          const response = await fetch(url, {
            method: 'GET', credentials: 'include', cache: 'no-store', mode: 'same-origin', signal: controller.signal,
          })
          if (!isCurrent()) return
          const body = response.ok ? await readTxtPreviewBody(response) : null
          showResponse({ status: response.status, response: body }, fail)
        } catch (error) {
          if (error?.message === txtTooLargeMessage) {
            controller.abort()
            fail(txtTooLargeMessage)
          } else fail(firstMessage + '；浏览器补取也未成功，可点击附件文件名核对后重试')
        } finally {
          clearTimeout(timeout)
          if (isCurrent()) record.request = null
        }
      }, 800)
    }
    const once = (callback) => (response) => {
      if (requestFinished || !isCurrent()) return
      requestFinished = true
      callback(response)
    }
    try {
      const request = GM_xmlhttpRequest({
        method: 'GET', url, responseType: 'arraybuffer', timeout: 20000, anonymous: false,
        headers: { Referer: location.href, Accept: 'text/plain,*/*;q=0.8' },
        onprogress: (event) => {
          const oversized = event.loaded > maxTxtPreviewBytes || (event.lengthComputable && event.total > maxTxtPreviewBytes)
          if (!oversized || !isCurrent()) return
          oversizedResponse = true
          const request = record.request
          once(() => fail(txtTooLargeMessage))()
          request?.abort?.()
        },
        onload: once((response) => showResponse(response, recover)),
        onerror: once(() => recover('网络请求失败，请稍后重试')),
        ontimeout: once(() => recover('请求超时，请重试')),
        onabort: once(() => fail('请求已中止，请重试')),
      })
      if (oversizedResponse && !record.request) request?.abort?.()
      if (!requestFinished && isCurrent()) record.request = request
    } catch (error) { once(() => recover(error?.message || String(error)))() }
  }

  function showTxtAttachmentPreview(record, text) {
    record.box?.remove()
    const box = document.createElement('div')
    box.className = 'tm115-txt-panel'
    box.style.cssText = 'position:static!important;float:none!important;clear:both!important;display:flex!important;flex-direction:column!important;box-sizing:border-box!important;width:100%!important;min-width:0!important;min-height:0!important;max-width:100%!important;margin:8px 0!important;padding:0!important;border:1px solid #777!important;border-radius:6px!important;background:#181a1b!important;color:#ddd!important;text-align:left!important;overflow:hidden!important;'
    box.setAttribute('role', 'region')
    box.setAttribute('aria-label', 'TXT预览：' + record.name)
    const header = document.createElement('div')
    header.className = 'tm115-txt-controls'
    header.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 10px;border-bottom:1px solid #555;flex-shrink:0;'
    const copy = createStyledButton('复制全部', '#1677ff', '#4096ff')
    copy.type = 'button'
    copy.style.cssText += 'font-size:14px;padding:6px 10px;flex-shrink:0;margin:0;'
    copy.addEventListener('click', async () => {
      try {
        await GM_setClipboard(text, 'text')
        copy.textContent = '已复制'
        setTimeout(() => { if (copy.isConnected) copy.textContent = '复制全部' }, 2000)
      } catch (error) { customNotify('复制附件内容失败：' + (error?.message || error)) }
    })
    const title = document.createElement('span')
    title.textContent = record.name
    title.title = record.name
    title.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;'
    const close = document.createElement('button')
    close.type = 'button'
    close.textContent = '×'
    close.title = '关闭预览'
    close.style.cssText = 'border:0;background:transparent;color:#ddd;font-size:24px;cursor:pointer;'
    close.addEventListener('click', () => { resetTxtAttachmentPreview(record); findLinksAndCreateButtons(); record.button.focus() })
    header.append(copy, title, close)
    const content = document.createElement('div')
    content.className = 'tm115-txt-content'
    content.textContent = text
    content.style.cssText = 'padding:12px;min-height:0;max-height:360px;flex:1 1 auto;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.6 Consolas,"Microsoft YaHei",monospace;'
    box.append(header, content)
    record.box = box
    record.state = 'open'
    record.button.textContent = '[关闭预览]'
    record.button.title = '关闭TXT预览'
    record.button.setAttribute('aria-expanded', 'true')
    placeTxtAttachmentPreview(record)
    findLinksAndCreateButtons()
  }

  const txtPreviewPostBoundary = '.t_f, .pcb, .postmessage, [id^="post_"]'
  const txtPreviewBaseSlotStyle = 'position:static!important;float:none!important;clear:both!important;height:auto!important;min-height:0!important;max-height:none!important;min-width:0!important;overflow:visible!important;box-sizing:border-box!important;flex:0 0 100%!important;grid-column:1 / -1!important;'

  function findTxtPreviewClippingContainer(element) {
    if (typeof getComputedStyle !== 'function' || !element?.isConnected) return null
    const boxRect = element.getBoundingClientRect()
    if (!boxRect || (boxRect.height === 0 && boxRect.width === 0)) return null
    let current = element.parentElement
    while (current && current !== document.body && current !== document.documentElement) {
      if (current.matches?.(txtPreviewPostBoundary)) break
      const style = getComputedStyle(current)
      const overflowY = style?.overflowY || ''
      if (/^(?:hidden|clip)$/i.test(overflowY)) {
        const rect = current.getBoundingClientRect()
        const clippedVertically = (rect.height > 0 && boxRect.bottom > rect.bottom + 1) ||
          current.scrollHeight > current.clientHeight + 2
        const clippedHorizontally = rect.width > 0 && boxRect.right > rect.right + 1
        if (clippedVertically || clippedHorizontally) return current
      }
      current = current.parentElement
    }
    return null
  }

  function resolveTxtPreviewEscapeAnchor(clipper) {
    let anchor = clipper
    while (anchor.parentElement && anchor.parentElement !== document.body && anchor.parentElement !== document.documentElement) {
      const parent = anchor.parentElement
      if (parent.matches?.(txtPreviewPostBoundary)) break
      if (parent.tagName === 'IGNORE_JS_OP') {
        anchor = parent
        continue
      }
      if (typeof getComputedStyle === 'function' && getComputedStyle(parent).float && getComputedStyle(parent).float !== 'none') {
        anchor = parent
        continue
      }
      break
    }
    return anchor
  }

  function placeTxtAttachmentPreview(record) {
    if (!record.box || !record.controls.isConnected) return
    const display = isVisibleAttachmentPreview(record.link) ? 'block' : 'none'
    if (record.escapeAnchor) {
      if (record.escapeAnchor.isConnected && record.escapeAnchor.contains(record.link) && record.slot?.isConnected) {
        if (record.escapeAnchor.nextElementSibling !== record.slot) record.escapeAnchor.after(record.slot)
        if (record.slot.style.getPropertyValue('display') !== display) record.slot.style.setProperty('display', display, 'important')
        if (record.box.parentElement !== record.slot) record.slot.appendChild(record.box)
        if (display === 'block') {
          const clipper = findTxtPreviewClippingContainer(record.box)
          if (clipper) {
            const nextAnchor = resolveTxtPreviewEscapeAnchor(clipper)
            if (nextAnchor !== record.escapeAnchor && nextAnchor.parentElement) {
              record.escapeAnchor = nextAnchor
              nextAnchor.after(record.slot)
            }
          }
        }
        return
      }
      record.escapeAnchor = null
    }
    const attachment = record.link.closest('dd')
    if (attachment) {
      // 单独的dd承接预览，不进入原附件限高/裁剪的文件名行，也不改动原附件样式。
      if (!record.slot || record.slot.tagName !== 'DD') {
        record.slot?.remove()
        record.slot = document.createElement('dd')
        record.slot.className = 'tm115-txt-slot'
        record.slot.style.cssText = txtPreviewBaseSlotStyle + 'width:auto!important;margin:0!important;padding:0!important;'
      }
      if (attachment.nextElementSibling !== record.slot) attachment.after(record.slot)
      if (record.slot.style.getPropertyValue('display') !== display) record.slot.style.setProperty('display', display, 'important')
      if (record.box.parentElement !== record.slot) record.slot.appendChild(record.box)
    } else {
      record.slot?.remove()
      record.slot = null
      const anchor = record.controls.closest('p, .attnm, .attachment-item, .attachitem') || record.controls
      if (anchor.nextElementSibling !== record.box) anchor.after(record.box)
    }
    if (display !== 'block') return
    for (let step = 0; step < 8; step++) {
      const clipper = findTxtPreviewClippingContainer(record.box)
      if (!clipper) break
      const escapeAnchor = resolveTxtPreviewEscapeAnchor(clipper)
      if (!escapeAnchor.parentElement) break
      if (!record.slot || record.slot.tagName !== 'DIV') {
        record.slot?.remove()
        record.slot = document.createElement('div')
        record.slot.className = 'tm115-txt-slot'
        record.slot.style.cssText = txtPreviewBaseSlotStyle + 'width:100%!important;margin:8px 0!important;padding:0!important;'
      }
      record.escapeAnchor = escapeAnchor
      if (record.box.parentElement !== record.slot) record.slot.appendChild(record.box)
      escapeAnchor.after(record.slot)
      record.slot.style.setProperty('display', display, 'important')
    }
  }

  function getDownloadLocations() {
    const codeRoots = getCodeContainers().filter((node) => isDownloadLocationVisible(node) && getCleanLinkText(node).trim())
    const attachments = new Map()
    const targets = [...codeRoots]
    for (const link of document.querySelectorAll('a[href]')) {
      if (!isDownloadLocationVisible(link) || codeRoots.some((node) => node.contains(link))) continue
      let url
      try { url = new URL(link.href, location.href) } catch (_) { continue }
      const attachment = url.searchParams.get('mod') === 'attachment' || /\/attachment\.php$/i.test(url.pathname) ||
        /^aid\d+$/i.test(link.id) || !!link.closest('span[id^="attach_"], div.attach[id^="attach_"]')
      if (attachment) {
        // 同一个附件常同时有图标链接和文件名链接，优先定位到文件名。
        const key = url.searchParams.get('aid') || link.href
        const previous = attachments.get(key)
        if (!previous || (!previous.textContent.trim() && link.textContent.trim())) attachments.set(key, link)
      } else if (/^(?:ed2k:\/\/|magnet:\?|thunder:\/\/)/i.test(link.getAttribute('href') || '')) targets.push(link)
    }
    targets.push(...attachments.values())
    // 补充没有代码框或超链接的纯文本资源，定位到其所在段落。
    const posts = getForumPostRoots()
    if (!posts.length && getMainPostRoot()) posts.push(getMainPostRoot())
    for (const post of posts) {
      const walker = document.createTreeWalker(post, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        const text = walker.currentNode
        if (!/(?:ed2k:\/\/|magnet:\?)/i.test(text.nodeValue || '')) continue
        const parent = text.parentElement
        if (!parent || parent.closest('a, ' + codeContainerSelector) || !isDownloadLocationVisible(parent)) continue
        const paragraph = parent.closest('p, li, td, .t_f, .pcb, .postmessage') || parent
        if (!targets.includes(paragraph)) targets.push(paragraph)
      }
    }
    return [...new Set(targets)].sort((a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_PRECEDING ? 1 : -1)
  }

  function isDownloadLocationVisible(element) {
    return !element.closest(addonOwnUI + ', .quote, blockquote, .sign, .tm115-txt-panel, .txt-preview-box, ' + ignoredLinkContainer) &&
      isVisibleAttachmentPreview(element)
  }

  function clearDownloadLocationHighlight() {
    if (!locatorHighlight) return
    clearTimeout(locatorHighlight.timer)
    const { element, outline, outlinePriority, offset, offsetPriority, appliedOutline } = locatorHighlight
    if (element.style.getPropertyValue('outline') === appliedOutline) {
      if (outline) element.style.setProperty('outline', outline, outlinePriority)
      else element.style.removeProperty('outline')
      if (offset) element.style.setProperty('outline-offset', offset, offsetPriority)
      else element.style.removeProperty('outline-offset')
    }
    locatorHighlight = null
  }

  function scrollToDownloadLocation(element) {
    element.scrollIntoView({ block: 'start', behavior: 'auto' })
    window.scrollBy({ top: -100, behavior: 'auto' })
  }

  function locateNextDownload(button) {
    const revision = ++locatorRevision
    const targets = getDownloadLocations()
    if (!targets.length) {
      lastDownloadLocation = null
      clearDownloadLocationHighlight()
      customNotify('此页没有找到下载链接或附件')
      return
    }
    const index = (targets.indexOf(lastDownloadLocation) + 1) % targets.length
    const target = targets[index]
    lastDownloadLocation = target
    clearDownloadLocationHighlight()
    const previous = {
      element: target,
      outline: target.style.getPropertyValue('outline'), outlinePriority: target.style.getPropertyPriority('outline'),
      offset: target.style.getPropertyValue('outline-offset'), offsetPriority: target.style.getPropertyPriority('outline-offset'),
    }
    target.style.setProperty('outline', '#1677ff solid 3px', 'important')
    target.style.setProperty('outline-offset', '4px', 'important')
    previous.appliedOutline = target.style.getPropertyValue('outline')
    previous.timer = setTimeout(clearDownloadLocationHighlight, 1500)
    locatorHighlight = previous
    scrollToDownloadLocation(target)
    // 图片懒加载引起布局位移时重新对齐同一目标；连续点击时旧回调自动失效。
    setTimeout(() => {
      if (revision === locatorRevision && target.isConnected && isDownloadLocationVisible(target)) scrollToDownloadLocation(target)
    }, 180)
    button.title = `查看下载：已定位 ${index + 1}/${targets.length}，再次点击跳转到下一个位置`
    customNotify(`查看下载：${index + 1}/${targets.length}`)
  }

  function initDownloadLocator() {
    let button = document.querySelector('.search_dw')
    if (!button && !getMainPostRoot() && !document.querySelector('#postlist') && !/thread-\d+|mod=viewthread|[?&]tid=\d+/.test(location.href)) return
    if (!document.getElementById('tm-115-settings')) createSettingButton()
    const settings = document.getElementById('tm-115-settings')
    if (!button) button = createStyledButton('查看下载')
    if (!locatorButtons.has(button)) {
      const style = createStyledButton('查看下载')
      button.style.cssText = style.style.cssText
      button.onmouseover = style.onmouseover
      button.onmouseout = style.onmouseout
      button.classList.add('search_dw', 'tm115-find-download')
      button.textContent = '查看下载'
      button.title = '依次定位本页下载链接、代码框和附件，再次点击跳转到下一个位置'
      if (button.tagName === 'BUTTON') button.type = 'button'
      else {
        button.setAttribute('role', 'button')
        button.tabIndex = 0
        button.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopImmediatePropagation(); button.click() }
        }, true)
      }
      // 蚂蚁脚本会复用 .search_dw，却仍会绑定冒泡事件。
      // 捕获阶段统一接管，兼容任意加载顺序，避免一次点击执行两套跳转。
      button.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopImmediatePropagation()
        locateNextDownload(button)
      }, true)
      locatorButtons.add(button)
    }
    if (settings.firstElementChild !== button) settings.prepend(button)
  }

  const unzipPasswordPattern = /(?:解压密码|解压码|压缩包密码|rar密码|zip密码|密码)[】\]）)」』》>]*(?:\s*(?:[:：=]|是|为)\s*|[ \t\u3000]+)([^\s，。；;、,：:！？!?]+)/gi
  const unzipPasswordWrappers = {
    '「': '」', '『': '』', '（': '）', '(': ')', '【': '】', '[': ']',
    '《': '》', '<': '>', '“': '”', '‘': '’', '"': '"', "'": "'",
  }
  const unzipPasswordTail = /[.,;:!?。，；：！？、]+$/

  function extractUnzipPasswords(text) {
    if (typeof text !== 'string' || !text) return []
    const found = new Set()
    for (const match of text.matchAll(unzipPasswordPattern)) {
      const before = text.slice(Math.max(0, match.index - 8), match.index)
      // “登录密码/账号密码”不是压缩包密码，“无密码”等也不是候选。
      if (/(?:登录|账号|账户|提取|访问)$/.test(before) || /(?:无|不需要|无需|没有)$/.test(before)) continue
      // “密码：https://…”会先截到 https，用后续的“//”确认并排除。
      if (text.startsWith('//', match.index + match[0].length)) continue
      let password = match[1].trim()
      // 去掉包裹密码的引号/括号；括号后的说明文字不属于密码。
      if (unzipPasswordWrappers[password[0]]) {
        const close = password.indexOf(unzipPasswordWrappers[password[0]], 1)
        password = password.slice(1, close > 0 ? close : undefined)
      } else {
        const cut = password.search(/[（(【\[「『《<“]/)
        if (cut > 0) password = password.slice(0, cut)
      }
      password = password.replace(unzipPasswordTail, '').trim()
      if (!password || password.length < 5 || password.length > 32) continue
      if (/^(?:无|没有|不需要|无需|暂无|空|同上|见上|见附件|详见)$/.test(password)) continue
      if (/^https?$/i.test(password)) continue
      found.add(password)
    }
    return [...found]
  }

  function getUnzipPasswordCandidates() {
    const main = getMainPostRoot()
    if (!main) return []
    // 首帖正文（含已展开的TXT预览）只读取现有DOM，不额外请求附件。
    const texts = [getCleanLinkText(main)]
    for (const record of txtAttachmentPreviews.values()) {
      if (record.state !== 'open' || !record.box || !main.contains(record.box)) continue
      texts.push(record.box.querySelector('.tm115-txt-content')?.textContent || '')
    }
    return extractUnzipPasswords(texts.join('\n'))
  }

  function getNewUnzipPasswords(candidates) {
    const saved = new Set(normalizeUnzipPasswords(GM_getValue('unzipPasswordPoolV1', [])).map((item) => item.trim()))
    return candidates.filter((password) => !saved.has(password))
  }

  function insertUnzipPassword(password) {
    const key = 'unzipPasswordPoolV1'
    const pool = normalizeUnzipPasswords(GM_getValue(key, []))
    if (pool.some((item) => item.trim() === password)) return false
    GM_setValue(key, [password, ...pool])
    return true
  }

  function extractAttachmentLinks(text) {
    if (typeof text !== 'string' || !/(?:ed2k:|magnet:)/i.test(text)) return []
    const ed2k = text.match(/ed2k:\/\/\|file\|[^|\r\n<>]+\|\d+\|[a-f0-9]{16,40}\|\//gi) || []
    const magnet = text.match(/magnet:\?[^\s<>"']+/gi) || []
    return [...new Set([...ed2k, ...magnet].map((value) =>
      value.replace(/&amp;/g, '&').replace(/[，。,；;]+$/, '').trim()
    ).filter(Boolean))]
  }

  function getCleanLinkText(element, excludedRoots = []) {
    if (!element) return ''
    const clone = element.cloneNode(true)
    // 克隆节点不保留布局，必须用原节点判断预览是否隐藏。
    const visibilitySelectors = attachmentPreviewSelector + ', .blockcode, [hidden], [aria-hidden="true"], [style], .hide, .hidden'
    const originals = [...element.querySelectorAll('*')]
    const copies = [...clone.querySelectorAll('*')]
    const excluded = new Set(excludedRoots)
    originals.forEach((node, index) => {
      if (excluded.has(node) || (node.matches(visibilitySelectors) && !isVisibleAttachmentPreview(node))) copies[index].remove()
    })
    clone.querySelectorAll(addonOwnUI + ', button, [role="button"], .quote, blockquote, .sign, ' + ignoredLinkContainer).forEach((node) => node.remove())
    clone.querySelectorAll('a, span, em, strong, div, p').forEach((node) => {
      const label = (node.textContent || '').replace(/\s+/g, ' ').trim()
      if (/^(?:复制代码|复制全部|关闭预览|\[关闭预览\])$/.test(label)) node.remove()
    })
    // 克隆节点的 textContent 不保留块级换行，避免相邻磁力链接被拼成一条。
    clone.querySelectorAll('br').forEach((node) => node.replaceWith('\n'))
    clone.querySelectorAll('div, p, pre, li, section, tr').forEach((node) => {
      node.prepend('\n')
      node.append('\n')
    })
    return clone.innerText || clone.textContent || ''
  }

  function getForumPostRoots() {
    const list = document.querySelector('#postlist')
    const scope = list || document
    const numbered = [...scope.querySelectorAll('[id^="post_"]')].filter((node) => /^post_\d+$/.test(node.id))
    if (numbered.length) return numbered
    return [...scope.querySelectorAll('.plhin, .pcht, .post')].filter((node, _, all) =>
      !all.some((other) => other !== node && other.contains(node)))
  }

  function getMainPostRoot() {
    const firstNumberedPost = getForumPostRoots()[0]
    if (firstNumberedPost) return firstNumberedPost
    const postList = document.querySelector('#postlist')
    if (postList) {
      // Discuz 页面通常按 DOM 顺序排列帖子；优先取帖子列表中的第一个帖子容器
      const directChildren = [...postList.children]
      const firstPost = directChildren.find((element) =>
        /^post_\d+/i.test(element.id || '') ||
        element.matches('.plhin, .pcht, .post') ||
        !!element.querySelector('.pcb, .t_f, .postmessage, .blockcode')
      )
      if (firstPost) return firstPost
      const nestedPost = postList.querySelector('[id^="post_"]')
      if (nestedPost) return nestedPost
    }

    const knownPost = document.querySelector('#post_1, [id^="post_"]')
    if (knownPost) return knownPost

    return document.querySelector('.pcb, .t_f, .postmessage, .thread-content, .post-content, .blockcode') || null
  }

  function isVisibleAttachmentPreview(element) {
    if (!element || !element.isConnected) return false
    try {
      for (let node = element; node; node = node.parentElement) {
        const style = window.getComputedStyle(node)
        if (node.hidden || node.getAttribute('aria-hidden') === 'true' ||
            style.display === 'none' || style.visibility === 'hidden' ||
            style.visibility === 'collapse') return false
      }
      return element.getClientRects().length > 0
    } catch (_) {
      return false
    }
  }

  function getVisibleAttachmentPreviews() {
    const mainPost = getMainPostRoot()
    const candidates = new Set(document.querySelectorAll(attachmentPreviewSelector))
    // 兼容无固定类名的预览：从“复制全部/关闭预览”控件定位邻近内容容器。
    document.querySelectorAll('button, a, [role="button"]').forEach((control) => {
      if (control.closest(addonOwnUI) || !isVisibleAttachmentPreview(control)) return
      if (!/^(?:复制全部|关闭预览|\[关闭预览\])$/.test((control.textContent || '').trim())) return
      let parent = control.parentElement
      for (let depth = 0; parent && depth < 4; depth++, parent = parent.parentElement) {
        if (parent === document.body || parent === mainPost || parent.matches('#postlist, [id^="post_"]')) break
        if (extractAttachmentLinks(getCleanLinkText(parent)).length) {
          candidates.add(parent)
          break
        }
      }
    })
    return [...candidates].filter((element) => {
      if (element.closest(addonOwnUI + ', .quote, blockquote, .sign') || element.closest(ignoredLinkContainer) ||
          !isVisibleAttachmentPreview(element)) return false
      // 普通回复代码块不属于附件预览；明确的 preview 容器仍可独立识别。
      if (element.matches('pre, code')) {
        const post = element.closest('[id^="post_"]')
        if (post && mainPost && post !== mainPost && !mainPost.contains(post) &&
            !element.closest('[class*="preview" i], [id*="preview" i]')) return false
      }
      return extractAttachmentLinks(getCleanLinkText(element)).length > 0
    }).filter((element, _, all) => !all.some((other) => other !== element && element.contains(other)))
  }

  function hasOpenTxtAttachmentPreview() {
    // 本脚本与98助手的已打开TXT窗口；纯文本预览即使没有下载链接也保留设置入口。
    return [...document.querySelectorAll('.tm115-txt-panel, .txt-preview-box')].some((element) =>
      !element.closest('.quote, blockquote, .sign, ' + ignoredLinkContainer) && isVisibleAttachmentPreview(element))
  }

  function canonicalLinkKey(link) {
    const value = String(link || '').replace(/&amp;/g, '&').trim()
    if (/^magnet:\?/i.test(value)) {
      const btih = value.match(/[?&]xt=urn:btih:([^&]+)/i)
      if (btih) {
        let hash = btih[1]
        try { hash = decodeURIComponent(hash) } catch (_) {}
        // 相同 BTIH 即同一资源；忽略 dn、tracker 等附加参数，仅用于去重，不修改实际提交链接
        return `magnet:btih:${normalizeBtih(hash)}`
      }
      const btmh = value.match(/[?&]xt=urn:btmh:([^&]+)/i)
      if (btmh) {
        let hash = btmh[1]
        try { hash = decodeURIComponent(hash) } catch (_) {}
        return `magnet:btmh:${hash.toLowerCase()}`
      }
      return `magnet:${value.replace(/[，。,；;)\]】]+$/, '').toLowerCase()}`
    }
    const ed2k = value.match(/^ed2k:\/\/\|file\|([^|]+)\|(\d+)\|([a-f0-9]+)\|\//i)
    if (ed2k) return `ed2k:${ed2k[2]}:${ed2k[3].toLowerCase()}`
    return value.replace(/[，。,；;)\]】]+$/, '').toLowerCase()
  }

  function normalizeBtih(value) {
    const hash = String(value || '').trim()
    if (!/^[a-z2-7]{32}$/i.test(hash)) return hash.toLowerCase()
    // BTIH 可以是 32 位 Base32 或 40 位十六进制，统一后比较同一资源。
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
    let bits = 0, buffer = 0, hex = ''
    for (const char of hash.toUpperCase()) {
      buffer = (buffer << 5) | alphabet.indexOf(char)
      bits += 5
      if (bits >= 8) {
        bits -= 8
        hex += ((buffer >> bits) & 255).toString(16).padStart(2, '0')
        buffer &= (1 << bits) - 1
      }
    }
    return hex
  }

  function collectPageLinks(root = getMainPostRoot(), includeDetachedPreviews = true) {
    const found = []
    const addText = (text) => found.push(...extractAttachmentLinks(text || ''))

    if (root) {
      // 只读指定楼层正文，跳过引用、签名、编辑器以及其他楼层。
      const contentSelectors = [
        '.t_f', '.pcb', '.postmessage', '.thread-content', '.post-content',
        '.blockcode', 'pre', 'code', '.preview-content', '.preview-body',
        '.txt-content', '.file-content'
      ].join(', ')
      const contentNodes = [...root.querySelectorAll(contentSelectors)]
        .filter((element) => !element.closest(addonOwnUI) &&
          !element.closest(ignoredLinkContainer + ', .quote, blockquote, .sign') && isVisibleAttachmentPreview(element))
      if (contentNodes.length) {
        contentNodes.forEach((element) => addText(getCleanLinkText(element)))
      } else if (isVisibleAttachmentPreview(root) && !root.querySelector('.quote, blockquote, .sign')) {
        addText(getCleanLinkText(root))
      }

      // 同时读取首帖正文中的 magnet:/ed2k: 超链接
      root.querySelectorAll('a[href]').forEach((anchor) => {
        if (anchor.closest(addonOwnUI + ', .quote, blockquote, .sign') || !isVisibleAttachmentPreview(anchor)) return
        const href = anchor.getAttribute('href') || ''
        if (/^(?:ed2k:\/\/|magnet:\?)/i.test(href)) addText(href)
      })
    }

    // 用户已打开的 TXT/附件预览可能被插件挂在 body 下，不在首帖 DOM 内；
    // 只额外收集当前可见的预览区域，不扫描其他回复或隐藏预览
    getVisibleAttachmentPreviews().forEach((element) => {
      const owner = element.closest('[id^="post_"]')
      if (owner && owner !== root && !root?.contains(owner)) return
      if (!includeDetachedPreviews && !root?.contains(element)) return
      addText(getCleanLinkText(element))
      element.querySelectorAll('a[href]').forEach((anchor) => {
        const href = anchor.getAttribute('href') || ''
        if (/^(?:ed2k:\/\/|magnet:\?)/i.test(href)) addText(href)
      })
    })

    // 保留页面上首次出现的原始链接用于提交，但按资源哈希去重
    const unique = []
    const seen = new Set()
    for (const link of found) {
      const key = canonicalLinkKey(link)
      if (!key || seen.has(key)) continue
      seen.add(key)
      unique.push(link)
    }
    return unique
  }

  function collectScopeLinks(root, excludedRoots = []) {
    if (!root?.isConnected || excludedRoots.includes(root) ||
        root.closest(addonOwnUI + ', .quote, blockquote, .sign, ' + ignoredLinkContainer) ||
        !isVisibleAttachmentPreview(root)) return []
    const found = extractAttachmentLinks(getCleanLinkText(root, excludedRoots))
    const anchors = [...root.querySelectorAll('a[href]')]
    if (root.matches('a[href]')) anchors.unshift(root)
    for (const anchor of anchors) {
      if (anchor.closest(addonOwnUI + ', .quote, blockquote, .sign, ' + ignoredLinkContainer) ||
          excludedRoots.some((excluded) => excluded === anchor || excluded.contains(anchor)) ||
          !isVisibleAttachmentPreview(anchor)) continue
      const href = anchor.getAttribute('href') || ''
      if (/^(?:ed2k:\/\/|magnet:\?)/i.test(href)) found.push(href)
    }
    const seen = new Set()
    return found.filter((link) => {
      const key = canonicalLinkKey(link)
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
  }

  function getCodeContainers(root = document) {
    const candidates = [...root.querySelectorAll(codeContainerSelector)]
    if (root.matches?.(codeContainerSelector)) candidates.unshift(root)
    return candidates.filter((node) => !candidates.some((other) => other !== node && other.contains(node)))
  }

  function collectLoosePostLinks(root, previews = getVisibleAttachmentPreviews()) {
    const excluded = [...getCodeContainers(root), ...previews.filter((node) => root.contains(node))]
    return collectScopeLinks(root, excluded)
  }

  function getDownloadGroups() {
    const groups = []
    const codeRoots = getCodeContainers()
    const previews = getVisibleAttachmentPreviews()
    for (const source of codeRoots) {
      const readLinks = () => collectScopeLinks(source)
      if (readLinks().length) groups.push({ source, kind: 'block', readLinks })
    }
    for (const source of previews) {
      if (codeRoots.some((node) => node === source || node.contains(source))) continue
      const readLinks = () => collectScopeLinks(source, getCodeContainers(source))
      if (readLinks().length) groups.push({ source, kind: 'preview', readLinks })
    }
    const posts = getForumPostRoots()
    if (!posts.length && getMainPostRoot()) posts.push(getMainPostRoot())
    for (const source of posts) {
      const readLinks = () => source.isConnected ? collectLoosePostLinks(source) : []
      if (collectLoosePostLinks(source, previews).length) groups.push({ source, kind: 'post', readLinks })
    }
    return groups.sort((a, b) => a.source.compareDocumentPosition(b.source) & Node.DOCUMENT_POSITION_PRECEDING ? 1 : -1)
  }

  function getRawForumTopicTitle() {
    const selectors = [
      '#thread_subject', '.thread_subject', '#threadSubject',
      '.vwthd h1', '.thread-title', 'h1.thread-title',
      '.ts h1', '.ts', 'h1'
    ]
    let title = ''
    for (const selector of selectors) {
      const element = document.querySelector(selector)
      const value = (element?.innerText || element?.textContent || '').replace(/\s+/g, ' ').trim()
      if (value && value.length > 1) {
        title = value
        break
      }
    }
    if (!title) {
      title = document.querySelector('meta[property="og:title"]')?.content || document.title || ''
      title = title.replace(/\s*(?:-|｜|\|)\s*(?:色花堂|Powered by Discuz!?|Discuz!?).*$/i, '').trim()
    }
    return title
  }

  function getTopicKeywords() {
    return String(GM_getValue('topicBracketKeywords', defaultTopicKeywords) ?? '')
  }

  function findTopicBracketEnd(title, start) {
    const stack = []
    for (let index = start; index < title.length; index++) {
      const char = title[index]
      if (topicBracketPairs.has(char)) stack.push(topicBracketPairs.get(char))
      else if (topicBracketClosers.has(char)) {
        if (stack.pop() !== char) return -1
        if (!stack.length) return index + 1
      }
    }
    return -1
  }

  function formatForumTopicTitle(rawTitle, keywordText = getTopicKeywords()) {
    const keywords = [...new Set(String(keywordText).split(/\r?\n/)
      .map((word) => word.trim().toLowerCase()).filter(Boolean))]
    const title = String(rawTitle || '')
    // 先识别完整括号组，再找两端连续标签；保留未命中的组也不会中断检查。
    const parts = []
    let textStart = 0
    for (let index = 0; index < title.length;) {
      if (!topicBracketPairs.has(title[index])) { index++; continue }
      const end = findTopicBracketEnd(title, index)
      // 括号不完整时保留剩余原文，避免误删嵌套内容。
      if (end === -1) break
      if (index > textStart) parts.push({ text: title.slice(textStart, index), bracket: false })
      parts.push({ text: title.slice(index, end), bracket: true })
      index = end
      textStart = end
    }
    if (textStart < title.length) parts.push({ text: title.slice(textStart), bracket: false })
    const firstText = parts.findIndex((part) => !part.bracket && part.text.trim())
    let lastText = -1
    parts.forEach((part, index) => { if (!part.bracket && part.text.trim()) lastText = index })
    const extracted = parts.filter((part, index) => {
      const atEdge = firstText === -1 || index < firstText || index > lastText
      return !part.bracket || !atEdge || !keywords.some((word) => part.text.slice(1, -1).toLowerCase().includes(word))
    }).map((part) => part.text).join('')
    // 复制主题与文件夹创建共用名称规则：替换非法字符、整理空格、限制长度。
    const cleaned = extracted
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/g, '')
      .trim()
    return (cleaned || '论坛帖子').slice(0, 100)
  }

  function getForumTopicTitle() {
    return formatForumTopicTitle(getRawForumTopicTitle())
  }

  async function copyForumTopicTitle() {
    try {
      await GM_setClipboard(getForumTopicTitle(), 'text')
      customNotify('主题已复制')
    } catch (error) {
      customNotify('复制主题失败：' + (error?.message || error))
    }
  }

  function findCopyCodeElement(root = getMainPostRoot()) {
    const candidates = root?.matches('.blockcode') ? [root] : [...(root?.querySelectorAll('.blockcode') || [])]
    const blocks = candidates.filter((block) =>
      isVisibleAttachmentPreview(block) &&
      !block.closest('.quote, blockquote, .sign') &&
      !block.matches(addonOwnUI) && !block.closest(addonOwnUI) &&
      extractAttachmentLinks(block.innerText || block.textContent || '').length > 0
    )
    const findSmallCopy = (root) => {
      const candidates = [...root.querySelectorAll('a,button,span,em,strong,div,p')].filter((element) => {
        if (element.matches(addonOwnUI) || element.closest(addonOwnUI) || !isVisibleAttachmentPreview(element)) return false
        const label = (element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim()
        if (label !== '复制代码') return false
        return ![...element.children].some((child) =>
          (child.innerText || child.textContent || '').replace(/\s+/g, ' ').trim() === '复制代码'
        )
      })
      return candidates.find((element) => element.tagName === 'A' || element.tagName === 'BUTTON') ||
        candidates.find((element) => ['SPAN', 'EM', 'STRONG'].includes(element.tagName)) ||
        candidates[0] || null
    }
    for (const block of blocks) {
      const control = findSmallCopy(block)
      if (control) return control
    }
    for (const block of blocks) {
      for (const sibling of [block.previousElementSibling, block.nextElementSibling].filter((node) => node && root.contains(node))) {
        const label = (sibling.innerText || sibling.textContent || '').replace(/\s+/g, ' ').trim()
        if (label === '复制代码' && !sibling.closest(addonOwnUI)) return sibling
        const control = findSmallCopy(sibling)
        if (control) return control
      }
    }
    return null
  }

  function placeDownloadToolbar(toolbar, source, kind) {
    const copyCode = kind === 'block' ? findCopyCodeElement(source) : null
    const anchor = copyCode || source
    const inlineStyle = 'display:inline-flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 0 10px;padding:0;border:0;background:transparent;vertical-align:middle;z-index:9999;max-width:calc(100vw - 40px);box-sizing:border-box;'
    const blockStyle = 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:10px 0;padding:8px 10px;border-left:3px solid #d42f2f;background:rgba(100,110,120,.1);border-radius:4px;max-width:calc(100vw - 40px);box-sizing:border-box;'
    const css = copyCode ? inlineStyle : blockStyle
    if (toolbar.style.cssText !== css) toolbar.style.cssText = css
    if (kind === 'post') {
      if (toolbar.parentElement !== source) source.appendChild(toolbar)
    } else if (anchor?.parentElement) {
      if (anchor.nextElementSibling !== toolbar) anchor.insertAdjacentElement('afterend', toolbar)
    }
  }

  function webLinkName(link, index) {
    const ed2k = link.match(/^ed2k:\/\/\|file\|([^|]+)/i)
    const rawName = ed2k?.[1]
    if (rawName) {
      try { return decodeURIComponent(rawName) } catch (_) { return rawName }
    }
    const magnet = new URLSearchParams(link.split('?')[1] || '')
    return magnet.get('dn') || `磁力链接 ${index + 1}`
  }

  const webOutcomeLabels = {
    accepted: '115已受理', exists: '任务已存在', failed: '提交失败', uncertain: '结果待确认',
    skipped: '其他区域正在提交', unsent: '未提交'
  }

  const webFolderRefreshKey = 'webFolderRefreshV1'
  const downloadRefreshDelayMs = 3000
  const copyTopicOnDownloadKey = 'copyTopicOnDownload'
  const pending115Renames = new Set()
  const localRefreshState = { lastAt: 0, lastNonce: '' }
  let folderRefreshTimer = null

  function emit115FolderRefresh(folderId, userId = '') {
    const id = String(folderId ?? '').trim()
    if (!isWebId(id)) return
    try {
      GM_setValue(webFolderRefreshKey, {
        folderId: id,
        userId: String(userId ?? '').trim(),
        reason: 'download',
        at: Date.now(),
        nonce: Math.random().toString(36).slice(2),
      })
    } catch (_) {}
  }

  function getSharedRefreshState() {
    let host = window
    try {
      const candidate = typeof unsafeWindow !== 'undefined' ? (unsafeWindow.top || unsafeWindow) : window.top
      if (candidate) host = candidate
    } catch (_) {}
    try {
      if (!host.__tm115RefreshState) host.__tm115RefreshState = { lastAt: 0, lastNonce: '' }
      return host.__tm115RefreshState
    } catch (_) {
      return localRefreshState
    }
  }

  function getReachable115Docs() {
    const docs = []
    const add = (doc) => { if (doc && !docs.includes(doc)) docs.push(doc) }
    add(document)
    for (const frame of document.querySelectorAll('iframe')) {
      try { add(frame.contentDocument) } catch (_) {}
    }
    try {
      if (window.top && window.top !== window) add(window.top.document)
    } catch (_) {}
    return docs
  }

  function getCurrent115FolderId() {
    const docs = getReachable115Docs()
    for (const doc of docs) {
      const row = doc.querySelector('.list-contents li[file_type], #js_data_list li[file_type], li[file_type="1"][cid], li[file_type="0"][p_id]')
      if (!row) continue
      const cid = row.getAttribute('file_type') === '0'
        ? row.getAttribute('p_id')
        : row.getAttribute('cid')
      if (isWebId(String(cid ?? '').trim())) return String(cid).trim()
    }
    for (const doc of docs) {
      const crumbs = doc.querySelectorAll('.file-path a')
      for (let i = crumbs.length - 1; i >= 0; i--) {
        const link = crumbs[i]
        const attrCid = String(link.getAttribute('cid') ?? link.getAttribute('cate_id') ?? '').trim()
        if (isWebId(attrCid)) return attrCid
        const match = String(link.getAttribute('href') || '').match(/[?&]cid=(\d+)/)
        if (match && isWebId(match[1])) return match[1]
      }
    }
    const windows = []
    const addWin = (win) => { if (win && !windows.includes(win)) windows.push(win) }
    addWin(window)
    for (const frame of document.querySelectorAll('iframe')) {
      try { addWin(frame.contentWindow) } catch (_) {}
    }
    try { if (window.top && window.top !== window) addWin(window.top) } catch (_) {}
    for (const win of windows) {
      try {
        const cid = new URLSearchParams(win.location.search).get('cid')
        if (cid !== null && isWebId(cid.trim())) return cid.trim()
      } catch (_) {}
    }
    for (const win of windows) {
      try {
        const params = new URLSearchParams(win.location.search)
        if (params.get('mode') === 'wangpan' || params.get('ct') === 'file') return '0'
      } catch (_) {}
    }
    return ''
  }

  function find115BreadcrumbRefreshTarget() {
    const breadcrumbSelectors = [
      '#js_top_header_file_path_box .top-file-path > .file-path',
      '.list-topheader .top-file-path > .file-path',
      '.file-path',
    ]
    for (const doc of getReachable115Docs()) {
      for (const selector of breadcrumbSelectors) {
        for (const container of doc.querySelectorAll(selector)) {
          if (!container.getClientRects?.().length) continue
          const candidates = [...container.querySelectorAll('a, button, span, em')]
            .filter((node) => {
              if (node.closest(addonOwnUI)) return false
              if (!node.getClientRects?.().length) return false
              const text = (node.textContent || '').trim()
              if (!text || /^[>›\/\\»|·]+$/.test(text)) return false
              if (node.querySelector('a, button')) return false
              return true
            })
          if (!candidates.length) continue
          const last = candidates[candidates.length - 1]
          const interactive = last.closest('a, button')
          return interactive && container.contains(interactive) ? interactive : last
        }
      }
    }
    return null
  }

  function find115RefreshButton() {
    const selectors = [
      '[menu="refresh"]',
      '[rel="refresh"]',
      '[data-type="refresh"]',
      '.btn-refresh',
      'a[title="刷新"]',
      'button[title="刷新"]',
    ]
    for (const doc of getReachable115Docs()) {
      for (const selector of selectors) {
        for (const node of doc.querySelectorAll(selector)) {
          if (node.closest(addonOwnUI)) continue
          if (node.getClientRects?.().length > 0) return node
        }
      }
    }
    return null
  }

  function refresh115DirectoryList() {
    const breadcrumb = find115BreadcrumbRefreshTarget()
    if (breadcrumb) {
      breadcrumb.click()
      return 'breadcrumb'
    }
    const button = find115RefreshButton()
    if (button) {
      button.click()
      return 'button'
    }
    for (const doc of getReachable115Docs()) {
      const unzipDialog = doc.querySelector('.unzip-dialog')
      if (unzipDialog?.getClientRects?.().length > 0) return 'deferred'
    }
    try {
      location.reload()
      return 'reload'
    } catch (_) {
      return 'failed'
    }
  }

  function schedule115DirectoryRefresh(delayMs = 350, expectedFolderId = '', nonce = '') {
    clearTimeout(folderRefreshTimer)
    folderRefreshTimer = setTimeout(() => {
      folderRefreshTimer = null
      if (pending115Renames.size > 0) {
        schedule115DirectoryRefresh(350, expectedFolderId, nonce)
        return
      }
      if (expectedFolderId && getCurrent115FolderId() !== expectedFolderId) return
      if (nonce) {
        const state = getSharedRefreshState()
        if (state.lastNonce === nonce) return
        state.lastNonce = nonce
        state.lastAt = Date.now()
      }
      refresh115DirectoryList()
    }, delayMs)
  }

  function init115FolderAutoRefresh() {
    if (!document.body || /^\/s(?:\/|$)/.test(location.pathname) ||
        new URLSearchParams(location.search).get('ct') === 'share') return
    window.addEventListener('pagehide', () => {
      clearTimeout(folderRefreshTimer)
      folderRefreshTimer = null
    })
    if (typeof GM_addValueChangeListener !== 'function') return
    GM_addValueChangeListener(webFolderRefreshKey, (_key, _oldValue, newValue, remote) => {
      if (remote === false) return
      if (!newValue || typeof newValue !== 'object' || newValue.reason !== 'download') return
      const targetFolderId = String(newValue.folderId ?? '').trim()
      if (!isWebId(targetFolderId)) return
      const at = Number(newValue.at || 0)
      if (!Number.isFinite(at) || Math.abs(Date.now() - at) > 60000) return
      if (getCurrent115FolderId() !== targetFolderId) return
      schedule115DirectoryRefresh(downloadRefreshDelayMs, targetFolderId, String(newValue.nonce || ''))
    })
  }

  function shouldCopyTopicOnDownload() {
    return GM_getValue(copyTopicOnDownloadKey, false) === true
  }

  async function copyTopicForDownload() {
    try {
      await GM_setClipboard(getForumTopicTitle(), 'text')
      return { ok: true, text: '已同时复制主题' }
    } catch (error) {
      return { ok: false, text: '复制主题失败：' + (error?.message || error) }
    }
  }

  function handleWebBatchDownload(button, linkSource) {
    const toolbar = button.closest('.tm-115-download-actions')
    if (!toolbar || button.disabled || toolbar.dataset.busy === 'true') return
    const links = linkSource()
    if (!links.length) { customNotify('当前区域没有识别到可下载的 ED2K 或磁力链接'); return }
    const target = readWebDownloadTarget()
    if (!target.folderId) { customNotify('请先在“设置 → 115目录设置”中填写目标目录 ID'); return }
    const batch = {
      folderId: target.folderId, userId: '',
      savePath: links.length > 1 ? getForumTopicTitle() : '',
      entries: links.map((link) => ({ link, key: canonicalLinkKey(link) })),
    }
    const copyPromise = shouldCopyTopicOnDownload() ? copyTopicForDownload() : null
    void runWebDownloadBatch(toolbar, batch, batch.entries, copyPromise)
  }

  async function runWebDownloadBatch(toolbar, batch, entries, copyPromise = null) {
    if (!entries.length || toolbar.dataset.busy === 'true') return
    toolbar.dataset.busy = 'true'
    const buttons = [...toolbar.querySelectorAll(':scope > button')]
    const buttonTexts = buttons.map((button) => button.textContent)
    const progress = toolbar.querySelector(':scope > .tm-115-global-web-download')
    buttons.forEach((button) => { button.disabled = true })
    const reserved = entries.filter((entry) => {
      if (pendingWebLinks.has(entry.key)) {
        entry.status = 'skipped'
        entry.detail = '请查看另一处的提交结果'
        return false
      }
      pendingWebLinks.add(entry.key)
      return true
    })
    let completed = 0
    let batchError = ''
    try {
      if (reserved.length) batch.userId = await prepareWebDownloadTarget(batch)
      for (const entry of reserved) {
        if (!toolbar.isConnected) break
        if (progress) progress.textContent = `正在提交 ${completed + 1}/${reserved.length}…`
        const auth = await fetchWebDownloadSign(batch.userId)
        if (!toolbar.isConnected) break
        const outcome = await submitWebLink(entry.link, batch, auth)
        entry.status = outcome.status
        entry.detail = outcome.detail || ''
        completed++
        pendingWebLinks.delete(entry.key)
        if (outcome.halt) {
          batchError = outcome.status === 'uncertain' ? '上一条提交结果待确认' : outcome.detail
          break
        }
      }
    } catch (error) {
      batchError = error.message || '115检查失败，请稍后重试'
    } finally {
      for (const entry of reserved.slice(completed)) {
        pendingWebLinks.delete(entry.key)
        entry.status = 'unsent'
        entry.detail = batchError
      }
      delete toolbar.dataset.busy
      buttons.forEach((button, index) => {
        button.disabled = false
        button.textContent = buttonTexts[index]
      })
      const counts = new Map()
      for (const { status } of batch.entries) counts.set(status, (counts.get(status) || 0) + 1)
      const allExists = batch.entries.length > 0 && batch.entries.every(({ status }) => status === 'exists')
      const copyResult = copyPromise ? await copyPromise : null
      let lines
      if (allExists) {
        lines = [{ text: '此任务已存在', color: '#c62828' }]
        if (copyResult) lines.push(copyResult.text)
      } else {
        const summary = [...counts].map(([status, count]) => `${webOutcomeLabels[status] || webOutcomeLabels.unsent} ${count} 条`).join(' · ')
        lines = [
          `提交完成：${summary}`,
          batch.savePath ? '提交路径：' + batch.savePath : '提交路径：已设置的115目录',
          ...batch.entries.map((entry, index) => {
            if (entry.status === 'exists') return { text: `${index + 1}. ${webLinkName(entry.link, index)}：此任务已存在`, color: '#c62828' }
            const label = webOutcomeLabels[entry.status] || webOutcomeLabels.unsent
            return `${index + 1}. ${webLinkName(entry.link, index)}：${label}${entry.detail ? ' · ' + entry.detail : ''}`
          }),
        ]
        if (copyResult) lines.push(copyResult.text)
        if (batchError) lines.push(batchError)
      }
      customNotify(lines)
      if ((counts.get('accepted') || 0) > 0) emit115FolderRefresh(batch.folderId, batch.userId)
      clearTimeout(linkScanTimer)
      linkScanTimer = setTimeout(findLinksAndCreateButtons, 180)
    }
  }

  async function handleBotBatchDownload(button, linkSource = null) {
    const toolbar = button.closest('.tm-115-download-actions')
    if (button.disabled || toolbar?.dataset.busy === 'true') return
    const readLinks = linkSource || collectPageLinks
    const links = readLinks()
    if (!links.length) {
      customNotify('当前帖子没有识别到可下载的 ED2K 或磁力链接')
      return
    }
    if (toolbar) toolbar.dataset.busy = 'true'
    const actionButtons = [...(toolbar?.querySelectorAll('button') || [button])]
    actionButtons.forEach((item) => { item.disabled = true })
    const originalText = button.textContent
    try {
      button.textContent = `正在提交 ${links.length} 个链接…`
      const result = await addBotTorrents(links)
      customNotify(`已向 Bot 提交 ${links.length} 个链接。${result || ''}`)
    } catch (error) {
      customNotify('Bot 添加链接失败：' + (error?.message || error))
    } finally {
      if (toolbar) delete toolbar.dataset.busy
      actionButtons.forEach((item) => { item.disabled = false })
      clearTimeout(linkScanTimer)
      linkScanTimer = setTimeout(findLinksAndCreateButtons, 180)
      button.textContent = `Bot下载（${readLinks().length}）`
      if (!readLinks().length) button.textContent = originalText
    }
  }

  function findLinksAndCreateButtons() {
    initTxtAttachmentPreviews()
    initDownloadLocator()
    const groups = getDownloadGroups()
    const current = new Set(groups.map((group) => group.source))
    for (const [source, record] of downloadScopes) {
      if (!current.has(source)) { record.toolbar.remove(); downloadScopes.delete(source) }
    }
    // 页面脚本可能复制代码块连同工具栏一起克隆；清理不在记录中的重复节点。
    const trackedToolbars = new Set([...downloadScopes.values()].map((record) => record.toolbar))
    document.querySelectorAll('.tm-115-download-actions').forEach((toolbar) => {
      if (!trackedToolbars.has(toolbar)) toolbar.remove()
    })
    if (groups.length && !document.getElementById('tm-115-settings')) createSettingButton()
    const main = getMainPostRoot()
    const primary = groups.find(({ source }) => main && (source === main || main.contains(source))) ||
      groups.find(({ source }) => !getForumPostRoots().some((post) => post.contains(source)))
    // 兼容已有标识，但这个 ID 现在只指向首个独立区域，不代表整页下载。
    for (const { toolbar } of downloadScopes.values()) toolbar.removeAttribute('id')
    for (const group of groups) {
      const { source, kind } = group
      let record = downloadScopes.get(source)
      if (!record) {
        const toolbar = document.createElement('div')
        toolbar.className = `tm-115-download-actions tm-115-post-actions tm-115-${kind}-actions`
        toolbar.dataset.postId = source.closest('[id^="post_"]')?.id || ''
        record = { toolbar, readLinks: group.readLinks }
        downloadScopes.set(source, record)
      }
      record.readLinks = group.readLinks
      if (group === primary) record.toolbar.id = 'tm-115-global-actions'
      placeDownloadToolbar(record.toolbar, source, kind)
      if (record.toolbar.dataset.busy !== 'true') {
        updateDownloadToolbarButtons(record.toolbar, record.readLinks(), () => record.readLinks(), group === primary)
      }
    }
    const settings = document.getElementById('tm-115-settings')
    if (settings) {
      const display = groups.length || hasOpenTxtAttachmentPreview() ? 'flex' : 'none'
      if (settings.style.getPropertyValue('display') !== display || settings.style.getPropertyPriority('display') !== 'important') {
        settings.style.setProperty('display', display, 'important')
      }
    }
    autoOpenFirstTxtAttachment()
  }

  function updateDownloadToolbarButtons(toolbar, links, linkSource = null, showPasswords = false) {
    const linkKey = JSON.stringify(links)
    // 只有首个工具栏显示解压密码提示；区域切换或缓存命中时清除残留。
    if (!showPasswords) {
      toolbar.querySelectorAll(':scope > .tm115-unzip-password').forEach((row) => row.remove())
    }
    const passwords = showPasswords && isForumThreadPage()
      ? getNewUnzipPasswords(getUnzipPasswordCandidates()) : []
    const configKey = String(Boolean(config.botDownloadUrl)) + '|' + passwords.join('\u0001')
    if (toolbar.dataset.linkKey === linkKey && toolbar.dataset.configKey === configKey) return
    toolbar.dataset.linkKey = linkKey
    toolbar.dataset.configKey = configKey
    toolbar.replaceChildren()

    const summary = document.createElement('span')
    summary.textContent = `已识别 ${links.length} 个不重复链接：`
    summary.style.cssText = 'font-size:13px;color:#555;margin-right:2px;'
    toolbar.appendChild(summary)

    const webButton = createStyledButton(`一键115下载（${links.length}）`)
    webButton.title = '仅下载当前代码框或区域中的链接。\n单个链接：直接下载到已设置的115目录。\n多个链接：按处理后的帖子主题创建子文件夹，并下载到其中。\n下载文件保留原名；单个或多个按当前区域内的链接数量判断。'
    webButton.classList.add('tm-115-global-web-download')
    webButton.addEventListener('click', () => handleWebBatchDownload(webButton, linkSource))
    toolbar.appendChild(webButton)

    const copyButton = createStyledButton('复制主题', '#1677ff', '#4096ff')
    copyButton.title = '复制按创建文件夹规则处理后的帖子主题'
    copyButton.classList.add('tm-115-copy-topic')
    copyButton.addEventListener('click', copyForumTopicTitle)
    toolbar.appendChild(copyButton)

    for (const password of passwords) {
      const row = document.createElement('span')
      row.className = 'tm115-unzip-password'
      row.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font-size:13px;color:#555;max-width:100%;'
      const label = document.createElement('span')
      label.textContent = `解压密码：${password}`
      label.title = password
      label.style.cssText = 'overflow-wrap:anywhere;'
      const save = createStyledButton('存入密码池', '#3a7d44', '#468d51')
      save.type = 'button'
      save.style.cssText += 'font-size:13px;padding:6px 10px;margin:0;flex-shrink:0;'
      save.addEventListener('click', () => {
        insertUnzipPassword(password)
        customNotify(`已将解压密码存入密码池：${password}`)
        findLinksAndCreateButtons()
      })
      row.append(label, save)
      toolbar.appendChild(row)
    }

    if (config.botDownloadUrl) {
      const botButton = createStyledButton(`Bot下载（${links.length}）`)
      botButton.classList.add('tm-115-global-bot-download')
      botButton.addEventListener('click', () => handleBotBatchDownload(botButton, linkSource))
      toolbar.appendChild(botButton)
    }
  }

  function startAttachmentObserver() {
    if (!document.body) return
    const observer = new MutationObserver((records) => {
      let shouldRescan = false
      for (const record of records) {
        const target = record.target?.nodeType === Node.ELEMENT_NODE ? record.target : record.target?.parentElement
        if (target?.closest(addonOwnUI)) continue
        if (record.type === 'attributes' || record.type === 'characterData') {
          shouldRescan = true
          break
        }
        const nodes = [...record.addedNodes, ...record.removedNodes]
        if (nodes.some((node) => {
          if (node.nodeType === Node.TEXT_NODE) return /(?:ed2k:|magnet:)/i.test(node.textContent || '')
          return node.nodeType === Node.ELEMENT_NODE && !node.matches(addonOwnUI) &&
            !node.closest(addonOwnUI) && !node.matches('script,style')
        })) {
          shouldRescan = true
          break
        }
      }
      if (shouldRescan) {
        clearTimeout(linkScanTimer)
        linkScanTimer = setTimeout(findLinksAndCreateButtons, 180)
      }
    })
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style', 'class', 'hidden', 'open', 'aria-hidden', 'href', 'title', 'download'] })
  }

  function addBotTorrents(urls) {
    return new Promise((resolve, reject) => {
      try {
        //判断一下botDownloadUrl是否是以http或者https开头
        if (!/^(http|https):\/\/.+(\/)?$/i.test(config.botDownloadUrl)) {
          reject('115bot下载地址格式不正确')
          return
        }
        const url = (config.botDownloadUrl.endsWith('/') ? config.botDownloadUrl : config.botDownloadUrl + '/') + 'ghs/addTaskUrls'
        let formdata = new FormData()
        formdata.append('urls', JSON.stringify(urls))
        GM_xmlhttpRequest({
          method: 'POST',
          url: url,
          data: formdata,
          onload: (responseDetails) => {
            console.log(responseDetails)
            if (responseDetails.status === 200) {
              return responseDetails.responseText.includes('成功') ? resolve('添加' + responseDetails.responseText) : reject(responseDetails.responseText)
            }
            return reject('请检查bot下载地址是否正确')
          },
          onerror: () => {
            reject(' 请检查bot下载地址是否正确')
          },
        })
      } catch (err) {
        reject(' 请检查bot下载地址是否正确')
      }
    })
  }

  const webTargetStorageKey = 'webDownloadTargetV1'
  const webRequestTimeout = 15000
  const isWebId = (value) => /^(?:0|[1-9]\d*)$/.test(value)
  const isWebSuccess = (data) => [true, 1, '1'].includes(data?.state)
  const isWebRejection = (data) => [false, 0, '0'].includes(data?.state)

  function readWebDownloadTarget() {
    const stored = GM_getValue(webTargetStorageKey, null)
    const folderId = String(stored?.folderId ?? GM_getValue('webDownloadFolderId', '') ?? '').trim()
    return { folderId: isWebId(folderId) ? folderId : '', userId: String(stored?.userId || '') }
  }

  function requestWebApi(options) {
    return new Promise((resolve, reject) => {
      let request, settled = false
      const finish = (callback, result) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        callback(result)
      }
      const timeout = () => {
        finish(reject, new Error('请求超时'))
        request?.abort?.()
      }
      const timer = setTimeout(timeout, webRequestTimeout)
      try {
        request = GM_xmlhttpRequest({
          method: 'GET', ...options, timeout: webRequestTimeout, anonymous: false, nocache: true,
          onload: (response) => finish(resolve, response),
          onerror: () => finish(reject, new Error('网络请求失败')),
          ontimeout: timeout,
          onabort: () => finish(reject, new Error('请求已中止')),
        })
      } catch (error) {
        finish(reject, error)
      }
    })
  }

  function webErrorMessage(data, fallback) {
    return [data?.error_msg, data?.error, data?.message, data?.msg]
      .find((value) => typeof value === 'string' && value.trim())?.trim() || fallback
  }

  function parseWebReply(response) {
    const raw = response.responseText || response.response
    try {
      const data = typeof raw === 'string' ? JSON.parse(raw) : raw
      return data && typeof data === 'object' && !Array.isArray(data) ? data : null
    } catch (_) { return null }
  }

  function isLoginPage(response) {
    const raw = response.responseText || response.response
    return typeof raw === 'string' &&
      /^\s*(?:<!doctype\s+html|<html\b)/i.test(raw) &&
      /(?:登录|login|passport)/i.test(raw)
  }

  async function readWebJson(url, label) {
    let response
    try { response = await requestWebApi({ url }) }
    catch (error) { throw new Error(label + '：' + error.message) }
    const status = Number(response.status)
    if (status === 401 || isLoginPage(response)) throw new Error('请先登录115，再重新提交')
    if (status === 403) throw new Error(label + '：115拒绝访问，请检查登录和权限')
    if (!(status >= 200 && status < 300)) throw new Error(label + '（HTTP ' + status + '）')
    const body = parseWebReply(response)
    if (!body) throw new Error(label + '：115未返回有效数据，请检查登录状态')
    return body
  }

  async function fetchWebUserId() {
    const data = await readWebJson(config.getUserUrl, '获取115账号失败')
    if (!isWebSuccess(data)) throw new Error(webErrorMessage(data, '无法获取当前115账号，请确认已登录'))
    const userId = String(data.data?.[0]?.user_id ?? '').trim()
    if (!userId || !isWebId(userId) || userId === '0') {
      throw new Error('115未提供可确认的当前账号，请重新登录后重试')
    }
    return userId
  }

  async function validateWebFolder(folderId, userId) {
    const url = new URL(config.folderUrl)
    url.search = new URLSearchParams({ aid: '1', cid: folderId, limit: '1', offset: '0', show_dir: '1' }).toString()
    const data = await readWebJson(url.href, '检查保存目录失败')
    if (!isWebSuccess(data)) throw new Error(webErrorMessage(data, '当前账号无法访问保存目录，请重新设置'))
    const leaf = Array.isArray(data.path) ? data.path.at(-1) : null
    const actualFolder = String(leaf?.cid ?? leaf?.id ?? data.cid ?? '').trim()
    if (actualFolder ? actualFolder !== folderId : folderId !== '0' || !Array.isArray(data.data)) {
      throw new Error('115返回的目录与设置不符，请重新设置目录 ID')
    }
    const signedInUser = String(data.user_id ?? data.uid ?? '')
    if (signedInUser && signedInUser !== userId) throw new Error('115登录账号已切换，请重新设置保存目录')
  }

  async function prepareWebDownloadTarget(batch) {
    const target = readWebDownloadTarget()
    if (target.folderId !== batch.folderId) throw new Error('保存目录设置已变化，请重新点击下载按钮')
    const userId = await fetchWebUserId()
    if ((target.userId && target.userId !== userId) || (batch.userId && batch.userId !== userId)) {
      throw new Error('当前账号与保存目录所属账号不一致，请重新设置115目录')
    }
    await validateWebFolder(target.folderId, userId)
    const latest = readWebDownloadTarget()
    if (latest.folderId !== target.folderId || (latest.userId && latest.userId !== userId)) {
      throw new Error('保存目录设置已变化，请重新点击下载按钮')
    }
    if (!latest.userId) GM_setValue(webTargetStorageKey, { folderId: target.folderId, userId })
    return userId
  }

  async function fetchWebDownloadSign(userId) {
    const time = Date.now()
    const data = await readWebJson(config.signUrl + time, '获取115签名失败')
    if (isWebRejection(data) || typeof data.sign !== 'string' || !data.sign.trim()) {
      throw new Error(webErrorMessage(data, '115未返回下载签名，请检查登录和云下载权限'))
    }
    const signUser = String(data.user_id ?? data.uid ?? '')
    if (signUser && signUser !== userId) throw new Error('115登录账号已切换，请核对保存目录')
    return { sign: data.sign, time }
  }

  async function submitWebLink(link, batch, { sign, time }) {
    let response
    try {
      response = await requestWebApi({
        method: 'POST', url: config.addTaskUrl,
        data: new URLSearchParams({ url: link, savepath: batch.savePath, wp_path_id: batch.folderId,
          uid: batch.userId, sign, time }).toString(),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      })
    } catch (error) {
      return { status: 'uncertain', detail: error.message + '，请先到115核对云下载任务', halt: true }
    }
    const status = Number(response.status)
    const data = parseWebReply(response)
    if (status === 401 || status === 403 || status === 429 || (status >= 200 && status < 400 && isLoginPage(response))) {
      const fallback = status === 429 ? '115请求频繁，请稍后重试' : '请检查115登录状态和云下载权限'
      return { status: 'failed', detail: webErrorMessage(data, fallback), halt: true }
    }
    if (!Number.isFinite(status) || status < 200 || status >= 500 || (status < 300 && !data)) {
      return { status: 'uncertain', detail: '未收到明确的受理结果，请先到115核对云下载任务', halt: true }
    }
    if (status < 300 && isWebSuccess(data)) return { status: 'accepted' }
    const detail = webErrorMessage(data, '115未明确受理该任务')
    if (status === 409 || isWebRejection(data)) {
      if (/任务.{0,12}(?:已经?存在|重复|已经?添加)|(?:链接|资源).{0,12}(?:已经?存在|已经?下载)|已在.{0,8}任务列表|重复(?:任务|添加)|already (?:exists|added)|duplicate/i.test(detail)) {
        return { status: 'exists', detail }
      }
    }
    if (status >= 400 || isWebRejection(data)) {
      const halt = /登录|权限|无权|频繁|限流|限频|安全验证|验证码|账号|配额|额度|空间不足|目录不存在/i.test(detail)
      return { status: 'failed', detail, halt }
    }
    return { status: 'uncertain', detail: '115返回的任务状态无法确认，请先到115核对', halt: true }
  }

  function customNotify(message) {
    // 使用独立的油猴提示层，不复用论坛的 #ntcwin/.popupcredit，
    // 避免论坛自带橙色背景、字体和宽度样式与脚本提示叠加。
    const oldForumToast = document.getElementById('ntcwin')
    if (oldForumToast) oldForumToast.style.display = 'none'

    let toast = document.getElementById('tm-115-toast')
    if (!toast) {
      toast = document.createElement('div')
      toast.id = 'tm-115-toast'
      toast.setAttribute('role', 'status')
      toast.style.cssText = [
        'position:fixed!important',
        'top:24px!important',
        'left:50%!important',
        'transform:translateX(-50%)!important',
        'z-index:2147483647!important',
        'display:none',
        'box-sizing:border-box!important',
        'width:max-content',
        'max-width: min(440px, calc(100vw - 32px))!important',
        'padding:14px 18px!important',
        'border:1px solid transparent!important',
        'border-radius:10px!important',
        'box-shadow:0 6px 24px rgba(0,0,0,.32)!important',
        'font-family:Arial,"Microsoft YaHei",sans-serif!important',
        'font-size:16px!important',
        'font-weight:500!important',
        'line-height:1.5!important',
        'text-align:left!important',
        'white-space:normal!important',
        'overflow-wrap:anywhere!important',
        'word-break:break-word!important',
        'color:#5c4700!important',
        'background:#fff1a8!important',
        'background-image:none!important'
      ].join(';')
      document.body.appendChild(toast)
    }

    const messages = (Array.isArray(message) ? message : [message])
      .map((line) => typeof line === 'object' && line ? { text: String(line.text ?? '').trim(), color: line.color } : { text: String(line ?? '').trim() })
      .filter((line) => line.text)
    const text = messages.map((line) => line.text).join('\n')
    const isError = /失败|错误|异常|error|failed|拒绝/i.test(text)

    toast.replaceChildren()
    messages.forEach((line, index) => {
      const row = document.createElement('div')
      row.textContent = line.text
      row.style.cssText = [
        'display:block!important',
        'margin:0!important',
        'padding:0!important',
        'font-family:Arial,"Microsoft YaHei",sans-serif!important',
        'font-size:16px!important',
        'font-weight:500!important',
        'line-height:1.5!important',
        'white-space:normal!important',
        'overflow-wrap:anywhere!important',
        'word-break:break-word!important',
        index ? 'margin-top:3px!important' : ''
      ].join(';')
      if (line.color) row.style.setProperty('color', line.color, 'important')
      toast.appendChild(row)
    })

    toast.style.setProperty('background', isError ? '#c62828' : '#fff1a8', 'important')
    toast.style.setProperty('border-color', isError ? '#a51f1f' : '#e0b83f', 'important')
    toast.style.setProperty('color', isError ? '#ffffff' : '#5c4700', 'important')
    toast.style.setProperty('display', 'block', 'important')

    if (toast.__hideTimer) clearTimeout(toast.__hideTimer)
    toast.__hideTimer = setTimeout(() => {
      toast.style.setProperty('display', 'none', 'important')
    }, 4000)
  }

  function createStyledButton(text, backgroundColor = '#d42f2f', hoverColor = '#db2a3a') {
    const button = document.createElement('button')
    button.textContent = text
    button.style.padding = '10px'
    button.style.border = 'none'
    button.style.borderRadius = '5px'
    button.style.backgroundColor = backgroundColor
    button.style.color = 'white'
    button.style.marginRight = '10px'
    button.style.cursor = 'pointer'
    button.style.fontSize = '16px'
    button.onmouseover = function () {
      this.style.backgroundColor = hoverColor
    }
    button.onmouseout = function () {
      this.style.backgroundColor = backgroundColor
    }
    return button
  }

  function createButton(text, onClick) {
    const button = createStyledButton(text, '#37647f', '#49728d')
    button.type = 'button'
    button.style.fontSize = '13px'
    button.style.padding = '5px 8px'
    button.addEventListener('click', onClick)
    return button
  }

  function createSettingButton() {
    if (document.getElementById('tm-115-settings')) return
    const buttonContainer = document.createElement('div')
    buttonContainer.id = 'tm-115-settings'
    buttonContainer.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:1000;display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;max-width:calc(100vw - 32px);box-sizing:border-box;'
    document.body.appendChild(buttonContainer)
    const settingsButton = createStyledButton('设置', '#1677ff', '#4096ff')
    settingsButton.type = 'button'
    settingsButton.title = '打开下载、115目录与主题规则设置'
    // 长宽各缩至约57.7%，使按钮占用面积约为原来的三分之一。
    settingsButton.style.zoom = String(Math.sqrt(1 / 3))
    settingsButton.addEventListener('click', showSettingsDialog)
    buttonContainer.appendChild(settingsButton)
  }

  function showSettingsDialog() {
    if (document.getElementById('tm-115-settings-dialog')) return
    const overlay = document.createElement('div')
    overlay.id = 'tm-115-settings-dialog'
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;'
    const panel = document.createElement('div')
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-modal', 'true')
    panel.setAttribute('aria-labelledby', 'tm-115-settings-heading')
    panel.style.cssText = 'width:600px;max-width:100%;max-height:90vh;overflow:auto;box-sizing:border-box;background:#fff;color:#222;padding:22px;border-radius:10px;font:15px/1.6 Arial,"Microsoft YaHei",sans-serif;box-shadow:0 8px 32px rgba(0,0,0,.3);'
    overlay.appendChild(panel)

    const heading = document.createElement('h2')
    heading.id = 'tm-115-settings-heading'
    heading.textContent = '设置'
    heading.style.cssText = 'font-size:20px;margin:0 0 6px;color:#222;'
    panel.appendChild(heading)

    const subtitle = document.createElement('p')
    subtitle.textContent = '下载行为、115目录与主题规则集中在这里，后续设置也会继续放在此面板。'
    subtitle.style.cssText = 'margin:0 0 14px;font-size:13px;color:#666;'
    panel.appendChild(subtitle)

    const sectionsContainer = document.createElement('div')
    sectionsContainer.style.cssText = 'display:flex;flex-direction:column;gap:14px;'
    panel.appendChild(sectionsContainer)

    // 统一分区容器，后续新增设置项可直接追加到对应分类或新建分区。
    const addSection = (id, titleText, descText = '') => {
      const section = document.createElement('section')
      section.id = id
      section.style.cssText = 'padding:14px 16px;border:1px solid #e5e7eb;border-radius:8px;background:#f8fafc;color:#222;'
      const title = document.createElement('h3')
      title.textContent = titleText
      title.style.cssText = 'font-size:15px;font-weight:600;margin:0 0 8px;color:#1f2937;'
      section.appendChild(title)
      if (descText) {
        const desc = document.createElement('p')
        desc.textContent = descText
        desc.style.cssText = 'margin:0 0 10px;font-size:13px;color:#555;'
        section.appendChild(desc)
      }
      sectionsContainer.appendChild(section)
      return section
    }

    // 1. 下载设置
    const downloadSection = addSection('tm-115-settings-download', '下载设置')
    const copyRow = document.createElement('label')
    copyRow.htmlFor = 'tm-115-copy-on-download'
    copyRow.style.cssText = 'display:flex;align-items:flex-start;gap:8px;cursor:pointer;color:#222;font-size:14px;'
    const copyCheckbox = document.createElement('input')
    copyCheckbox.type = 'checkbox'
    copyCheckbox.id = 'tm-115-copy-on-download'
    copyCheckbox.checked = shouldCopyTopicOnDownload()
    copyCheckbox.style.cssText = 'margin-top:4px;width:16px;height:16px;flex-shrink:0;cursor:pointer;'
    const copyTextWrap = document.createElement('span')
    const copyTitle = document.createElement('span')
    copyTitle.textContent = '点击「一键115下载」时同时复制主题'
    copyTitle.style.cssText = 'display:block;font-weight:500;color:#222;'
    const copyHint = document.createElement('span')
    copyHint.textContent = '开启后，点击下载会同时复制按下方「主题规则」处理后的帖子主题；复制失败仅提示，不中断下载提交。'
    copyHint.style.cssText = 'display:block;font-size:12px;color:#666;margin-top:2px;'
    copyTextWrap.append(copyTitle, copyHint)
    copyRow.append(copyCheckbox, copyTextWrap)
    downloadSection.appendChild(copyRow)

    // 2. 115目录设置
    const folderSection = addSection(
      'tm-115-settings-folder',
      '115目录设置',
      '请输入 115 保存目录的数字 ID（0 表示根目录），修改后需点击「验证并保存目录」。'
    )
    let savedFolderId = readWebDownloadTarget().folderId
    const folderRow = document.createElement('div')
    folderRow.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;'
    const folderInput = document.createElement('input')
    folderInput.type = 'text'
    folderInput.id = 'tm-115-folder-id'
    folderInput.inputMode = 'numeric'
    folderInput.placeholder = '例如 0 表示根目录'
    folderInput.value = savedFolderId
    folderInput.style.cssText = 'flex:1 1 180px;min-width:140px;box-sizing:border-box;padding:8px 10px;border:1px solid #bbb;border-radius:5px;background:#fff;color:#222;font:14px/1.4 Arial,"Microsoft YaHei",sans-serif;'
    const folderSaveButton = createStyledButton('验证并保存目录', '#e53935', '#f44336')
    folderSaveButton.type = 'button'
    folderSaveButton.id = 'tm-115-folder-save'
    folderSaveButton.style.cssText += 'margin:0;padding:8px 12px;font-size:14px;flex-shrink:0;'
    folderRow.append(folderInput, folderSaveButton)
    const folderStatus = document.createElement('p')
    folderStatus.id = 'tm-115-folder-status'
    folderStatus.style.cssText = 'margin:8px 0 0;font-size:13px;color:#555;'
    const setFolderStatus = (text, color = '#555') => {
      folderStatus.textContent = text
      folderStatus.style.color = color
    }
    const refreshFolderHint = () => {
      const current = folderInput.value.trim()
      if (current !== savedFolderId) {
        setFolderStatus('目录 ID 已修改，尚未验证保存，请点击「验证并保存目录」。', '#b45309')
      } else {
        setFolderStatus(savedFolderId ? `当前已保存目录 ID：${savedFolderId}` : '尚未设置保存目录 ID。', '#555')
      }
    }
    refreshFolderHint()
    folderInput.addEventListener('input', refreshFolderHint)
    folderSaveButton.addEventListener('click', async () => {
      const folderId = folderInput.value.trim()
      if (!isWebId(folderId)) {
        setFolderStatus('目录设置失败：请输入有效的数字目录 ID。', '#c62828')
        customNotify('目录设置失败：请输入有效的数字目录 ID')
        return
      }
      folderSaveButton.disabled = true
      setFolderStatus('正在验证 115 账号与目标目录…', '#1677ff')
      try {
        const userId = await fetchWebUserId()
        await validateWebFolder(folderId, userId)
        GM_setValue(webTargetStorageKey, { folderId, userId })
        savedFolderId = folderId
        if (folderInput.isConnected) folderInput.value = folderId
        setFolderStatus(`115保存目录已验证并保存（ID：${folderId}）。`, '#2e7d32')
        customNotify('115保存目录已验证并保存')
      } catch (error) {
        const message = '目录设置失败：' + (error?.message || error)
        setFolderStatus(message, '#c62828')
        customNotify(message)
      } finally {
        if (folderSaveButton.isConnected) folderSaveButton.disabled = false
      }
    })
    folderSection.append(folderRow, folderStatus)

    // 3. 主题规则
    const topicSection = addSection(
      'tm-115-settings-topic',
      '主题规则',
      '只检查标题两端连续的括号标签，包含任意关键词才删除整段；中间标签保留。支持常见中英文括号，不区分英文大小写。'
    )
    const addField = (parent, labelText, id, rows, value, readOnly = false) => {
      const label = document.createElement('label')
      label.htmlFor = id
      label.textContent = labelText
      label.style.cssText = 'display:block;margin:10px 0 4px;font-size:13px;color:#222;'
      const field = document.createElement('textarea')
      field.id = id
      field.rows = rows
      field.value = value
      field.readOnly = readOnly
      field.style.cssText = 'display:block;box-sizing:border-box;width:100%;padding:8px;border:1px solid #bbb;border-radius:5px;background:#fff;color:#222;font:14px/1.5 Arial,"Microsoft YaHei",sans-serif;resize:vertical;'
      parent.append(label, field)
      return field
    }
    const keywords = addField(topicSection, '删除关键词（每行一个；留空则不删除标签）', 'tm-115-topic-keywords', 4, getTopicKeywords())
    const sample = addField(topicSection, '原始标题（可以修改，测试其他标题）', 'tm-115-topic-sample', 2, getRawForumTopicTitle())
    const preview = addField(topicSection, '处理结果（与复制主题、创建文件夹一致）', 'tm-115-topic-preview', 2, '', true)
    const updatePreview = () => { preview.value = formatForumTopicTitle(sample.value, keywords.value) }
    keywords.addEventListener('input', updatePreview)
    sample.addEventListener('input', updatePreview)
    updatePreview()
    const topicActions = document.createElement('div')
    topicActions.style.cssText = 'margin-top:10px;display:flex;flex-wrap:wrap;gap:8px;'
    const reset = createStyledButton('恢复默认', '#666', '#888')
    reset.type = 'button'
    reset.style.cssText += 'margin:0;padding:6px 12px;font-size:13px;'
    reset.addEventListener('click', () => { keywords.value = defaultTopicKeywords; updatePreview() })
    topicActions.appendChild(reset)
    topicSection.appendChild(topicActions)

    const actions = document.createElement('div')
    actions.style.cssText = 'margin-top:16px;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;'
    const save = createStyledButton('保存', '#1677ff', '#4096ff')
    save.type = 'button'
    const cancel = createStyledButton('取消', '#666', '#888')
    cancel.type = 'button'
    const previousFocus = document.activeElement
    const close = () => { overlay.remove(); previousFocus?.focus() }
    save.addEventListener('click', () => {
      try {
        const normalized = [...new Set(keywords.value.split(/\r?\n/).map((word) => word.trim()).filter(Boolean))].join('\n')
        const dirtyFolder = folderInput.value.trim() !== savedFolderId
        GM_setValue(copyTopicOnDownloadKey, Boolean(copyCheckbox.checked))
        GM_setValue('topicBracketKeywords', normalized)
        close()
        customNotify(
          dirtyFolder
            ? '设置已保存，立即生效；目录 ID 尚未验证保存，如需生效请点击「验证并保存目录」'
            : '设置已保存，立即生效'
        )
      } catch (error) { customNotify('保存设置失败：' + (error?.message || error)) }
    })
    cancel.addEventListener('click', close)
    overlay.addEventListener('click', (event) => { if (event.target === overlay) close() })
    panel.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.preventDefault(); close() }
      if (event.key === 'Tab') {
        const controls = [...panel.querySelectorAll('input, textarea, select, button')].filter((el) => !el.disabled)
        if (!controls.length) return
        if ((event.shiftKey && document.activeElement === controls[0]) || (!event.shiftKey && document.activeElement === controls.at(-1))) {
          event.preventDefault()
          ;(event.shiftKey ? controls.at(-1) : controls[0]).focus()
        }
      }
    })
    actions.append(save, cancel)
    panel.appendChild(actions)
    document.body.appendChild(overlay)
    copyCheckbox.focus()
  }

  function showCookie() {
    // 使用GM_cookie函数获取Cookie
    GM_cookie.list({ domain: '.115.com' }, function (cookieInfos, error) {
      if (!error) {
        let cookieOutputs = []
        cookieInfos.forEach(function (cookieInfo) {
          if (requireCookieNames.includes(cookieInfo.name)) {
            cookieOutputs.push(`${cookieInfo.name}=${cookieInfo.value}`)
          }
        })
        alert(`Cookie信息为：\n---------------------------\n${cookieOutputs.join('\n')}\n---------------------------\n内容已复制到剪切板！`)
        GM_setClipboard(`${cookieOutputs.join(';')};`)
      } else {
        alert('获取cookie失败，请检查是否支持GM_cookie函数（目前只有beta版支持）')
      }
    })
  }

  function initCopyCookieButton() {
    let btnGroupDiv = document.querySelector('div.left-tvf[rel="left_tvf"]')
    if (btnGroupDiv) {
      // 创建复制 Cookie 按钮
      let copyButton = document.createElement('a')
      copyButton.href = 'javascript:;'
      copyButton.className = 'button btn-line btn-upload'
      copyButton.innerHTML = '<i class="icon-operate ifo-copy"></i><span>复制Cookie</span>'

      // 点击显示Cookie
      copyButton.addEventListener('click', showCookie)

      btnGroupDiv.appendChild(copyButton)
    }
  }

  function getRequireFieldFromCookie(requireFields, cookie) {
    let resMap = new Map()
    if (!cookie) {
      return resMap
    }
    let cookies = cookie.split(';')
    cookies.forEach(function (cookie) {
      if (!cookie) {
        return
      }
      let kv = cookie.split('=')
      if (kv.length != 2) {
        return
      }
      if (requireFields.includes(kv[0])) {
        resMap.set(kv[0], kv[1])
      }
    })
    return resMap
  }

  function handleCookieLogin(requireCookieMap, validDuration) {
    requireCookieMap.forEach((value, key) => {
      GM_cookie.delete({ name: key }, function (error) {
        if (error) {
          alert(`清除Cookie：[${key}]失败！请检查是否支持GM_cookie函数（目前只有beta版支持）`)
        }
      })
      GM_cookie.set(
        {
          // url: '.115.com',
          name: key,
          value: value,
          domain: '.115.com',
          path: '/',
          secure: false,
          httpOnly: false,
          expirationDate: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * validDuration, // Expires in 30 days
        },
        function (error) {
          if (error) {
            alert(`设置Cookie：[${key}]失败，值为：[${value}]！请检查是否支持GM_cookie函数（目前只有beta版支持）`)
          }
        }
      )
    })
    setTimeout(function () {
      location.reload()
    }, 1000)
  }

  function showCookieLoginInputDialog() {
    let inputCookie = prompt('请输入 Cookie：')
    let requireCookieMap = getRequireFieldFromCookie(requireCookieNames, inputCookie)
    if (requireCookieMap.size != requireCookieNames.length) {
      alert(`输入的Cookie需包含[${requireCookieNames.join(',')}]，请重新输入！`)
      return
    }
    let defaultValidDuration = 30
    let inputValidDuration = prompt('请输入Cookie有效天数：', defaultValidDuration)
    let validDuration = parseInt(inputValidDuration, 10) || defaultValidDuration
    handleCookieLogin(requireCookieMap, validDuration)
  }

  function initCookieLoginButton() {
    let loginFooter = document.querySelector('div.login-footer[rel="login_footer"]')
    if (loginFooter) {
      // 分隔符
      let splitField = document.createElement('i')
      splitField.textContent = '|'
      // 登录按钮
      let loginSpan = document.createElement('span')
      let loginButton = document.createElement('a')
      loginButton.textContent = '使用 Cookie 登录'
      loginButton.href = 'javascript:;'
      loginButton.addEventListener('click', showCookieLoginInputDialog)
      loginSpan.appendChild(loginButton)
      loginFooter.insertBefore(splitField, loginFooter.firstElementChild)
      loginFooter.insertBefore(loginButton, loginFooter.firstElementChild)
    }
  }

  // 115 的 push_extract POST 只表示已受理；必须 GET 到最终状态 4 才能判定密码通过。
  function normalizeUnzipPasswords(value) {
    const items = Array.isArray(value) ? value : String(value ?? '').split(/\r\n|\n|\r/)
    return [...new Set(items.filter((item) => typeof item === 'string' && item.length > 0))]
  }

  function init115PasswordPool() {
    if (!/(^|\.)115\.com$/i.test(location.hostname)) return
    const storageKey = 'unzipPasswordPoolV1'
    const pageWindow = typeof unsafeWindow === 'undefined' ? window : unsafeWindow
    let active = null
    const records = new Set()
    const readPool = () => normalizeUnzipPasswords(GM_getValue(storageKey, []))
    const style = document.createElement('style')
    style.textContent = `
      .tm115-unzip-box{height:auto!important;max-height:calc(100vh - 32px);overflow:auto}
      .tm115-password-tools{font:13px/1.6 Arial,sans-serif;margin:12px auto;text-align:center;max-width:440px;color:#9ca9b8}
      .tm115-password-tools button,#tm115-password-manager button{font:13px/1.5 Arial,sans-serif;cursor:pointer;color:#dce8f4;background:#263547;border:1px solid #45617c;border-radius:5px;padding:5px 10px;margin:3px}
      .tm115-password-tools button:disabled,#tm115-password-manager button:disabled{opacity:.45;cursor:default}
      .tm115-password-status{white-space:normal;overflow-wrap:anywhere;margin-top:5px}
      #tm115-password-manager{position:fixed;inset:0;background:#0009;z-index:2147483646;display:flex;align-items:center;justify-content:center;color:#dce8f4;font:14px/1.6 Arial,sans-serif}
      #tm115-password-manager section{box-sizing:border-box;background:#19212b;border:1px solid #45617c;border-radius:10px;padding:20px;width:620px;max-width:95vw;max-height:88vh;overflow:auto;box-shadow:0 12px 45px #0008}
      #tm115-password-manager h2{font-size:19px;margin:0 0 8px;color:inherit}
      #tm115-password-manager p{margin:8px 0;color:#aebdce}
      #tm115-password-manager .tm115-password-row{display:flex;align-items:center;gap:4px;margin:5px 0}
      #tm115-password-manager .tm115-password-row input{flex:1;min-width:60px}
      #tm115-password-manager input,#tm115-password-manager textarea{box-sizing:border-box;background:#111820;color:#e3edf7;border:1px solid #45617c;border-radius:4px;padding:7px;font:14px/1.5 monospace}
      #tm115-password-manager textarea{display:block;width:100%;height:92px;resize:vertical}
      #tm115-password-manager .tm115-password-manager-status{color:#f1cd80;min-height:22px}
    `
    document.head.appendChild(style)

    function setStatus(record, text) { record.status.textContent = text }
    function isCurrent(run) {
      return active === run && !run.stopped && run.record.root.isConnected &&
        run.record.root.getClientRects().length > 0 &&
        run.record.root.querySelector('.title')?.textContent === run.fileName
    }
    function stop(record, message = '已停止；不会再尝试下一个密码') {
      if (active?.record !== record) return
      const run = active
      run.stopped = true
      active = null
      run.cancelWait?.()
      run.cancelRequest?.()
      record.start.disabled = false
      record.stop.hidden = true
      setStatus(record, message)
    }
    function check(run) {
      if (!isCurrent(run)) throw new Error('测试已停止')
    }
    function wait(run, milliseconds) {
      check(run)
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { run.cancelWait = null; resolve() }, milliseconds)
        run.cancelWait = () => { clearTimeout(timer); run.cancelWait = null; reject(new Error('测试已停止')) }
      })
    }
    function request(run, method, data) {
      check(run)
      return new Promise((resolve, reject) => {
        let done = false
        let handle
        const finish = (error, response) => {
          if (done) return
          done = true
          run.cancelRequest = null
          if (error) reject(error)
          else resolve(response)
        }
        run.cancelRequest = () => { finish(new Error('测试已停止')); handle?.abort?.() }
        const params = new URLSearchParams(data).toString()
        try {
          handle = GM_xmlhttpRequest({
            method, url: 'https://webapi.115.com/files/push_extract' + (method === 'GET' ? '?' + params : ''),
            ...(method === 'POST' ? { headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }, data: params } : {}),
            timeout: 20000,
            onload(response) {
              if (response.status !== 200) return finish(new Error('请求失败（HTTP ' + response.status + '），已暂停'))
              try { finish(null, JSON.parse(response.responseText)) }
              catch (_) { finish(new Error('无法识别服务器响应，已暂停')) }
            },
            onerror: () => finish(new Error('网络异常，已暂停')),
            ontimeout: () => finish(new Error('请求超时，已暂停')),
            onabort: () => finish(new Error('请求已取消')),
          })
        } catch (_) { finish(new Error('无法发起密码测试请求')) }
      })
    }
    // 临时接住原生确认动作，读取当前压缩包及其成功回调，不额外提交一次解压。
    function captureSubmission(record) {
      const jq = pageWindow.jQuery
      if (typeof jq?.ajax !== 'function') throw new Error('未找到115页面接口，请刷新页面后重试')
      const original = jq.ajax
      let submission
      const intercept = function (options) {
        const url = new URL(options?.url || '', location.href)
        if (url.hostname !== 'webapi.115.com' || url.pathname !== '/files/push_extract' ||
            String(options.type).toLowerCase() !== 'post' || !options.data?.pick_code ||
            options.data.secret !== record.input.value) throw new Error('115页面接口已变化，已停止测试')
        submission = { pickCode: String(options.data.pick_code), success: options.success, context: options.context || options }
        return undefined
      }
      try {
        jq.ajax = intercept
        if (jq.ajax !== intercept) throw new Error('无法连接115页面接口')
        record.synthetic = true
        record.confirm.click()
      } finally {
        record.synthetic = false
        jq.ajax = original
        jq.closeTip?.()
      }
      if (!submission || typeof submission.success !== 'function') throw new Error('无法识别115确认动作，未开始测试')
      return submission
    }
    async function testPassword(run, password, index) {
      check(run)
      const record = run.record
      record.input.value = password
      record.input.dispatchEvent(new Event('input', { bubbles: true }))
      const submission = captureSubmission(record)
      if (run.pickCode && run.pickCode !== submission.pickCode) throw new Error('压缩包已切换，已停止')
      run.pickCode = submission.pickCode
      const initial = await request(run, 'POST', { pick_code: run.pickCode, secret: password })
      check(run)
      if (initial.state !== true) {
        if (/密码.{0,8}(错误|不正确)/.test(String(initial.message || ''))) return false
        throw new Error(String(initial.message || '服务器未受理测试，已暂停'))
      }
      const deadline = Date.now() + 120000
      while (Date.now() < deadline) {
        await wait(run, 1000)
        const result = await request(run, 'GET', { pick_code: run.pickCode })
        check(run)
        if (result.state !== true) throw new Error(String(result.message || '查询解压状态失败，已暂停'))
        const status = Number(result.data?.extract_status?.unzip_status)
        if (status === 6) return false
        if (status === 4) {
          setStatus(record, `第 ${index + 1} / ${run.passwords.length} 个密码通过，正在打开压缩包`)
          run.completed = true
          // 调用原来的成功回调，让115显示文件列表；不自动选择目标目录或落盘。
          submission.success.call(submission.context, initial)
          customNotify(`云解压密码通过：${password}（第 ${index + 1} 个）`)
          return true
        }
        if (status !== 0 && status !== 1) throw new Error('云解压异常（状态 ' + status + '），已暂停')
        const progress = result.data.extract_status.progress
        setStatus(record, `正在测试第 ${index + 1} / ${run.passwords.length} 个密码` +
          (progress != null ? `，等待115校验（${progress}%）` : '，等待115校验…'))
      }
      throw new Error('等待校验超过2分钟，已暂停；未跳过当前密码')
    }
    async function start(record) {
      if (active) return
      const passwords = readPool()
      if (!passwords.length) { openManager(record); return }
      const run = { record, passwords, fileName: record.root.querySelector('.title')?.textContent, stopped: false }
      active = run
      record.start.disabled = true
      record.stop.hidden = false
      try {
        for (let index = 0; index < passwords.length; index++) {
          check(run)
          setStatus(record, `正在测试第 ${index + 1} / ${passwords.length} 个密码…`)
          if (await testPassword(run, passwords[index], index)) return
          check(run)
          setStatus(record, `第 ${index + 1} 个密码错误`)
          if (index < passwords.length - 1) await wait(run, 1000)
        }
        setStatus(record, `已尝试全部 ${passwords.length} 个密码，均不正确；可修改密码池后重新测试`)
      } catch (error) {
        if (active === run) setStatus(record, error?.message || '测试异常，已暂停')
      } finally {
        if (active === run) {
          active = null
          record.start.disabled = false
          record.stop.hidden = true
        }
      }
    }
    function button(text, action) {
      const node = document.createElement('button')
      node.type = 'button'
      node.textContent = text
      node.addEventListener('click', action)
      return node
    }
    function openManager(record) {
      if (document.getElementById('tm115-password-manager')) return
      stop(record, '已停止测试，可以调整密码池')
      let draft = readPool()
      const overlay = document.createElement('div')
      overlay.id = 'tm115-password-manager'
      const panel = document.createElement('section')
      panel.setAttribute('role', 'dialog')
      panel.setAttribute('aria-modal', 'true')
      panel.setAttribute('aria-labelledby', 'tm115-password-heading')
      const heading = document.createElement('h2')
      heading.id = 'tm115-password-heading'
      heading.textContent = '云解压密码池'
      const hint = document.createElement('p')
      hint.textContent = '按从上到下的顺序测试；可拖拽，或用↑↓和置顶调整。密码只保存在当前浏览器的脚本存储中。'
      const list = document.createElement('div')
      const message = document.createElement('p')
      message.className = 'tm115-password-manager-status'
      message.setAttribute('role', 'status')
      const bulk = document.createElement('textarea')
      bulk.placeholder = '批量添加密码，每行一个；大小写、空格和符号原样保留'
      bulk.setAttribute('aria-label', '批量添加密码')
      let dragIndex = null
      const move = (from, to) => {
        if (to < 0 || to >= draft.length || from === to) return
        draft.splice(to, 0, draft.splice(from, 1)[0]); render()
      }
      function render() {
        list.replaceChildren()
        draft.forEach((password, index) => {
          const row = document.createElement('div')
          row.className = 'tm115-password-row'
          const grip = document.createElement('span')
          grip.textContent = '☰ ' + (index + 1)
          grip.draggable = true
          grip.title = '拖动调整顺序'
          grip.style.cursor = 'grab'
          grip.addEventListener('dragstart', (event) => { dragIndex = index; event.dataTransfer.setData('text/plain', String(index)) })
          grip.addEventListener('dragend', () => { dragIndex = null })
          row.addEventListener('dragover', (event) => { if (dragIndex !== null) event.preventDefault() })
          row.addEventListener('drop', (event) => { event.preventDefault(); if (dragIndex !== null) move(dragIndex, index); dragIndex = null })
          const input = document.createElement('input')
          input.type = 'text'
          input.autocomplete = 'off'
          input.spellcheck = false
          input.value = password
          input.setAttribute('aria-label', '第' + (index + 1) + '个密码')
          input.addEventListener('input', () => { draft[index] = input.value })
          const up = button('↑', () => move(index, index - 1)); up.disabled = index === 0
          const down = button('↓', () => move(index, index + 1)); down.disabled = index === draft.length - 1
          row.append(grip, input, up, down, button('置顶', () => move(index, 0)), button('删除', () => { draft.splice(index, 1); render() }))
          list.appendChild(row)
        })
      }
      const close = () => { overlay.remove(); record.manage.focus() }
      const add = button('添加到列表', () => {
        const combined = draft.concat(String(bulk.value).split(/\r\n|\n|\r/))
        const normalized = normalizeUnzipPasswords(combined)
        const removed = combined.filter((item) => item.length > 0).length - normalized.length
        draft = normalized; bulk.value = ''; render()
        message.textContent = `当前 ${draft.length} 个密码` + (removed ? `，已去除 ${removed} 个重复项` : '')
      })
      const save = button('保存', () => {
        if (bulk.value.length) { message.textContent = '批量输入区还有内容，请先点击“添加到列表”'; return }
        const normalized = normalizeUnzipPasswords(draft)
        try { GM_setValue(storageKey, normalized) }
        catch (_) { message.textContent = '保存失败，请重试'; return }
        close()
        setStatus(record, `密码池已保存，共 ${normalized.length} 个密码；下次按新顺序测试`)
      })
      panel.append(heading, hint, list, bulk, add, message, save, button('取消', close))
      overlay.appendChild(panel)
      document.body.appendChild(overlay)
      panel.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
        if (event.key === 'Tab') {
          const controls = [...panel.querySelectorAll('input,textarea,button:not(:disabled)')]
          const first = controls[0], last = controls.at(-1)
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
        }
      })
      render()
      bulk.focus()
    }
    function scan() {
      if (!document?.body) return
      for (const record of records) {
        if (!record.root.isConnected || !record.root.getClientRects().length) {
          if (!active?.completed) stop(record, '弹窗已关闭，测试已停止')
          if (!record.root.isConnected) records.delete(record)
        } else if (active?.record === record && !isCurrent(active)) stop(record, '压缩包已切换，测试已停止')
      }
      for (const root of document.querySelectorAll('.unzip-dialog')) {
        if (root.querySelector('.tm115-password-tools')) continue
        const input = root.querySelector('input[type="password"]'), confirm = root.querySelector('[btn="confirm"]')
        if (!input || !confirm) continue
        const tools = document.createElement('div')
        tools.className = 'tm115-password-tools'
        const status = document.createElement('div')
        status.className = 'tm115-password-status'
        status.setAttribute('role', 'status')
        const record = { root, input, confirm, tools, status, synthetic: false }
        record.start = button('自动测试密码', () => start(record))
        record.stop = button('停止', () => stop(record)); record.stop.hidden = true
        record.manage = button('密码池管理', () => openManager(record))
        tools.append(record.start, record.stop, record.manage, status)
        root.querySelector('.action')?.before(tools)
        if (!tools.isConnected) root.appendChild(tools)
        root.closest('.dialog-box')?.classList.add('tm115-unzip-box')
        setStatus(record, `密码池共 ${readPool().length} 个密码，按列表顺序测试`)
        input.addEventListener('input', (event) => { if (event.isTrusted) stop(record, '已手动修改密码，测试已停止') })
        root.closest('.dialog-box')?.addEventListener('click', (event) => {
          const target = event.target.closest('[btn], .close')
          if (!target || record.synthetic) return
          if (target === confirm && active?.record === record) {
            event.preventDefault(); event.stopImmediatePropagation()
            setStatus(record, '正在自动测试，请先停止后再手动确定')
          } else if (target.matches('[btn="cancel"], [btn="close"], .close, [btn="clear"]')) stop(record)
        }, true)
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' && active?.record === record) { event.preventDefault(); event.stopImmediatePropagation() }
        }, true)
        input.addEventListener('keyup', (event) => {
          if (event.key === 'Enter' && active?.record === record) { event.preventDefault(); event.stopImmediatePropagation() }
        }, true)
        records.add(record)
      }
    }
    let scheduled = false
    new MutationObserver(() => {
      if (scheduled) return
      scheduled = true
      queueMicrotask(() => { scheduled = false; scan() })
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] })
    window.addEventListener('pagehide', () => { if (active) stop(active.record) })
    scan()
  }

  function init115ClipboardRename() {
    if (!document.body || /^\/s(?:\/|$)/.test(location.pathname) ||
        new URLSearchParams(location.search).get('ct') === 'share') return

    const barSelector = '.file-opr, .file-opt'
    const rowSelector = '[file_type="1"][file_id], [file_type="0"][cate_id]'
    const buttonClass = 'tm115-clipboard-rename'
    const pending = pending115Renames
    const boundButtons = new WeakSet()
    const readItem = (bar) => {
      const row = bar?.closest(rowSelector)
      if (!row || row === bar) return null
      const folder = row.getAttribute('file_type') === '0'
      const id = row.getAttribute(folder ? 'cate_id' : 'file_id')
      const label = row.querySelector('.file-name .name a, .file-name a') || row.querySelector('.file-name .name')
      const name = row.getAttribute('title')?.trim() || label?.textContent.trim()
      return /^[1-9]\d*$/.test(id || '') && name ? { row, id, folder, label, name } : null
    }

    async function readClipboardName() {
      // 网盘列表常在同源 iframe 中。优先从顶层文档读，跨源时使用当前文档权限。
      let clipboard = navigator.clipboard
      try { clipboard = window.top.navigator.clipboard || clipboard } catch (_) {}
      try { return await clipboard.readText() }
      catch (_) { throw new Error('无法读取剪贴板，请在浏览器中允许115读取剪贴板后重试') }
    }

    function renameItem(id, name) {
      return new Promise((resolve, reject) => {
        const uncertain = () => reject(new Error('未能确认115是否已改名，请先刷新核对'))
        GM_xmlhttpRequest({
          method: 'POST',
          url: 'https://webapi.115.com/files/batch_rename',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
          data: new URLSearchParams({ ['files_new_name[' + id + ']']: name }).toString(),
          timeout: 15000, anonymous: false,
          onload(response) {
            let result
            try { result = JSON.parse(response.responseText || response.response) }
            catch (_) { return uncertain() }
            if (response.status >= 500) return uncertain()
            if (response.status < 200 || response.status >= 300 || ![true, 1, '1'].includes(result?.state)) {
              const reason = [result?.error, result?.error_msg, result?.message].find((value) => typeof value === 'string' && value.trim())
              reject(new Error(reason || '115未接受这次改名，请检查登录状态和文件权限'))
            } else resolve()
          },
          onerror: uncertain, ontimeout: uncertain, onabort: uncertain,
        })
      })
    }

    function reflectName(item, name) {
      if (item.row.getAttribute('title') === item.name) item.row.setAttribute('title', name)
      if (item.label?.getAttribute('title') === item.name) item.label.setAttribute('title', name)
      if (!item.label || item.label.textContent.trim() !== item.name) return false
      const walker = document.createTreeWalker(item.label, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        if (walker.currentNode.nodeValue.trim() === item.name) {
          walker.currentNode.nodeValue = name
          return true
        }
      }
      return false
    }

    async function renameFromClipboard(bar, button) {
      const item = readItem(bar)
      if (!item || pending.has(item.id)) return
      pending.add(item.id)
      button.disabled = true
      try {
        let name = (await readClipboardName()).trim()
        if (!name) throw new Error('剪贴板为空，请先复制要使用的名称')
        if (/[\u0000-\u001f\u007f<>:"/\\|?*]/.test(name) || /^\.+$/.test(name)) {
          throw new Error('请复制单行有效名称；名称不能含换行或路径字符')
        }
        const extension = item.folder ? '' : item.name.match(/^.+(\.[^.\s]+)$/)?.[1] || ''
        if (extension && !name.toLowerCase().endsWith(extension.toLowerCase())) name += extension
        if (name === item.name) { customNotify('名称没有变化'); return }
        const current = bar.isConnected && readItem(bar)
        if (current?.row !== item.row || current.id !== item.id || current.folder !== item.folder || current.name !== item.name) {
          throw new Error('文件列表已变化，请对目标重新点击重命名')
        }
        await renameItem(item.id, name)
        const latest = bar.isConnected && readItem(bar)
        const updated = latest?.row === item.row && latest.id === item.id && latest.folder === item.folder &&
          latest.name === item.name && reflectName(latest, name)
        customNotify(updated ? '重命名成功，正在刷新目录' : '重命名成功，正在刷新目录查看')
        schedule115DirectoryRefresh(350)
      } catch (error) {
        customNotify('重命名失败：' + (error?.message || '请稍后重试'))
      } finally {
        pending.delete(item.id)
        button.disabled = false
      }
    }

    function installButton(bar) {
      if (!readItem(bar)) return
      // 列表和缩略图两种操作栏并存时，只使用原生列表优先的那一条。
      const row = bar.closest(rowSelector)
      const primaryBar = row.querySelector('.file-opr') || row.querySelector('.file-opt')
      if (bar !== primaryBar) {
        bar.querySelector(':scope > .' + buttonClass)?.remove()
        return
      }
      if (bar.matches('.file-opr')) row.querySelector('.file-opt > .' + buttonClass)?.remove()
      let button = bar.querySelector(':scope > .' + buttonClass)
      if (!button) {
        button = document.createElement('button')
        button.type = 'button'
        button.className = buttonClass
        button.textContent = '重命名'
        button.title = '一键重命名：使用剪贴板名称，文件保留原扩展名'
        button.style.cssText = 'background:none;border:0;color:inherit;font:inherit;padding:0 6px;white-space:nowrap;cursor:pointer;pointer-events:auto;'
      }
      if (!boundButtons.has(button)) {
        boundButtons.add(button)
        button.disabled = false
        for (const type of ['pointerdown', 'mousedown', 'dblclick', 'keydown', 'keyup']) {
          button.addEventListener(type, (event) => {
            if ((type !== 'keydown' && type !== 'keyup') || ['Enter', ' '].includes(event.key)) event.stopPropagation()
          })
        }
        button.addEventListener('click', (event) => {
          event.preventDefault()
          event.stopPropagation()
          renameFromClipboard(button.closest(barSelector), button)
        })
      }
      if (bar.firstElementChild !== button) bar.prepend(button)
    }

    // 复用网盘自己的显示时机，只补充按钮；兼容分页及其他脚本后插入的播放按钮。
    const barsFrom = (node, bars) => {
      if (node.nodeType !== Node.ELEMENT_NODE) return
      if (node.matches(barSelector)) bars.add(node)
      for (const bar of node.querySelectorAll(barSelector)) bars.add(bar)
    }
    for (const bar of document.querySelectorAll(barSelector)) installButton(bar)
    new MutationObserver((records) => {
      const bars = new Set()
      for (const { target, addedNodes } of records) {
        const changedBar = target.closest?.(barSelector)
        if (changedBar) bars.add(changedBar)
        for (const node of addedNodes) barsFrom(node, bars)
      }
      for (const bar of bars) if (bar.isConnected) installButton(bar)
    }).observe(document.body, { childList: true, subtree: true })
  }

  function init115BtTorrentDefaults() {
    if (!document.body || /^\/s(?:\/|$)/.test(location.pathname) ||
        new URLSearchParams(location.search).get('ct') === 'share') return

    const sizePattern = /^(\d[\d,]*(?:\.\d+)?)\s*(PB|PiB|TB|TiB|GB|GiB|MB|MiB|KB|KiB|Bytes|B)$/i
    const sizeUnits = {
      b: 1, bytes: 1,
      kb: 1024, kib: 1024,
      mb: 1024 ** 2, mib: 1024 ** 2,
      gb: 1024 ** 3, gib: 1024 ** 3,
      tb: 1024 ** 4, tib: 1024 ** 4,
      pb: 1024 ** 5, pib: 1024 ** 5,
    }
    const selectedCountPattern = /已经?选择\s*(\d+)\s*\/\s*(\d+)/
    const dialogSelector = '.dialog-box, [role="dialog"], [class*="dialog" i], [class*="popup" i], [class*="modal" i], [class*="layer" i]'
    const activeDialogs = new Set()
    const processedRowSets = new WeakMap()
    let processing = false

    const isVisible = (el) => Boolean(el?.isConnected && el.getClientRects?.().length > 0)

    function parseFileSizeBytes(text) {
      const match = String(text || '').trim().match(sizePattern)
      if (!match) return -1
      const num = Number(match[1].replace(/,/g, ''))
      const factor = sizeUnits[match[2].toLowerCase()]
      return Number.isFinite(num) && factor ? num * factor : -1
    }

    function readRowSizeBytes(row) {
      for (const attr of ['data-size', 'size', 'file_size']) {
        const raw = row.getAttribute?.(attr)
        if (raw !== null && raw !== undefined && /^\d+(?:\.\d+)?$/.test(String(raw).trim())) {
          const val = Number(raw)
          if (Number.isFinite(val)) return val
        }
      }
      const candidates = [...row.querySelectorAll('td, span, div, em, p, i')]
      for (let i = candidates.length - 1; i >= 0; i--) {
        const node = candidates[i]
        if (node.children.length > 0) continue
        const bytes = parseFileSizeBytes(node.textContent)
        if (bytes >= 0) return bytes
      }
      return -1
    }

    function findBtTorrentDialogs() {
      const found = new Set()
      const addFromTitle = (titleNode) => {
        if (!isVisible(titleNode)) return
        let current = titleNode.parentElement
        while (current && current !== document.body && current !== document.documentElement) {
          if (current.closest(addonOwnUI)) return
          const text = current.textContent || ''
          if ((text.includes('全选') && text.includes('反选')) || text.includes('开始下载')) {
            found.add(current)
            return
          }
          current = current.parentElement
        }
      }
      const seenTitles = new Set()
      for (const container of document.querySelectorAll(dialogSelector)) {
        if (!isVisible(container) || container.closest(addonOwnUI)) continue
        if (!(container.textContent || '').includes('新建BT种子任务')) continue
        for (const node of container.querySelectorAll('h1, h2, h3, h4, div, span, p, strong')) {
          if (node.children.length > 0 || seenTitles.has(node)) continue
          if ((node.textContent || '').trim() === '新建BT种子任务') {
            seenTitles.add(node)
            addFromTitle(node)
            break
          }
        }
      }
      return [...found]
    }

    function findFileRows(dialog) {
      const sizeLeaves = [...dialog.querySelectorAll('td, span, div, em, p, i')].filter((node) => {
        if (node.children.length > 0 || node.closest(addonOwnUI) || !isVisible(node)) return false
        return parseFileSizeBytes(node.textContent) >= 0
      })
      const byParent = new Map()
      const rowSet = new Set()
      for (const leaf of sizeLeaves) {
        const row = leaf.closest('li, tr, [role="row"], [data-file-id], [file_id], .file-item, .bt-file-item') ||
          leaf.parentElement
        if (!row || row === dialog || !dialog.contains(row) || rowSet.has(row)) continue
        const rowText = row.textContent || ''
        if (/总计|已经?选择|共\s*\d+\s*个文件/.test(rowText)) continue
        if (readRowSizeBytes(row) < 0) continue
        rowSet.add(row)
        const parent = row.parentElement
        if (!parent || parent === dialog) continue
        if (!byParent.has(parent)) byParent.set(parent, [])
        byParent.get(parent).push(row)
      }
      let bestParent = null
      let bestRows = []
      for (const [parent, rows] of byParent) {
        if (rows.length > bestRows.length) {
          bestParent = parent
          bestRows = rows
        }
      }
      if (!bestParent) return { container: null, rows: [] }
      // 只保留当前容器下的直接子行，避免嵌套容器重复计数。
      const ordered = [...bestParent.children].filter((child) => rowSet.has(child))
      return { container: bestParent, rows: ordered }
    }

    function findActionControl(dialog, label) {
      const nodes = [...dialog.querySelectorAll('a, button, span, label, em')]
      for (const node of nodes) {
        if (node.closest(addonOwnUI) || !isVisible(node)) continue
        if ((node.textContent || '').trim() !== label) continue
        if (node.querySelector('a, button')) continue
        return node.closest('a, button') || node
      }
      return null
    }

    function readSelectedCount(dialog) {
      const match = (dialog.textContent || '').match(selectedCountPattern)
      if (!match) return null
      return { selected: Number(match[1]), total: Number(match[2]) }
    }

    function clearSelection(dialog, rows) {
      const initial = readSelectedCount(dialog)
      if (initial && initial.selected === 0) return
      const selectAll = findActionControl(dialog, '全选')
      const invert = findActionControl(dialog, '反选')
      if (invert && initial && initial.total > 0 && initial.selected === initial.total) {
        invert.click()
        const after = readSelectedCount(dialog)
        if (!after || after.selected === 0) return
      } else if (selectAll && invert) {
        selectAll.click()
        const afterAll = readSelectedCount(dialog)
        if (afterAll && afterAll.selected === 0) return
        if (!afterAll || afterAll.selected === afterAll.total) {
          invert.click()
          const afterInvert = readSelectedCount(dialog)
          if (!afterInvert || afterInvert.selected === 0) return
        }
      }
      for (const row of rows) {
        const nativeBox = row.querySelector('input[type="checkbox"]')
        if (nativeBox) {
          if (nativeBox.checked) nativeBox.click()
          continue
        }
        const customBox = row.querySelector('[role="checkbox"][aria-checked="true"], .checkbox.checked, .checkbox-checked, .is-checked, .selected')
        if (customBox) customBox.click()
      }
    }

    function sortRowsBySizeDesc(container, rows) {
      if (!container || rows.length < 2) return
      const items = rows.map((row, index) => ({ row, index, bytes: readRowSizeBytes(row) }))
      let sortedAlready = true
      for (let i = 1; i < items.length; i++) {
        if (items[i].bytes > items[i - 1].bytes) {
          sortedAlready = false
          break
        }
      }
      if (!sortedAlready) {
        const sorted = [...items].sort((a, b) => (b.bytes - a.bytes) || (a.index - b.index))
        const anchor = rows[rows.length - 1].nextSibling
        for (const item of sorted) {
          container.insertBefore(item.row, anchor)
        }
      }
      try { container.scrollTop = 0 } catch (_) {}
      let scroller = container.parentElement
      while (scroller && scroller !== document.body) {
        if (scroller.scrollHeight > scroller.clientHeight + 2) {
          try { scroller.scrollTop = 0 } catch (_) {}
          break
        }
        scroller = scroller.parentElement
      }
    }

    function processDialog(dialog) {
      const { container, rows } = findFileRows(dialog)
      if (!container || rows.length === 0) return
      activeDialogs.add(dialog)
      const previous = processedRowSets.get(dialog)
      if (previous && rows.every((row) => previous.has(row))) return
      // 按行节点引用去重：用户手动勾选不会再次清空；弹窗复用并加载新种子时自动重新初始化。
      processedRowSets.set(dialog, new Set(rows))
      processing = true
      try {
        clearSelection(dialog, rows)
        sortRowsBySizeDesc(container, rows)
      } finally {
        processing = false
      }
    }

    function scan() {
      if (processing || !document.body) return
      for (const dialog of activeDialogs) {
        if (!isVisible(dialog)) {
          activeDialogs.delete(dialog)
          processedRowSets.delete(dialog)
        }
      }
      for (const dialog of findBtTorrentDialogs()) {
        processDialog(dialog)
      }
    }

    let scheduled = false
    new MutationObserver(() => {
      if (processing || scheduled) return
      scheduled = true
      queueMicrotask(() => { scheduled = false; scan() })
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] })
    scan()
  }

  if (/(^|\.)115\.com$/i.test(location.hostname)) {
    init115PasswordPool()
    init115ClipboardRename()
    init115FolderAutoRefresh()
    init115BtTorrentDefaults()
  } else {
    findLinksAndCreateButtons()
    startAttachmentObserver()
  }
  initCookieLoginButton()
  initCopyCookieButton()
})()
