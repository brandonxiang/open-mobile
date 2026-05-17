# Agent Implementation Plan

## Overview

Build the left-side assistant into a real mobile app review agent. Users should be able to describe goals in the conversation pane, the agent should inspect the right-side Android projection, decide on the next action, execute safe phone controls, and report progress back into the chat. The current app already has the core shell: `src/App.tsx` renders a left chat surface and a right Android cast surface, while `src/services/androidCast.ts` connects through WebUSB/scrcpy and injects pointer events into the phone screen. The remaining work is to add an agent runtime, a phone-control command layer, screen observation, and a safe interaction loop.

## Current State

- `src/App.tsx` contains a two-pane review console with `@ant-design/x` chat components, prompt shortcuts, resizable left pane, Android connection controls, and pointer forwarding to the projected canvas.
- `src/services/androidCast.ts` starts scrcpy, renders the device into a canvas, tracks video size, and exposes `injectPointerEvent(event, target)` for direct user pointer control.
- Electron already grants trusted WebUSB permissions for Android devices through `electron/main.cjs`.
- The left assistant currently returns canned messages only. It does not call a model, does not observe the phone screen, and cannot execute structured actions.

## Goals

- Users can chat with the agent in the left pane and receive streamed, contextual replies.
- The agent can observe the right phone surface using screenshots and structured device/session state.
- The agent can perform bounded actions on the phone, such as tap, long press, swipe, type text, press back/home, wait, and optionally launch or focus an app.
- Every phone action is visible in the conversation timeline and has clear status, errors, and cancellation behavior.
- Risky actions require confirmation before execution.
- The implementation remains testable without a physical phone by using mock agent and mock phone-control adapters.

## Non-Goals

- Do not build a full autonomous device farm.
- Do not bypass Android permission dialogs or app-level security controls.
- Do not require a specific LLM provider in UI code. Keep model integration behind a small API boundary.
- Do not rewrite the existing WebUSB/scrcpy casting stack unless the command layer requires a focused extension.

## Architecture Decisions

- Use a vertical agent loop: user message -> context snapshot -> model/tool decision -> phone action -> observation -> assistant response.
- Keep browser UI free of secrets. Model calls should go through an Electron IPC handler or a backend endpoint, not directly from React with provider keys.
- Add a `PhoneControlSession` abstraction beside the existing cast session. Pointer injection, keyboard input, Android key events, screenshots, and app commands should be exposed as typed commands.
- Represent agent tools as serializable command objects. This gives the UI a stable way to render pending/running/succeeded/failed tool calls.
- Default to approval gates for destructive or privacy-sensitive actions: submitting forms, deleting data, purchasing, sending messages, sharing files, granting permissions, or leaving the current app.
- Use mock adapters for tests and demos, because WebUSB and real device state are hard to reproduce in CI.

## Proposed Module Shape

- `src/agent/types.ts`: shared message, run, tool-call, observation, and approval types.
- `src/agent/runtime.ts`: state machine for one agent run, including cancellation, tool execution, and event streaming.
- `src/agent/tools.ts`: typed tool schemas for phone operations.
- `src/agent/providers/*`: model provider boundary, starting with a mock provider and one real provider adapter.
- `src/services/phoneControl.ts`: high-level phone commands built on top of `AndroidCastSession` and ADB/scrcpy control primitives.
- `src/components/AgentConversation/*`: chat timeline, streaming response, tool-call cards, approval prompts, and run controls.
- `src/components/PhoneStage/*`: extracted phone projection, status panel, and visual action overlay.
- `src/test/mocks/*`: mock model provider, mock phone session, and sample observations.

## Data Flow

1. User submits a chat message in the assistant pane.
2. UI creates an `AgentRun` with the user goal, conversation history, phone connection state, and a fresh observation.
3. Agent runtime streams assistant text and tool-call events back to React.
4. Runtime validates each tool call against connection state, safety policy, and coordinate bounds.
5. Approved tools execute through `PhoneControlSession`.
6. UI appends tool progress to the conversation and updates the phone overlay.
7. Runtime captures a follow-up observation and either continues or finishes with a summary.

## Task List

### Phase 1: Foundation

#### Task 1: Extract Agent and Phone UI Boundaries

**Description:** Split the current large `App.tsx` into focused components for conversation, shell layout, and phone stage while preserving the existing behavior.

**Acceptance criteria:**

- [ ] Left chat, prompt shortcuts, sender, resizer, Android connect/disconnect, side panel collapse, and direct pointer control still work.
- [ ] `App.tsx` becomes orchestration rather than owning all view markup.
- [ ] No new agent behavior is introduced in this task.

**Verification:**

- [ ] `vp check`
- [ ] `vp test`
- [ ] Manual check: start `vp dev`, connect or mock the phone state, resize panes, and verify direct canvas pointer control still routes through the existing session.

**Dependencies:** None

**Files likely touched:**

- `src/App.tsx`
- `src/App.scss`
- `src/components/AgentConversation/index.tsx`
- `src/components/PhoneStage/index.tsx`

**Estimated scope:** M

#### Task 2: Define Agent Runtime Types

**Description:** Add typed contracts for agent messages, run lifecycle, observations, phone tools, approvals, and errors.

**Acceptance criteria:**

- [ ] Message types support user text, assistant text, tool calls, tool results, and system/status events.
- [ ] Tool-call types cover tap, long press, swipe, type text, key press, wait, screenshot, and app launch/focus.
- [ ] Run state includes idle, thinking, waiting for approval, executing tool, cancelled, failed, and completed.

**Verification:**

- [ ] Type checks pass through `vp check`.
- [ ] Unit tests validate representative tool payloads and rejected invalid payloads.

**Dependencies:** Task 1 can run in parallel if contracts are coordinated.

**Files likely touched:**

- `src/agent/types.ts`
- `src/agent/tools.ts`
- `src/agent/tools.test.ts`

**Estimated scope:** S

#### Task 3: Add Phone Control Session Abstraction

**Description:** Wrap existing `AndroidCastSession` with higher-level commands that an agent can execute without needing DOM pointer events.

**Acceptance criteria:**

- [ ] `tap`, `longPress`, and `swipe` accept normalized screen coordinates and map them to video/canvas coordinates safely.
- [ ] `typeText`, `pressBack`, `pressHome`, and `wait` have typed command results, even if some commands initially use a mock or limited implementation.
- [ ] Commands return structured success/failure data for the chat timeline.

**Verification:**

- [ ] Unit tests cover coordinate bounds, missing session behavior, and command result formatting.
- [ ] Existing `androidCast` tests continue passing.

**Dependencies:** Task 2

**Files likely touched:**

- `src/services/phoneControl.ts`
- `src/services/phoneControl.test.ts`
- `src/services/androidCast.ts`

**Estimated scope:** M

### Checkpoint: Foundation

- [ ] Existing projection flow still works.
- [ ] Agent and phone command contracts are typed and tested.
- [ ] `vp check` and `vp test` pass.

### Phase 2: Conversational Agent Loop

#### Task 4: Implement Mock Agent Runtime

**Description:** Build the agent run state machine with a deterministic mock provider before connecting any real model.

**Acceptance criteria:**

- [ ] Submitting a message creates a run and streams assistant/status events into the conversation.
- [ ] Mock provider can request a sample phone action and receive a tool result.
- [ ] User can cancel an active run.

**Verification:**

- [ ] Unit tests cover normal completion, tool failure, and cancellation.
- [ ] Manual check: send a message and see streamed text plus a rendered tool action in the left pane.

**Dependencies:** Tasks 2 and 3

**Files likely touched:**

- `src/agent/runtime.ts`
- `src/agent/providers/mock.ts`
- `src/hooks/useAgentRun.ts`
- `src/components/AgentConversation/index.tsx`

**Estimated scope:** M

#### Task 5: Add Observation Capture

**Description:** Give the agent a snapshot of the current phone context, including connection status, device metadata, video size, recent logs, and a canvas screenshot when available.

**Acceptance criteria:**

- [ ] Runtime can request an observation before and after tool execution.
- [ ] Screenshot capture fails gracefully when the phone is disconnected or browser security blocks capture.
- [ ] Observation metadata is small enough to send to a model provider without dumping unnecessary UI state.

**Verification:**

- [ ] Unit tests cover connected, disconnected, and screenshot failure paths.
- [ ] Manual check: debug output or mocked provider receives the expected observation shape.

**Dependencies:** Task 4

**Files likely touched:**

- `src/agent/observations.ts`
- `src/agent/observations.test.ts`
- `src/components/PhoneStage/index.tsx`

**Estimated scope:** M

#### Task 6: Render Tool Calls and Approvals in Chat

**Description:** Replace canned assistant messages with a timeline that can show model text, planned actions, running states, results, errors, approval prompts, and cancellation.

**Acceptance criteria:**

- [ ] Tool calls display the action name, target, coordinates or text summary, and status.
- [ ] Approval prompts block execution until the user approves or rejects.
- [ ] Failed actions are visible and leave the run in a recoverable state.

**Verification:**

- [ ] Component tests cover tool-card rendering and approval button behavior.
- [ ] Manual check: mock provider emits a risky action and the UI requires approval before execution.

**Dependencies:** Task 4

**Files likely touched:**

- `src/components/AgentConversation/ToolCallCard.tsx`
- `src/components/AgentConversation/ApprovalCard.tsx`
- `src/components/AgentConversation/index.tsx`
- `src/App.scss`

**Estimated scope:** M

### Checkpoint: Agent Loop

- [ ] User can chat with a mock agent.
- [ ] Mock agent can request phone actions and receive results.
- [ ] Approval, cancellation, and error states are visible.
- [ ] `vp check` and `vp test` pass.

### Phase 3: Real Phone Actions

#### Task 7: Complete Phone Command Execution

**Description:** Implement the full command set using scrcpy control and ADB where available.

**Acceptance criteria:**

- [ ] Tap, long press, swipe, and wait execute against the projected Android screen.
- [ ] Text entry and key presses work when supported by the active control channel.
- [ ] Unsupported commands return clear errors rather than silently doing nothing.

**Verification:**

- [ ] Unit tests cover command builders and unsupported-channel errors.
- [ ] Manual check on a USB-debugging Android device: tap a visible button, swipe a scroll view, type into a focused input, and press back.

**Dependencies:** Task 3

**Files likely touched:**

- `src/services/phoneControl.ts`
- `src/services/androidCast.ts`
- `src/services/phoneControl.test.ts`

**Estimated scope:** M

#### Task 8: Add Visual Action Overlay

**Description:** Show where the agent is about to act and what it just did on the right phone surface.

**Acceptance criteria:**

- [ ] Taps, long presses, and swipes render short-lived overlays on top of the phone stage.
- [ ] Overlay never blocks direct user pointer control.
- [ ] Overlay is synchronized with tool-call status in the chat.

**Verification:**

- [ ] Component tests verify overlay rendering from action events.
- [ ] Manual check: mock and real actions show the correct indicator positions.

**Dependencies:** Tasks 6 and 7

**Files likely touched:**

- `src/components/PhoneStage/ActionOverlay.tsx`
- `src/components/PhoneStage/index.tsx`
- `src/App.scss`

**Estimated scope:** S

#### Task 9: Connect Real Model Provider Boundary

**Description:** Add the first real provider adapter behind the agent provider interface. Keep credentials outside browser-rendered React code.

**Acceptance criteria:**

- [ ] Provider receives conversation history, current observation, available tools, and safety policy.
- [ ] Provider streams text and structured tool calls into the runtime.
- [ ] Missing credentials or backend connection failures produce user-readable errors.

**Verification:**

- [ ] Provider tests use mocked network/IPC responses.
- [ ] Manual check: one real conversation can inspect the phone and propose or execute a safe action.

**Dependencies:** Tasks 4, 5, and 6

**Files likely touched:**

- `src/agent/providers/index.ts`
- `src/agent/providers/openai.ts` or equivalent provider adapter
- `electron/main.cjs`
- `electron/preload.cjs`
- `src/types/electron.d.ts`

**Estimated scope:** M

### Checkpoint: Real Interaction

- [ ] Agent can observe the phone and execute at least tap, swipe, text, and back.
- [ ] User can interrupt or cancel a run.
- [ ] Risky actions require confirmation.
- [ ] `vp check`, `vp test`, and a manual Android smoke test pass.

### Phase 4: Review Workflow Polish

#### Task 10: Add Review Session Memory

**Description:** Persist session transcript, action history, observations, and final findings for the current app review.

**Acceptance criteria:**

- [ ] User can see what the agent did and why.
- [ ] Refreshing during a session does not lose the transcript if local storage is available.
- [ ] Sensitive data is not persisted by default unless the user explicitly opts in.

**Verification:**

- [ ] Tests cover serialization redaction and restore behavior.
- [ ] Manual check: reload and verify safe transcript recovery.

**Dependencies:** Task 6

**Files likely touched:**

- `src/agent/sessionStore.ts`
- `src/agent/sessionStore.test.ts`
- `src/components/AgentConversation/index.tsx`

**Estimated scope:** S

#### Task 11: Add Final Review Report

**Description:** Let the agent produce a concise report with findings, reproduction steps, device context, and action trace.

**Acceptance criteria:**

- [ ] Report separates findings, evidence, reproduction steps, and suggested fixes.
- [ ] Report includes device model, Android version, and relevant observation timestamps.
- [ ] User can copy or export the report from the conversation pane.

**Verification:**

- [ ] Component tests cover report rendering.
- [ ] Manual check: complete a mock review and export/copy the summary.

**Dependencies:** Tasks 9 and 10

**Files likely touched:**

- `src/components/AgentConversation/ReviewReport.tsx`
- `src/agent/report.ts`
- `src/agent/report.test.ts`

**Estimated scope:** S

#### Task 12: Harden UX and Failure Modes

**Description:** Polish disconnected states, connection loss, unsupported browser messaging, long-running run status, and recovery paths.

**Acceptance criteria:**

- [ ] Agent cannot execute phone tools while the phone is disconnected.
- [ ] Connection loss cancels or pauses active runs with a clear recovery message.
- [ ] Empty, duplicate, and rapid-fire user submissions are handled gracefully.

**Verification:**

- [ ] Tests cover disconnected execution, run cancellation, and duplicate submit handling.
- [ ] Manual check: unplug the device during a mock run and verify the UI recovers.

**Dependencies:** Tasks 7 and 9

**Files likely touched:**

- `src/agent/runtime.ts`
- `src/hooks/useAgentRun.ts`
- `src/components/AgentConversation/index.tsx`
- `src/components/PhoneStage/index.tsx`

**Estimated scope:** M

### Checkpoint: Complete

- [ ] All feature acceptance criteria are met.
- [ ] `vp check` passes.
- [ ] `vp test` passes.
- [ ] Manual Android smoke test passes in Chromium or Electron.
- [ ] Documentation and TODO list are updated with completed tasks and known limitations.

## Risks and Mitigations

| Risk                                                                | Impact | Mitigation                                                                                                |
| ------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------- |
| Browser WebUSB/WebCodecs behavior differs across environments       | High   | Keep Electron permission handling tested and show clear unsupported-state messages.                       |
| Agent performs unintended destructive actions                       | High   | Add policy validation, approval gates, visible tool cards, and cancellation.                              |
| Real phone tests are hard to automate in CI                         | Medium | Use mock providers/adapters for unit tests and maintain a manual smoke checklist.                         |
| Canvas screenshot observation may be too weak for robust automation | Medium | Start with screenshots plus metadata, then add OCR/accessibility dumps through ADB if needed.             |
| Provider credentials leak into the renderer                         | High   | Route provider calls through Electron IPC or backend endpoints and never expose secret env vars to React. |
| Coordinate mapping becomes inaccurate after resize or rotation      | Medium | Store video size and rendered canvas bounds per observation; test portrait, landscape, and resize cases.  |

## Open Questions

- Which model provider should the first real adapter use?
- Should the app run primarily in Electron, normal Chromium, or both for the agent feature?
- Do we need ADB shell-level commands such as `input text`, `am start`, and `uiautomator dump`, or should the first milestone stay scrcpy-control-only?
- Which actions should always require user approval for this product?
- Should transcripts and screenshots be persisted locally, exported only on demand, or never stored by default?

## Parallelization Opportunities

- Tasks 1 and 2 can run in parallel after agreeing on public prop/type names.
- Task 5 observation capture can run alongside Task 6 chat rendering once `AgentRunEvent` is defined.
- Task 8 visual overlays can run alongside Task 9 provider integration.
- Task 10 session memory and Task 11 report generation can run in parallel after the message/action history schema stabilizes.
