# WorkTogether

面向小型开发团队的大语言模型协作开发智能体预立项演示工程。

## 当前版本

`v0.2` 演示工程包含：

- Electron 主进程、preload 和 React 渲染进程。
- SQLite 本地状态存储。
- 共享接口契约 v1.0 的 TypeScript 类型。
- 两名成员的本地窗口基础能力。
- 多项目列表、新建、切换与删除能力。
- 每个项目独立的需求、任务、证据和本地 Git 工作目录。
- 初始化空仓库或克隆现有 Git 仓库。
- 覆盖需求、计划、执行、变更、交接、评审与合并的完整演示流程。

本轮演示系统范围与后续研究计划见项目根目录的工作文档。

## 开发依据

- [共享接口契约 v1.0](./共享接口契约_v1.md)
- [A/B 开发计划](./协作开发原型_AB开发计划.md)
- [B 任务说明书](./B_任务说明书.md)

## 安装

```bash
npm install
cp .env.example .env.local
```

Windows PowerShell：

```powershell
Copy-Item .env.example .env.local
```

如需真实 DeepSeek 计划生成，在 `.env.local` 中配置：

```text
DEEPSEEK_API_KEY=your-key
```

未配置时系统使用明确标注的离线备用计划。

API 配置只保存在当前电脑本地，不会随 Git 仓库同步。其他电脑需要使用自己的
`.env.local` 或 API Key；不要把真实密钥提交到 GitHub。

## 项目管理

“项目管理”页面支持：

- 新建独立项目。
- 在不同项目之间切换。
- 删除非最后一个项目。
- 初始化空 Git 仓库。
- 使用当前电脑已有的 Git 凭据克隆现有仓库。

每个项目的业务状态存储在同一 SQLite 数据库的不同项目记录中，代码仓库则放在
`demo-data/projects/<project-id>` 下。内置项目继续使用 `demo-workspace`。

当前代码执行器仍面向内置库存演示任务。克隆实际仓库后可以先使用项目管理、
需求确认和任务治理功能，但任意代码修改仍需要后续接入通用编码智能体和工具执行循环。

## 开发

```bash
npm run dev
```

## 检查

```bash
npm run typecheck
npm test
npm run build
```

## 目录

```text
src/main/       Electron 主进程、存储和执行服务
src/preload/    window.teamApi 安全桥接
src/renderer/   React 渲染界面
src/shared/     共享接口与类型
demo-template/  演示 Python 仓库模板
```

## 协作

- `main` 始终保持可安装、可启动和可构建。
- A 与 B 从最新 `main` 建立每日功能分支。
- 通过 Pull Request 合并，不直接向 `main` 推送日常开发代码。
- 共享接口变更必须同步更新 `src/shared/contracts.ts` 和接口契约文档。
