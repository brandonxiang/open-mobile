## Comments

- 已完成回放引擎：
  - `server/replay-engine.ts`：`uiSignature` / `waitForStableUi`（连续两帧控件树一致或超时）、`replayMemory` / `replayMemoryById`（前台包名核对并按需拉起 → 每步等稳定 → 锚点降级匹配、无匹配时退回按分辨率折算的录制坐标 → 执行 tap/swipe/type/key/app → 首个失败步停并截图 → 结果写入历史）。
  - `server/replay-history.ts`：`<id>.runs.json`，新结果在前，保留最近 20 条。
  - `server/phone-tools.ts` 导出 `resolveKeyCode` 供回放复用按键映射。
  - 服务端接口：`POST /api/memories/:id/run`（可传 serial，未连接返回 409）、`GET /api/memories/:id/runs`。
  - 测试：`server/__tests__/replay-engine.test.ts`（12 项：稳定等待、超时、跨分辨率锚点、坐标兜底、失败停步与截图、拉起应用、非 ASCII 输入失败、历史裁剪）、`memory-routes.test.ts` 新增 run/runs 用例；全套 190 项通过，`vp check` / `vp build` 通过。
