import type { PhoneToolCall } from '../tools';
import type { AgentProvider } from '../runtime';

type NormalizedPoint = {
  x: number;
  y: number;
};

const DEFAULT_TAP_POINT: NormalizedPoint = { x: 0.5, y: 0.5 };

export function createCommandAgentProvider(): AgentProvider {
  return {
    async *run({ userMessage, signal }) {
      const plan = parsePhoneCommand(userMessage);

      if (signal.aborted) return;

      yield {
        type: 'text',
        content: plan.intro,
      };

      for (const toolCall of plan.toolCalls) {
        if (signal.aborted) return;
        yield {
          type: 'tool-call',
          toolCall,
        };
      }

      if (signal.aborted) return;

      yield {
        type: 'text',
        content: plan.done,
      };
    },
  };
}

export function parsePhoneCommand(message: string): {
  intro: string;
  done: string;
  toolCalls: PhoneToolCall[];
} {
  const normalized = message.trim();
  const lower = normalized.toLowerCase();

  if (
    /(列出|查看|看看|看一下|有哪些|有什么|installed|list).*(app|应用|软件|package|packages|包名)/i.test(
      normalized,
    )
  ) {
    return singleToolPlan('我会通过 adb 查询当前设备已安装的应用。', {
      id: createToolId('list-apps'),
      name: 'listApps',
      arguments: {
        includeSystemApps: /(系统|system|全部|all)/i.test(normalized),
      },
    });
  }

  if (/(返回|后退|\bback\b)/i.test(normalized)) {
    return singleToolPlan('我会把这句话转换成返回键控制。', {
      id: createToolId('back'),
      name: 'pressBack',
      arguments: {},
    });
  }

  if (/(回到桌面|主页|主屏|home)/i.test(normalized)) {
    return singleToolPlan('我会把这句话转换成 Home 键控制。', {
      id: createToolId('home'),
      name: 'pressHome',
      arguments: {},
    });
  }

  const text = parseTypeText(normalized);
  if (text) {
    return singleToolPlan(`我会输入文本：${text}`, {
      id: createToolId('type'),
      name: 'typeText',
      arguments: { text },
    });
  }

  if (/(截图|截屏|screenshot|观察|看一下|看看)/i.test(normalized)) {
    return singleToolPlan('我会先截取当前手机画面。', {
      id: createToolId('screenshot'),
      name: 'screenshot',
      arguments: {},
    });
  }

  if (/(等待|停一下|暂停|wait)/i.test(normalized)) {
    const durationMs = parseDurationMs(lower) ?? 1000;
    return singleToolPlan(`我会等待 ${durationMs}ms。`, {
      id: createToolId('wait'),
      name: 'wait',
      arguments: { durationMs },
    });
  }

  const appName = parseLaunchAppName(normalized);
  if (appName) {
    return singleToolPlan(`我会尝试打开 ${appName}。`, {
      id: createToolId('launch-app'),
      name: 'launchApp',
      arguments: { appName },
    });
  }

  const swipe = parseSwipe(normalized);
  if (swipe) {
    return singleToolPlan(swipe.intro, swipe.toolCall);
  }

  if (/(长按|long\s*press)/i.test(normalized)) {
    const point = parsePoint(normalized) ?? pointFromText(normalized) ?? DEFAULT_TAP_POINT;
    return singleToolPlan(`我会长按 ${formatPoint(point)}。`, {
      id: createToolId('long-press'),
      name: 'longPress',
      arguments: {
        ...point,
        durationMs: 700,
      },
    });
  }

  if (/(点击|点一下|点按|\btap\b|\bclick\b)/i.test(normalized)) {
    const point = parsePoint(normalized) ?? pointFromText(normalized) ?? DEFAULT_TAP_POINT;
    return singleToolPlan(`我会点击 ${formatPoint(point)}。`, {
      id: createToolId('tap'),
      name: 'tap',
      arguments: point,
    });
  }

  return singleToolPlan('我会先观察当前手机画面，再根据结果继续控制。', {
    id: createToolId('screenshot'),
    name: 'screenshot',
    arguments: {},
  });
}

function singleToolPlan(intro: string, toolCall: PhoneToolCall) {
  return {
    intro,
    done: '控制指令已执行，结果会显示在对话时间线中。',
    toolCalls: [toolCall],
  };
}

function parseTypeText(message: string) {
  const match =
    message.match(/(?:输入|打字|填写|type)\s*[“"']?(.+?)[”"']?$/i) ??
    message.match(/(?:输入|打字|填写)\s*[:：]\s*(.+)$/i);
  return match?.[1]?.trim();
}

function parseLaunchAppName(message: string) {
  const match =
    message.match(
      /(?:打开|启动|进入|运行|open|launch)\s*[“"']?(.+?)(?:\s*(?:app|应用))?[”"']?$/i,
    ) ?? message.match(/(?:打开|启动|进入|运行)\s*[:：]\s*(.+)$/i);
  const appName = match?.[1]
    ?.trim()
    .replace(/\s*(?:app|应用)$/i, '')
    .trim();
  return appName || undefined;
}

function parseSwipe(message: string) {
  const durationMs = parseDurationMs(message.toLowerCase()) ?? 450;
  const id = createToolId('swipe');

  if (/(上滑|向上滑|往上滑|swipe\s*up)/i.test(message)) {
    return {
      intro: '我会执行向上滑动。',
      toolCall: {
        id,
        name: 'swipe',
        arguments: { fromX: 0.5, fromY: 0.78, toX: 0.5, toY: 0.28, durationMs },
      } satisfies PhoneToolCall,
    };
  }

  if (/(下滑|向下滑|往下滑|swipe\s*down)/i.test(message)) {
    return {
      intro: '我会执行向下滑动。',
      toolCall: {
        id,
        name: 'swipe',
        arguments: { fromX: 0.5, fromY: 0.28, toX: 0.5, toY: 0.78, durationMs },
      } satisfies PhoneToolCall,
    };
  }

  if (/(左滑|向左滑|往左滑|swipe\s*left)/i.test(message)) {
    return {
      intro: '我会执行向左滑动。',
      toolCall: {
        id,
        name: 'swipe',
        arguments: { fromX: 0.78, fromY: 0.5, toX: 0.22, toY: 0.5, durationMs },
      } satisfies PhoneToolCall,
    };
  }

  if (/(右滑|向右滑|往右滑|swipe\s*right)/i.test(message)) {
    return {
      intro: '我会执行向右滑动。',
      toolCall: {
        id,
        name: 'swipe',
        arguments: { fromX: 0.22, fromY: 0.5, toX: 0.78, toY: 0.5, durationMs },
      } satisfies PhoneToolCall,
    };
  }

  return undefined;
}

function parseDurationMs(message: string) {
  const secondMatch = message.match(/(\d+(?:\.\d+)?)\s*(?:秒|s\b|sec)/i);
  if (secondMatch?.[1]) {
    return Math.max(1, Math.round(Number(secondMatch[1]) * 1000));
  }

  const millisecondMatch = message.match(/(\d+)\s*(?:毫秒|ms\b)/i);
  if (millisecondMatch?.[1]) {
    return Math.max(1, Number(millisecondMatch[1]));
  }

  return undefined;
}

function parsePoint(message: string): NormalizedPoint | undefined {
  const xyMatch = message.match(
    /x\s*[=:：]\s*(\d+(?:\.\d+)?)\s*%?\D+y\s*[=:：]\s*(\d+(?:\.\d+)?)\s*%?/i,
  );
  if (xyMatch?.[1] && xyMatch[2]) {
    return normalizePoint(Number(xyMatch[1]), Number(xyMatch[2]));
  }

  const pairMatch = message.match(/(\d+(?:\.\d+)?)\s*%?\s*[,，]\s*(\d+(?:\.\d+)?)\s*%?/);
  if (pairMatch?.[1] && pairMatch[2]) {
    return normalizePoint(Number(pairMatch[1]), Number(pairMatch[2]));
  }

  return undefined;
}

function pointFromText(message: string): NormalizedPoint | undefined {
  const vertical = /顶部|上方|上面|top/i.test(message)
    ? 0.18
    : /底部|下方|下面|bottom|按钮/i.test(message)
      ? 0.84
      : 0.5;
  const horizontal = /左侧|左边|left/i.test(message)
    ? 0.24
    : /右侧|右边|right/i.test(message)
      ? 0.76
      : 0.5;

  if (vertical !== 0.5 || horizontal !== 0.5) {
    return { x: horizontal, y: vertical };
  }

  return undefined;
}

function normalizePoint(x: number, y: number): NormalizedPoint {
  return {
    x: x > 1 ? x / 100 : x,
    y: y > 1 ? y / 100 : y,
  };
}

function formatPoint(point: NormalizedPoint) {
  return `${Math.round(point.x * 100)}%, ${Math.round(point.y * 100)}%`;
}

function createToolId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}
