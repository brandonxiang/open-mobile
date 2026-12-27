import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownOutlined,
  ArrowLeftOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  EditOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Tooltip,
} from 'antd';
import type { Memory, MemoryStep } from '../../../server/memory/memory-model';
import type { ReplayRunResult } from '../../../server/memory/replay-history';
import { detectRiskSteps } from '../../../server/memory/recording-cleanup';
import {
  formatSchedule,
  type MemorySchedule,
  type ScheduleRule,
} from '../../../server/memory/schedule';
import type { ReplayRunSnapshot } from '../../../server/memory/replay-runs';
import {
  cancelMemoryRun,
  deleteMemory as deleteMemoryApi,
  getMemory,
  getMemoryRun,
  listMemoryRuns,
  renameMemory,
  replaceMemorySteps,
  startMemoryRun,
  updateMemorySchedule,
} from '@/services/memoryApi';
import { formatDuration, formatTimestamp } from '@/services/memoryFormat';
import { runStatusLabel, sourceLabel } from '@/components/MemoryList';

export interface MemoryDetailProps {
  memoryId: string;
  onBack: () => void;
  onChanged?: () => void;
  /** Starts a fresh manual recording (used by the failure panel's "重录" action). */
  onRerecord?: () => void;
}

interface ScheduleForm {
  enabled: boolean;
  kind: ScheduleRule['kind'];
  everyMinutes: number;
  at: string;
  days: number[];
}

const DEFAULT_FORM: ScheduleForm = {
  enabled: false,
  kind: 'daily',
  everyMinutes: 60,
  at: '09:00',
  days: [1],
};

const SCHEDULE_KIND_OPTIONS = [
  { value: 'interval', label: '每隔 N 分钟' },
  { value: 'daily', label: '每天' },
  { value: 'weekly', label: '每周' },
];

const RUN_POLL_INTERVAL_MS = 400;

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

const WEEKDAY_OPTIONS = [
  { value: 1, label: '周一' },
  { value: 2, label: '周二' },
  { value: 3, label: '周三' },
  { value: 4, label: '周四' },
  { value: 5, label: '周五' },
  { value: 6, label: '周六' },
  { value: 0, label: '周日' },
];

function formFromMemory(memory: Memory | undefined): ScheduleForm {
  const schedule = memory?.schedule;
  if (!schedule) return DEFAULT_FORM;
  const rule = schedule.rule;
  if (rule.kind === 'interval') {
    return {
      ...DEFAULT_FORM,
      enabled: schedule.enabled,
      kind: 'interval',
      everyMinutes: rule.everyMinutes,
    };
  }
  if (rule.kind === 'daily') {
    return { ...DEFAULT_FORM, enabled: schedule.enabled, kind: 'daily', at: rule.at };
  }
  return {
    ...DEFAULT_FORM,
    enabled: schedule.enabled,
    kind: 'weekly',
    at: rule.at,
    days: rule.days,
  };
}

function scheduleFromForm(form: ScheduleForm): MemorySchedule {
  if (form.kind === 'interval') {
    return {
      enabled: form.enabled,
      rule: { kind: 'interval', everyMinutes: Math.max(1, Math.round(form.everyMinutes || 1)) },
    };
  }
  if (form.kind === 'daily') {
    return { enabled: form.enabled, rule: { kind: 'daily', at: form.at.trim() } };
  }
  return {
    enabled: form.enabled,
    rule: { kind: 'weekly', days: [...form.days].sort((a, b) => a - b), at: form.at.trim() },
  };
}

function stepTargetLabel(step: MemoryStep): string {
  const anchor = step.anchor;
  if (anchor) {
    return anchor.text || anchor.desc || anchor.id || '相对位置节点';
  }
  if (step.point) return `坐标 (${step.point.x}, ${step.point.y})`;
  return step.action.tool;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function MemoryDetail({ memoryId, onBack, onChanged, onRerecord }: MemoryDetailProps) {
  const [memory, setMemory] = useState<Memory | undefined>();
  const [runs, setRuns] = useState<ReplayRunResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const [liveRun, setLiveRun] = useState<ReplayRunSnapshot | undefined>(undefined);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [editingSteps, setEditingSteps] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [form, setForm] = useState<ScheduleForm>(DEFAULT_FORM);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    Promise.all([getMemory(memoryId), listMemoryRuns(memoryId)])
      .then(([nextMemory, nextRuns]) => {
        if (cancelled) return;
        setMemory(nextMemory);
        setRuns(nextRuns);
        setForm(formFromMemory(nextMemory));
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [memoryId]);

  const handleRun = async (fromStep?: number) => {
    if (!memory || running) return;
    setRunning(true);
    setError('');
    try {
      let snapshot = await startMemoryRun(memoryId, fromStep === undefined ? {} : { fromStep });
      if (aliveRef.current) setLiveRun(snapshot);
      while (snapshot.status === 'running') {
        await sleep(RUN_POLL_INTERVAL_MS);
        snapshot = await getMemoryRun(memoryId, snapshot.runId);
        if (aliveRef.current) setLiveRun(snapshot);
      }
      const finished = snapshot.result;
      if (finished && aliveRef.current) {
        setRuns((current) =>
          [finished, ...current.filter((item) => item.id !== finished.id)].slice(0, 20),
        );
      }
      if (aliveRef.current) setLiveRun(undefined);
      onChanged?.();
    } catch (err) {
      if (aliveRef.current) {
        setError(errorMessage(err));
        setLiveRun(undefined);
      }
    } finally {
      if (aliveRef.current) setRunning(false);
    }
  };

  const handleCancelRun = async () => {
    if (!liveRun) return;
    try {
      await cancelMemoryRun(memoryId, liveRun.runId);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleSaveSchedule = async () => {
    if (!memory) return;
    if (form.kind !== 'interval' && !/^\d{1,2}:\d{2}$/.test(form.at.trim())) {
      setError('计划时间格式应为 HH:mm');
      return;
    }
    setSavingSchedule(true);
    setError('');
    try {
      const updated = await updateMemorySchedule(memoryId, scheduleFromForm(form));
      setMemory(updated);
      setForm(formFromMemory(updated));
      onChanged?.();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleRenameConfirm = async () => {
    if (!memory) return;
    const name = nameDraft.trim();
    if (!name) {
      setError('记忆名称不能为空');
      return;
    }
    try {
      const updated = await renameMemory(memoryId, name);
      setMemory(updated);
      setRenaming(false);
      onChanged?.();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleDeleteMemory = async () => {
    setDeleting(true);
    setError('');
    try {
      await deleteMemoryApi(memoryId);
      onChanged?.();
      onBack();
    } catch (err) {
      setError(errorMessage(err));
      setDeleting(false);
    }
  };

  const saveSteps = async (nextSteps: MemoryStep[]) => {
    setEditingSteps(true);
    setError('');
    try {
      const updated = await replaceMemorySteps(memoryId, nextSteps);
      setMemory(updated);
      onChanged?.();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEditingSteps(false);
    }
  };

  const moveStep = (index: number, direction: -1 | 1) => {
    if (!memory) return;
    const target = index + direction;
    if (target < 0 || target >= memory.steps.length) return;
    const next = [...memory.steps];
    const moved = next[index]!;
    next[index] = next[target]!;
    next[target] = moved;
    void saveSteps(next);
  };

  const removeStep = (index: number) => {
    if (!memory) return;
    void saveSteps(memory.steps.filter((_, itemIndex) => itemIndex !== index));
  };

  const latestRun = runs[0];
  const riskHints = memory ? detectRiskSteps(memory.steps) : [];

  return (
    <section className="assistant-pane memory-pane" aria-label="记忆详情">
      <header className="thread-header">
        <button type="button" className="icon-btn" aria-label="返回记忆列表" onClick={onBack}>
          <ArrowLeftOutlined />
        </button>
        <div className="thread-heading">
          <h1 className="thread-title">{memory?.name ?? '记忆'}</h1>
          {memory ? (
            <span className={`memory-source-badge is-${memory.source}`}>
              {sourceLabel(memory.source)}
            </span>
          ) : null}
        </div>
        <span className="thread-header-spacer" />
        {memory ? (
          <>
            <Tooltip title="重命名记忆">
              <Button
                size="small"
                type="text"
                aria-label="重命名记忆"
                icon={<EditOutlined />}
                onClick={() => {
                  setNameDraft(memory.name);
                  setRenaming(true);
                }}
              />
            </Tooltip>
            <Popconfirm
              title="删除这条记忆？"
              okText="删除"
              cancelText="取消"
              onConfirm={() => void handleDeleteMemory()}
            >
              <Button
                size="small"
                type="text"
                danger
                aria-label="删除记忆"
                icon={<DeleteOutlined />}
                loading={deleting}
              />
            </Popconfirm>
          </>
        ) : null}
        {running ? (
          <Button size="small" danger disabled={!liveRun} onClick={() => void handleCancelRun()}>
            取消运行
          </Button>
        ) : (
          <Button
            type="primary"
            size="small"
            onClick={() => void handleRun()}
            disabled={!memory || memory.steps.length === 0}
          >
            立即运行
          </Button>
        )}
      </header>

      <div className="thread-body memory-body">
        {error ? <Alert type="error" showIcon title={error} /> : null}
        {loading ? (
          <p className="memory-empty">加载中…</p>
        ) : !memory ? (
          <p className="memory-empty">记忆不存在或已被删除。</p>
        ) : (
          <>
            {liveRun ? (
              <p className="memory-live-status" role="status">
                正在运行
                {typeof liveRun.currentStepIndex === 'number'
                  ? `：第 ${liveRun.currentStepIndex + 1} 步`
                  : ''}{' '}
                · 已完成 {liveRun.steps.filter((step) => step.status === 'ok').length} 步
              </p>
            ) : null}
            {latestRun ? (
              <p className="memory-last-run">
                上次运行：{runStatusLabel(latestRun)} · {formatTimestamp(latestRun.finishedAt)} ·{' '}
                {latestRun.steps.length}/{memory.steps.length} 步
              </p>
            ) : null}

            <section className="memory-section" aria-label="动作列表">
              <h2>动作列表（{memory.steps.length} 步）</h2>
              {memory.steps.length === 0 ? (
                <p className="memory-empty">这条记忆还没有步骤。</p>
              ) : (
                <ol className="memory-steps">
                  {memory.steps.map((step, index) => {
                    const liveResult = liveRun?.steps.find((item) => item.index === index);
                    const result =
                      liveResult ??
                      (liveRun ? undefined : latestRun?.steps.find((item) => item.index === index));
                    const isCurrent = liveRun?.currentStepIndex === index;
                    const status =
                      liveResult?.status ?? (isCurrent ? 'running' : (result?.status ?? 'idle'));
                    return (
                      <li key={step.id} className={`memory-step is-${status}`}>
                        <span className="memory-step-index">{index + 1}</span>
                        <div className="memory-step-main">
                          <span className="memory-step-title">{step.title}</span>
                          <span className="memory-step-meta">
                            {stepTargetLabel(step)} · {step.action.tool}
                            {result ? ` · ${formatDuration(result.durationMs)}` : ''}
                          </span>
                          {result?.status === 'failed' && result.error ? (
                            <span className="memory-step-error">{result.error}</span>
                          ) : null}
                        </div>
                        <div className="memory-step-actions">
                          <Tooltip title="上移">
                            <Button
                              size="small"
                              type="text"
                              aria-label={`上移第 ${index + 1} 步`}
                              icon={<ArrowUpOutlined />}
                              disabled={index === 0 || editingSteps}
                              onClick={() => moveStep(index, -1)}
                            />
                          </Tooltip>
                          <Tooltip title="下移">
                            <Button
                              size="small"
                              type="text"
                              aria-label={`下移第 ${index + 1} 步`}
                              icon={<ArrowDownOutlined />}
                              disabled={index === memory.steps.length - 1 || editingSteps}
                              onClick={() => moveStep(index, 1)}
                            />
                          </Tooltip>
                          <Popconfirm
                            title="删除这个步骤？"
                            okText="删除"
                            cancelText="取消"
                            onConfirm={() => removeStep(index)}
                          >
                            <Button
                              size="small"
                              type="text"
                              danger
                              aria-label={`删除第 ${index + 1} 步`}
                              icon={<DeleteOutlined />}
                              disabled={editingSteps}
                            />
                          </Popconfirm>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}

              {riskHints.length > 0 ? (
                <Alert
                  className="memory-risk-alert"
                  type="warning"
                  showIcon
                  title="包含可能重复产生副作用的步骤"
                  description={riskHints
                    .map((hint) => `第 ${hint.stepIndex + 1} 步：${hint.text}（${hint.label}）`)
                    .join('；')}
                />
              ) : null}

              {latestRun?.status === 'failed' ? (
                <div className="memory-failure" role="group" aria-label="失败详情">
                  <strong>
                    第 {(latestRun.failedStepIndex ?? 0) + 1} 步失败：
                    {latestRun.error ?? '未知错误'}
                  </strong>
                  {latestRun.screenshotBase64 ? (
                    <img
                      className="memory-failure-shot"
                      alt="失败时的屏幕截图"
                      src={`data:image/png;base64,${latestRun.screenshotBase64}`}
                    />
                  ) : null}
                  <div>
                    <Space size={8}>
                      {typeof latestRun.failedStepIndex === 'number' &&
                      latestRun.failedStepIndex < memory.steps.length ? (
                        <Button
                          size="small"
                          type="primary"
                          disabled={running}
                          onClick={() => void handleRun(latestRun.failedStepIndex)}
                        >
                          重试此步
                        </Button>
                      ) : null}
                      <Button size="small" disabled={running} onClick={() => void handleRun()}>
                        重新运行
                      </Button>
                      {onRerecord ? (
                        <Button size="small" disabled={running} onClick={onRerecord}>
                          重录
                        </Button>
                      ) : null}
                    </Space>
                  </div>
                </div>
              ) : null}
            </section>

            <section className="memory-section" aria-label="计划">
              <h2>计划</h2>
              <div className="memory-schedule">
                <label className="memory-schedule-toggle">
                  <Switch
                    size="small"
                    checked={form.enabled}
                    aria-label="启用计划"
                    onChange={(checked) => setForm((current) => ({ ...current, enabled: checked }))}
                  />
                  <span>启用</span>
                </label>
                <Select
                  size="small"
                  aria-label="计划类型"
                  value={form.kind}
                  options={SCHEDULE_KIND_OPTIONS}
                  onChange={(kind: ScheduleRule['kind']) =>
                    setForm((current) => ({ ...current, kind }))
                  }
                />
                {form.kind === 'interval' ? (
                  <InputNumber
                    size="small"
                    min={1}
                    aria-label="间隔分钟"
                    value={form.everyMinutes}
                    addonAfter="分钟"
                    onChange={(value) =>
                      setForm((current) => ({
                        ...current,
                        everyMinutes: typeof value === 'number' ? value : current.everyMinutes,
                      }))
                    }
                  />
                ) : (
                  <Input
                    size="small"
                    className="memory-schedule-time"
                    aria-label="计划时间"
                    placeholder="HH:mm"
                    value={form.at}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, at: event.target.value }))
                    }
                  />
                )}
                {form.kind === 'weekly' ? (
                  <Select
                    size="small"
                    mode="multiple"
                    className="memory-schedule-days"
                    aria-label="星期"
                    value={form.days}
                    options={WEEKDAY_OPTIONS}
                    onChange={(days: number[]) => setForm((current) => ({ ...current, days }))}
                  />
                ) : null}
                <Button
                  size="small"
                  loading={savingSchedule}
                  onClick={() => void handleSaveSchedule()}
                >
                  保存计划
                </Button>
              </div>
              <p className="memory-schedule-hint">
                {memory.schedule?.enabled
                  ? `当前：${formatSchedule(memory.schedule)}${
                      memory.nextRunAt ? `，下次 ${formatTimestamp(memory.nextRunAt)}` : ''
                    }`
                  : '未启用计划'}
              </p>
            </section>

            <section className="memory-section" aria-label="运行历史">
              <h2>运行历史（{runs.length}）</h2>
              {runs.length === 0 ? (
                <p className="memory-empty">还没有运行记录。</p>
              ) : (
                <ul className="memory-runs">
                  {runs.map((run) => (
                    <li key={run.id} className={`memory-run is-${run.status}`}>
                      <span className="memory-run-time">{formatTimestamp(run.finishedAt)}</span>
                      <span className="memory-run-status">
                        {run.status === 'ok'
                          ? '成功'
                          : run.status === 'cancelled'
                            ? '已取消'
                            : `失败（第 ${(run.failedStepIndex ?? 0) + 1} 步）`}
                      </span>
                      <span>
                        {run.steps.length}/{memory.steps.length} 步
                      </span>
                      {run.error ? <span className="memory-run-error">{run.error}</span> : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>

      <Modal
        title="重命名记忆"
        open={renaming}
        onOk={() => void handleRenameConfirm()}
        onCancel={() => setRenaming(false)}
        okText="确认"
        cancelText="取消"
      >
        <Input
          aria-label="记忆名称"
          value={nameDraft}
          onChange={(event) => setNameDraft(event.target.value)}
          onPressEnter={() => void handleRenameConfirm()}
          placeholder="输入记忆名称"
          autoFocus
        />
      </Modal>
    </section>
  );
}
