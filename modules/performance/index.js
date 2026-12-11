export const id = "performance";

const STARTUP_TEST_KEY = "moonVault.startupTest";
const STARTUP_RESULT_KEY = "moonVault.startupResult";

const supportsLongTasks = "PerformanceObserver" in window && PerformanceObserver.supportedEntryTypes?.includes("longtask");
const numberFormat = new Intl.NumberFormat("zh-CN");

/** 卸载后再次进入时保留上次结果，不用重新测。 */
const cache = {
  report: null,
  cardResult: null,
};

function createState() {
  return {
    running: false, duration: 10000, elapsed: 0, lastFrame: null, lastPaint: 0, lastLagTick: 0,
    frames: [], longTasks: [], delays: [], rafId: 0, lagTimer: 0, observer: null, report: cache.report,
    domCount: 0, messageCount: 0,
    startup: { domReady: null, loaded: null, appReady: globalThis.__moonVaultAppReady ?? null },
    card: {
      armed: false, active: false, startedAt: 0, name: "", signature: "", timeout: 0, debounce: 0,
      observer: null, lastResult: cache.cardResult,
    },
    tavernEvents: null, reportTab: "user",
  };
}

export async function mount({ container, shell }) {
  const response = await fetch(new URL("./view.html", import.meta.url), { cache: "no-cache" });
  if (!response.ok) throw new Error(`自检界面读取失败：HTTP ${response.status}`);

  const source = new DOMParser().parseFromString(await response.text(), "text/html");
  const sourceStyle = source.querySelector("style");
  const sourceView = source.getElementById("mvPerformance");
  if (!sourceStyle || !sourceView) throw new Error("自检界面结构不完整。");

  const style = document.createElement("style");
  style.dataset.moonVaultModuleStyle = id;
  style.textContent = sourceStyle.textContent;
  document.head.appendChild(style);

  container.appendChild(document.importNode(sourceView, true));
  const root = container.querySelector("#mvPerformance");
  const byId = (elementId) => root.querySelector(`#${elementId}`);

  const elements = {
    duration: byId("duration"), startButton: byId("startButton"), buttonText: byId("buttonText"),
    statusBadge: byId("statusBadge"), score: byId("score"), scoreRing: byId("scoreRing"), scoreCaption: byId("scoreCaption"),
    progressTrack: byId("progressTrack"), progressBar: byId("progressBar"),
    fpsValue: byId("fpsValue"), fpsNote: byId("fpsNote"), taskValue: byId("taskValue"), taskNote: byId("taskNote"),
    delayValue: byId("delayValue"), delayNote: byId("delayNote"), domValue: byId("domValue"), domNote: byId("domNote"),
    startupInfo: byId("startupInfo"), domReadyInfo: byId("domReadyInfo"), cardOpenInfo: byId("cardOpenInfo"),
    cardBadge: byId("cardBadge"), cardTimingButton: byId("cardTimingButton"), timingNote: byId("timingNote"),
    reportSummary: byId("reportSummary"), viewReportButton: byId("viewReportButton"), downloadButton: byId("downloadButton"),
    reportLayer: byId("reportLayer"), reportPreview: byId("reportPreview"), closeReportButton: byId("closeReportButton"), copyButton: byId("copyButton"),
    startupTestButton: byId("startupTestButton"), reportTabUser: byId("reportTabUser"), reportTabAi: byId("reportTabAi"),
    p95Detail: byId("p95Detail"), maxFrameDetail: byId("maxFrameDetail"), blockingDetail: byId("blockingDetail"),
    maxTaskDetail: byId("maxTaskDetail"), slowFrameDetail: byId("slowFrameDetail"), durationDetail: byId("durationDetail"), adviceList: byId("adviceList"),
    browserInfo: byId("browserInfo"), cpuInfo: byId("cpuInfo"), messageInfo: byId("messageInfo"), memoryInfo: byId("memoryInfo"), longtaskInfo: byId("longtaskInfo"),
  };

  const state = createState();
  const unsubscribers = [];

  function formatDuration(milliseconds) {
    if (milliseconds === null || !Number.isFinite(milliseconds)) return "—";
    return milliseconds < 1000 ? `${milliseconds.toFixed(0)} ms` : `${(milliseconds / 1000).toFixed(2)} 秒`;
  }
  function getBrowser() {
    const ua = navigator.userAgent;
    if (/Edg\/([\d.]+)/.test(ua)) return `Edge ${ua.match(/Edg\/([\d.]+)/)[1].split(".")[0]}`;
    if (/Firefox\/([\d.]+)/.test(ua)) return `Firefox ${ua.match(/Firefox\/([\d.]+)/)[1].split(".")[0]}`;
    if (/Chrome\/([\d.]+)/.test(ua)) return `Chrome ${ua.match(/Chrome\/([\d.]+)/)[1].split(".")[0]}`;
    if (/Safari\//.test(ua)) return "Safari";
    return "未知浏览器";
  }
  function getMemory() {
    if (!performance.memory) return null;
    return { used: performance.memory.usedJSHeapSize / 1048576, limit: performance.memory.jsHeapSizeLimit / 1048576 };
  }
  function average(values) { return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0; }
  function percentile(values, ratio) {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * ratio))];
  }
  function getChatSignature() {
    const chat = document.getElementById("chat");
    if (!chat) return "";
    const messages = chat.querySelectorAll(".mes");
    const last = messages[messages.length - 1];
    return `${messages.length}:${last?.getAttribute("mesid") || ""}:${last?.textContent?.length || 0}`;
  }

  function readNavigationTiming() {
    const navigation = performance.getEntriesByType("navigation")[0];
    if (!navigation) return;
    if (navigation.domContentLoadedEventEnd > 0) state.startup.domReady = navigation.domContentLoadedEventEnd;
    if (navigation.loadEventEnd > 0) state.startup.loaded = navigation.loadEventEnd;
    updateStartupUI();
  }
  function updateStartupUI() {
    const startup = state.startup;
    elements.domReadyInfo.textContent = formatDuration(startup.domReady);
    if (startup.appReady !== null) {
      elements.startupInfo.textContent = formatDuration(startup.appReady);
      elements.timingNote.textContent = "酒馆启动采用 APP_READY 事件；开卡耗时从点击角色卡计算到 CHAT_CHANGED。";
    } else if (startup.loaded !== null) {
      elements.startupInfo.textContent = `${formatDuration(startup.loaded)}（load）`;
      elements.timingNote.textContent = "本次未捕获 APP_READY，启动栏暂用页面 load 耗时，不代表所有扩展均已初始化。";
    } else {
      elements.startupInfo.textContent = "等待页面加载";
    }
    updateReportSummary();
  }

  async function connectTavernEvents() {
    if (location.protocol === "file:") {
      elements.timingNote.textContent = "独立预览只能读取页面启动时间；放入酒馆后可捕获 APP_READY 和开卡耗时。";
      return;
    }
    try {
      const tavern = await import("/script.js");
      state.tavernEvents = tavern;
      const onAppReady = () => {
        if (state.startup.appReady === null) {
          state.startup.appReady = globalThis.__moonVaultAppReady ?? performance.now();
          updateStartupUI();
        }
      };
      const onChatChanged = () => {
        if (state.card.active) finishCardTiming("CHAT_CHANGED");
      };
      tavern.eventSource.on(tavern.event_types.APP_READY, onAppReady);
      tavern.eventSource.on(tavern.event_types.CHAT_CHANGED, onChatChanged);
      unsubscribers.push(() => {
        tavern.eventSource.removeListener?.(tavern.event_types.APP_READY, onAppReady);
        tavern.eventSource.removeListener?.(tavern.event_types.CHAT_CHANGED, onChatChanged);
      });
    } catch {
      elements.timingNote.textContent = "当前页面未连接到酒馆事件；启动栏使用导航计时，开卡将尝试通过聊天 DOM 变化估算。";
    }
  }

  function refreshEnvironment() {
    const memory = getMemory();
    state.domCount = document.querySelectorAll("*").length;
    state.messageCount = document.querySelectorAll("#chat .mes").length;
    elements.browserInfo.textContent = getBrowser();
    elements.cpuInfo.textContent = navigator.hardwareConcurrency ? `${navigator.hardwareConcurrency} 线程` : "未提供";
    elements.messageInfo.textContent = `${numberFormat.format(state.messageCount)} 层`;
    elements.memoryInfo.textContent = memory ? `${memory.used.toFixed(0)} / ${memory.limit.toFixed(0)} MB` : "浏览器未提供";
    elements.longtaskInfo.textContent = supportsLongTasks ? "支持" : "不支持";
  }

  function getMetrics() {
    const meanFrame = average(state.frames);
    const totalBlocking = state.longTasks.reduce((sum, task) => sum + task.duration, 0);
    return {
      fps: meanFrame ? 1000 / meanFrame : 0, p95: percentile(state.frames, 0.95),
      maxFrame: state.frames.length ? Math.max(...state.frames) : 0,
      slowFrames: state.frames.filter((frame) => frame > 50).length, frameCount: state.frames.length,
      taskCount: state.longTasks.length, totalBlocking,
      maxTask: state.longTasks.length ? Math.max(...state.longTasks.map((task) => task.duration)) : 0,
      averageDelay: average(state.delays), maxDelay: state.delays.length ? Math.max(...state.delays) : 0,
      domCount: state.domCount, messageCount: state.messageCount, elapsed: state.elapsed, memory: getMemory()
    };
  }
  function setBadge(text, type = "") {
    elements.statusBadge.textContent = text;
    elements.statusBadge.className = `mv-badge ${type}`.trim();
  }
  function updateLiveMetrics() {
    const metrics = getMetrics();
    elements.fpsValue.textContent = metrics.fps ? metrics.fps.toFixed(0) : "—";
    elements.fpsNote.textContent = metrics.p95 ? `95% ${metrics.p95.toFixed(1)} ms` : "正在采集";
    elements.taskValue.textContent = supportsLongTasks ? metrics.taskCount : "—";
    elements.taskNote.textContent = supportsLongTasks ? `阻塞 ${metrics.totalBlocking.toFixed(0)} ms` : "浏览器不支持";
    elements.delayValue.textContent = metrics.averageDelay.toFixed(1);
    elements.delayNote.textContent = `峰值 ${metrics.maxDelay.toFixed(0)} ms`;
    elements.domValue.textContent = numberFormat.format(metrics.domCount);
    elements.domNote.textContent = metrics.messageCount ? `聊天 ${metrics.messageCount} 层` : "未检测到聊天";
    elements.scoreCaption.textContent = `采样中 ${(state.elapsed / 1000).toFixed(1)} / ${state.duration / 1000} 秒`;
    elements.progressBar.style.width = `${Math.min(100, state.elapsed / state.duration * 100)}%`;
  }
  function tick(now) {
    if (!state.running) return;
    if (state.lastFrame !== null) {
      const delta = now - state.lastFrame;
      if (delta > 0) { state.frames.push(delta); state.elapsed += delta; }
    }
    state.lastFrame = now;
    if (now - state.lastPaint > 150) { updateLiveMetrics(); state.lastPaint = now; }
    if (state.elapsed >= state.duration) { finishTest(); return; }
    state.rafId = requestAnimationFrame(tick);
  }
  function startTest() {
    state.running = true;
    state.duration = Number(elements.duration.value);
    state.elapsed = 0; state.lastFrame = null; state.lastPaint = 0; state.lastLagTick = performance.now();
    state.frames = []; state.longTasks = []; state.delays = []; state.report = null; cache.report = null;
    refreshEnvironment();
    elements.duration.disabled = true;
    elements.startButton.classList.add("testing");
    elements.buttonText.textContent = "取消检测";
    elements.progressTrack.hidden = false;
    elements.progressBar.style.width = "0%";
    elements.score.textContent = "…";
    elements.scoreRing.style.setProperty("--mv-angle", "360deg");
    elements.scoreRing.style.setProperty("--mv-ring", "#c7b2f7");
    setBadge("正在检测", "running");
    if (supportsLongTasks) {
      state.observer = new PerformanceObserver((list) => {
        if (!state.running || document.hidden) return;
        state.longTasks.push(...list.getEntries().map((entry) => ({ duration: entry.duration })));
      });
      state.observer.observe({ type: "longtask", buffered: false });
    }
    state.lagTimer = window.setInterval(() => {
      const now = performance.now();
      if (!document.hidden) state.delays.push(Math.max(0, now - state.lastLagTick - 100));
      state.lastLagTick = now;
    }, 100);
    state.rafId = requestAnimationFrame(tick);
    updateReportSummary();
  }
  function stopSamplers() {
    cancelAnimationFrame(state.rafId); clearInterval(state.lagTimer); state.observer?.disconnect(); state.observer = null;
  }
  function resetControls() {
    elements.duration.disabled = false;
    elements.startButton.classList.remove("testing");
    elements.buttonText.textContent = "重新自检";
  }
  function calculateScore(metrics) {
    let score = 100;
    if (metrics.fps < 55) score -= Math.min(30, (55 - metrics.fps) * 1.5);
    if (metrics.p95 > 34) score -= Math.min(20, (metrics.p95 - 34) / 3);
    if (metrics.totalBlocking > 0) {
      const ratio = metrics.elapsed ? metrics.totalBlocking / metrics.elapsed * 100 : 0;
      score -= Math.min(25, ratio * 1.2 + metrics.taskCount * 0.4);
    }
    if (metrics.maxDelay > 50) score -= Math.min(15, (metrics.maxDelay - 50) / 20);
    if (metrics.domCount > 10000) score -= Math.min(10, (metrics.domCount - 10000) / 3000);
    return Math.max(0, Math.min(100, Math.round(score)));
  }
  function buildTimingAdvice() {
    const advice = [];
    const startup = state.startup.appReady ?? state.startup.loaded;
    if (startup > 10000) advice.push(`酒馆启动耗时为 ${formatDuration(startup)}，建议对比安全模式或减少启动时运行的扩展后复测。`);
    if (state.card.lastResult?.duration > 3000) advice.push(`最近开卡耗时为 ${formatDuration(state.card.lastResult.duration)}，建议检查该角色卡的聊天楼层、世界书和开卡自动执行脚本。`);
    return advice;
  }
  function buildAdvice(metrics) {
    const advice = buildTimingAdvice();
    if (metrics.fps < 50 || metrics.p95 > 50) advice.push("帧间隔波动明显，建议检查楼层动画、大面积阴影或持续运行的页面脚本。");
    if (metrics.taskCount > 0) advice.push(`捕获到 ${metrics.taskCount} 次长任务，累计阻塞 ${metrics.totalBlocking.toFixed(0)} ms，可逐个停用第三方扩展后复测。`);
    if (metrics.maxDelay > 100) advice.push(`主线程峰值延迟为 ${metrics.maxDelay.toFixed(0)} ms，存在脚本或渲染集中占用主线程的情况。`);
    if (metrics.messageCount > 150) advice.push(`当前已加载 ${metrics.messageCount} 个聊天楼层，建议减少同时渲染的旧楼层后复测。`);
    if (metrics.domCount > 12000) advice.push(`页面共有 ${numberFormat.format(metrics.domCount)} 个 DOM 节点，建议检查长聊天、内嵌页面及重复渲染的扩展界面。`);
    if (metrics.memory && metrics.memory.used / metrics.memory.limit > 0.8) advice.push("JS 堆内存占用已超过当前上限的 80%，建议刷新页面并检查重复定时器或未释放的元素。");
    if (!advice.length) {
      advice.push("本次未发现明显异常，当前样本下运行状态良好。");
      advice.push("若仍能感到卡顿，可在生成回复或快速滚动聊天时再测一次。");
    }
    return advice;
  }
  function levelOf(score) {
    if (score >= 85) return { text: "运行流畅", type: "good", color: "#8bd8c2" };
    if (score >= 65) return { text: "轻微卡顿", type: "warn", color: "#e9bf7a" };
    return { text: "卡顿明显", type: "bad", color: "#ef949c" };
  }
  function paintReport(report) {
    const level = levelOf(report.score);
    const advice = buildAdvice(report);
    elements.score.textContent = report.score;
    elements.scoreRing.style.setProperty("--mv-angle", `${report.score * 3.6}deg`);
    elements.scoreRing.style.setProperty("--mv-ring", level.color);
    elements.scoreCaption.textContent = level.text;
    elements.progressBar.style.width = "100%";
    setBadge(level.text, level.type);
    elements.p95Detail.textContent = `${report.p95.toFixed(1)} ms`;
    elements.maxFrameDetail.textContent = `${report.maxFrame.toFixed(1)} ms`;
    elements.blockingDetail.textContent = supportsLongTasks ? `${report.totalBlocking.toFixed(0)} ms` : "不支持";
    elements.maxTaskDetail.textContent = supportsLongTasks ? `${report.maxTask.toFixed(0)} ms` : "不支持";
    elements.slowFrameDetail.textContent = `${report.slowFrames} / ${report.frameCount} 帧`;
    elements.durationDetail.textContent = `${(report.elapsed / 1000).toFixed(1)} 秒`;
    elements.fpsValue.textContent = report.fps ? report.fps.toFixed(0) : "—";
    elements.fpsNote.textContent = `95% ${report.p95.toFixed(1)} ms`;
    elements.taskValue.textContent = supportsLongTasks ? report.taskCount : "—";
    elements.taskNote.textContent = supportsLongTasks ? `阻塞 ${report.totalBlocking.toFixed(0)} ms` : "浏览器不支持";
    elements.delayValue.textContent = report.averageDelay.toFixed(1);
    elements.delayNote.textContent = `峰值 ${report.maxDelay.toFixed(0)} ms`;
    elements.domValue.textContent = numberFormat.format(report.domCount);
    elements.domNote.textContent = report.messageCount ? `聊天 ${report.messageCount} 层` : "未检测到聊天";
    elements.adviceList.replaceChildren(...advice.map((text) => { const li = document.createElement("li"); li.textContent = text; return li; }));
  }
  function finishTest() {
    state.running = false; stopSamplers(); refreshEnvironment();
    const metrics = getMetrics();
    if (!metrics.frameCount) { cancelTest("未采集到有效样本，请保持页面可见"); return; }
    const score = calculateScore(metrics);
    state.report = { ...metrics, score, level: levelOf(score).text, browser: getBrowser(), createdAt: new Date().toLocaleString("zh-CN") };
    cache.report = state.report;
    paintReport(state.report);
    resetControls(); updateReportSummary(); shell.toast("自检完成，检测报告已更新");
  }
  function cancelTest(message = "已取消本次检测") {
    state.running = false; stopSamplers(); resetControls();
    elements.buttonText.textContent = "开始自检";
    elements.score.textContent = "—";
    elements.scoreRing.style.setProperty("--mv-angle", "0deg");
    elements.scoreCaption.textContent = message;
    elements.progressTrack.hidden = true;
    setBadge("等待检测");
    ["fpsValue", "taskValue", "delayValue", "domValue"].forEach((key) => { elements[key].textContent = "—"; });
    elements.fpsNote.textContent = "动画帧间隔"; elements.taskNote.textContent = "超过 50 ms";
    elements.delayNote.textContent = "平均响应延迟"; elements.domNote.textContent = "当前页面 DOM";
    updateReportSummary();
  }

  function updateCardUI() {
    const card = state.card;
    elements.cardOpenInfo.textContent = card.lastResult ? `${formatDuration(card.lastResult.duration)} · ${card.lastResult.name}` : "尚未记录";
    if (card.active) {
      elements.cardTimingButton.textContent = "取消开卡计时";
      elements.cardBadge.textContent = "正在计时";
      elements.cardBadge.className = "mv-badge running";
    } else if (card.armed) {
      elements.cardTimingButton.textContent = "取消记录";
      elements.cardBadge.textContent = "等待选卡";
      elements.cardBadge.className = "mv-badge warn";
    } else {
      elements.cardTimingButton.textContent = "记录下一次开卡";
      elements.cardBadge.textContent = "自动读取";
      elements.cardBadge.className = "mv-badge";
    }
    updateReportSummary();
  }
  function clearCardSamplers() {
    clearTimeout(state.card.timeout); clearTimeout(state.card.debounce); state.card.observer?.disconnect(); state.card.observer = null;
  }
  function armCardTiming() {
    if (state.card.armed || state.card.active) {
      clearCardSamplers(); state.card.armed = false; state.card.active = false; updateCardUI(); return;
    }
    state.card.armed = true; updateCardUI(); shell.close(); shell.toast("请点击一张角色卡开始计时");
  }
  function beginCardTiming(target) {
    state.card.armed = false; state.card.active = true; state.card.startedAt = performance.now();
    state.card.name = target.querySelector(".character_name")?.textContent?.trim() || target.getAttribute("title") || "当前角色卡";
    state.card.signature = getChatSignature();
    clearCardSamplers();
    state.card.timeout = window.setTimeout(() => {
      clearCardSamplers(); state.card.active = false; updateCardUI(); shell.toast("开卡计时超时，未检测到聊天切换");
    }, 30000);
    const chat = document.getElementById("chat");
    if (chat) {
      state.card.observer = new MutationObserver(() => {
        if (!state.card.active || getChatSignature() === state.card.signature) return;
        clearTimeout(state.card.debounce);
        state.card.debounce = window.setTimeout(() => finishCardTiming("聊天 DOM 变化"), 350);
      });
      state.card.observer.observe(chat, { childList: true, subtree: true, characterData: true });
    }
    updateCardUI();
  }
  function finishCardTiming(source) {
    if (!state.card.active) return;
    clearCardSamplers();
    const duration = performance.now() - state.card.startedAt;
    state.card.active = false;
    state.card.lastResult = { name: state.card.name, duration, source, createdAt: new Date().toLocaleString("zh-CN") };
    cache.cardResult = state.card.lastResult;
    updateCardUI(); shell.open(); shell.toast(`开卡耗时 ${formatDuration(duration)}`);
  }

  function updateReportSummary() {
    const performanceText = state.report ? `${state.report.score} 分 · ${state.report.level}` : "流畅度未检测";
    const cardText = state.card.lastResult ? `开卡 ${formatDuration(state.card.lastResult.duration)}` : "开卡未记录";
    elements.reportSummary.textContent = `${performanceText}；${cardText}。报告包含启动、环境、详细指标和排查建议。`;
  }
  function collectExtensionResources() {
    const groups = new Map();
    for (const entry of performance.getEntriesByType("resource")) {
      const match = entry.name.match(/\/scripts\/extensions\/(?:third-party\/)?([^/]+)\//);
      if (!match) continue;
      let name;
      try { name = decodeURIComponent(match[1]); } catch { name = match[1]; }
      if (!groups.has(name)) groups.set(name, { name, count: 0, totalMs: 0, resources: [] });
      const group = groups.get(name);
      group.count += 1;
      group.totalMs += entry.duration;
      group.resources.push({ file: entry.name.split("/").pop()?.split("?")[0] || entry.name, url: entry.name, duration: Math.round(entry.duration), size: entry.transferSize || 0 });
    }
    return [...groups.values()].map((g) => ({ ...g, totalMs: Math.round(g.totalMs), resources: g.resources.sort((a, b) => b.duration - a.duration) })).sort((a, b) => b.totalMs - a.totalMs);
  }
  function startStartupTest() {
    try { localStorage.setItem(STARTUP_TEST_KEY, JSON.stringify({ active: true, startedAt: Date.now() })); }
    catch { shell.toast("无法写入本地存储，启动检测不可用"); return; }
    shell.toast("即将刷新酒馆，刷新后自动显示启动结果");
    setTimeout(() => location.reload(), 600);
  }
  function createUserReport() {
    const startup = state.startup.appReady ?? state.startup.loaded;
    const card = state.card.lastResult;
    const groups = collectExtensionResources();
    const lines = ["【酒馆体检结果 · 通俗版】", `生成时间：${new Date().toLocaleString("zh-CN")}`, ""];
    lines.push("一、酒馆启动");
    if (startup != null) {
      lines.push(`启动用了 ${formatDuration(startup)}。`);
      lines.push(startup > 10000 ? "评价：偏慢（超过 10 秒）。" : startup > 5000 ? "评价：一般（5~10 秒）。" : "评价：正常。");
    } else lines.push("本次未测到启动耗时，可点“开始启动检测”。");
    lines.push("", "二、打开角色卡");
    lines.push(card ? `打开「${card.name}」用了 ${formatDuration(card.duration)}。` : "还没记录开卡。");
    lines.push("", "三、运行流畅度");
    lines.push(state.report ? `评分 ${state.report.score}/100（${state.report.level}）。` : "还没做流畅度自检。");
    lines.push("", "四、各扩展加载情况（按耗时从高到低）");
    if (!groups.length) lines.push("没抓到扩展加载记录，可能走了缓存，建议做一次启动检测。");
    else groups.slice(0, 12).forEach((g, i) => lines.push(`${i + 1}. ${g.name}：${formatDuration(g.totalMs)}，共 ${g.count} 个文件`));
    lines.push("", "五、给你的建议");
    const advice = state.report ? buildAdvice(state.report) : buildTimingAdvice();
    if (advice.length) lines.push(...advice.map((a) => `· ${a}`));
    else lines.push("· 本次未发现明显问题，启动和运行都在正常范围。");
    if (groups.length && groups[0].totalMs > 1000) lines.push(`· 「${groups[0].name}」加载最慢，若不需要可先在扩展页停用它再测一次启动。`);
    lines.push("", "说明：这里统计的是各扩展“文件加载”耗时；某扩展的代码执行是否卡顿，浏览器无法直接归属，需停用它后对比启动来判断。");
    return lines.join("\n");
  }
  function createReport() {
    const report = state.report;
    const startup = state.startup;
    const card = state.card.lastResult;
    const lines = [
      "【藏宝阁 · 酒馆卡顿自检报告】", `报告时间：${new Date().toLocaleString("zh-CN")}`, "",
      "一、启动与角色卡",
      `酒馆 APP_READY：${startup.appReady !== null ? formatDuration(startup.appReady) : "未捕获"}`,
      `页面 DOM 就绪：${formatDuration(startup.domReady)}`,
      `页面 load：${formatDuration(startup.loaded)}`,
      `最近开卡：${card ? `${card.name}，${formatDuration(card.duration)}（${card.source}）` : "未记录"}`, "",
      "二、运行环境",
      `浏览器：${getBrowser()}`,
      `逻辑处理器：${navigator.hardwareConcurrency || "未提供"} 线程`,
      `JS 堆内存：${getMemory() ? `${getMemory().used.toFixed(0)} / ${getMemory().limit.toFixed(0)} MB` : "浏览器未提供"}`, "",
      "三、流畅度自检"
    ];
    if (!report) {
      lines.push("尚未运行流畅度自检。");
    } else {
      lines.push(
        `检测时间：${report.createdAt}`, `综合评分：${report.score}/100（${report.level}）`,
        `采样时长：${(report.elapsed / 1000).toFixed(1)} 秒`, `平均帧率：${report.fps.toFixed(1)} FPS`,
        `95% 帧间隔：${report.p95.toFixed(1)} ms`, `最长帧：${report.maxFrame.toFixed(1)} ms`,
        `长任务：${supportsLongTasks ? `${report.taskCount} 次，累计 ${report.totalBlocking.toFixed(0)} ms` : "浏览器不支持"}`,
        `主线程平均 / 峰值延迟：${report.averageDelay.toFixed(1)} / ${report.maxDelay.toFixed(0)} ms`,
        `DOM 节点：${report.domCount} 个`, `聊天楼层：${report.messageCount} 层`
      );
    }
    lines.push("", "四、扩展资源加载明细（resource timing，按总耗时排序）");
    const extGroups = collectExtensionResources();
    if (!extGroups.length) {
      lines.push("未捕获扩展资源记录（可能全部命中缓存）。");
    } else {
      extGroups.forEach((g) => {
        lines.push(`${g.name}: 共 ${g.count} 个文件，总耗时 ${g.totalMs} ms`);
        g.resources.forEach((r) => lines.push(`  - ${r.file}: ${r.duration} ms, ${r.size} B`));
      });
    }
    lines.push("", "五、排查建议");
    const advice = report ? buildAdvice(report) : buildTimingAdvice();
    lines.push(...(advice.length ? advice.map((text, index) => `${index + 1}. ${text}`) : ["暂无异常建议；可完成一次流畅度自检获得更多数据。"]));
    lines.push("", "说明：启动和开卡耗时受缓存、设备与扩展影响；DOM 变化计时为估算，建议多次复测对比。");
    return lines.join("\n");
  }
  function currentReportText() { return state.reportTab === "ai" ? createReport() : createUserReport(); }
  function renderReport() {
    elements.reportPreview.textContent = currentReportText();
    elements.reportTabUser.classList.toggle("active", state.reportTab === "user");
    elements.reportTabAi.classList.toggle("active", state.reportTab === "ai");
  }
  function setReportTab(tab) { state.reportTab = tab; renderReport(); }
  function openReport() { renderReport(); elements.reportLayer.hidden = false; }
  function closeReport() { elements.reportLayer.hidden = true; }
  function downloadReport() {
    const blob = new Blob([currentReportText()], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = `藏宝阁-检测报告-${new Date().toISOString().slice(0, 10)}.txt`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); shell.toast("检测报告已生成");
  }
  async function copyReport() {
    const report = currentReportText();
    try { await navigator.clipboard.writeText(report); shell.toast("诊断报告已复制"); }
    catch {
      const textarea = document.createElement("textarea"); textarea.value = report; textarea.style.position = "fixed"; textarea.style.opacity = "0";
      document.body.appendChild(textarea); textarea.select(); const copied = document.execCommand("copy"); textarea.remove();
      shell.toast(copied ? "诊断报告已复制" : "复制失败，请检查浏览器权限");
    }
  }

  const onCardPick = (event) => {
    if (!state.card.armed) return;
    const target = event.target.closest?.(".character_select, .character-card, [data-chid]");
    if (target) beginCardTiming(target);
  };
  const onVisibilityChange = () => {
    if (!state.running) return;
    state.lastFrame = null; state.lastLagTick = performance.now();
    elements.scoreCaption.textContent = document.hidden ? "后台已暂停帧采样" : "已恢复采样";
  };
  const onPageHide = () => { if (state.running) stopSamplers(); clearCardSamplers(); };
  const onKeydown = (event) => { if (event.key === "Escape" && !elements.reportLayer.hidden) closeReport(); };

  elements.startButton.addEventListener("click", () => state.running ? cancelTest() : startTest());
  elements.cardTimingButton.addEventListener("click", armCardTiming);
  elements.startupTestButton.addEventListener("click", startStartupTest);
  elements.reportTabUser.addEventListener("click", () => setReportTab("user"));
  elements.reportTabAi.addEventListener("click", () => setReportTab("ai"));
  elements.viewReportButton.addEventListener("click", openReport);
  elements.closeReportButton.addEventListener("click", closeReport);
  elements.reportLayer.addEventListener("click", (event) => { if (event.target === elements.reportLayer) closeReport(); });
  elements.copyButton.addEventListener("click", copyReport);
  elements.downloadButton.addEventListener("click", downloadReport);
  document.addEventListener("click", onCardPick, true);
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("pagehide", onPageHide);
  window.addEventListener("keydown", onKeydown);

  const onLoad = () => readNavigationTiming();

  refreshEnvironment();
  readNavigationTiming();
  if (document.readyState !== "complete") window.addEventListener("load", onLoad, { once: true });
  if (state.report) {
    paintReport(state.report);
    elements.progressTrack.hidden = false;
    elements.buttonText.textContent = "重新自检";
  }
  updateCardUI();
  updateReportSummary();
  void connectTavernEvents();

  return {
    dispose() {
      state.running = false;
      stopSamplers();
      clearCardSamplers();
      window.removeEventListener("load", onLoad);
      unsubscribers.forEach((unsubscribe) => unsubscribe());
      document.removeEventListener("click", onCardPick, true);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("keydown", onKeydown);
      style.remove();
      root.remove();
    },
  };
}
