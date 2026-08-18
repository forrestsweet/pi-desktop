# Pi Desktop

[English](README.md) | [简体中文](README.zh-CN.md)

Pi Desktop 为 [Pi coding agent](https://github.com/earendil-works/pi)
提供原生桌面体验。

你可以在一个桌面应用中与 Pi 对话、切换项目、管理会话、选择模型、配置
Provider，并使用 Pi 的扩展、技能、提示词模板和包。

![Pi Desktop](assets/screenshots/pi-desktop.png)

## 主要功能

- Pi 原生桌面体验
- 项目与会话管理
- 流式回复、推理、工具和附件
- 模型、Provider 与思考级别控制
- Pi 包、扩展、技能和提示词模板
- 英文与简体中文界面
- 兼容 Pi 的会话与配置

Agent 行为、会话、工具、设置与资源始终以 Pi 为准。Pi Desktop 只负责呈现
Pi 的桌面体验，不创建另一套助手或数据模型。

## 独立纯浏览器客户端

独立的 `apps/web` 目标会直接在页面内运行 Pi 的浏览器安全 Agent Loop。它使用
`@earendil-works/pi-agent-core` 和 `@earendil-works/pi-ai`，不会启动 Node.js
服务，也不会把 Pi CLI 打进网页。Web 与 Desktop 直接渲染同一份 Thread、
Composer、消息、队列、模型选择器、附件、会话项、控件、主题和翻译资源；
两端只有 Pi Runtime 与平台能力适配器不同。

```bash
npm install
npm run dev:web
```

生产构建使用 `npm run build:web`。配置的 OpenAI 兼容模型端点必须允许浏览器
CORS 请求。API 密钥保存在当前浏览器的 localStorage 中，会话记录保存在
IndexedDB 中；关闭页面会停止正在进行的任务。

该浏览器目标有意与 Pi Desktop 的会话和配置完全分离。它支持多组浏览器模型连接
与思考级别、图片/文本附件、会话重命名/归档/删除/导入/导出、Pi steering 与
follow-up 队列、自动/手动上下文压缩、Provider 重试、浏览器项目目录访问、Pi
read/write/edit/find/grep/ls 工具、技能和提示词模板。Shell、Git、PWA 安装、
多标签页协调、扩展和包不在本阶段范围内。

## 探索 Pi

### 软件包

![Pi Desktop 中的 Pi 软件包](assets/screenshots/pi-packages.png)

### 设置

![Pi Desktop 中的 Pi 设置](assets/screenshots/pi-settings.png)

## Pi

- [Pi GitHub](https://github.com/earendil-works/pi)
- [Pi 文档](https://pi.dev/docs/latest)

Pi Desktop 是社区项目，不是 Earendil 官方产品。
