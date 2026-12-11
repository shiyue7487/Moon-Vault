const DISPLAY_NAME = "月馆藏宝阁Moon Vault";
const EXTENSION_ID = "third-party/Moon-Vault";
const CONTROLS_ID = "moon-vault-extension-entry";
const ENTRY_KEY = "moon-vault.entries.v1";
const DEFAULT_ENTRIES = { fab: true, quickReply: false, wand: false };
const STARTUP_TEST_KEY = "moonVault.startupTest";
const STARTUP_RESULT_KEY = "moonVault.startupResult";
let mountPromise = null;
let controlsObserver = null;

function readEntries() {
  try {
    return { ...DEFAULT_ENTRIES, ...JSON.parse(localStorage.getItem(ENTRY_KEY) || "null") };
  } catch {
    return { ...DEFAULT_ENTRIES };
  }
}

function writeEntries(entries) {
  try {
    localStorage.setItem(ENTRY_KEY, JSON.stringify(entries));
  } catch {
    /* 存储不可用时仅本次生效 */
  }
  if (typeof globalThis.__moonVaultApplyEntries === "function") {
    globalThis.__moonVaultApplyEntries(entries);
  }
  window.dispatchEvent(new CustomEvent("moon-vault:entries", { detail: entries }));
}

function setExtensionStatus(message, isError = false) {
  const status = document.querySelector(`#${CONTROLS_ID} .moon-vault-update-status`);
  if (!status) return;
  status.textContent = message;
  status.style.color = isError ? "#ef949c" : "";
}

async function openFromExtensionPage(button) {
  button.disabled = true;
  setExtensionStatus("正在打开面板…");
  try {
    await mountMoonVault();
    const stage = document.getElementById("mvStage");
    if (!stage) throw new Error("面板尚未挂载，请查看浏览器控制台。");
    stage.hidden = false;
    setExtensionStatus("面板已打开。");
  } catch (error) {
    console.error("[Moon Vault] 打开面板失败。", error);
    setExtensionStatus(`打开失败：${error.message}`, true);
  } finally {
    button.disabled = false;
  }
}

async function updateMoonVault(button) {
  button.disabled = true;
  button.textContent = "正在检查…";
  setExtensionStatus("正在连接酒馆更新服务，请稍候…");
  try {
    const [{ getRequestHeaders }, { extensionTypes }] = await Promise.all([
      import("/script.js"),
      import("/scripts/extensions.js"),
    ]);
    const response = await fetch("/api/extensions/update", {
      method: "POST",
      headers: getRequestHeaders(),
      body: JSON.stringify({
        extensionName: EXTENSION_ID.replace("third-party", ""),
        global: extensionTypes[EXTENSION_ID] === "global",
      }),
    });
    if (!response.ok) throw new Error(await response.text() || `HTTP ${response.status}`);

    const data = await response.json();
    if (data.isUpToDate) {
      setExtensionStatus("已是最新版本，无需更新。");
      globalThis.toastr?.success?.("月馆藏宝阁已是最新版本");
    } else {
      const commit = data.shortCommitHash ? `（${data.shortCommitHash}）` : "";
      setExtensionStatus(`更新成功${commit}，即将刷新页面…`);
      globalThis.toastr?.success?.("月馆藏宝阁更新成功，刷新后生效");
      setTimeout(() => location.reload(), 1000);
    }
  } catch (error) {
    console.error("[Moon Vault] 更新失败。", error);
    setExtensionStatus(`更新失败：${error.message}`, true);
    globalThis.toastr?.error?.(error.message, "月馆藏宝阁更新失败");
  } finally {
    button.disabled = false;
    button.textContent = "检查并更新";
  }
}

function ensureExtensionControls() {
  const host = document.getElementById("extensions_settings2") || document.getElementById("extensions_settings");
  if (!host || document.getElementById(CONTROLS_ID)) return;

  const section = document.createElement("div");
  section.id = CONTROLS_ID;
  section.className = "inline-drawer";

  const head = document.createElement("div");
  head.className = "inline-drawer-toggle inline-drawer-header";
  const title = document.createElement("b");
  title.textContent = DISPLAY_NAME;
  head.appendChild(title);

  const content = document.createElement("div");
  content.className = "inline-drawer-content";
  content.style.display = "block";

  const openButton = document.createElement("button");
  openButton.type = "button";
  openButton.className = "menu_button moon-vault-external-entry";
  openButton.dataset.moonVaultOpen = "true";
  openButton.textContent = "打开月馆藏宝阁";
  openButton.addEventListener("click", () => openFromExtensionPage(openButton));

  const updateButton = document.createElement("button");
  updateButton.type = "button";
  updateButton.className = "menu_button moon-vault-external-entry";
  updateButton.dataset.moonVaultUpdate = "true";
  updateButton.textContent = "检查并更新";
  updateButton.addEventListener("click", () => updateMoonVault(updateButton));

  const status = document.createElement("div");
  status.className = "moon-vault-update-status";
  status.style.cssText = "margin: 6px 4px; font-size: 0.85em; line-height: 1.5; opacity: 0.75;";
  status.textContent = "可打开面板，或从公开仓库检查并安装更新。";

  const entriesRow = document.createElement("div");
  entriesRow.style.cssText = "margin: 10px 4px 4px; display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 0.9em;";
  const entriesTitle = document.createElement("div");
  entriesTitle.textContent = "打开方式";
  entriesTitle.style.cssText = "width: 100%; margin-bottom: 2px; opacity: 0.75;";
  entriesRow.appendChild(entriesTitle);

  const current = readEntries();
  [
    ["fab", "悬浮球"],
    ["quickReply", "快捷回复"],
    ["wand", "魔法棒"],
  ].forEach(([key, label]) => {
    const wrapper = document.createElement("label");
    wrapper.style.cssText = "display: inline-flex; align-items: center; gap: 6px; cursor: pointer;";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.dataset.moonVaultEntry = key;
    input.checked = Boolean(current[key]);
    input.addEventListener("change", () => {
      const entries = readEntries();
      entries[key] = input.checked;
      writeEntries(entries);
      setExtensionStatus(`已${input.checked ? "开启" : "关闭"}${label}入口。`);
    });
    const text = document.createElement("span");
    text.textContent = label;
    wrapper.append(input, text);
    entriesRow.appendChild(wrapper);
  });

  const entriesNote = document.createElement("div");
  entriesNote.style.cssText = "width: 100%; margin-top: 2px; font-size: 0.85em; opacity: 0.6; line-height: 1.5;";
  entriesNote.textContent = "三项都能关。关掉后可用上方的“打开月馆藏宝阁”按钮进入。";
  entriesRow.appendChild(entriesNote);

  const actionRow = document.createElement("div");
  actionRow.style.cssText = "display: flex; gap: 6px; margin: 4px;";
  [openButton, updateButton].forEach((button) => {
    button.style.width = "auto";
    button.style.flex = "0 0 auto";
    button.style.padding = "0 12px";
    actionRow.appendChild(button);
  });

  content.append(actionRow, status, entriesRow);
  section.append(head, content);
  host.appendChild(section);
  controlsObserver?.disconnect();
  controlsObserver = null;
}

function watchExtensionControls() {
  ensureExtensionControls();
  if (document.getElementById(CONTROLS_ID) || controlsObserver) return;
  controlsObserver = new MutationObserver(ensureExtensionControls);
  controlsObserver.observe(document.body, { childList: true, subtree: true });
}

async function completeStartupTest() {
  let flag = null;
  try { flag = JSON.parse(localStorage.getItem(STARTUP_TEST_KEY) || "null"); } catch { flag = null; }
  if (!flag?.active) return;

  const startupMs = Math.round(globalThis.__moonVaultAppReady ?? performance.now());
  const result = {
    startupMs,
    startedAt: flag.startedAt,
    finishedAt: Date.now(),
    userAgent: navigator.userAgent,
  };
  globalThis.__moonVaultStartupTestResult = result;
  try {
    localStorage.setItem(STARTUP_RESULT_KEY, JSON.stringify(result));
    localStorage.removeItem(STARTUP_TEST_KEY);
  } catch { /* 存储不可用时仅保留内存结果 */ }

  try {
    await mountMoonVault();
    const stage = document.getElementById("mvStage");
    if (stage) stage.hidden = false;
  } catch (error) {
    console.error("[Moon Vault] 启动检测结果面板打开失败。", error);
  }
}

async function captureTavernStartup() {
  try {
    const { eventSource, event_types } = await import("/script.js");
    eventSource.on(event_types.APP_READY, () => {
      if (globalThis.__moonVaultAppReady === undefined) {
        globalThis.__moonVaultAppReady = performance.now();
      }
      void completeStartupTest();
    });
  } catch (error) {
    console.warn("[Moon Vault] 无法订阅酒馆启动事件，将使用页面导航计时。", error);
  }
}

async function mountMoonVault() {
  const existingRoot = document.getElementById("moon-vault-root");
  if (existingRoot) return existingRoot;
  if (mountPromise) return mountPromise;

  mountPromise = (async () => {
    await captureTavernStartup();

    const response = await fetch(new URL("../index.html", import.meta.url), { cache: "no-cache" });
    if (!response.ok) throw new Error(`界面文件读取失败：HTTP ${response.status}`);

    const documentFragment = new DOMParser().parseFromString(await response.text(), "text/html");
    const sourceRoot = documentFragment.getElementById("moon-vault-root");
    const sourceStyle = documentFragment.querySelector("style");
    const sourceScript = documentFragment.querySelector("script");
    if (!sourceRoot || !sourceStyle || !sourceScript) throw new Error("界面文件结构不完整。");

    const style = document.createElement("style");
    style.dataset.moonVault = "style";
    style.textContent = sourceStyle.textContent;
    document.head.appendChild(style);

    const root = document.importNode(sourceRoot, true);
    document.body.appendChild(root);

    const runtime = document.createElement("script");
    runtime.dataset.moonVault = "runtime";
    runtime.textContent = sourceScript.textContent;
    document.body.appendChild(runtime);
    runtime.remove();
    return root;
  })();

  try {
    return await mountPromise;
  } catch (error) {
    mountPromise = null;
    document.getElementById("moon-vault-root")?.remove();
    document.querySelector('style[data-moon-vault="style"]')?.remove();
    console.error("[Moon Vault] 扩展加载失败。", error);
    throw error;
  }
}

function initializeMoonVault() {
  try { performance.setResourceTimingBufferSize?.(2000); } catch { /* 浏览器不支持时忽略 */ }
  watchExtensionControls();
  void mountMoonVault().catch((error) => setExtensionStatus(`面板加载失败：${error.message}`, true));
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeMoonVault, { once: true });
} else {
  initializeMoonVault();
}
