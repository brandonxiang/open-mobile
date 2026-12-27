// @vitest-environment node
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  createMemory,
  deleteMemory,
  listMemories,
  memoriesRootDir,
  readMemory,
  renameMemory,
  replaceMemorySteps,
  updateMemorySteps,
  writeMemory,
} from '../memory-store';

let tmpDir: string;
let previousDir: string | undefined;

beforeEach(() => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), 'openmob-memories-'));
  previousDir = process.env.OPENMOB_MEMORIES_DIR;
  process.env.OPENMOB_MEMORIES_DIR = tmpDir;
});

afterEach(() => {
  if (previousDir === undefined) {
    delete process.env.OPENMOB_MEMORIES_DIR;
  } else {
    process.env.OPENMOB_MEMORIES_DIR = previousDir;
  }
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('memory-store', () => {
  it('creates a memory on disk under the configured root', () => {
    const memory = createMemory({
      name: '每日签到',
      source: 'manual',
      packageName: 'com.demo',
      screen: { width: 1080, height: 2400 },
    });

    expect(memoriesRootDir()).toBe(tmpDir);
    expect(existsSync(path.join(tmpDir, `${memory.id}.json`))).toBe(true);
    expect(readMemory(memory.id)).toEqual(memory);
    expect(memory.steps).toEqual([]);
  });

  it('rejects an empty name and an unknown source', () => {
    expect(() => createMemory({ name: '  ', source: 'manual' })).toThrow(/名称/);
    expect(() => createMemory({ name: 'x', source: 'unknown' as unknown as 'manual' })).toThrow(
      /录制来源/,
    );
  });

  it('normalizes step titles from the action and anchor', () => {
    const memory = createMemory({
      name: '签到',
      source: 'manual',
      steps: [
        {
          action: { tool: 'tap', x: 540, y: 1200 },
          anchor: {
            text: '签到',
            relBounds: { left: 0.1, top: 0.4, right: 0.9, bottom: 0.6 },
          },
          point: { x: 540, y: 1200 },
        },
      ],
    });
    expect(memory.steps).toHaveLength(1);
    expect(memory.steps[0]?.title).toBe('点击 签到');
    expect(memory.steps[0]?.id).toBeTruthy();
    expect(memory.steps[0]?.point).toEqual({ x: 540, y: 1200 });
  });

  it('appends steps to the same source and refuses another source', () => {
    const memory = createMemory({ name: '签到', source: 'manual' });
    const updated = updateMemorySteps(memory.id, 'manual', [
      { action: { tool: 'key', key: 'back' } },
    ]);
    expect(updated.steps).toHaveLength(1);
    expect(updated.steps[0]?.title).toBe('按键 back');
    expect(() =>
      updateMemorySteps(memory.id, 'agent', [{ action: { tool: 'key', key: 'home' } }]),
    ).toThrow(/一种录制来源/);
    expect(readMemory(memory.id)?.steps).toHaveLength(1);
  });

  it('renames a memory and rejects empty or unknown targets', () => {
    const memory = createMemory({ name: '旧名', source: 'manual' });
    const renamed = renameMemory(memory.id, '  新名字  ');
    expect(renamed.name).toBe('新名字');
    expect(readMemory(memory.id)?.name).toBe('新名字');
    expect(() => renameMemory(memory.id, '   ')).toThrow(/名称/);
    expect(() => renameMemory('missing', 'x')).toThrow(/记忆不存在/);
  });

  it('replaces the whole step list while keeping source and ids', () => {
    const memory = createMemory({
      name: '签到',
      source: 'manual',
      steps: [{ action: { tool: 'key', key: 'back' } }, { action: { tool: 'key', key: 'home' } }],
    });
    const [first, second] = memory.steps;
    const replaced = replaceMemorySteps(memory.id, [second!, first!]);
    expect(replaced.source).toBe('manual');
    expect(replaced.steps.map((step) => step.id)).toEqual([second!.id, first!.id]);

    const emptied = replaceMemorySteps(memory.id, []);
    expect(emptied.steps).toEqual([]);
  });

  it('throws when updating a memory that does not exist', () => {
    expect(() =>
      updateMemorySteps('missing', 'manual', [{ action: { tool: 'key', key: 'back' } }]),
    ).toThrow(/记忆不存在/);
  });

  it('lists memories newest-updated first and ignores corrupt files', () => {
    const first = createMemory({ name: 'A', source: 'manual' });
    const second = createMemory({ name: 'B', source: 'agent' });
    writeMemory({ ...first, updatedAt: '2030-01-01T00:00:00.000Z' });
    writeFileSync(path.join(tmpDir, 'broken.json'), '{ not json', 'utf8');
    writeFileSync(path.join(tmpDir, 'notes.txt'), 'ignore me', 'utf8');

    const list = listMemories();
    expect(list.map((memory) => memory.id)).toEqual([first.id, second.id]);
  });

  it('deletes a memory and reports whether it existed', () => {
    const memory = createMemory({ name: '临时', source: 'manual' });
    expect(deleteMemory(memory.id)).toBe(true);
    expect(readMemory(memory.id)).toBeUndefined();
    expect(deleteMemory(memory.id)).toBe(false);
  });

  it('does not read memories via unsafe ids', () => {
    createMemory({ id: '../escape', name: 'x', source: 'manual' });
    expect(readMemory('../escape')).toBeUndefined();
  });
});
