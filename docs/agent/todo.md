# Agent TODO

## Milestone 1: Foundation

- [x] Extract `AgentConversation` from `src/App.tsx`.
- [x] Extract `PhoneStage` from `src/App.tsx`.
- [x] Keep resize, prompt shortcuts, sender, Android connect/disconnect, side panel collapse, and direct pointer forwarding working after extraction.
- [x] Add `src/agent/types.ts` with message, run, observation, approval, and tool result types.
- [x] Add `src/agent/tools.ts` with tap, long press, swipe, type text, key press, wait, screenshot, and app launch/focus command definitions.
- [x] Add unit tests for tool payload validation.
- [x] Add `src/services/phoneControl.ts` as a high-level command adapter over the existing Android cast session.
- [x] Add unit tests for coordinate mapping, disconnected sessions, and command result formatting.
- [x] Run `vp check`.
- [x] Run `vp test`.

## Milestone 2: Mock Agent Loop

- [x] Add `src/agent/runtime.ts` with run lifecycle, cancellation, and tool execution.
- [x] Add `src/agent/providers/mock.ts`.
- [x] Add `src/hooks/useAgentRun.ts`.
- [x] Wire chat submit to the agent runtime instead of canned replies.
- [x] Render streamed assistant text in the conversation timeline.
- [ ] Render tool-call cards with pending, running, succeeded, failed, and cancelled states.
- [ ] Add approval prompts for risky actions.
- [x] Add run cancel control.
- [x] Add tests for normal completion, tool failure, and cancellation.
- [ ] Add tests for approval flow.
- [ ] Manually verify a mock run can request an action and show a result.

## Milestone 3: Observation and Real Phone Control

- [x] Add `src/agent/observations.ts`.
- [x] Capture connection state, device info, video size, recent logs, and current screenshot when available.
- [x] Gracefully handle disconnected phone and screenshot failure paths.
- [ ] Implement real tap execution.
- [ ] Implement real long press execution.
- [ ] Implement real swipe execution.
- [ ] Implement text entry support or return a typed unsupported error if the active channel cannot do it yet.
- [ ] Implement Android back/home key support or return a typed unsupported error if the active channel cannot do it yet.
- [ ] Add right-side visual overlay for agent taps and swipes.
- [ ] Manually test tap, swipe, text input, and back on a USB-debugging Android phone.

## Milestone 4: Real Provider Integration

- [ ] Choose the first real model provider.
- [ ] Add provider interface implementation behind `src/agent/providers/index.ts`.
- [ ] Route provider calls through Electron IPC or a backend endpoint so secrets stay out of React.
- [ ] Add missing-credential and provider-error states.
- [ ] Stream model text and structured tool calls into the existing runtime.
- [ ] Pass observation data and available tool schemas to the provider.
- [ ] Add mocked provider network/IPC tests.
- [ ] Manually verify one real conversation can inspect the phone and propose or execute a safe action.

## Milestone 5: Review Workflow Polish

- [ ] Persist safe session transcript and action history for the current review.
- [ ] Redact or avoid persisting screenshots and sensitive text by default.
- [ ] Add final report generation with findings, evidence, reproduction steps, device context, and suggested fixes.
- [ ] Add copy/export affordance for the final report.
- [ ] Handle device disconnect during an active run.
- [ ] Prevent phone tools from executing while disconnected.
- [ ] Handle empty, duplicate, and rapid-fire submissions.
- [ ] Update docs with completed behavior and known limitations.
- [ ] Run `vp check`.
- [ ] Run `vp test`.
- [ ] Run a manual Android smoke test in Chromium or Electron.

## Manual Android Smoke Checklist

- [ ] Start the app with `vp dev` or `vp run electron:dev`.
- [ ] Connect an Android phone with USB debugging enabled.
- [ ] Click `Connect Android` and confirm the live screen appears.
- [ ] Send a chat goal that requires observation only.
- [ ] Send a chat goal that asks the agent to tap a safe visible control.
- [ ] Verify the action appears in the chat timeline before or while it happens.
- [ ] Verify the right-side overlay marks the action location.
- [ ] Ask the agent to swipe a scrollable page.
- [ ] Ask the agent to type into a focused input.
- [ ] Cancel an active run and verify no more tools execute.
- [ ] Trigger a risky action and verify approval is required.
- [ ] Disconnect the phone and verify the run pauses or fails with a recoverable message.
