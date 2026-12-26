// @vitest-environment node
import { describe, expect, it } from 'vite-plus/test';
import { APPROVAL_MODES, SYSTEM_PROMPT, needsApproval, normalizeApprovalMode } from '../agent-runs';

describe('approval policy', () => {
  it('normalizes unknown values to auto-safe', () => {
    expect(APPROVAL_MODES).toEqual(['always-ask', 'auto-safe', 'full-approve']);
    expect(normalizeApprovalMode('always-ask')).toBe('always-ask');
    expect(normalizeApprovalMode('full-approve')).toBe('full-approve');
    expect(normalizeApprovalMode(undefined)).toBe('auto-safe');
    expect(normalizeApprovalMode('bogus')).toBe('auto-safe');
  });

  it('asks only according to the configured mode', () => {
    // always-ask: everything except read-only tools
    expect(needsApproval('always-ask', 'read')).toBe(false);
    expect(needsApproval('always-ask', 'interactive')).toBe(true);
    expect(needsApproval('always-ask', 'high')).toBe(true);

    // auto-safe: only high risk
    expect(needsApproval('auto-safe', 'read')).toBe(false);
    expect(needsApproval('auto-safe', 'interactive')).toBe(false);
    expect(needsApproval('auto-safe', 'high')).toBe(true);

    // full-approve: never ask
    expect(needsApproval('full-approve', 'read')).toBe(false);
    expect(needsApproval('full-approve', 'interactive')).toBe(false);
    expect(needsApproval('full-approve', 'high')).toBe(false);
  });
});

describe('system prompt', () => {
  it('teaches observation, planning, safety and reply-only output', () => {
    expect(SYSTEM_PROMPT).toContain('思考');
    expect(SYSTEM_PROMPT).toContain('ui');
    expect(SYSTEM_PROMPT).toContain('screenshot');
    expect(SYSTEM_PROMPT).toContain('不可逆');
    expect(SYSTEM_PROMPT).toContain('最终答复');
  });
});
