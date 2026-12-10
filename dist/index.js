const DISPLAY_NAME = "月馆藏宝阁Moon Vault";
const EXTENSION_ID = "third-party/Moon-Vault";
const CONTROLS_ID = "moon-vault-extension-entry";
let mountPromise = null;
let controlsObserver = null;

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

  content.append(openButton, updateButton, status);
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

async function waitForTavernHelper() {
  const startedAt = performance.now();
  while (!document.querySelector("#tavern_helper .inline-drawer-content")) {
    if (performance.now() - startedAt > 30000) {
      console.warn("[Moon Vault] 等待酒馆助手超时，将加载独立扩展入口。");
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

async function captureTavernStartup() {
  try {
    const { eventSource, event_types } = await import("/script.js");
    eventSource.on(event_types.APP_READY, () => {
      if (globalThis.__moonVaultAppReady === undefined) {
        globalThis.__moonVaultAppReady = performance.now();
      }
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
    await waitForTavernHelper();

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
  watchExtensionControls();
  void mountMoonVault().catch((error) => setExtensionStatus(`面板加载失败：${error.message}`, true));
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeMoonVault, { once: true });
} else {
  initializeMoonVault();
}
