export const id = "stcc";

const API = "/api/plugins/stcc";
const SELF_SUFFIX = "Moon-Vault";

const state = {
  entries: [],
  issues: [],
  suggestedOrder: [],
  backups: [],
  expanded: new Set(),
  query: "",
  filter: "all",
  // serverState: checking | full | missing | broken | preview
  serverState: "checking",
  serverVersion: "",
  serverAutoUpdate: null,
  analyzing: false,
};

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[character]));
}

function typeLabel(type) {
  if (type === "global") return "全局";
  if (type === "system") return "系统";
  return "本地";
}

export async function mount({ container, shell }) {
  const response = await fetch(new URL("./view.html", import.meta.url), { cache: "no-cache" });
  if (!response.ok) throw new Error(`界面文件读取失败：HTTP ${response.status}`);

  const source = new DOMParser().parseFromString(await response.text(), "text/html");
  const sourceStyle = source.querySelector("style");
  const sourceRoot = source.getElementById("stccRoot");
  if (!sourceStyle || !sourceRoot) throw new Error("STCC 界面结构不完整。");

  const style = document.createElement("style");
  style.dataset.moonVaultModuleStyle = id;
  style.textContent = sourceStyle.textContent;
  document.head.appendChild(style);

  container.appendChild(document.importNode(sourceRoot, true));
  const root = container.querySelector("#stccRoot");
  const byId = (elementId) => root.querySelector(`#${elementId}`);
  const elements = {
    serverBadge: byId("serverBadge"), serverNote: byId("serverNote"), counts: byId("counts"),
    setupCard: byId("setupCard"), setupBadge: byId("setupBadge"), setupIntro: byId("setupIntro"), setupCauses: byId("setupCauses"),
    recheckButton: byId("recheckButton"), setupNote: byId("setupNote"),
    search: byId("search"), filters: byId("filters"), list: byId("list"), listBadge: byId("listBadge"),
    issueBadge: byId("issueBadge"), issues: byId("issues"), analyzeButton: byId("analyzeButton"), preview: byId("preview"),
    backupBadge: byId("backupBadge"), backups: byId("backups"),
    exportButton: byId("exportButton"), footNote: byId("footNote"),
  };

  let tavern = null;

  async function getRequestHeaders() {
    try {
      const script = await import("/script.js");
      return script.getRequestHeaders();
    } catch {
      return { "Content-Type": "application/json" };
    }
  }

  async function apiFetch(path, options = {}) {
    const headers = await getRequestHeaders();
    let response;
    try {
      response = await fetch(`${API}${path}`, { ...options, headers: { ...headers, ...(options.headers || {}) } });
    } catch (error) {
      const networkError = new Error("网络请求失败");
      networkError.status = 0;
      networkError.cause = error;
      throw networkError;
    }
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = null; }
    if (!response.ok) {
      const error = new Error(text || `HTTP ${response.status}`);
      error.status = response.status;
      error.json = json;
      throw error;
    }
    if (!json) {
      const error = new Error("返回内容不是 JSON");
      error.status = response.status;
      throw error;
    }
    return json;
  }

  /**
   * 探测服务端插件状态。分四种结果，对应界面的四种显示。
   */
  async function probeServer() {
    if (location.protocol === "file:") return { state: "preview" };
    try {
      const data = await apiFetch("/status");
      if (data && typeof data.version === "string" && data.version) {
        return { state: "full", data };
      }
      return { state: "broken", data };
    } catch (error) {
      return { state: "missing", status: error.status, message: error.message };
    }
  }

  async function loadTavern() {
    if (tavern) return tavern;
    try {
      tavern = await import("/scripts/extensions.js");
    } catch {
      tavern = null;
    }
    return tavern;
  }

  function clientEntries(extensionsApi) {
    const names = [...(extensionsApi?.extensionNames || [])];
    const types = extensionsApi?.extensionTypes || {};
    const disabled = extensionsApi?.extension_settings?.disabledExtensions || [];
    return names.map((key) => {
      let manifest = {};
      try {
        manifest = extensionsApi.getExtensionManifest?.(key) || {};
      } catch {
        manifest = {};
      }
      return {
        key,
        dir: key.split("/").pop(),
        name: manifest.display_name || key.split("/").pop(),
        version: manifest.version || "",
        author: manifest.author || "",
        type: types[key] || "local",
        enabled: !disabled.includes(key),
        loadingOrder: Number.isFinite(Number(manifest.loading_order)) ? Number(manifest.loading_order) : null,
        dependencies: Array.isArray(manifest.dependencies) ? manifest.dependencies.map(String) : [],
        path: "",
        manifestError: null,
        source: "client",
      };
    });
  }

  function mergeEntries(serverList) {
    const extensionsApi = tavern;
    const disabled = extensionsApi?.extension_settings?.disabledExtensions || [];
    const map = new Map(clientEntries(extensionsApi).map((item) => [item.key, item]));
    for (const item of serverList) {
      const existing = map.get(item.key);
      if (existing) {
        map.set(item.key, {
          ...existing,
          ...item,
          enabled: !disabled.includes(item.key),
          source: "server",
        });
      } else {
        map.set(item.key, { ...item, enabled: !disabled.includes(item.key), source: "server" });
      }
    }
    state.entries = [...map.values()].sort((a, b) => {
      const ao = a.loadingOrder === null ? Number.MAX_SAFE_INTEGER : a.loadingOrder;
      const bo = b.loadingOrder === null ? Number.MAX_SAFE_INTEGER : b.loadingOrder;
      return ao - bo || String(a.name).localeCompare(String(b.name), "zh-CN");
    });
  }

  function analyze() {
    const byKey = new Map(state.entries.map((item) => [item.key, item]));
    const byDir = new Map(state.entries.map((item) => [item.dir, item]));
    const normalize = (name) => byKey.get(name) || byDir.get(name) || byKey.get(`third-party/${name}`) || null;
    const issues = [];
    const graph = new Map();

    for (const item of state.entries) {
      if (item.manifestError) {
        issues.push({ level: "error", type: "manifest", message: `${item.name}：${item.manifestError}` });
      }
      const deps = [];
      for (const dep of item.dependencies) {
        const found = normalize(dep);
        if (!found) {
          issues.push({ level: "error", type: "missing-dependency", message: `${item.name} 依赖的「${dep}」没有安装` });
          continue;
        }
        if (!found.enabled) {
          issues.push({ level: "warn", type: "disabled-dependency", message: `${item.name} 依赖的「${found.name}」已被停用，酒馆会跳过加载` });
        }
        if (item.loadingOrder !== null && found.loadingOrder !== null && found.loadingOrder > item.loadingOrder) {
          issues.push({ level: "warn", type: "order-conflict", message: `${item.name}（顺序 ${item.loadingOrder}）比它依赖的「${found.name}」（顺序 ${found.loadingOrder}）先加载` });
        }
        deps.push(found.key);
      }
      graph.set(item.key, deps);
    }

    const { order, cycles } = topologicalOrder(graph);
    for (const cycle of cycles) {
      issues.push({ level: "error", type: "cycle", message: `循环依赖：${cycle.join(" → ")}` });
    }

    state.issues = issues;
    state.suggestedOrder = order;
    return { order, cycles };
  }

  function topologicalOrder(graph) {
    const visited = new Map();
    const order = [];
    const cycles = [];
    const stack = [];
    const visit = (key) => {
      const mark = visited.get(key);
      if (mark === "done") return;
      if (mark === "visiting") {
        const start = stack.indexOf(key);
        cycles.push([...stack.slice(start), key]);
        return;
      }
      visited.set(key, "visiting");
      stack.push(key);
      for (const dep of graph.get(key) || []) {
        if (graph.has(dep)) visit(dep);
      }
      stack.pop();
      visited.set(key, "done");
      order.push(key);
    };
    const sorted = [...state.entries].sort((a, b) => {
      const ao = a.loadingOrder === null ? Number.MAX_SAFE_INTEGER : a.loadingOrder;
      const bo = b.loadingOrder === null ? Number.MAX_SAFE_INTEGER : b.loadingOrder;
      return ao - bo || String(a.name).localeCompare(String(b.name), "zh-CN");
    });
    for (const item of sorted) visit(item.key);
    return { order, cycles };
  }

  function renderCounts() {
    const total = state.entries.length;
    const enabled = state.entries.filter((item) => item.enabled).length;
    const broken = state.entries.filter((item) => item.manifestError).length;
    elements.counts.replaceChildren(
      Object.assign(document.createElement("span"), { className: "mv-badge", textContent: `共 ${total} 个` }),
      Object.assign(document.createElement("span"), { className: "mv-badge good", textContent: `启用 ${enabled}` }),
      Object.assign(document.createElement("span"), { className: "mv-badge", textContent: `停用 ${total - enabled}` }),
      Object.assign(document.createElement("span"), { className: broken ? "mv-badge bad" : "mv-badge", textContent: `异常 ${broken}` }),
    );
  }

  function renderServer() {
    const full = state.serverState === "full";
    elements.setupCard.hidden = !(state.serverState === "missing" || state.serverState === "broken");

    if (full) {
      elements.serverBadge.textContent = `已连接 ${state.serverVersion}`;
      elements.serverBadge.className = "mv-badge good";
      const autoUpdateText = state.serverAutoUpdate === null
        ? ""
        : state.serverAutoUpdate
          ? "插件更新：酒馆每次启动自动拉取最新版。"
          : "插件更新：自动更新已关闭（enableServerPluginsAutoUpdate: false），需要更新时重跑安装脚本。";
      elements.serverNote.textContent = `服务端插件已就绪：可以改写 loading_order、备份和恢复 manifest。${autoUpdateText}`;
      return;
    }

    if (state.serverState === "preview") {
      elements.serverBadge.textContent = "独立预览";
      elements.serverBadge.className = "mv-badge";
      elements.serverNote.textContent = "独立预览读不到酒馆接口，装进酒馆后才能使用。";
      return;
    }

    if (state.serverState === "broken") {
      elements.serverBadge.textContent = "接口异常";
      elements.serverBadge.className = "mv-badge bad";
      elements.setupBadge.textContent = "已安装但异常";
      elements.serverNote.textContent = "插件有响应但接口不符合预期，通常是插件版本过旧。请重跑安装脚本更新插件后重启酒馆。";
      return;
    }

    elements.serverBadge.textContent = "未连接";
    elements.serverBadge.className = "mv-badge warn";
    elements.setupBadge.textContent = "未安装";
    elements.serverNote.textContent = "纯前端模式：查看、搜索、启停都可用；改加载顺序和备份恢复需要先启用服务端插件（见下方引导）。";
  }

  function setSetupNote(message) {
    elements.setupNote.textContent = message;
  }

  function renderBackups() {
    const full = state.serverState === "full";
    if (!full) {
      elements.backupBadge.textContent = state.serverState === "preview" ? "不可用" : "未开启";
      elements.backups.innerHTML = state.serverState === "preview"
        ? '<div class="stcc-empty">装进酒馆后才能使用备份功能。</div>'
        : '<div class="stcc-empty">启用服务端插件后，这里会列出每次改动前自动生成的 manifest 备份。</div>';
      return;
    }
    elements.backupBadge.textContent = state.backups.length ? `${state.backups.length} 份` : "暂无";
    if (!state.backups.length) {
      elements.backups.innerHTML = '<div class="stcc-empty">还没有备份。改过一次加载顺序后，这里会出现可恢复的备份。</div>';
      return;
    }
    elements.backups.replaceChildren(...state.backups.slice(0, 20).map((backup) => {
      const row = document.createElement("div");
      row.className = "stcc-backup";
      const label = document.createElement("span");
      label.textContent = `${backup.key} · ${new Date(backup.createdAt).toLocaleString("zh-CN")}`;
      label.title = backup.manifestPath || "";
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "恢复";
      button.addEventListener("click", () => void restoreBackup(backup));
      row.append(label, button);
      return row;
    }));
  }

  function renderList() {
    const query = state.query.trim().toLowerCase();
    const visible = state.entries.filter((item) => {
      if (state.filter === "enabled" && !item.enabled) return false;
      if (state.filter === "disabled" && item.enabled) return false;
      if (state.filter === "deps" && !item.dependencies.length) return false;
      if (state.filter === "error" && !item.manifestError) return false;
      if (!query) return true;
      return `${item.name} ${item.dir} ${item.author} ${item.key}`.toLowerCase().includes(query);
    });

    elements.listBadge.textContent = `显示 ${visible.length} / ${state.entries.length}`;

    if (!visible.length) {
      elements.list.innerHTML = '<div class="stcc-empty">没有匹配的扩展。换个关键词或筛选条件试试。</div>';
      return;
    }

    elements.list.replaceChildren(...visible.map((item) => {
      const row = document.createElement("div");
      row.className = `stcc-row${item.enabled ? "" : " disabled"}${item.manifestError ? " error" : ""}`;

      const main = document.createElement("div");
      main.className = "stcc-row-main";

      const copy = document.createElement("div");
      copy.className = "stcc-row-copy";
      const title = document.createElement("strong");
      title.innerHTML = escapeHtml(item.name);
      if (item.key.endsWith(SELF_SUFFIX)) {
        title.insertAdjacentHTML("beforeend", ' <span class="stcc-tag self">本体</span>');
      }
      if (item.dependencies.length) {
        title.insertAdjacentHTML("beforeend", ` <span class="stcc-tag dep">依赖 ${item.dependencies.length}</span>`);
      }
      if (item.manifestError) {
        title.insertAdjacentHTML("beforeend", ' <span class="stcc-tag">manifest 异常</span>');
      }
      const meta = document.createElement("span");
      meta.textContent = [
        typeLabel(item.type),
        item.version ? `v${item.version}` : "版本未知",
        item.author || "",
        item.loadingOrder === null ? "顺序未设置" : `顺序 ${item.loadingOrder}`,
      ].filter(Boolean).join(" · ");
      copy.append(title, meta);

      const toggle = document.createElement("label");
      toggle.className = "mv-switch";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = item.enabled;
      input.addEventListener("change", () => void toggleExtension(item, input));
      const track = document.createElement("span");
      track.className = "mv-switch-track";
      toggle.append(input, track);

      main.append(copy, toggle);
      row.appendChild(main);

      if (state.expanded.has(item.key)) {
        const detail = document.createElement("div");
        detail.className = "stcc-detail";
        detail.innerHTML = [
          `<div>目录名：${escapeHtml(item.dir)}</div>`,
          item.path ? `<div>路径：${escapeHtml(item.path)}</div>` : "",
          `<div>加载顺序：${item.loadingOrder === null ? "未设置" : item.loadingOrder}</div>`,
          `<div>依赖：${item.dependencies.length ? escapeHtml(item.dependencies.join("、")) : "无"}</div>`,
          item.manifestError ? `<div>问题：${escapeHtml(item.manifestError)}</div>` : "",
        ].filter(Boolean).join("");
        row.appendChild(detail);
      }

      copy.addEventListener("click", () => {
        if (state.expanded.has(item.key)) state.expanded.delete(item.key);
        else state.expanded.add(item.key);
        renderList();
      });

      return row;
    }));
  }

  function renderIssues() {
    if (!state.issues.length && !state.suggestedOrder.length) {
      elements.issues.innerHTML = '<div class="stcc-empty">点下面的按钮检查依赖关系和加载顺序。</div>';
      elements.issueBadge.textContent = "未检查";
      elements.issueBadge.className = "mv-badge";
      return;
    }
    const errorCount = state.issues.filter((item) => item.level === "error").length;
    const warnCount = state.issues.length - errorCount;
    elements.issueBadge.textContent = state.issues.length ? `${errorCount} 个错误 · ${warnCount} 个提醒` : "没有发现问题";
    elements.issueBadge.className = `mv-badge ${errorCount ? "bad" : warnCount ? "warn" : "good"}`;

    if (!state.issues.length) {
      elements.issues.innerHTML = '<div class="stcc-issue ok">依赖关系完整，当前加载顺序没有和依赖冲突。</div>';
      return;
    }
    elements.issues.replaceChildren(...state.issues.slice(0, 30).map((issue) => {
      const node = document.createElement("div");
      node.className = `stcc-issue ${issue.level}`;
      node.textContent = issue.message;
      return node;
    }));
  }

  function renderPreview() {
    const full = state.serverState === "full";
    if (!state.suggestedOrder.length) {
      elements.preview.hidden = true;
      elements.preview.replaceChildren();
      return;
    }
    elements.preview.hidden = false;
    const byKey = new Map(state.entries.map((item) => [item.key, item]));
    const changed = state.suggestedOrder.filter((key, index) => {
      const item = byKey.get(key);
      return item && item.loadingOrder !== (index + 1) * 10;
    }).length;

    elements.preview.innerHTML = `
      <div>建议顺序（按依赖优先、同层按当前顺序）：共 ${state.suggestedOrder.length} 个，其中 ${changed} 个的 loading_order 需要调整。</div>
      <ol>${state.suggestedOrder.map((key) => `<li>${escapeHtml(byKey.get(key)?.name || key)}</li>`).join("")}</ol>
    `;

    const applyButton = document.createElement("button");
    applyButton.className = "mv-primary mv-full";
    applyButton.type = "button";
    applyButton.style.marginTop = "10px";
    applyButton.textContent = full ? `应用建议顺序（写入 ${changed} 个 manifest）` : "应用建议顺序需要先启用服务端插件";
    applyButton.disabled = !full || changed === 0;
    applyButton.addEventListener("click", () => void applyOrder());
    elements.preview.appendChild(applyButton);
  }

  async function toggleExtension(item, input) {
    const action = item.enabled ? "停用" : "启用";
    if (!window.confirm(`确定要${action}「${item.name}」吗？酒馆会刷新页面。`)) {
      input.checked = item.enabled;
      return;
    }
    input.disabled = true;
    try {
      const extensionsApi = await loadTavern();
      if (!extensionsApi) throw new Error("读不到酒馆扩展接口");
      if (item.enabled) await extensionsApi.disableExtension(item.key);
      else await extensionsApi.enableExtension(item.key);
    } catch (error) {
      input.disabled = false;
      input.checked = item.enabled;
      shell.toast(`操作失败：${error.message}`);
    }
  }

  async function applyOrder() {
    const items = state.suggestedOrder.map((key, index) => ({ key, loadingOrder: (index + 1) * 10 }));
    if (!window.confirm(`将把 ${items.length} 个扩展的 loading_order 依次改成 10、20、30……，每个改动都会先备份原 manifest。确定继续？`)) return;
    elements.preview.querySelector("button")?.setAttribute("disabled", "disabled");
    try {
      const result = await apiFetch("/extensions/order", { method: "POST", body: JSON.stringify({ items }) });
      const applied = result.applied?.length || 0;
      const failed = result.failed?.length || 0;
      shell.toast(failed ? `已写入 ${applied} 个，失败 ${failed} 个` : `已写入 ${applied} 个扩展的加载顺序`);
      await refresh({ keepAnalysis: true });
    } catch (error) {
      shell.toast(`写入失败：${error.message}`);
    }
  }

  async function restoreBackup(backup) {
    if (!window.confirm(`用 ${new Date(backup.createdAt).toLocaleString("zh-CN")} 的备份覆盖「${backup.key}」的 manifest 吗？当前内容会再备份一份。`)) return;
    try {
      await apiFetch("/backups/restore", { method: "POST", body: JSON.stringify({ id: backup.id }) });
      shell.toast("已恢复备份");
      await refresh();
    } catch (error) {
      shell.toast(`恢复失败：${error.message}`);
    }
  }

  async function refresh(options = {}) {
    const probe = await probeServer();
    const wasFull = state.serverState === "full";
    state.serverState = probe.state;
    state.serverVersion = probe.data?.version || "";
    state.serverAutoUpdate = typeof probe.data?.autoUpdate === "boolean" ? probe.data.autoUpdate : null;

    await loadTavern();
    let serverList = [];
    if (probe.state === "full") {
      try {
        const data = await apiFetch("/extensions");
        serverList = Array.isArray(data.extensions) ? data.extensions : [];
      } catch (error) {
        shell.toast(`扩展扫描失败：${error.message}`);
      }
    }
    mergeEntries(serverList);
    renderServer();
    renderCounts();
    renderList();

    if (probe.state === "full") {
      try {
        const data = await apiFetch("/backups");
        state.backups = Array.isArray(data.backups) ? data.backups : [];
      } catch {
        state.backups = [];
      }
    } else {
      state.backups = [];
    }
    renderBackups();

    if (!options.keepAnalysis) {
      state.issues = [];
      state.suggestedOrder = [];
    }
    renderIssues();
    renderPreview();

    if (!wasFull && probe.state === "full") {
      shell.toast("服务端插件已就绪，完整模式已开启");
    }
    if (options.announce) {
      shell.toast(probe.state === "full" ? "检测通过：已连接服务端插件" : "仍然没有检测到服务端插件，请按引导操作后重启酒馆");
    }
  }

  function buildReport() {
    const stateLabel = { full: "已连接", missing: "未安装", broken: "接口异常", preview: "独立预览", checking: "检测中" }[state.serverState] || state.serverState;
    const lines = ["【藏宝阁 · STCC 扩展清单】", `时间：${new Date().toLocaleString("zh-CN")}`, `服务端插件：${stateLabel}${state.serverVersion ? `（${state.serverVersion}）` : ""}`, ""];
    lines.push("一、扩展（按加载顺序）");
    for (const item of state.entries) {
      lines.push(`${item.loadingOrder === null ? "—" : item.loadingOrder}\t${item.name}\t${item.version ? `v${item.version}` : "版本未知"}\t${typeLabel(item.type)}\t${item.enabled ? "启用" : "停用"}\t${item.key}`);
    }
    lines.push("", "二、依赖与顺序问题");
    if (!state.issues.length) lines.push("未检查，或没有发现问题。");
    else state.issues.forEach((issue, index) => lines.push(`${index + 1}. [${issue.level}] ${issue.message}`));
    if (state.suggestedOrder.length) {
      const byKey = new Map(state.entries.map((item) => [item.key, item]));
      lines.push("", "三、建议加载顺序");
      state.suggestedOrder.forEach((key, index) => lines.push(`${index + 1}. ${byKey.get(key)?.name || key}`));
    }
    return lines.join("\n");
  }

  function exportReport() {
    const blob = new Blob([buildReport()], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `STCC-扩展清单-${new Date().toISOString().slice(0, 10)}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    shell.toast("扩展清单已导出");
  }

  async function copyText(text, note) {
    try {
      await navigator.clipboard.writeText(text);
      shell.toast(note || "已复制");
    } catch {
      shell.toast("复制失败，请长按命令手动复制");
    }
  }

  elements.search.addEventListener("input", () => {
    state.query = elements.search.value;
    renderList();
  });
  elements.filters.addEventListener("click", (event) => {
    const chip = event.target.closest?.("[data-filter]");
    if (!chip) return;
    state.filter = chip.dataset.filter;
    elements.filters.querySelectorAll("[data-filter]").forEach((node) => {
      node.classList.toggle("active", node === chip);
    });
    renderList();
  });
  elements.analyzeButton.addEventListener("click", () => {
    analyze();
    renderIssues();
    renderPreview();
    shell.toast(state.issues.length ? `发现 ${state.issues.length} 个需要关注的点` : "依赖与顺序没有发现问题");
  });
  elements.exportButton.addEventListener("click", exportReport);
  elements.recheckButton.addEventListener("click", () => void refresh({ announce: true, keepAnalysis: true }));
  root.querySelectorAll(".stcc-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      root.querySelectorAll(".stcc-tab").forEach((node) => {
        node.classList.toggle("active", node === tab);
      });
      root.querySelectorAll(".stcc-panel").forEach((panel) => {
        panel.hidden = panel.dataset.panel !== tab.dataset.platform;
      });
    });
  });
  root.querySelectorAll(".stcc-copy").forEach((button) => {
    button.addEventListener("click", () => {
      const row = button.closest(".stcc-cmd-row");
      const command = row?.querySelector(".stcc-cmd")?.textContent || "";
      void copyText(command);
    });
  });

  await refresh();

  return {
    dispose() {
      style.remove();
      root.remove();
    },
  };
}
