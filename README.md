# Pi Desktop

[English](README.md) | [简体中文](README.zh-CN.md)

Pi Desktop brings the [Pi coding agent](https://github.com/earendil-works/pi)
to a native desktop interface.

Chat with Pi, work across projects, manage sessions, choose models, configure
providers, and use Pi extensions, skills, prompt templates, and packages—all
from one desktop application.

![Pi Desktop](assets/screenshots/pi-desktop.png)

## Highlights

- Native desktop experience for Pi
- Project and session management
- Streaming responses, reasoning, tools, and attachments
- Model, provider, and thinking-level controls
- Pi packages, extensions, skills, and prompt templates
- English and Simplified Chinese interface
- Compatible with Pi sessions and configuration

Pi remains the source of truth for agent behavior, sessions, tools, settings,
and resources. Pi Desktop presents the Pi experience without creating a
separate assistant or a separate data model.

## Standalone browser client

The standalone `apps/web` target runs Pi's browser-safe Agent loop directly in
the page. It uses `@earendil-works/pi-agent-core` and
`@earendil-works/pi-ai`; it does not start a Node.js service or bundle the Pi
CLI. Web and Desktop render the same shared Thread, Composer, messages, queue,
model selector, attachments, session items, controls, theme, and translations;
only their Pi runtime and platform capability adapters differ.

```bash
npm install
npm run dev:web
```

Use `npm run build:web` for a production build. Web exposes Pi's built-in
API-key Provider and model catalogs plus custom OpenAI-compatible Providers.
Direct model endpoints must allow browser CORS requests. API keys are stored in
this browser's local storage, while transcripts are stored in IndexedDB.
Closing the page stops an active run.

This browser target is intentionally separate from Pi Desktop sessions and
configuration. It supports multiple browser Provider credentials and Pi's
built-in model catalogs, thinking levels, image/text attachments, session
rename/archive/delete/import/export, Pi steering and follow-up queues,
automatic/manual context compaction, Provider retries, optional browser folder
access, Pi read/write/edit/find/grep/ls tools, skills, and prompt templates.
Shell, Git, PWA installation, multi-tab coordination, extensions, and packages
are intentionally out of scope.

## Explore Pi

### Packages

![Pi packages in Pi Desktop](assets/screenshots/pi-packages.png)

### Settings

![Pi settings in Pi Desktop](assets/screenshots/pi-settings.png)

## Pi

- [Pi on GitHub](https://github.com/earendil-works/pi)
- [Pi documentation](https://pi.dev/docs/latest)

Pi Desktop is a community project and is not an official Earendil product.
