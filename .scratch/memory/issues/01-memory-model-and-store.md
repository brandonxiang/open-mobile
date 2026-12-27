Status: ready-for-agent

# 01 记忆数据模型、来源锁定与存储

## 目标

定义一条记忆（Memory）的磁盘格式与纯函数工具，供录制、回放、调度三端共用。不涉及 HTTP 路由与界面。

## 内容

- `server/memory-model.ts`
  - `Memory`、`MemoryStep`、`MemoryAction`、`MemoryAnchor` 类型。
  - `source: 'manual' | 'agent'` 写入后不可变；`appendSteps(memory, source, steps)` 在来源不一致时抛错。
  - 锚点辅助：`anchorFromPoint(nodes, point, screen)` 把点击坐标反解到命中的控件节点（优先 clickable、面积最小）；`resolveAnchor(nodes, anchor, screen)` 按 id > text > desc > 相对 bounds 降级匹配，坐标只作兜底。
  - 相对 bounds 以屏幕占比（0..1）存储，匹配时按当前分辨率折算。
- `server/memory-store.ts`
  - 根目录 `~/.openmob/memories/`，可用 `OPENMOB_MEMORIES_DIR` 覆盖（测试用）。
  - `listMemories` / `readMemory` / `writeMemory` / `deleteMemory`，文件名 `<id>.json`，id 做路径安全处理。

## 测试

`server/__tests__/memory-model.test.ts`、`server/__tests__/memory-store.test.ts`：来源混合被拒、锚点各级匹配的优先级与兜底、往返读写。

## Comments

- 已完成：`server/memory-model.ts`、`server/memory-store.ts`，测试 `server/__tests__/memory-{model,store}.test.ts`（22 项通过），`vp check` 无错误。
