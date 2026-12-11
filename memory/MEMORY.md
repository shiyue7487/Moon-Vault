# MEMORY.md · 藏宝阁 项目记忆

> 本文件是项目里**唯一**的项目记忆。新会话先读 `AGENTS.md`（协作协议与开发约定），再读本文件（项目事实与当前状态），最后读 `进度表.md`（改过什么）。
> 这里只放「当前事实」，历史流水在 `进度表.md`；两者冲突以进度表 + 最新时间戳为准。

## 占用登记

| 助手 | 在改什么 | 开始时间 | 预计结束 |
| --- | --- | --- | --- |
| 无 | — | — | — |

> 规则：开工前填一行，改完清回「无」。看到别人占用中就别改同一块；超过 1 小时无动静且文件 15 分钟没变化，跟用户确认一声后可接管清锁。

## 项目事实

- 项目名：藏宝阁（界面显示名）；GitHub 仓库名：**Moon-Vault**（安装地址依赖它，不要改仓库名）。
- 当前版本：**1.0.0**（模块化结构的第一版）。
- 本地路径：`d:\tavern_extension_template-main\藏宝阁`（2026-12-11 从「项目3 月馆藏宝箱」改名而来）。
- 仓库：`https://github.com/shiyue7487/Moon-Vault.git`，分支 `main`（发行）/ `dev`（测试），两者目前同版本。
- 酒馆源码：`D:\SillyTavern-1.18.0`；扩展安装位置：`D:\SillyTavern-1.18.0\public\scripts\extensions\third-party\Moon-Vault`；访问地址 `http://127.0.0.1:8000/`。
- 结构：核心壳（`index.html` + `dist\shell.js` + `dist\index.js`）+ 模块（`modules\<id>\`）+ 模块清单 `modules\index.json`。
- 已有模块：
  - `performance` 酒馆卡顿自检：帧率、长任务、主线程延迟、启动检测（刷新后自动弹结果）、开卡计时、按扩展名统计资源加载、双报告（给用户看的通俗版 / 给 AI 看的详细版）。
  - `stcc` STCC 插件管理器（由早期 `extensions` 模块升级而来，旧键会自动迁移）：扫描扩展、搜索筛选、查看版本/作者/加载顺序/依赖、一键启停、依赖与顺序检查、建议加载顺序预览、导出清单；内置「启用完整模式」安装向导（Windows / Linux·macOS / Termux 三平台命令一键复制、重新检测、失败原因），探测 `/status` 分四态：full / missing（向导）/ broken（版本过旧提示）/ preview。
- 服务端插件 `plugins\stcc\`（可选安装）：提供 `/api/plugins/stcc/status|extensions|extensions/order|extensions/validate|backups|backups/restore|audit`，负责写 `loading_order`、改动前自动备份 manifest、记录操作日志。本机装在 `D:\SillyTavern-1.18.0\plugins\stcc`，**是 stcc-server 分支的 git clone（830a778），酒馆每次启动自动更新**；`config.yaml` 的 `enableServerPlugins: true`（备份在 `config.yaml.bak-stcc-20261211`）；运行时数据在插件目录的 `data\`（audit.jsonl + backups\），同步时用 `/XD data .git` 保护。
- 存储键：
  - `moon-vault.entries.v1`：三个打开方式开关（悬浮球 / 快捷回复 / 魔法棒）。
  - `moon-vault.modules.v1`：模块启用状态。
  - `moonVault.startupTest`：启动检测标记（刷新前写入，刷新后读）。
  - `moonVault.startupResult`：最近一次启动检测结果。
- 依赖的酒馆公开接口：`/script.js` 的 `eventSource`、`event_types`、`getRequestHeaders`；`/scripts/extensions.js` 的 `extensionNames`、`extensionTypes`、`extension_settings`、`getExtensionManifest`、`enableExtension`、`disableExtension`；`/api/extensions/update`。

## 已知坑（都踩过，别再踩）

- 手机端酒馆给 `html` 加了 transform，面板用 `100vh` 会变 0 高，统一用 `100dvh`。
- 快捷回复入口必须放进 `#qr--bar > .qr--buttons` 才会套用主题样式；魔法棒入口要用原生 `list-group-item` 结构。
- 面板要出现在最上层，打开时把 `#moon-vault-root` 移到 `body` 末尾。
- 模块卸载必须清干净定时器、观察者、`document`/`window` 监听和注入的 `<style>`，否则反复进出会重复执行。
- 酒馆目录被 IDE 占用时无法整体改名：先新建目标目录，把内容逐项 `Move-Item` 过去，再删空目录（2026-12-11 用过这个办法）。
- 排查「目录被占用」时别随手结束 `node server.js` 进程——那可能就是酒馆本体，会直接断开 `127.0.0.1:8000`。
- 酒馆 `plugins\` 下的 `.js` 默认按 CommonJS 解析：插件目录必须自带 `package.json` 且写 `"type": "module"`，否则启动报 `Cannot use import statement outside a module`。
- 用户主题里有带 `!important` 的 `select` / `textarea` 全局样式，会把原生下拉框刷成白底黑字；模块界面别用原生 `select`，改用自带样式的按钮组。
- 服务端插件只在酒馆启动时加载，改完插件代码必须重启酒馆进程，不是刷新页面。
- PowerShell 5 脚本里：`$ErrorActionPreference='Stop'` 时对原生命令（git 等）用 `2>$null` 会把 stderr 进度行升级成终止错误；git 命令一律不要重定向 stderr，改为检查 `$LASTEXITCODE`。含中文的 `.ps1` 必须存成 UTF-8 带 BOM，否则中文乱码。
- 酒馆 1.18.0 没有服务端插件的网页安装 API；但启动时会对「本身是 git 仓库」的插件目录自动 fetch+pull（`enableServerPluginsAutoUpdate` 默认 true，需要 git）。STCC 靠 `stcc-server` 分支（孤儿分支，插件文件在根部）实现「一条 clone 命令安装、启动自动更新」，同步流程见 AGENTS.md §4.3，禁止对该分支 force-push。

## 当前状态

- 1.1.0 已完成并在酒馆实测：模块化壳 + 目录页 + 自检 + STCC（含安装向导、四态探测、git clone 安装、启动自动更新）。写入→备份→恢复全链路通过。
- 已推送：`main`（38a7944 之后新增 STCC 1.1.0 改动待提交）、`dev`、`stcc-server`（830a778）。
- 常驻 worktree：`d:\tavern_extension_template-main\stcc-server-wt`（stcc-server 分支同步用）。

## 助手签名

- TRAE CN：2026-12-11 13:19 建立本记忆文件；同日完成模块化改造并发布 1.0.0。
- 其他助手：首次使用补一条「YYYY-MM-DD HH:MM 已读」。
