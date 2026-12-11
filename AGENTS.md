# AGENTS.md · 藏宝阁（Moon Vault）多助手协作协议

> 任何助手第一次进入本项目，按顺序读完再动手：**本文件 → `memory\MEMORY.md` → `进度表.md`**。
> 本文件只写「怎么协作、怎么开发」；项目当前事实在 `memory\MEMORY.md`；做过什么在 `进度表.md`。三份不重复写同一件事。
> 每条记录都要带 `YYYY-MM-DD HH:MM` 时间戳和助手名，否则分不清谁先改的。

## 0. 项目一句话

藏宝阁是给 SillyTavern（酒馆）用的第三方扩展：一个不可卸载的核心壳（目录页、悬浮球/快捷回复/魔法棒入口、更新按钮）+ 若干可以按需启用的模块，模块放在 `modules\` 下。

- GitHub 仓库名保持 **Moon-Vault**，界面显示名是 **藏宝阁**（两者不同是故意的，别改仓库名，安装地址会变）。
- 当前版本 **1.0.0**，模块化结构从 1.0.0 开始，之前的 0.4.x 无法平滑升级。
- 分支：`main` 是发行版，`dev` 是测试版，稳定后再合并到 `main`。

## 1. 目录约定

```
藏宝阁\                       ← 项目根目录（打开这一层才能自动找到本文件）
  AGENTS.md                   ← 本文件：协作协议
  memory\
    MEMORY.md                 ← 唯一的项目记忆：占用登记 + 项目事实 + 当前状态 + 签名
    archive-YYYY-MM.md        ← 冷存档：过期流水整块搬这里（经用户同意后）
  进度表.md                    ← 唯一的进度来源，新增/删除/替换全记这里
  manifest.json               ← 酒馆扩展清单（display_name、version、js 入口）
  index.html                  ← 核心壳的骨架与共用样式（运行时不直接打开，由 shell.js 读取注入）
  dist\
    index.js                  ← 扩展入口：扩展页按钮、三个打开方式开关、启动检测收尾
    shell.js                  ← 壳运行逻辑：目录页、模块启停、按需 import、入口挂载
  modules\
    index.json                ← 模块清单（数组，写模块 id，顺序即目录顺序）
    <模块id>\
      manifest.json           ← 模块名、简介、版本
      index.js                ← 模块逻辑，导出 id 和 mount()
      view.html               ← 可选：模块自己的界面与样式
  plugins\
    stcc\                     ← STCC 服务端插件（可选安装，git clone 或脚本装到酒馆 plugins\）
      index.js                ← 扫描扩展、写 loading_order、备份恢复、操作日志
      package.json            ← 必须带 "type": "module"，否则酒馆按 CommonJS 解析会加载失败
      install-windows.bat     ← Windows 安装脚本入口（双击，调 ps1）
      install-windows.ps1     ← 自动定位酒馆、装文件；改 config.yaml 前先征求确认（必须存成 UTF-8 带 BOM）
      install.sh              ← Linux / macOS / Termux 安装脚本（--auto 跳过交互）
  .备份\                       ← 大改动前的副本（本项目有 git，日常改动用 git 就够）
```

- 项目记忆只有一份 `memory\MEMORY.md`，不要每个助手各建一份。
- IDE 自动生成的会话日志（如 `.workbuddy\memory\`）不算项目记忆；里面有项目事实就先补进 `进度表.md`，再删掉日志。
- 移动或改名文件时，在**原位置留一个指路文件**（写明新位置），别让其他助手找不到。

## 2. 每次新会话的阅读顺序

1. 本文件 `AGENTS.md` —— 协作协议与开发约定。
2. `memory\MEMORY.md` —— 项目事实、当前状态、有没有别人正在占用。
3. `进度表.md` →「当前阶段」一节。
4. `进度表.md` → 末尾几条记录（按时间戳看谁最后改了什么）。
5. 要动某个模块时，再单独读那个模块的 `manifest.json` 和 `index.js`，不要整仓通读。

## 3. 协作规则

1. **`进度表.md` 是唯一事实源**，`memory` 只是摘要。两者冲突时以进度表 + 最新时间戳为准；仍冲突就写一条「冲突记录」并问用户，不擅自二选一。
2. **所有改动**都在进度表追加一行，紧贴上一条，不要空行断表格。
3. **提出但还没实现的思路**记进进度表，标 `[讨论中·未落盘]`。
4. **拍板的、否决的、容易误解的点**当场写进进度表并标状态；否决的要写清「否掉了什么、为什么」，防止以后绕回旧路。
5. **时间戳**写在条目里，格式 `YYYY-MM-DD HH:MM`；同一天多次改动必须带时分。
6. **删除也留痕，不擦原文**：删掉的条目标 `[已删除 YYYY-MM-DD HH:MM · 原因]`；被替换的旧条标 `[已被 YYYY-MM-DD HH:MM 替代]`，新条另写。未经用户同意不清理历史。
7. **状态标签统一**：`[已完成]` / `[已改·待验证]` / `[讨论中·未落盘]` / `[已否决 · 原因]` / `[已删除 时间 · 原因]` / `[已被 时间 替代]`。
8. **只追加、不改别人写的**：要修正旧结论就另起一条「（修订 YYYY-MM-DD HH:MM）：…」，原文保留。
9. **开工前登记占用**：在 `memory\MEMORY.md` 顶部「占用登记」写「助手 / 在改什么 / 开始时间」，改完清回「无」。看到别人占用中就别改同一块。超过 1 小时没动静、文件也近 15 分钟没变化，视为异常中断遗留，跟用户确认一声后接管清锁。
10. **动手前备份，完成后自检**：本项目用 git 提交作为备份基线；大改前另存 `.备份\<文件名>-YYYYMMDD-HHMM.<ext>`，保留最近 10～15 份。自检至少包含 `node --check`（模块是 ESM，可复制成 `.mjs` 再检查）和酒馆内实跑。
11. **不建重复文件**：同一份信息只存一处，其他地方写指路。
12. **不在项目文件夹以外建文件**，除非用户明确要求。
13. **破坏性操作先问**：删文件、改共享配置、`git push`、覆盖用户手改内容之前先确认。
14. **汇报说人话**：讲看得见的效果，不堆术语；没跑通的部分直说卡在哪里。
15. **条目编号**：进度表新行标题前加 `#YYYYMMDD-NN`（当天第几条，如 `#20261211-01`）；旧行不补编号，引用旧行用时间戳。
16. **每轮结束写一条 `[会话小结]`**：改了什么 / 删了什么 / 没做完 / 下一步，带编号和时间。
17. **每次改完都要检查措辞**：交付前回头读一遍自己新写的句子，确认不靠上下文也能看懂——指代写清楚、缩写展开、编号和标题对得上、行话解释过。这一点是用户明确要求过的，宁可多写几行也不要写成缩写暗语。

## 4. 本项目必须遵守的开发约定

### 4.1 模块契约

新增一个模块只需要三步：

1. 建 `modules\<模块id>\`，写 `manifest.json`（`id`、`name`、`summary`、`version`）。
2. 写 `index.js`，导出 `id` 和 `mount({ container, shell })`，返回 `{ dispose() {} }`。
   - `container` 是模块自己的容器，往里放界面即可。
   - `shell` 提供 `open(模块id?, 选项?)`、`close()`、`toast(文字)`、`showCatalog()`、`baseUrl`。
   - `dispose()` 必须清掉：定时器、`requestAnimationFrame`、`PerformanceObserver`、`MutationObserver`、`document`/`window` 上挂的监听、注入的 `<style>`。漏一个就会在反复进出模块时重复执行。
   - 需要自己的界面和样式时，加 `view.html`（`<style>` + 结构），在 `mount()` 里用 `fetch(new URL("./view.html", import.meta.url))` 取回注入。
3. 把模块 id 加进 `modules\index.json`。

硬性约束：

- **未启用的模块不会被 `import()`**，代码完全不执行。不要为了「预加载」把所有模块提前 import。
- 模块开关存在 `localStorage` 的 `moon-vault.modules.v1`；打开方式三个入口存在 `moon-vault.entries.v1`；启动检测标记存在 `moonVault.startupTest` / 结果存在 `moonVault.startupResult`。改键名要同步改三个文件。
- 核心壳（目录、入口、更新）不可模块化，别把这部分抽成可卸载模块。

### 4.2 酒馆实测流程（每次改完都要走一遍）

1. 本机酒馆源码：`D:\SillyTavern-1.18.0`，扩展安装位置：`D:\SillyTavern-1.18.0\public\scripts\extensions\third-party\Moon-Vault`，访问地址 `http://127.0.0.1:8000/`。
2. 把项目同步到酒馆目录（排除 git 目录）：
   `robocopy "d:\tavern_extension_template-main\藏宝阁" "D:\SillyTavern-1.18.0\public\scripts\extensions\third-party\Moon-Vault" /MIR /XD .git`
   → 写入酒馆目录在 TRAE 里需要关闭沙箱（`dangerouslyDisableSandbox: true`）。
2.1. 如果这次改到了 `plugins\`，还要同步服务端插件并重启酒馆（插件只在启动时加载）：
   `robocopy "…\藏宝阁\plugins\stcc" "D:\SillyTavern-1.18.0\plugins\stcc" /MIR /XD data .git`
   → 插件需要酒馆 `config.yaml` 里 `enableServerPlugins: true`；改配置前先备份 config.yaml，重启后再改回来要问用户。
   → `/XD data` 保留插件运行时产生的备份和操作日志，别删。

### 4.3 服务端插件的发布与更新（stcc-server 分支）

酒馆 1.18.0 **没有**服务端插件的网页安装 API（`src/plugin-loader.js` 只在启动时扫描 `plugins\` 目录），所以插件首次安装必须用户自己执行一条命令或脚本；但酒馆有官方**自动更新机制**：启动时对所有「本身是 git 仓库」的插件目录自动 `fetch + pull`（`enableServerPluginsAutoUpdate` 默认 true，需要 git）。

利用方式：仓库维护一个 `stcc-server` 分支（孤儿分支，插件文件在分支根部），用户安装 = `git clone -b stcc-server --depth 1 https://github.com/shiyue7487/Moon-Vault.git plugins/stcc`，之后酒馆每次启动自动更新插件，用户无需再手动复制。

同步流程（每次改了 main 的 `plugins\stcc` 后执行）：

```
robocopy "…\藏宝阁\plugins\stcc" "d:\tavern_extension_template-main\stcc-server-wt" /MIR /XF .git
git -C d:\tavern_extension_template-main\stcc-server-wt add -A
git -C d:\tavern_extension_template-main\stcc-server-wt commit -m "sync from main: …"
git -C d:\tavern_extension_template-main\stcc-server-wt push origin stcc-server
```

- `stcc-server-wt` 是常驻 worktree（`git worktree add ..\stcc-server-wt stcc-server`），别删。
- **禁止对 stcc-server 分支 force-push**：会破坏已克隆用户（shallow clone）的自动更新。
- 分支根目录只有插件文件（index.js、package.json、三个安装脚本），不要把扩展文件放进去。
3. 刷新酒馆页面，检查：目录页能出来、进出模块正常、控制台没有藏宝阁自己的报错。
4. 测完**还原**酒馆目录，避免下次更新冲突：
   `git checkout -- .; git clean -fd`
5. 需要验证「线上更新」时，在酒馆页面里调用 `POST /api/extensions/update`（`extensionName: "/Moon-Vault"`，`global: true`），再刷新确认装到最新提交。

## 5. 各助手签名（只签「已读 / 改完」，旧流水归档到 memory\archive-YYYY-MM.md）

- TRAE CN：2026-12-11 13:19 建立本协议与 `memory\MEMORY.md`；同轮把 0.4.3 面板改造成「核心壳 + 模块」结构并发布 1.0.0（`#20261211-01`）。
- 其他助手：首次使用在本行下方签「YYYY-MM-DD HH:MM 已读」，改完重要功能补一句做了什么和对应进度表编号。

## 6. 新助手接入清单

1. 读 `AGENTS.md` → `memory\MEMORY.md` → `进度表.md`。
2. 看 `memory\MEMORY.md` 的「占用登记」，确认没人和你改同一块。
3. 开工前把占用登记写进去，改完清回「无」。
4. 改完自检（`node --check` + 酒馆实跑），进度表追加一行（编号 + 时间戳 + 状态），本轮结束补 `[会话小结]`。
5. 在第 5 节签一条带时间的记录。
