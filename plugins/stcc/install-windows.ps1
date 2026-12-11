# STCC 服务端插件 · Windows 安装脚本
# 作用：把插件装进酒馆 plugins\stcc，并在征得你确认后才开启 enableServerPlugins。
# 本脚本不会在未经确认的情况下修改 config.yaml。
param([switch]$Auto)

$ErrorActionPreference = 'Stop'
$RepoUrl = 'https://github.com/shiyue7487/Moon-Vault.git'
$Branch = 'stcc-server'

function Find-StRoot {
    param([string]$Start)
    $dir = $Start
    for ($i = 0; $i -lt 8; $i++) {
        if (Test-Path (Join-Path $dir 'config.yaml') -PathType Leaf) { return $dir }
        $parent = Split-Path $dir -Parent
        if (-not $parent -or $parent -eq $dir) { return $null }
        $dir = $parent
    }
    return $null
}

function Pause-End {
    if ($Auto) { return }
    Read-Host '按回车退出' | Out-Null
}

Write-Host '================ STCC 服务端插件安装 ================'
$stRoot = Find-StRoot $PSScriptRoot
if (-not $stRoot) {
    Write-Host '没有自动找到酒馆根目录（往上层找不到 config.yaml）。'
    $stRoot = Read-Host '请输入酒馆根目录路径（例如 D:\SillyTavern-1.18.0）'
}
if (-not (Test-Path (Join-Path $stRoot 'config.yaml'))) {
    Write-Host "路径不对：$stRoot 里没有 config.yaml。请重跑并输入正确路径。" -ForegroundColor Red
    Pause-End
    exit 1
}
Write-Host "酒馆根目录：$stRoot"

# 1. 安装插件目录
$pluginDir = Join-Path $stRoot 'plugins\stcc'
$here = $PSScriptRoot
$inPlace = ($here -eq $pluginDir)
$hasGit = $null -ne (Get-Command git -ErrorAction SilentlyContinue)

if ($inPlace) {
    Write-Host '插件已经在 plugins\stcc，跳过复制。'
} elseif (Test-Path $pluginDir) {
    if ($hasGit) {
        Write-Host '发现已有 plugins\stcc，尝试 git pull 更新…'
        $pulled = $false
        try {
            Push-Location $pluginDir
            git pull --ff-only
            $pulled = ($LASTEXITCODE -eq 0)
            Pop-Location
        } catch {
            if ((Get-Location).Path -eq $pluginDir) { Pop-Location }
        }
        if (-not $pulled) { Write-Host 'git pull 失败（可能不是 git 安装），保留现有文件。' -ForegroundColor Yellow }
    } else {
        Write-Host '发现已有 plugins\stcc，且本机没有 git，保留现有文件。' -ForegroundColor Yellow
    }
} elseif ($hasGit) {
    Write-Host '正在从 GitHub 克隆插件（之后酒馆每次启动会自动更新它）…'
    New-Item -ItemType Directory -Force -Path (Join-Path $stRoot 'plugins') | Out-Null
    git clone -b $Branch --depth 1 $RepoUrl $pluginDir
    if ($LASTEXITCODE -ne 0) {
        Write-Host '克隆失败，改用复制本目录的方式安装（以后更新需重跑本脚本）。' -ForegroundColor Yellow
        Copy-Item $here $pluginDir -Recurse -Force
    }
} else {
    Write-Host '本机没有 git，改用复制本目录的方式安装。' -ForegroundColor Yellow
    Copy-Item $here $pluginDir -Recurse -Force
}
Write-Host "插件目录：$pluginDir"

# 2. 检查 enableServerPlugins（未经确认不修改）
$configPath = Join-Path $stRoot 'config.yaml'
$config = Get-Content $configPath -Raw
if ($config -match '(?m)^enableServerPlugins:\s*true\s*(\r|$)') {
    Write-Host 'enableServerPlugins 已开启。'
} elseif ($config -match '(?m)^enableServerPlugins:\s*false\s*(\r|$)') {
    Write-Host '检测到 enableServerPlugins: false —— 不开启的话插件不会加载。'
    $answer = 'n'
    if ($Auto) {
        $answer = 'y'
        Write-Host '（-Auto 模式：自动确认开启，原文件会先备份。）'
    } else {
        $answer = Read-Host '要我帮你开启吗？会先把 config.yaml 备份一份 (y/N)'
    }
    if ($answer -match '^[yY]') {
        $backup = "$configPath.bak-stcc-" + (Get-Date -Format 'yyyyMMdd-HHmmss')
        Copy-Item $configPath $backup -Force
        $new = $config -replace '(?m)^enableServerPlugins:\s*false\s*$', 'enableServerPlugins: true'
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::WriteAllText($configPath, $new, $utf8NoBom)
        Write-Host "已开启并备份到：$backup"
    } else {
        Write-Host '好的，没有改动。请之后手动把 config.yaml 里 enableServerPlugins 改成 true。' -ForegroundColor Yellow
    }
} else {
    Write-Host 'config.yaml 里没找到 enableServerPlugins 这一行，请手动添加一行：enableServerPlugins: true' -ForegroundColor Yellow
}

Write-Host ''
Write-Host '安装完成。最后两步：'
Write-Host '  1. 重启酒馆（关掉窗口重新 node server.js，或重启启动器）。'
Write-Host '  2. 打开藏宝阁 → STCC 插件管理器，概览右上角显示「已连接」即成功。'
if (-not $hasGit) {
    Write-Host '提示：本机没有 git，插件不会自动更新；装好 git 后重跑本脚本即可切换成自动更新。' -ForegroundColor Yellow
}
Pause-End
