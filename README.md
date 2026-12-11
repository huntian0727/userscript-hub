# 油猴脚本安装中心

公开的 Tampermonkey 脚本安装、更新、历史版本与 AI 接入入口。使用 GitHub Pages 托管，无需用户电脑运行本地 Node.js 服务。

## 在线入口

- 安装中心：https://huntian0727.github.io/userscript-hub/
- AI 快速发现：https://huntian0727.github.io/userscript-hub/llms.txt
- AI 接入规范：https://huntian0727.github.io/userscript-hub/ai-integration.md
- 机器可读配置：https://huntian0727.github.io/userscript-hub/api/integration.json
- 脚本清单：https://huntian0727.github.io/userscript-hub/api/manifest.json

## 当前公开脚本

| 脚本 | 当前状态 |
|---|---|
| [98堂搜索加强版 v1.9.5](https://huntian0727.github.io/userscript-hub/userscripts/98tang-search-enhanced.user.js) | 同步 Greasy Fork 已发布的正式版本 |
| [98堂_资源一键快速下载(115) v1.15.5](https://huntian0727.github.io/userscript-hub/userscripts/98tang-115-download.user.js) | 附件名含“目录”或“百度”不预览，其他TXT保持附件下方展开、故障补取 |
| [【蚂蚁脚本】115批量解压 · 智能规则版 v2026.12.12.6](https://huntian0727.github.io/userscript-hub/userscripts/115-smart-extract.user.js) | 公开测试版，通过临时目录的视频列表定位结果，确认目录为空后清理，单个异名文件夹直接解压到包名目录 |
| [115 多画面播放器 · 随机探索 v2.0](https://huntian0727.github.io/userscript-hub/userscripts/115-multiview-random-v2.user.js) | 正式版，支持指定文件夹关键词搜索 |
| [拉面视频宇宙 · 3D 探索版 v0.3.1](https://huntian0727.github.io/userscript-hub/userscripts/115-video-universe.user.js) | HOME真实账号试用候选：已发现星球/视频搜索、卫星换批、当前目录路径导航；默认真实115模式，完整播放交给115官方播放器。真实账号验收待进行 |
| [拉面视频宇宙 · 3D 独立试用版 v0.3.4](https://huntian0727.github.io/userscript-hub/userscripts/115-video-universe-lab.user.js) | 与 v0.3.1 并行的试用入口，支持本机星球收藏 |
| [视频宇宙 v0.1.0 历史快照](history/115-video-universe/0.1.0.user.js) | 2D 首个试点，独立归档供回滚 |
**视频宇宙效果预览（仅模拟目录数据）：** [查看星系界面截图](docs/images/video-universe-v0.1.0-demo.png)。探索类独立发行规范见 [EXPLORATION-INDEPENDENT-RELEASES.md](docs/EXPLORATION-INDEPENDENT-RELEASES.md)。
**产品路线图：** [真实115产品化路线图](VIDEO_UNIVERSE_PRODUCT_ROADMAP.md)。
**3D 星系演示（模拟数据）：** [v0.2.0 效果图](docs/images/video-universe-v0.2.0-demo.png) · [交互测试说明](experiments/video-universe-v0.2.1/README.md)。
**独立公开试点 v0.2.2：** 聚焦星球展开子/同级星球，提供分页漫游和视频信息预览；115原生播放跳转待真实账号验收。详情见 [v0.2.2 验收记录](experiments/video-universe-v0.2.2/README.md)。
完整版本与回滚记录见 [RELEASES.md](RELEASES.md)。

1. 只将明确批准公开的完整 .user.js 放入 userscripts/。
2. 在 registry.json 中登记脚本白名单，不自动扫描或导入其他脚本。
3. 修改脚本时递增元数据头中的 @version。
4. 在仓库根目录执行 node scripts/build-pages.js。
5. 运行 node --test tests/*.test.js，检查生成的 site/。
6. 将源文件、登记信息和新增历史快照提交到 main。
7. GitHub Actions 自动构建并部署 GitHub Pages。

GitHub Actions 使用 node scripts/build-pages.js --check-history，不会在 CI 中偷偷创建未提交的历史快照。
## 历史版本

history/<script-id>/<version>.user.js 是不可覆盖的发布快照。相同脚本、相同版本若代码发生变化，构建会失败，必须先递增 @version。

以下脚本已从首页、公开清单和固定更新入口下架，原版快照仍可查阅。

- [115 多画面播放器四宫格验证版 v0.1.1](https://huntian0727.github.io/userscript-hub/history/115-multiview-quad/0.1.1.user.js)
- [115 目录索引验证版 v0.3.0](https://huntian0727.github.io/userscript-hub/history/115-index-verifier/0.3.0.user.js)
- [115 多画面播放器 · 目录索引一体化 v0.12.4](https://huntian0727.github.io/userscript-hub/history/115-multiview-indexed/0.12.4.user.js)
- [115 多画面播放器 · 随机探索 v1.9.1](https://huntian0727.github.io/userscript-hub/history/115-multiview-full-disk/1.9.1.user.js)

## 安全边界

- 本仓库是公开仓库；userscripts/、history/、构建产物和文档均可被任何人访问。
- 只发布 registry.json 明确启用且已获准公开的脚本。
- 不得放入 Cookie、Token、账号凭据、个人路径、私人脚本、内部文档或测试数据。
- GitHub Pages 只托管静态文件，不运行 Node.js 服务端代码。
- 安装和更新仍由 Tampermonkey 正常处理；不会绕过用户确认。
- GitHub Actions 只负责校验、构建和部署，不访问 115 用户登录态或私人数据。

## 公开版本说明

首次公开迁移时，原四宫格验证版和目录索引验证版分别使用 v0.1.1、v0.2.1，以便识别更新；此前版本快照继续保留。目录索引验证版后续更新至 v0.3.0；自 v0.9.0 起，其扫描、索引管理与断点续扫能力已并入索引驱动播放器，独立安装入口停用，历史快照保留。v0.9.0包不完整，v0.9.1脚本名称有变更；v0.9.2恢复原有脚本身份；v0.9.3在此基础上修复智能画幅顶栏入口，后续版本继续迭代。v0.9.0首次发布包不完整，请勿安装；v0.9.1为完整修正版。

索引驱动播放器首次公开测试版本为v0.2.0，v0.2.1增加未完成索引时播放已保存部分，v0.3.0增加2/4/6/9/12宫格和窗口控制，v0.4.0增加随机换片与锁定保护，v0.6.0增加最近目录、布局/筛选记忆和收藏管理，v0.7.0优化多宫格分级缓冲与隐藏窗口请求回收，历史稳定基线为v0.12.4（建立目录索引时默认勾选包含所有子文件夹，可手动取消；新增整页同目录随机播放：点击任意视频窗口的同目录按钮，当前九宫格或其他多宫格布局全部切换到该视频所在文件夹；全窗口共享去重候选池，缺失索引时自动优先扫描，分页增量结果持续填充窗口；单格换片、全部换一批和新一轮均保持目录范围，点击同目录按钮可退出并恢复全局候选。保留后台扫描、文件夹新标签页打开、收藏、智能画幅、2/4/6/9/12宫格、主副屏和播放交互）。历史版本均保留。测试版和正式版统一通过本安装中心发布，自动化测试通过后直接更新。


## v1.0.0 重大更新（开发中）

从v1.0.0开始进入“115视频随机探索工具”新阶段。开发基于v0.12.4稳定基线，先打磨播放体验，再建设多自定义收藏夹和智能布局。v1.4.0完善全局、同目录、收藏夹播放模式切换与候选池恢复。v1.5.0首次加入受控递归切分树智能画幅；v1.5.2优化搜索参数；v1.5.3修复单击暂停与双击全屏的时序冲突；v1.5.4修复收藏夹切换期间旧数据仍可交互的竞态：加载开始即清空旧列表和选择，批量操作及随机播放仅在当前收藏夹数据完整加载后启用，旧请求不能覆盖新选项。新增异步竞态回归测试。v1.5.4全仓库62/62测试通过，静态安装中心成功构建v1.5.4。v1.5.5修复视频结束时候选池刷新导致自动换片丢失的问题；延迟ended事件先校验当前视频是否确实结束，刷新/验证期间排队，完成后按视频条目、代际和锁定状态重新校验再执行。全仓库63/63测试通过，静态构建产物版本v1.5.5。v1.5.6将工具栏自动隐藏恢复为1秒，并补充鼠标重新进入、键盘焦点和布局选择器状态测试。全仓库64/64测试通过，静态构建产物版本v1.5.6。v1.5.7修复同目录播放复用陈旧完整索引的问题：先用本地索引立即填充，再后台强制刷新当前目录；分页新记录进入候选池，并发同目录刷新合并。全仓库65/65测试通过，静态构建产物版本v1.5.7。v1.5.8补强活动扫描中的强制刷新合并，并让每次进入同目录播放都检查当前目录；先加载缓存，再后台补入新视频。全仓库65/65测试通过，历史快照校验通过，静态安装中心构建成功。真实115页面验收仍待进行；开发分支为develop/v1.1.0，未推送、未发布，不影响线上安装中心。

### 版本回滚与档案
- `archive/v0.12.4-baseline` 固定指向v0.12.4开发前基线提交。
- `history/115-multiview-indexed/<version>.user.js` 保存完整、可直接安装的发布快照。
- `RELEASES.md` 记录版本、提交、快照及发布状态。
- 每个正式版本应建立Git Tag和GitHub Release；如当前自动化连接不具备创建Tag/Release的权限，须明确标记为待补，不得虚报完成。
- 回滚时从选定快照恢复源文件、元数据及注册表，再经测试和部署流程发布；不直接改写历史提交。
