// @vitest-environment node
import { mkdtempSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { createOpenMobileServer } from '../http-server';

const server = createOpenMobileServer({ distDir: makeDistFixture() });
let baseUrl = '';

function makeDistFixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'openmobile-dist-'));
  writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>OpenMobile</title>');
  return dir;
}

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('open-mobile server', () => {
  it('serves the built web app', async () => {
    const response = await fetch(`${baseUrl}/`);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('OpenMobile');
  });

  it('serves the agent health endpoint', async () => {
    const response = await fetch(`${baseUrl}/api/agent/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it('reports an error event for unknown models', async () => {
    const response = await fetch(`${baseUrl}/api/agent/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        conversationId: 'test',
        userMessage: 'hi',
        config: { model: 'openai/definitely-not-a-model' },
      }),
    });

    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).toContain('"type":"run-start"');
    expect(body).toContain('未找到模型');
    expect(body).toContain('"type":"done"');
  });
});
