Status: ready-for-agent

# PRD: 汽水音乐识别与自动打开

## Problem Statement

用户在连接了 Android 设备的 OpenMobile 控制台中提出「打开汽水音乐」，Agent 需要自主发现设备上已安装的汽水音乐应用，启动它，并截图验证打开成功。整个过程不需要用户提供任何额外信息（包名、凭据等）。

## Solution

Agent 通过三步流程自主完成：

1. **发现** — 调用 `listApps` 列出设备上所有已安装的第三方应用
2. **识别与启动** — 从列表中定位汽水音乐，调用 `launchApp("汽水音乐")` 启动
3. **验证** — 调用 `screenshot` 截图，确认应用主页已显示

## User Stories

1. 作为用户，我希望直接说「打开汽水音乐」就能自动完成，无需手动查找包名或输入额外参数，以降低使用门槛。
2. 作为用户，我希望 Agent 能在打开后截图确认，以便我知道操作已成功。
3. 作为用户，如果汽水音乐未安装，我希望 Agent 能清晰告知而非崩溃，以便我知道需要先安装。
4. 作为开发者，我希望汽水音乐的包名映射有测试覆盖，以便后续维护时不会回归。

## Implementation Decisions

### Module 1: App Name Alias Mapping (`androidCast.ts`)

**变更位置**：`androidCast.ts` 中的 `createAppSearchTokens` 函数。

- 在 `aliases` 映射表中新增：`汽水音乐 → ['com.luna.music']`
- 导出 `createAppSearchTokens` 函数以便单元测试
- `launchApp("汽水音乐")` 调用链路：`launchAndroidApp` → `resolveLaunchablePackage` → `createAppSearchTokens` → 匹配 `com.luna.music` → `tryLaunchPackage`

现有逻辑无需修改：`resolveLaunchablePackage` 先搜索 launcher activities，失败后用 package 列表模糊匹配，已在两个层面对 `com.luna.music` 生效。

### Module 2: Agent Prompt 强化 (Electron main process)

**变更位置**：`electron/main.cjs` 中的 `buildAgentPrompt` 函数。

- 在 system prompt 中增加一段明确的步骤指引，当用户说「打开 XXX 应用」时，Agent 应遵循三步流程：
  1. `listApps` 发现应用是否已安装
  2. `launchApp(appName)` 启动
  3. `screenshot` 验证
- 如果 `listApps` 中找不到匹配的应用名，告知用户未安装

> 注：Agent prompt 的变更通过集成测试（端到端设备测试）验证，不在单元测试范围内。

## Testing Decisions

### 测试原则

- 只测外部行为，不测内部实现
- 测试应描述「系统能做什么」，而非「系统内部长什么样」
- 测试应能在重构后继续通过

### 测试覆盖

| 测试                                        | 模块                    | 已有/新增 |
| ------------------------------------------- | ----------------------- | --------- |
| `"汽水音乐" → tokens 包含 "com.luna.music"` | `createAppSearchTokens` | ✅ 已新增 |
| 陌生 app 名返回原始 normalized name         | `createAppSearchTokens` | ✅ 已新增 |
| 已有别名（疆度 → com.jiangdu）回归          | `createAppSearchTokens` | ✅ 已新增 |
| Agent prompt 三步流程                       | 集成测试（端到端）      | 后续补充  |

### Prior Art

现有测试风格参考 `androidCast.test.ts`：

- 纯函数测试，无 mock
- 使用 `describe/it/expect` 标准 Vitest API
- 测试观察到的行为（输入/输出），不 mock 内部调用链

## Out of Scope

- 汽水音乐的登录流程（无需登录）
- 汽水音乐的具体功能操作（播放、搜索等）
- Agent 多步操作的持久化和回放
- 对其他音乐应用的别名支持

## Further Notes

- 汽水音乐的 Android package name 为 `com.luna.music`（字节跳动/抖音旗下）
- 如果设备未安装 `com.luna.music`，Agent 会通过 `listApps` 发现并报告「未找到汽水音乐」
- 如果设备上安装了多个名称包含「汽水」的应用，`resolveLaunchablePackage` 的模糊匹配会优先选择 launcher activity 匹配的应用
