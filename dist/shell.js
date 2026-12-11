const BASE_URL = new URL("../", import.meta.url);
const ENTRIES_KEY = "moon-vault.entries.v1";
const MODULES_KEY = "moon-vault.modules.v1";
const DEFAULT_ENTRIES = { fab: true, quickReply: false, wand: false };
const DEFAULT_MODULES = { performance: true };

const ICONS = {
  performance: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M3 12h4l2.5-6 4 12 2.5-6h5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>',
  stcc: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><rect x="4" y="4" width="7" height="7" rx="2" stroke="currentColor" stroke-width="1.5" /><rect x="13" y="4" width="7" height="7" rx="2" stroke="currentColor" stroke-width="1.5" /><rect x="4" y="13" width="7" height="7" rx="2" stroke="currentColor" stroke-width="1.5" /><rect x="13" y="13" width="7" height="7" rx="2" stroke="currentColor" stroke-width="1.5" /></svg>',
};
const FALLBACK_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M19.4 15.1A8 8 0 0 1 8.9 4.6 8.2 8.2 0 1 0 19.4 15.1Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" /></svg>';

const registry = [];
const state = {
  entries: { ...DEFAULT_ENTRIES },
  enabled: {},
  activeId: null,
  handle: null,
  token: 0,
};

let shellPromise = null;
let instance = null;

function readStored(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}

function writeStored(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 存储不可用时仅本次生效 */
  }
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[character]));
}

async function ensureDom() {
  const existing = document.getElementById("moon-vault-root");
  if (existing) return existing;

  const response = await fetch(new URL("../index.html", import.meta.url), { cache: "no-cache" });
  if (!response.ok) throw new Error(`界面文件读取失败：HTTP ${response.status}`);

  const source = new DOMParser().parseFromString(await response.text(), "text/html");
  const sourceRoot = source.getElementById("moon-vault-root");
  const sourceStyle = source.querySelector("style");
  if (!sourceRoot || !sourceStyle) throw new Error("界面文件结构不完整。");

  const style = document.createElement("style");
  style.dataset.moonVault = "style";
  style.textContent = sourceStyle.textContent;
  document.head.appendChild(style);

  const root = document.importNode(sourceRoot, true);
  document.body.appendChild(root);
  return root;
}

async function loadManifest(moduleId) {
  try {
    const response = await fetch(new URL(`modules/${moduleId}/manifest.json`, BASE_URL), { cache: "no-cache" });
    if (!response.ok) return null;
    const manifest = await response.json();
    return {
      id: moduleId,
      name: manifest.name || moduleId,
      summary: manifest.summary || "",
      version: manifest.version || "",
    };
  } catch {
    return null;
  }
}

async function loadRegistry(note) {
  try {
    const response = await fetch(new URL("modules/index.json", BASE_URL), { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const ids = Array.isArray(data?.modules) ? data.modules.filter((item) => typeof item === "string") : [];
    const manifests = await Promise.all(ids.map(loadManifest));
    registry.push(...manifests.filter(Boolean));
  } catch (error) {
    console.warn("[藏宝阁] 模块清单读取失败。", error);
    note.textContent = `模块清单读取失败：${error.message}`;
  }
}

async function createShell() {
  const root = await ensureDom();
  const byId = (elementId) => root.querySelector(`#${elementId}`);

  const elements = {
    stage: byId("mvStage"), fab: byId("mvFab"), close: byId("mvClose"), back: byId("mvBack"),
    logo: byId("mvLogo"), subtitle: byId("mvSubtitle"),
    catalogView: byId("mvCatalogView"), moduleView: byId("mvModuleView"), moduleHost: byId("mvModuleHost"),
    moduleList: byId("mvModuleList"), catalogNote: byId("mvCatalogNote"), toast: byId("mvToast"),
  };

  let toastTimer = 0;

  function toast(message) {
    if (!elements.toast) return;
    clearTimeout(toastTimer);
    elements.toast.textContent = message;
    elements.toast.classList.add("visible");
    toastTimer = setTimeout(() => elements.toast.classList.remove("visible"), 1900);
  }

  function openPanel() {
    if (root.parentElement === document.body && document.body.lastElementChild !== root) {
      document.body.appendChild(root);
    }
    elements.stage.hidden = false;
  }

  function closePanel() {
    elements.stage.hidden = true;
  }

  function isModuleEnabled(moduleId) {
    const value = state.enabled[moduleId];
    return value === undefined ? Boolean(DEFAULT_MODULES[moduleId]) : Boolean(value);
  }

  function persistModules() {
    writeStored(MODULES_KEY, state.enabled);
  }

  function showCatalog() {
    elements.catalogView.hidden = false;
    elements.moduleView.hidden = true;
    elements.back.hidden = true;
    elements.logo.hidden = false;
    elements.subtitle.textContent = "模块目录";
  }

  function disposeActive() {
    state.token += 1;
    if (state.handle) {
      try {
        state.handle.dispose?.();
      } catch (error) {
        console.warn("[藏宝阁] 模块卸载时出错。", error);
      }
      state.handle = null;
    }
    state.activeId = null;
    elements.moduleHost.replaceChildren();
  }

  function exitModule() {
    disposeActive();
    showCatalog();
  }

  async function enterModule(moduleId, options = {}) {
    const meta = registry.find((item) => item.id === moduleId);
    if (!meta) {
      toast("没有找到这个模块");
      return;
    }
    if (!isModuleEnabled(moduleId)) {
      if (!options.force) {
        toast(`「${meta.name}」尚未启用，先在目录里打开开关`);
        return;
      }
      state.enabled[moduleId] = true;
      persistModules();
      renderCatalog();
    }
    if (state.activeId === moduleId) {
      openPanel();
      return;
    }

    disposeActive();
    state.activeId = moduleId;
    elements.catalogView.hidden = true;
    elements.moduleView.hidden = false;
    elements.back.hidden = false;
    elements.logo.hidden = true;
    elements.subtitle.textContent = meta.name;
    elements.moduleView.scrollTop = 0;

    const body = document.createElement("div");
    body.className = "mv-module-body";
    body.innerHTML = `<div class="mv-module-loading">正在加载「${escapeHtml(meta.name)}」…</div>`;
    elements.moduleHost.replaceChildren(body);

    const token = state.token;
    try {
      const module = await import(new URL(`modules/${moduleId}/index.js`, BASE_URL).href);
      if (state.token !== token) return;
      body.replaceChildren();
      const handle = await module.mount({ container: body, shell: api });
      if (state.token !== token) {
        handle?.dispose?.();
        return;
      }
      state.handle = handle;
    } catch (error) {
      if (state.token !== token) return;
      console.error("[藏宝阁] 模块加载失败。", error);
      body.innerHTML = `<div class="mv-module-empty">模块加载失败：${escapeHtml(error.message)}</div>`;
    }
  }

  function setModuleEnabled(moduleId, value) {
    state.enabled[moduleId] = value;
    persistModules();
    if (!value && state.activeId === moduleId) exitModule();
    renderCatalog();
  }

  function renderCatalog() {
    if (!registry.length) {
      elements.moduleList.innerHTML = '<div class="mv-module-empty">没有读到模块。检查 modules 文件夹是否随扩展一起安装。</div>';
      return;
    }

    elements.moduleList.replaceChildren(...registry.map((meta) => {
      const enabled = isModuleEnabled(meta.id);
      const card = document.createElement("div");
      card.className = enabled ? "mv-module-card" : "mv-module-card off";
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      card.setAttribute("aria-label", `${meta.name}${enabled ? "" : "（未启用）"}`);
      card.innerHTML = `
        <span class="mv-module-icon">${ICONS[meta.id] || FALLBACK_ICON}</span>
        <span class="mv-module-copy"><strong>${escapeHtml(meta.name)}</strong><span>${escapeHtml(meta.summary)}</span></span>
        <span class="mv-module-tail"><span class="mv-module-state${enabled ? " on" : ""}">${enabled ? "已启用" : "未启用"}</span></span>
      `;

      const toggle = document.createElement("label");
      toggle.className = "mv-switch";
      toggle.addEventListener("click", (event) => event.stopPropagation());
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = enabled;
      input.dataset.moduleId = meta.id;
      input.addEventListener("change", () => setModuleEnabled(meta.id, input.checked));
      const track = document.createElement("span");
      track.className = "mv-switch-track";
      toggle.append(input, track);
      card.querySelector(".mv-module-tail").appendChild(toggle);

      card.addEventListener("click", () => {
        if (!isModuleEnabled(meta.id)) {
          toast(`「${meta.name}」尚未启用，先用右侧开关启用`);
          return;
        }
        openPanel();
        void enterModule(meta.id);
      });
      card.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        card.click();
      });
      return card;
    }));
  }

  function loadEntries() {
    const saved = readStored(ENTRIES_KEY);
    if (saved) state.entries = { ...DEFAULT_ENTRIES, ...saved };
  }

  function syncExternalEntries() {
    ensureQuickReplyEntry();
    ensureWandEntry();
  }

  function applyEntries(entries) {
    if (entries) state.entries = { ...state.entries, ...entries };
    if (elements.fab) elements.fab.hidden = !state.entries.fab;
    syncExternalEntries();
  }

  function bindEntryClick(node) {
    node.dataset.moonVaultOpen = "true";
    node.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openPanel();
    });
    node.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      openPanel();
    });
    return node;
  }

  function makeQuickReplyEntry() {
    const node = document.createElement("div");
    node.className = "qr--button menu_button moon-vault-external-entry";
    node.title = "打开藏宝阁";
    const icon = document.createElement("div");
    icon.className = "qr--button-icon fa-solid fa-moon";
    const label = document.createElement("div");
    label.className = "qr--button-label";
    label.textContent = "藏宝阁";
    node.append(icon, label);
    return bindEntryClick(node);
  }

  function makeWandEntry() {
    const node = document.createElement("div");
    node.className = "list-group-item flex-container flexGap5 interactable moon-vault-external-entry";
    node.tabIndex = 0;
    node.setAttribute("role", "listitem");
    node.title = "打开藏宝阁";
    const icon = document.createElement("div");
    icon.className = "fa-fw fa-solid fa-moon extensionsMenuExtensionButton";
    const label = document.createElement("span");
    label.textContent = "藏宝阁";
    node.append(icon, label);
    return bindEntryClick(node);
  }

  function ensureQuickReplyEntry() {
    if (!state.entries.quickReply) {
      document.querySelectorAll("#qr--bar .moon-vault-external-entry, #qr--popout .moon-vault-external-entry").forEach((node) => node.remove());
      return false;
    }
    const bar = document.getElementById("qr--bar");
    const popout = document.querySelector("#qr--popout .qr--body");
    const barHolder = bar?.querySelector(":scope > .qr--buttons") || bar;
    const popHolder = popout?.querySelector(":scope > .qr--buttons") || popout;
    if (barHolder && !bar.querySelector(".moon-vault-external-entry")) barHolder.prepend(makeQuickReplyEntry());
    if (popHolder && !popout.querySelector(".moon-vault-external-entry")) popHolder.prepend(makeQuickReplyEntry());
    return Boolean(bar || popout);
  }

  function ensureWandEntry() {
    const existing = document.querySelectorAll("#extensionsMenu .moon-vault-external-entry");
    if (!state.entries.wand) {
      document.getElementById("moon_vault_wand_container")?.remove();
      existing.forEach((node) => node.remove());
      return false;
    }
    const menu = document.getElementById("extensionsMenu");
    if (!menu) return false;
    let holder = document.getElementById("moon_vault_wand_container");
    if (!holder) {
      holder = document.createElement("div");
      holder.id = "moon_vault_wand_container";
      holder.className = "extension_container";
      menu.appendChild(holder);
    }
    if (!holder.querySelector(".moon-vault-external-entry")) holder.appendChild(makeWandEntry());
    return true;
  }

  const api = {
    open(moduleId, options) {
      openPanel();
      return moduleId ? enterModule(moduleId, options) : Promise.resolve();
    },
    close: closePanel,
    toast,
    showCatalog() {
      exitModule();
      openPanel();
    },
    baseUrl: BASE_URL,
  };

  elements.close.addEventListener("click", closePanel);
  elements.back.addEventListener("click", exitModule);
  elements.fab.addEventListener("click", openPanel);

  document.addEventListener("click", (event) => {
    const trigger = event.target.closest?.("[data-moon-vault-open]");
    if (trigger) openPanel();
  }, true);

  window.addEventListener("moon-vault:entries", (event) => applyEntries(event.detail));
  window.addEventListener("storage", (event) => {
    if (event.key === ENTRIES_KEY) {
      const saved = readStored(ENTRIES_KEY);
      if (saved) applyEntries(saved);
    }
  });

  loadEntries();
  const savedModules = readStored(MODULES_KEY);
  if (savedModules) {
    // 1.0.0 早期把插件管理器叫 extensions，后来并入 STCC，这里做一次平滑迁移。
    if (savedModules.extensions !== undefined && savedModules.stcc === undefined) {
      savedModules.stcc = savedModules.extensions;
      delete savedModules.extensions;
      writeStored(MODULES_KEY, savedModules);
    }
    state.enabled = { ...savedModules };
  }
  applyEntries();
  globalThis.__moonVaultApplyEntries = (entries) => applyEntries(entries);

  if (location.protocol !== "file:") {
    const entryObserver = new MutationObserver(() => syncExternalEntries());
    const sendForm = document.getElementById("send_form");
    if (sendForm) entryObserver.observe(sendForm, { childList: true });
    const extensionsMenu = document.getElementById("extensionsMenu");
    if (extensionsMenu) entryObserver.observe(extensionsMenu, { childList: true });
    window.setInterval(syncExternalEntries, 2500);
  }

  await loadRegistry(elements.catalogNote);
  renderCatalog();
  showCatalog();
  elements.stage.hidden = true;

  return api;
}

export function mountShell() {
  if (instance) return Promise.resolve(instance);
  if (!shellPromise) {
    shellPromise = createShell().then((api) => {
      instance = api;
      return api;
    }).catch((error) => {
      shellPromise = null;
      throw error;
    });
  }
  return shellPromise;
}
