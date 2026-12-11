/**
 * STCC 服务端插件（藏宝阁 · 插件管理器）
 *
 * 职责：只做「前端拿不到」的事——扫描扩展目录、读取 manifest、按需修改 loading_order、
 * 备份与恢复、记录操作日志。所有写操作都先备份，并且只改指定字段。
 *
 * 安装方式：把本目录（plugins/stcc）整个复制到酒馆根目录的 plugins\ 下，
 * 并在 config.yaml 里开启 enableServerPlugins: true，然后重启酒馆。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(PLUGIN_DIR, 'data');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const AUDIT_FILE = path.join(DATA_DIR, 'audit.jsonl');
const SERVER_ROOT = process.cwd();
const PUBLIC_EXTENSIONS = path.join(SERVER_ROOT, 'public', 'scripts', 'extensions');
const GLOBAL_EXTENSIONS = path.join(PUBLIC_EXTENSIONS, 'third-party');

export const info = {
    id: 'stcc',
    name: 'STCC (藏宝阁插件管理器)',
    description: '扫描酒馆扩展、调整加载顺序、备份与恢复 manifest。只服务藏宝阁的 STCC 模块。',
};

export const VERSION = '1.1.0';

function ensureDirs() {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

function readJsonFile(filePath) {
    const text = fs.readFileSync(filePath, 'utf8');
    return { text, json: JSON.parse(text) };
}

function safeTimestamp() {
    return new Date().toISOString().replace(/[:.]/g, '-');
}

function appendAudit(entry) {
    try {
        ensureDirs();
        fs.appendFileSync(AUDIT_FILE, JSON.stringify({ time: new Date().toISOString(), ...entry }) + '\n', 'utf8');
    } catch (error) {
        console.error('[stcc] 写入操作日志失败', error);
    }
}

function readAudit(limit = 100) {
    try {
        if (!fs.existsSync(AUDIT_FILE)) return [];
        const lines = fs.readFileSync(AUDIT_FILE, 'utf8').split('\n').filter(Boolean);
        return lines.slice(-limit).map((line) => {
            try { return JSON.parse(line); } catch { return null; }
        }).filter(Boolean).reverse();
    } catch {
        return [];
    }
}

/**
 * 列出所有可管理的扩展根目录。用户目录按当前登录用户取。
 * @param {import('express').Request} request
 */
function collectRoots(request) {
    const roots = [];
    if (fs.existsSync(GLOBAL_EXTENSIONS)) {
        roots.push({ dir: GLOBAL_EXTENSIONS, type: 'global', prefix: 'third-party/' });
    }
    if (fs.existsSync(PUBLIC_EXTENSIONS)) {
        roots.push({ dir: PUBLIC_EXTENSIONS, type: 'system', prefix: '', skipThirdParty: true });
    }
    const userExtensions = request?.user?.directories?.extensions;
    if (userExtensions && fs.existsSync(userExtensions)) {
        roots.push({ dir: userExtensions, type: 'local', prefix: '' });
    }
    return roots;
}

function readManifestSafely(extensionDir) {
    const manifestPath = path.join(extensionDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
        return { exists: false, manifest: null, error: '缺少 manifest.json' };
    }
    try {
        const { json } = readJsonFile(manifestPath);
        if (!json || typeof json !== 'object' || Array.isArray(json)) {
            return { exists: true, manifest: null, error: 'manifest.json 不是对象' };
        }
        return { exists: true, manifest: json, error: null };
    } catch (error) {
        return { exists: true, manifest: null, error: `manifest.json 解析失败：${error.message}` };
    }
}

/**
 * 扫描扩展，返回带 key 的条目。key 与酒馆前端 extensionNames 保持一致。
 * @param {import('express').Request} request
 */
function scanExtensions(request) {
    const result = [];
    const seenDirs = new Set();

    for (const root of collectRoots(request)) {
        let entries = [];
        try {
            entries = fs.readdirSync(root.dir, { withFileTypes: true });
        } catch (error) {
            console.error('[stcc] 读取目录失败', root.dir, error);
            continue;
        }
        for (const entry of entries) {
            if (!entry.isDirectory()) continue;
            if (entry.name.startsWith('.')) continue;
            if (root.skipThirdParty && entry.name === 'third-party') continue;
            const extensionDir = path.join(root.dir, entry.name);
            const realDir = fs.realpathSync(extensionDir);
            if (seenDirs.has(realDir)) continue;
            seenDirs.add(realDir);

            const { exists, manifest, error } = readManifestSafely(extensionDir);
            const key = `${root.prefix}${entry.name}`;
            result.push({
                key,
                dir: entry.name,
                type: root.type,
                path: path.relative(SERVER_ROOT, extensionDir).replace(/\\/g, '/'),
                hasManifest: exists,
                name: manifest?.display_name || entry.name,
                version: manifest?.version || '',
                author: manifest?.author || '',
                loadingOrder: Number.isFinite(Number(manifest?.loading_order)) ? Number(manifest.loading_order) : null,
                dependencies: Array.isArray(manifest?.dependencies) ? manifest.dependencies.map(String) : [],
                manifestError: error,
            });
        }
    }

    return result.sort((a, b) => {
        const ao = a.loadingOrder === null ? Number.MAX_SAFE_INTEGER : a.loadingOrder;
        const bo = b.loadingOrder === null ? Number.MAX_SAFE_INTEGER : b.loadingOrder;
        if (ao !== bo) return ao - bo;
        return String(a.name).localeCompare(String(b.name), 'zh-CN');
    });
}

/**
 * 根据 key 找到磁盘上的 manifest 路径，并做根目录校验，防止路径穿越。
 */
function resolveManifestPath(request, key) {
    const target = scanExtensions(request).find((item) => item.key === key);
    if (!target) return { error: '找不到这个扩展' };
    const root = target.type === 'global' ? GLOBAL_EXTENSIONS : target.type === 'local'
        ? request?.user?.directories?.extensions
        : PUBLIC_EXTENSIONS;
    if (!root) return { error: '无法确定扩展目录' };
    const manifestPath = path.join(root, target.dir, 'manifest.json');
    const realPath = fs.realpathSync(manifestPath);
    const realRoot = fs.realpathSync(root);
    if (!realPath.startsWith(realRoot + path.sep)) {
        return { error: '路径校验失败，已阻止写入' };
    }
    return { manifestPath: realPath, target };
}

function backupManifest(key, manifestPath, text) {
    ensureDirs();
    const fileName = `${safeTimestamp()}-${key.replace(/[\\/]/g, '_')}.json`;
    const backupPath = path.join(BACKUP_DIR, fileName);
    fs.writeFileSync(backupPath, JSON.stringify({ key, manifestPath, text, createdAt: new Date().toISOString() }, null, 2), 'utf8');
    return fileName;
}

function atomicWrite(filePath, content) {
    const tempPath = `${filePath}.stcc-tmp-${Date.now()}`;
    fs.writeFileSync(tempPath, content, 'utf8');
    fs.renameSync(tempPath, filePath);
}

function readBody(request) {
    const body = request.body && typeof request.body === 'object' ? request.body : {};
    return body;
}

export async function init(router) {
    ensureDirs();

    router.get('/status', async (request, response) => {
        // 读取酒馆自己的配置，用于告诉前端「启动时自动更新插件」是否开启。
        let autoUpdate = null;
        try {
            const util = await import('../../src/util.js');
            autoUpdate = !!util.getConfigValue('enableServerPluginsAutoUpdate', true, 'boolean');
        } catch {
            autoUpdate = null;
        }
        response.send({
            version: VERSION,
            autoUpdate,
            serverRoot: SERVER_ROOT,
            roots: collectRoots(request).map((root) => ({
                type: root.type,
                path: path.relative(SERVER_ROOT, root.dir).replace(/\\/g, '/'),
                exists: fs.existsSync(root.dir),
            })),
            backups: countBackups(),
        });
    });

    router.get('/extensions', (request, response) => {
        try {
            response.send({ extensions: scanExtensions(request) });
        } catch (error) {
            console.error('[stcc] 扫描扩展失败', error);
            response.status(500).send({ error: `扫描失败：${error.message}` });
        }
    });

    // 批量写入 loading_order：只改这一字段，其余字段原样保留。
    router.post('/extensions/order', (request, response) => {
        const body = readBody(request);
        const items = Array.isArray(body.items) ? body.items : [];
        if (!items.length) {
            response.status(400).send({ error: '没有需要修改的扩展' });
            return;
        }
        if (items.length > 200) {
            response.status(400).send({ error: '一次最多修改 200 个扩展' });
            return;
        }

        const applied = [];
        const failed = [];
        for (const item of items) {
            const key = typeof item?.key === 'string' ? item.key : '';
            const loadingOrder = Number(item?.loadingOrder);
            if (!key || !Number.isInteger(loadingOrder) || loadingOrder < 0 || loadingOrder > 99999) {
                failed.push({ key, reason: '参数不合法' });
                continue;
            }
            try {
                const resolved = resolveManifestPath(request, key);
                if (resolved.error) {
                    failed.push({ key, reason: resolved.error });
                    continue;
                }
                const { manifestPath, target } = resolved;
                const { text, json } = readJsonFile(manifestPath);
                const before = json.loading_order;
                if (Number(before) === loadingOrder) {
                    applied.push({ key, loadingOrder, changed: false });
                    continue;
                }
                json.loading_order = loadingOrder;
                const backupId = backupManifest(key, manifestPath, text);
                atomicWrite(manifestPath, JSON.stringify(json, null, 2) + '\n');
                appendAudit({
                    action: 'set-loading-order', key, dir: target.dir,
                    before: before ?? null, after: loadingOrder, backup: backupId, ok: true,
                });
                applied.push({ key, loadingOrder, changed: true, backup: backupId });
            } catch (error) {
                appendAudit({ action: 'set-loading-order', key, ok: false, error: error.message });
                failed.push({ key, reason: error.message });
            }
        }

        response.send({ applied, failed });
    });

    // 依赖与顺序检查：缺失依赖、依赖被禁用、循环依赖、建议顺序。
    router.post('/extensions/validate', (request, response) => {
        const body = readBody(request);
        const disabled = Array.isArray(body.disabled) ? body.disabled.map(String) : [];
        const extensions = scanExtensions(request);
        const byKey = new Map(extensions.map((item) => [item.key, item]));
        const byShortName = new Map(extensions.map((item) => [item.dir, item]));
        const normalize = (name) => byKey.get(name) || byShortName.get(name) || byKey.get(`third-party/${name}`) || null;

        const issues = [];
        const graph = new Map();
        for (const item of extensions) {
            const deps = [];
            for (const dep of item.dependencies) {
                const found = normalize(dep);
                if (!found) {
                    issues.push({ level: 'error', type: 'missing-dependency', key: item.key, dependency: dep, message: `${item.name} 依赖的「${dep}」没有安装` });
                    continue;
                }
                if (disabled.includes(found.key)) {
                    issues.push({ level: 'warn', type: 'disabled-dependency', key: item.key, dependency: found.key, message: `${item.name} 依赖的「${found.name}」当前被禁用，酒馆会拒绝加载它` });
                }
                deps.push(found.key);
            }
            graph.set(item.key, { deps, loadingOrder: item.loadingOrder });
        }

        for (const item of extensions) {
            for (const depKey of graph.get(item.key)?.deps || []) {
                const depOrder = byKey.get(depKey)?.loadingOrder;
                if (item.loadingOrder !== null && depOrder !== null && depOrder !== undefined && depOrder > item.loadingOrder) {
                    issues.push({
                        level: 'warn', type: 'order-conflict', key: item.key, dependency: depKey,
                        message: `${item.name}（${item.loadingOrder}）比它依赖的「${byKey.get(depKey)?.name}」（${depOrder}）先加载，顺序与依赖相反`,
                    });
                }
            }
        }

        const { order, cycles } = topologicalOrder(extensions, graph);
        for (const cycle of cycles) {
            issues.push({ level: 'error', type: 'cycle', key: cycle[0], cycle, message: `检测到循环依赖：${cycle.join(' → ')}` });
        }

        response.send({ issues, suggestedOrder: order, cycles, extensions });
    });

    router.get('/backups', (_, response) => {
        response.send({ backups: listBackups() });
    });

    router.post('/backups/restore', (request, response) => {
        const body = readBody(request);
        const id = typeof body.id === 'string' ? path.basename(body.id) : '';
        if (!id) {
            response.status(400).send({ error: '缺少备份 id' });
            return;
        }
        const backupPath = path.join(BACKUP_DIR, id);
        if (!fs.existsSync(backupPath)) {
            response.status(404).send({ error: '备份不存在' });
            return;
        }
        try {
            const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
            const manifestPath = backup.manifestPath;
            const realPath = fs.realpathSync(manifestPath);
            if (!isInsideAllowedRoot(realPath)) {
                response.status(400).send({ error: '备份目标不在允许的扩展目录内，已阻止' });
                return;
            }
            const current = fs.readFileSync(realPath, 'utf8');
            backupManifest(`${backup.key}-restore`, realPath, current);
            atomicWrite(realPath, backup.text);
            appendAudit({ action: 'restore-manifest', key: backup.key, backup: id, ok: true });
            response.send({ ok: true, key: backup.key });
        } catch (error) {
            appendAudit({ action: 'restore-manifest', ok: false, error: error.message });
            response.status(500).send({ error: `恢复失败：${error.message}` });
        }
    });

    router.get('/audit', (_, response) => {
        response.send({ entries: readAudit(100) });
    });
}

function isInsideAllowedRoot(realPath) {
    const roots = [GLOBAL_EXTENSIONS, PUBLIC_EXTENSIONS, path.join(SERVER_ROOT, 'data')];
    return roots.some((root) => {
        try {
            const realRoot = fs.realpathSync(root);
            return realPath.startsWith(realRoot + path.sep);
        } catch {
            return false;
        }
    });
}

function countBackups() {
    try {
        return fs.readdirSync(BACKUP_DIR).length;
    } catch {
        return 0;
    }
}

function listBackups() {
    try {
        return fs.readdirSync(BACKUP_DIR)
            .filter((name) => name.endsWith('.json'))
            .map((name) => {
                const filePath = path.join(BACKUP_DIR, name);
                try {
                    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                    return { id: name, key: data.key, createdAt: data.createdAt, manifestPath: data.manifestPath };
                } catch {
                    return null;
                }
            })
            .filter(Boolean)
            .sort((a, b) => String(b.id).localeCompare(String(a.id)))
            .slice(0, 50);
    } catch {
        return [];
    }
}

/**
 * 拓扑排序：依赖优先于用户期望顺序；同一层按当前 loading_order 排。
 * 返回建议顺序（key 数组）和检测到的循环。
 */
function topologicalOrder(extensions, graph) {
    const visited = new Map();
    const order = [];
    const cycles = [];
    const stack = [];

    const visit = (key) => {
        const state = visited.get(key);
        if (state === 'done') return;
        if (state === 'visiting') {
            const start = stack.indexOf(key);
            cycles.push([...stack.slice(start), key]);
            return;
        }
        visited.set(key, 'visiting');
        stack.push(key);
        for (const dep of graph.get(key)?.deps || []) {
            if (graph.has(dep)) visit(dep);
        }
        stack.pop();
        visited.set(key, 'done');
        order.push(key);
    };

    const sorted = [...extensions].sort((a, b) => {
        const ao = a.loadingOrder === null ? Number.MAX_SAFE_INTEGER : a.loadingOrder;
        const bo = b.loadingOrder === null ? Number.MAX_SAFE_INTEGER : b.loadingOrder;
        return ao - bo || String(a.name).localeCompare(String(b.name), 'zh-CN');
    });

    for (const item of sorted) visit(item.key);
    return { order, cycles };
}

export async function exit() {
    // 没有常驻资源需要释放。
}
