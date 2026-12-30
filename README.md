# AI 翻译助手

基于 **Electron + 大语言模型 API** 的 Windows 桌面翻译工具。支持文本翻译与截图 OCR 翻译，文本与截图共用同一套处理与解析逻辑，自动区分**单词词典卡、题目解析卡、普通段落翻译**三种输出模式。

<p align="left">
  <a href="https://github.com/lixiaoshuai-git/ai-translator/actions/workflows/tests.yml"><img src="https://github.com/lixiaoshuai-git/ai-translator/actions/workflows/tests.yml/badge.svg" alt="tests"></a>
  <a href="https://github.com/lixiaoshuai-git/ai-translator/releases"><img src="https://img.shields.io/github/v/release/lixiaoshuai-git/ai-translator" alt="release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/lixiaoshuai-git/ai-translator" alt="license"></a>
</p>

## 界面预览

以下为实际 Electron 窗口截图（为稳定展示排版，图中使用示例返回数据）：

| 单词词典卡（文本输入） | 题目解析卡（文本输入） |
|:---:|:---:|
| ![文本单词模式](docs/screenshots/text-word.png) | ![文本答题模式](docs/screenshots/text-question.png) |

**截图翻译结果浮窗**

![截图翻译结果浮窗](docs/screenshots/screenshot-popup.png)

---

## 功能特性

| 模块 | 说明 |
|---|---|
| 文本翻译 | 支持 12 种语言与源语言自动检测；`Ctrl + Enter` 快捷翻译；本地历史记录（保留最近 100 条）；译文朗读与一键复制 |
| 截图 OCR 翻译 | 全局快捷键（默认 `Ctrl+Shift+S`，可自定义）或点击左侧 ✂️ 按钮唤出全屏选区；支持多显示器拼接与 Windows 高 DPI 缩放；选区双击或回车确认 |
| 三种结构化模式 | **单词/短语**：音标（或假名）、词性、释义、例句；**题目**：答案、解析与题干翻译（日常疑问句按普通翻译处理，不会误判为答题）；**普通文本**：自然译文 |
| 统一处理链路 | 文本与截图均在主进程 `src/translator.js` 中构造提示词、调用接口并解析 JSON，渲染层共用 `renderer/render-result.js` 绘制卡片，两端展示一致 |
| 多服务商兼容 | 兼容 OpenAI Chat Completions 接口格式；内置智谱 GLM、通义千问、OpenAI、DeepSeek 预设，可手动覆盖地址与模型名 |
| 本地配置存储 | API Key 与偏好设置仅写入本机 Electron `userData/config.json`，代码仓库不包含任何真实密钥 |

> **网络与隐私说明**：本应用调用云端大模型接口，输入的文本与截取的图片会发送至你在设置中配置的模型服务商；请求由本机直接发往服务商 API，不经过第三方中转服务器。API Key 本身不会上传到除模型服务商之外的任何地方。

---

## 快速开始

### 方式一：下载预编译版本（推荐，无需安装 Node）

前往 [Releases](https://github.com/lixiaoshuai-git/ai-translator/releases/latest) 下载最新版本（也可下载 `SHA256SUMS.txt` 校验文件完整性）：

- **安装版（推荐）**：`ai-translator-1.1.0-setup-x64.exe` — NSIS 安装程序，支持自定义安装目录与桌面快捷方式，安装后双击桌面图标运行。
- **绿色压缩版（免安装）**：`ai-translator-1.1.0-win-x64.zip` — 完整运行目录压缩包，解压后双击其中的 **`AI翻译助手.exe`** 直接运行。

以上安装包均已在 Windows x64 环境实测通过静默安装、程序启动与卸载流程。未做商业代码签名，首次运行时 Windows SmartScreen 若提示“未知发布者”，点击“仍要运行”即可。

首次打开请点击左侧 ⚙️ **设置**，填入你自己的 API Key 并保存（默认接口为智谱 GLM）。

### 方式二：从源码运行

环境要求：**Node.js 20+**（推荐 Node 22；Electron 版本 35.7.5）。

```bash
git clone https://github.com/lixiaoshuai-git/ai-translator.git
cd ai-translator

# 安装依赖（已提交 package-lock.json，推荐 npm ci 保证版本一致）
npm ci

# 启动应用
npm start

# 运行离线单元测试（不发起网络请求，无需 API Key）
npm test
```

### 打包构建

```bash
npm run build
```

产物输出在项目根目录的 **`release/`** 文件夹内（`ai-translator-<版本>-setup-x64.exe` 与 `ai-translator-<版本>-win-x64.zip`）。构建工具使用 `electron-builder 26`，仅发布经过实测的安装版与绿色压缩包两种稳定形态。

---

## 配置说明

打开应用 → 点击左侧 ⚙️ **设置**：

| 配置项 | 说明 | 示例 / 默认值 |
|---|---|---|
| 服务商预设 | 自动填充 API 地址、文本模型与视觉模型 | 智谱 GLM（默认） |
| API 地址 | OpenAI 兼容的 `/chat/completions` 端点 | `https://open.bigmodel.cn/api/paas/v4/chat/completions` |
| API Key | 你自己的密钥，仅保存在本机 `userData/config.json` | 默认为空，需自行填写 |
| 文本翻译模型 | 文本输入使用的模型 | `glm-4-flash` |
| 截图翻译模型 | 必须支持图片输入的视觉模型 | `glm-4v-flash` |
| 默认源 / 目标语言 | 文本与截图共用的默认语言方向 | 自动检测 → 中文 |
| 截图复制到剪贴板 | 开启后截图同时写入系统剪贴板 | 默认关闭 |
| 截图快捷键 | 点击录制框后按组合键（需含 Ctrl/Alt/Shift） | `Ctrl+Shift+S` |

**关于 DeepSeek 预设的特别说明**：DeepSeek 官方 `deepseek-chat` 为文本模型，不支持图片输入。选择 DeepSeek 预设时文本翻译可正常使用；如需截图翻译，请切换智谱 GLM / 通义千问 / OpenAI 预设，或在「截图翻译模型」中单独填入视觉模型（如 `glm-4v-flash`、`qwen-vl-plus`），设置页也会给出对应提示。

---

## 项目结构

```text
ai-translator/
├── src/
│   ├── main.js               # 主进程：窗口生命周期、托盘、全局快捷键、多屏与高DPI截图裁剪、IPC
│   ├── preload.js            # contextBridge 安全桥（contextIsolation + 通道白名单）
│   └── translator.js         # 翻译核心：提示词构造、文本/图片请求、JSON 容错解析、错误信息脱敏
├── renderer/
│   ├── index.html            # 主窗口：文本翻译、历史记录、参数与快捷键设置
│   ├── screenshot.html       # 全屏透明选区覆盖层
│   ├── result.html           # 截图结果浮窗（经 IPC 调用主进程统一翻译接口）
│   └── render-result.js      # 文本与截图共享的结构化卡片渲染器
├── assets/                   # 应用图标（icon-hq.ico 多尺寸图标、icon.png 等）
├── docs/screenshots/         # README 界面截图
├── tests/
│   └── translator.test.js    # 离线单元测试（Node 内置 node:test）
├── .github/workflows/
│   └── tests.yml             # CI：Node 20 / 22 矩阵执行 npm ci + npm test
└── package.json              # 含 electron-builder 配置
```

## 开发说明

- 提交代码前建议运行 `npm test`：当前 10 个离线用例覆盖 JSON 解析容错（Markdown 代码块/包裹文本/非 JSON 回退）、文本与图像请求参数差异、密钥与视觉模型前置校验、HTTP 错误格式化（不泄露请求头中的密钥）。
- 安全实践：渲染进程 `nodeIntegration: false` 且不直接发起 `fetch`；所有模型请求统一经 IPC 在主进程执行，避免跨域问题并保证 API Key 与错误处理逻辑集中管理。

## 作者与许可

- 苑泽宇 (Alan) · 四川大学软件工程 · [GitHub @lixiaoshuai-git](https://github.com/lixiaoshuai-git)
- 本项目采用 [MIT License](LICENSE) 开源。
