const LOADED_KEY = "__moonVaultLoaded";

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
  if (globalThis[LOADED_KEY]) return;
  globalThis[LOADED_KEY] = true;

  try {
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
  } catch (error) {
    globalThis[LOADED_KEY] = false;
    document.getElementById("moon-vault-root")?.remove();
    document.querySelector('style[data-moon-vault="style"]')?.remove();
    console.error("[Moon Vault] 扩展加载失败。", error);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountMoonVault, { once: true });
} else {
  mountMoonVault();
}
