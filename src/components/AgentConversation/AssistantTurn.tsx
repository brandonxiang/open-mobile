import { CheckCircleOutlined, CloseCircleOutlined, LoadingOutlined } from '@ant-design/icons';
import { Collapse } from 'antd';
import type { AgentAssistantTurn, AgentToolStep } from '@/agent/types';
import { useI18n, type MessageKey, type TranslateFn } from '@/i18n';

const TOOL_LABEL_KEYS: Record<string, MessageKey> = {
  ui: 'assistant.tool.ui',
  screenshot: 'assistant.tool.screenshot',
  tap: 'assistant.tool.tap',
  swipe: 'assistant.tool.swipe',
  type: 'assistant.tool.type',
  key: 'assistant.tool.key',
  app: 'assistant.tool.app',
  adbShell: 'assistant.tool.adbShell',
};

export function describeToolStep(tool: AgentToolStep, t: TranslateFn): string {
  if (tool.summary) return tool.summary;
  const args = tool.arguments ?? {};
  switch (tool.name) {
    case 'tap': {
      const node = numberArg(args.node);
      const x = numberArg(args.x);
      const y = numberArg(args.y);
      if (node !== undefined) return t('assistant.nodeIndex', { node });
      if (x !== undefined && y !== undefined) {
        return `(${x}, ${y})`;
      }
      return '';
    }
    case 'swipe': {
      const fromX = numberArg(args.fromX) ?? '?';
      const fromY = numberArg(args.fromY) ?? '?';
      const toX = numberArg(args.toX) ?? '?';
      const toY = numberArg(args.toY) ?? '?';
      return `(${fromX}, ${fromY}) → (${toX}, ${toY})`;
    }
    case 'type':
      return t('assistant.quoted', { text: argString(args.text) });
    case 'key':
      return argString(args.key);
    case 'app':
      return [argString(args.action), argString(args.packageName) || argString(args.appName)]
        .filter(Boolean)
        .join(' ');
    case 'adbShell':
      return argString(args.command);
    default:
      return '';
  }
}

function argString(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function numberArg(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function ToolIcon({ status }: { status: AgentToolStep['status'] }) {
  if (status === 'running') return <LoadingOutlined spin />;
  if (status === 'failed') return <CloseCircleOutlined />;
  return <CheckCircleOutlined />;
}

/** Renders one assistant turn: collapsed thinking/tool process block plus the final answer. */
export function AssistantTurn({ message }: { message: AgentAssistantTurn }) {
  const { t } = useI18n();
  const thinking = message.thinking.trim();
  const hasProcess = Boolean(thinking) || message.tools.length > 0;
  const running = message.tools.some((tool) => tool.status === 'running');
  const processSummary =
    t('assistant.processSummary', { count: message.tools.length }) +
    (running ? t('assistant.processRunning') : '');
  const answer = message.text.trim();

  return (
    <div className="assistant-turn">
      {hasProcess ? (
        <Collapse
          ghost
          size="small"
          className="process-collapse"
          items={[
            {
              key: 'process',
              label: <span className="process-summary">{processSummary}</span>,
              children: (
                <div className="process-body">
                  {thinking ? (
                    <div className="process-section">
                      <div className="process-label">{t('assistant.thinking')}</div>
                      <div className="process-thinking">{message.thinking}</div>
                    </div>
                  ) : null}
                  {message.tools.length > 0 ? (
                    <div className="process-section">
                      <div className="process-label">{t('assistant.actions')}</div>
                      {message.tools.map((tool) => (
                        <div key={tool.id} className={`process-tool is-${tool.status}`}>
                          <span className="process-tool-icon">
                            <ToolIcon status={tool.status} />
                          </span>
                          <span className="process-tool-name">
                            {TOOL_LABEL_KEYS[tool.name]
                              ? t(TOOL_LABEL_KEYS[tool.name]!)
                              : tool.name}
                          </span>
                          <span className="process-tool-summary">{describeToolStep(tool, t)}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ),
            },
          ]}
        />
      ) : null}
      {answer ? (
        <div className="assistant-answer">{answer}</div>
      ) : !hasProcess ? (
        <div className="assistant-answer is-pending">…</div>
      ) : null}
    </div>
  );
}
