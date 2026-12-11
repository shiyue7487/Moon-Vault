export const id = "extensions";

const SELF_KEY_SUFFIX = "Moon-Vault";

const STYLE = `
  .mv-ext-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
  .mv-ext-counts { display: flex; gap: 6px; flex-wrap: wrap; }
  .mv-ext-list { margin-top: 6px; }
  .mv-ext-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 0; border-top: 1px solid var(--mv-line); }
  .mv-ext-row:first-child { border-top: 0; }
  .mv-ext-copy { min-width: 0; }
  .mv-ext-copy strong { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 550; }
  .mv-ext-copy strong em { padding: 1px 5px; border: 1px solid var(--mv-line); border-radius: 5px; color: var(--mv-accent); font-size: 9px; font-style: normal; }
  .mv-ext-copy span { display: block; margin-top: 4px; overflow: hidden; color: var(--mv-faint); font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
  .mv-ext-row.disabled .mv-ext-copy strong { color: var(--mv-muted); }
  .mv-ext-empty { padding: 14px 0; color: var(--mv-muted); font-size: 11px; line-height: 1.65; }
`;

const TEMPLATE = `
  <div class="mv-heading">
    <p class="mv-kicker">EXTENSIONS</p>
    <h1>扩展管理</h1>
    <p>查看酒馆里已安装的扩展，直接在这里启用或停用。停用后扩展不再加载，可减少启动耗时。</p>
  </div>
  <div class="mv-ext-toolbar">
    <div class="mv-ext-counts" id="extCounts"></div>
    <button class="mv-secondary" id="extRefresh" type="button">刷新列表</button>
  </div>
  <section class="mv-card">
    <div class="mv-card-head"><h2>已安装扩展</h2><span class="mv-badge" id="extBadge">读取中</span></div>
    <div class="mv-ext-list" id="extList"><div class="mv-ext-empty">正在读取扩展列表…</div></div>
  </section>
  <p class="mv-button-note" id="extNote">切换开关会保存设置并自动刷新酒馆页面。</p>
`;

function typeLabel(type) {
  if (type === "global") return "全局";
  if (type === "system") return "系统";
  return "本地";
}

export async function mount({ container, shell }) {
  const style = document.createElement("style");
  style.dataset.moonVaultModuleStyle = id;
  style.textContent = STYLE;
  document.head.appendChild(style);

  const root = document.createElement("div");
  root.id = "mvExtensions";
  root.innerHTML = TEMPLATE;
  container.appendChild(root);

  const counts = root.querySelector("#extCounts");
  const badge = root.querySelector("#extBadge");
  const list = root.querySelector("#extList");
  const refreshButton = root.querySelector("#extRefresh");
  const note = root.querySelector("#extNote");

  let api = null;

  function collect(extensions) {
    const names = [...(extensions.extensionNames || [])];
    const disabled = extensions.extension_settings?.disabledExtensions || [];
    return names
      .map((key) => {
        const manifest = extensions.getExtensionManifest?.(key) || {};
        return {
          key,
          name: manifest.display_name || key.split("/").pop(),
          version: manifest.version || "",
          author: manifest.author || "",
          type: extensions.extensionTypes?.[key] || "local",
          enabled: !disabled.includes(key),
        };
      })
      .sort((a, b) => String(a.name).localeCompare(String(b.name), "zh-CN"));
  }

  function render() {
    const entries = collect(api);
    const enabledCount = entries.filter((entry) => entry.enabled).length;
    badge.textContent = `共 ${entries.length} 个`;
    counts.replaceChildren(
      Object.assign(document.createElement("span"), { className: "mv-badge good", textContent: `启用 ${enabledCount}` }),
      Object.assign(document.createElement("span"), { className: "mv-badge", textContent: `停用 ${entries.length - enabledCount}` }),
    );

    if (!entries.length) {
      list.innerHTML = '<div class="mv-ext-empty">没有读到扩展列表。若页面刚刷新，可点“刷新列表”再试。</div>';
      return;
    }

    list.replaceChildren(...entries.map((entry) => {
      const row = document.createElement("div");
      row.className = entry.enabled ? "mv-ext-row" : "mv-ext-row disabled";

      const copy = document.createElement("div");
      copy.className = "mv-ext-copy";
      const title = document.createElement("strong");
      title.textContent = entry.name;
      if (entry.key.endsWith(SELF_KEY_SUFFIX)) {
        const tag = document.createElement("em");
        tag.textContent = "本体";
        title.appendChild(tag);
      }
      const meta = document.createElement("span");
      meta.textContent = [
        typeLabel(entry.type),
        entry.version ? `v${entry.version}` : "版本未知",
        entry.author || "",
      ].filter(Boolean).join(" · ");
      copy.append(title, meta);

      const toggle = document.createElement("label");
      toggle.className = "mv-switch";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = entry.enabled;
      input.dataset.extensionKey = entry.key;
      input.addEventListener("change", () => void switchExtension(entry, input));
      const track = document.createElement("span");
      track.className = "mv-switch-track";
      toggle.append(input, track);

      row.append(copy, toggle);
      return row;
    }));
  }

  async function switchExtension(entry, input) {
    const action = entry.enabled ? "停用" : "启用";
    const confirmed = window.confirm(`确定要${action}「${entry.name}」吗？酒馆会自动刷新页面。`);
    if (!confirmed) {
      input.checked = entry.enabled;
      return;
    }
    input.disabled = true;
    note.textContent = `正在${action}「${entry.name}」，页面即将刷新…`;
    try {
      if (entry.enabled) await api.disableExtension(entry.key);
      else await api.enableExtension(entry.key);
    } catch (error) {
      input.disabled = false;
      input.checked = entry.enabled;
      note.textContent = `切换开关会保存设置并自动刷新酒馆页面。`;
      shell.toast(`操作失败：${error.message}`);
    }
  }

  async function refresh() {
    refreshButton.disabled = true;
    badge.textContent = "读取中";
    try {
      api = await import("/scripts/extensions.js");
      render();
    } catch (error) {
      list.innerHTML = '<div class="mv-ext-empty">只有把藏宝阁装进酒馆后才能读取扩展列表。</div>';
      badge.textContent = "不可用";
      note.textContent = `读取失败：${error.message}`;
    } finally {
      refreshButton.disabled = false;
    }
  }

  refreshButton.addEventListener("click", () => void refresh());
  void refresh();

  return {
    dispose() {
      style.remove();
      root.remove();
    },
  };
}
