# BugBot

一只住在你桌面上的小机器人。能聊天、能传文件、能帮你把文字收拾干净——你不用它的时候，它会自己做表情等你回来。

A tiny robot living on your desktop. It chats, transfers files and tidies your text — and pulls faces when you are away.

> 本地优先 · 中英双语 · 数据只留在你的电脑里
> Local-first · Bilingual (CN/EN) · Your data stays on your Mac

---

## 功能 / Features

| 功能 | Feature | 说明 |
| --- | --- | --- |
| 桌面小机器人 | Desktop pet | 左键点击唤出四选项菜单；可拖拽到桌面任意位置；眼神跟随鼠标、会眨眼；空闲时变着花样吸引你，检测到你打开其他应用时切换成认真表情 |
| 对话 | Chat | 使用你自己插入的 OpenAI 兼容 API；本地保存对话作为记忆，越用越懂你 |
| 重复提问拦截 | Repeat guard | 与历史提问相似度 ≥90% 时弹窗确认，放弃则拦下，继续才发送 |
| 文字清洗压缩 | Text cleaning | 本地剥掉零宽字符、隐形标签、多余空行，估算省下的 token，纯本地零上传 |
| 扫码传文件 | QR file transfer | 复用你已部署的 Feed 服务，二维码窗口关闭即消失 |
| 导出 Markdown / PDF | Export | 一键导出对话；未下载的临时文件在关闭对话时清理 |
| 防重复下载 | DupGuard | 同名同大小的文件再次下载时弹窗确认，取消即阻止 |
| 导出 XML | XML export | 勾选要导出的部分（画像 / 对话 / 习惯 / 事件 / 文件 / 设置），生成结构化 XML，为数字孪生做准备；**密钥永不导出** |
| 双语 | Bilingual | UI 与介绍页跟随系统语言自动切换中/英 |

## 目录结构 / Structure

```
BugBot/
├── main.js                     # 主进程：窗口、IPC、API、文件、事件记录
├── preload.js                  # 安全桥接（contextBridge）
├── src/
│   ├── i18n.js                 # 中英文字典与人格台词
│   ├── cleaner.js              # 本地文本清洗算法
│   ├── similarity.js           # 相似度判断（重复提问拦截）
│   ├── pet/                    # 桌面宠物（SVG 表情 / 拖拽 / 眼神跟随）
│   ├── menu/                   # 四选项菜单
│   ├── chat/                   # 聊天窗口与插件交互
│   ├── api/                    # API 配置窗口
│   ├── feed/                   # Feed 扫码传输窗口
│   └── xml/                    # XML 导出（事件记录器 / 部分注册表 / 序列化器 / 界面）
├── assets/bugbot.svg           # BugBot 图标
└── landing/                    # 白色极简双语介绍页（可部署 GitHub Pages）
```

### XML 导出的可扩展性 / Extensibility

XML 导出采用三层解耦，新增导出类型只需改一处：

1. `src/xml/event-log.js` — 事件记录器，只负责记录行为。
2. `src/xml/xml-parts.js` — **唯一的扩展点**。在 `PARTS` 数组中加一个 `{ id, icon, title, desc, collect(data) }`，采集逻辑写在 `collect` 里；序列化、选择界面、导出流程会自动适配。
3. `src/xml/xml-serializer.js` — 通用序列化器，只关心 XML 格式，不关心业务数据。

## 使用 / Usage

1. `npm install`
2. `npm start`
3. 左键点击桌面的小机器人 → 菜单：
   - **对话 / Chat** — 想自由聊天先点「插入 API」填好自己的接口（支持任何 OpenAI 兼容服务，如 DeepSeek）。不填也能问本地知识问题。
   - **传输文件 / Transfer** — 打开二维码窗口，手机扫码上传。
   - **插入 API / Insert API** — Base URL、API Key、模型名只保存在本机。
   - **退出 / Quit** — 关闭应用。
4. 聊天窗口工具栏可上传文字文件清洗、导出 Markdown / PDF / XML。

### macOS 权限

首次运行时，检测前台应用（用于认真/活泼表情切换）可能需要授权：
**系统设置 → 隐私与安全性 → 自动化 → 允许 BugBot 控制 System Events**。不授权也不影响其他功能。

## 打包 / Build

```bash
npm run build:mac     # 生成 .dmg（macOS）
npm run pack:mac      # 仅打包目录，不生成 dmg
npm run build:win     # Windows x64
```

> 打包脚本已配置好。当前交付为源码 + 打包脚本；如需 `.icns` 图标，可用任意 SVG→ICNS 工具转换 `assets/bugbot.svg` 放到 `assets/icon.icns`。

## 隐私 / Privacy

- API Key 只保存在本机 `~/Library/Application Support/bugbot/bugbot-data.json`，从不写入导出文件。
- 文本清洗、相似度判断、XML 生成全部本地完成。
- 对话与事件记录只存在本机；你可在聊天窗口点「清空记忆」删除对话。

## 介绍页 / Landing page

`landing/index.html` 是白色极简双语介绍页，零依赖，可直接部署到 GitHub Pages：
把仓库的 Pages 源设置为 `main` 分支 `/docs` 或将 `landing/` 内容放到 gh-pages 分支即可。

---

Made by BugDealer996 · MIT License
