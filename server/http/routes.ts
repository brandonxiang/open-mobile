import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  cancelRun,
  deliverApproval,
  getActiveRunInfo,
  resetConversation,
  startAgentRun,
  type AgentRunRequest,
  type AgentRunEvent,
} from '../agent/agent-runs';
import {
  discardAgentRecording,
  getAgentRecordingStatus,
  startAgentRecording,
  stopAgentRecording,
} from '../agent/agent-recording';
import { DEVICE_API_PREFIX, handleDeviceRequest } from './device-routes';
import { localizeErrorMessage, localeFromRequest, t, type ServerLocale } from '../i18n';
import { handleMemoryRequest, isMemoryPath } from './memory-routes';
import { readConversationHistory } from '../agent/agent-history';
import { listAvailableModels, loadPromptTemplates, resolveProjectRoot } from '../agent/pi-runtime';

const API_PREFIX = '/api/agent/';
const MAX_BODY_BYTES = 8 * 1024 * 1024;
function builtinPrompts(locale: ServerLocale) {
  return [
    { name: '/clear', description: t(locale, 'http.builtinClear'), argumentHint: undefined },
    { name: '/new', description: t(locale, 'http.builtinNew'), argumentHint: undefined },
  ];
}

type Next = (error?: unknown) => void;

export function createAgentMiddleware() {
  return (req: IncomingMessage, res: ServerResponse, next: Next) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname.startsWith(DEVICE_API_PREFIX)) {
      handleDeviceRequest(url.pathname, req, res).catch((error) => {
        if (res.headersSent) {
          res.end();
          return;
        }
        sendJson(res, 500, {
          ok: false,
          error: localizeErrorMessage(error, localeFromRequest(req)),
        });
      });
      return;
    }
    if (isMemoryPath(url.pathname)) {
      handleMemoryRequest(url.pathname, req, res).catch((error) => {
        if (res.headersSent) {
          res.end();
          return;
        }
        sendJson(res, 500, {
          ok: false,
          error: localizeErrorMessage(error, localeFromRequest(req)),
        });
      });
      return;
    }
    if (!url.pathname.startsWith(API_PREFIX)) {
      next();
      return;
    }

    handleRequest(url.pathname.slice(API_PREFIX.length), req, res).catch((error) => {
      const message = localizeErrorMessage(error, localeFromRequest(req));
      if (res.headersSent) {
        res.end();
        return;
      }
      sendJson(res, 500, { ok: false, error: message });
    });
  };
}

async function handleRequest(pathname: string, req: IncomingMessage, res: ServerResponse) {
  const locale = localeFromRequest(req);
  if (req.method === 'GET' && pathname === 'health') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'GET' && pathname === 'models') {
    sendJson(res, 200, { ok: true, models: listAvailableModels() });
    return;
  }

  if (req.method === 'GET' && pathname === 'prompts') {
    const templates = await loadPromptTemplates(resolveProjectRoot());
    sendJson(res, 200, { ok: true, prompts: [...builtinPrompts(locale), ...templates] });
    return;
  }

  if (req.method === 'GET' && pathname === 'history') {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const conversationId = url.searchParams.get('conversationId')?.trim();
    if (!conversationId) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.missingConversationId') });
      return;
    }
    sendJson(res, 200, {
      ok: true,
      messages: readConversationHistory(conversationId, resolveProjectRoot(), undefined, locale),
    });
    return;
  }

  if (req.method === 'POST' && pathname === 'run') {
    const body = await readJson<AgentRunRequest>(req);
    await streamRun({ ...body, locale: body.locale ?? locale }, res);
    return;
  }

  if (req.method === 'POST' && pathname === 'approval') {
    const body = await readJson<{
      conversationId: string;
      requestId: string;
      approved: boolean;
    }>(req);
    const delivered = deliverApproval(body.conversationId, body.requestId, body.approved === true);
    sendJson(res, 200, { ok: delivered });
    return;
  }

  if (req.method === 'POST' && pathname === 'cancel') {
    const body = await readJson<{ conversationId: string }>(req);
    sendJson(res, 200, { ok: cancelRun(body.conversationId) });
    return;
  }

  if (req.method === 'POST' && pathname === 'reset') {
    const body = await readJson<{ conversationId: string }>(req);
    sendJson(res, 200, { ok: resetConversation(body.conversationId) });
    return;
  }

  if (pathname === 'recording' && req.method === 'GET') {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const conversationId = url.searchParams.get('conversationId')?.trim();
    if (!conversationId) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.missingConversationId') });
      return;
    }
    sendJson(res, 200, { ok: true, recording: getAgentRecordingStatus(conversationId) });
    return;
  }

  if (pathname.startsWith('recording/') && req.method === 'POST') {
    const action = pathname.slice('recording/'.length);
    const body = await readJson<{ conversationId?: string }>(req);
    const conversationId = body.conversationId?.trim();
    if (!conversationId) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.missingConversationId') });
      return;
    }
    try {
      if (action === 'start') {
        const memory = startAgentRecording(conversationId, {
          activeRun: getActiveRunInfo(conversationId),
          locale,
        });
        sendJson(res, 200, {
          ok: true,
          recording: getAgentRecordingStatus(conversationId),
          memory,
        });
        return;
      }
      if (action === 'stop') {
        const memory = await stopAgentRecording(conversationId);
        sendJson(res, 200, {
          ok: true,
          recording: getAgentRecordingStatus(conversationId),
          memory,
        });
        return;
      }
      if (action === 'discard') {
        await discardAgentRecording(conversationId);
        sendJson(res, 200, {
          ok: true,
          recording: getAgentRecordingStatus(conversationId),
        });
        return;
      }
    } catch (error) {
      sendJson(res, 400, { ok: false, error: localizeErrorMessage(error, locale) });
      return;
    }
    sendJson(res, 404, {
      ok: false,
      error: t(locale, 'http.unknownRecordingEndpoint', { path: pathname }),
    });
    return;
  }

  sendJson(res, 404, {
    ok: false,
    error: t(locale, 'http.unknownAgentEndpoint', { path: pathname }),
  });
}

async function streamRun(body: AgentRunRequest, res: ServerResponse) {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  res.flushHeaders?.();

  const write = (event: AgentRunEvent) => {
    if (res.writableEnded) return;
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  let finished = false;
  const onClose = () => {
    if (finished) return;
    finished = true;
    if (!res.writableEnded) {
      res.end();
    }
  };

  res.on('close', () => {
    if (!finished) {
      finished = true;
      cancelRun(body.conversationId);
    }
  });

  await startAgentRun(body, write, onClose);
}

function readJson<T>(req: IncomingMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];

    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request body is too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve((raw ? JSON.parse(raw) : {}) as T);
      } catch (error) {
        reject(error instanceof Error ? error : new Error('Invalid JSON body'));
      }
    });

    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body);
}
