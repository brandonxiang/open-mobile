# 命令行

CLI 负责启动 sidecar（网页 + Agent API + 调度器），或对已连接设备执行一次单独任务。

## 命令

| 命令                       | 说明                                                        |
| -------------------------- | ----------------------------------------------------------- |
| `openmob`、`openmob serve` | 启动本地服务（默认）并打开浏览器。                          |
| `openmob replay <id>`      | 在已连接设备上立即回放一条记忆。                            |
| `openmob memories`         | 列出记忆及其来源、步数、上次结果与下次运行时间。            |
| `openmob doctor`           | 检查 Node.js、网页构建、Pi 模型、adb 设备、端口与更新状态。 |
| `openmob update`           | 从 git 或包管理器升级到最新版本。                           |
| `openmob help`             | 显示用法。                                                  |

## 选项

| 参数                | 环境变量               | 默认值                | 说明                         |
| ------------------- | ---------------------- | --------------------- | ---------------------------- |
| `-p, --port <port>` | `PORT`                 | `4173`                | 监听端口（占用时自动递增）。 |
| `--host <host>`     | `HOST`                 | `127.0.0.1`           | 监听地址。                   |
| `--dist <dir>`      | `OPENMOB_DIST`         | `./dist`              | 构建好的网页目录。           |
| `--serial <id>`     |                        | 第一台可用设备        | 回放使用的设备 serial。      |
| `--no-open`         | `OPENMOB_NO_OPEN=1`    | 自动打开              | 不自动打开浏览器。           |
|                     | `OPENMOB_MEMORIES_DIR` | `~/.openmob/memories` | 记忆与运行历史的存放目录。   |

## 环境变量

- `OPENMOB_AI_API_KEY`、`OPENMOB_DEEPSEEK_API_KEY`、`ANTHROPIC_API_KEY` — 模型凭据（也可用 `~/.pi/auth.json`）。
- `OPENMOB_SESSIONS_DIR` — 对话存放目录（默认 `~/.openmob/sessions`）。
- `OPENMOB_MEMORIES_DIR` — 记忆与运行历史存放目录（默认 `~/.openmob/memories`）。
- `OPENMOB_REGISTRY` — 更新检查使用的 npm registry（不会隐式访问 npm）。
- `OPENMOB_NO_UPDATE_CHECK=1` — 关闭启动时的更新提示。
