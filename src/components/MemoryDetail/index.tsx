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
import type { MemorySchedule, ScheduleRule } from '../../../server/memory/schedule';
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
import { describeSchedule, formatDuration, formatTimestamp } from '@/services/memoryFormat';
import { runStatusLabel, sourceLabel } from '@/components/MemoryList';
import { useI18n, type MessageKey, type TranslateFn } from '@/i18n';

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

const RUN_POLL_INTERVAL_MS = 400;

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

const WEEKDAY_VALUES = [1, 2, 3, 4, 5, 6, 0];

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

function stepTargetLabel(step: MemoryStep, t: TranslateFn): string {
  const anchor = step.anchor;
  if (anchor) {
    return anchor.text || anchor.desc || anchor.id || t('memory.stepTargetRelative');
  }
  if (step.point) {
    return t('memory.stepTargetPoint', { x: step.point.x, y: step.point.y });
  }
  return step.action.tool;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function MemoryDetail({ memoryId, onBack, onChanged, onRerecord }: MemoryDetailProps) {
  const { t } = useI18n();
  const scheduleKindOptions = [
    { value: 'interval', label: t('memory.scheduleKindInterval') },
    { value: 'daily', label: t('memory.scheduleKindDaily') },
    { value: 'weekly', label: t('memory.scheduleKindWeekly') },
  ];
  const weekdayOptions = WEEKDAY_VALUES.map((value) => ({
    value,
    label: t(`weekday.${value}` as MessageKey),
  }));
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
      setError(t('memory.error.timeFormat'));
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
      setError(t('memory.error.nameEmpty'));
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
    <section className="assistant-pane memory-pane" aria-label={t('memory.detailAria')}>
      <header className="thread-header">
        <button type="button" className="icon-btn" aria-label={t('memory.back')} onClick={onBack}>
          <ArrowLeftOutlined />
        </button>
        <div className="thread-heading">
          <h1 className="thread-title">{memory?.name ?? t('memory.untitled')}</h1>
          {memory ? (
            <span className={`memory-source-badge is-${memory.source}`}>
              {sourceLabel(memory.source, t)}
            </span>
          ) : null}
        </div>
        <span className="thread-header-spacer" />
        {memory ? (
          <>
            <Tooltip title={t('memory.rename')}>
              <Button
                size="small"
                type="text"
                aria-label={t('memory.rename')}
                icon={<EditOutlined />}
                onClick={() => {
                  setNameDraft(memory.name);
                  setRenaming(true);
                }}
              />
            </Tooltip>
            <Popconfirm
              title={t('memory.deleteConfirm')}
              okText={t('common.delete')}
              cancelText={t('common.cancel')}
              onConfirm={() => void handleDeleteMemory()}
            >
              <Button
                size="small"
                type="text"
                danger
                aria-label={t('memory.deleteAria')}
                icon={<DeleteOutlined />}
                loading={deleting}
              />
            </Popconfirm>
          </>
        ) : null}
        {running ? (
          <Button size="small" danger disabled={!liveRun} onClick={() => void handleCancelRun()}>
            {t('memory.cancelRun')}
          </Button>
        ) : (
          <Button
            type="primary"
            size="small"
            onClick={() => void handleRun()}
            disabled={!memory || memory.steps.length === 0}
          >
            {t('memory.runNow')}
          </Button>
        )}
      </header>

      <div className="thread-body memory-body">
        {error ? <Alert type="error" showIcon title={error} /> : null}
        {loading ? (
          <p className="memory-empty">{t('memory.loading')}</p>
        ) : !memory ? (
          <p className="memory-empty">{t('memory.notFound')}</p>
        ) : (
          <>
            {liveRun ? (
              <p className="memory-live-status" role="status">
                {t('memory.liveRunning')}
                {typeof liveRun.currentStepIndex === 'number'
                  ? t('memory.liveStepSuffix', { step: liveRun.currentStepIndex + 1 })
                  : ''}
                {t('memory.liveDone', {
                  count: liveRun.steps.filter((step) => step.status === 'ok').length,
                })}
              </p>
            ) : null}
            {latestRun ? (
              <p className="memory-last-run">
                {t('memory.lastRun', {
                  status: runStatusLabel(latestRun, t),
                  time: formatTimestamp(latestRun.finishedAt),
                  done: latestRun.steps.length,
                  total: memory.steps.length,
                })}
              </p>
            ) : null}

            <section
              className="memory-section"
              aria-label={t('memory.stepsTitle', { count: memory.steps.length })}
            >
              <h2>{t('memory.stepsTitle', { count: memory.steps.length })}</h2>
              {memory.steps.length === 0 ? (
                <p className="memory-empty">{t('memory.noSteps')}</p>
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
                            {stepTargetLabel(step, t)} · {step.action.tool}
                            {result ? ` · ${formatDuration(result.durationMs)}` : ''}
                          </span>
                          {result?.status === 'failed' && result.error ? (
                            <span className="memory-step-error">{result.error}</span>
                          ) : null}
                        </div>
                        <div className="memory-step-actions">
                          <Tooltip title={t('memory.moveUp')}>
                            <Button
                              size="small"
                              type="text"
                              aria-label={t('memory.moveUpAria', { step: index + 1 })}
                              icon={<ArrowUpOutlined />}
                              disabled={index === 0 || editingSteps}
                              onClick={() => moveStep(index, -1)}
                            />
                          </Tooltip>
                          <Tooltip title={t('memory.moveDown')}>
                            <Button
                              size="small"
                              type="text"
                              aria-label={t('memory.moveDownAria', { step: index + 1 })}
                              icon={<ArrowDownOutlined />}
                              disabled={index === memory.steps.length - 1 || editingSteps}
                              onClick={() => moveStep(index, 1)}
                            />
                          </Tooltip>
                          <Popconfirm
                            title={t('memory.deleteStepConfirm')}
                            okText={t('common.delete')}
                            cancelText={t('common.cancel')}
                            onConfirm={() => removeStep(index)}
                          >
                            <Button
                              size="small"
                              type="text"
                              danger
                              aria-label={t('memory.deleteStepAria', { step: index + 1 })}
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
                  title={t('memory.riskTitle')}
                  description={riskHints
                    .map((hint) =>
                      t('memory.riskLine', {
                        step: hint.stepIndex + 1,
                        text: hint.text,
                        label: t(`risk.${hint.key}` as MessageKey),
                      }),
                    )
                    .join(t('common.semicolonSeparator'))}
                />
              ) : null}

              {latestRun?.status === 'failed' ? (
                <div className="memory-failure" role="group" aria-label={t('memory.failureAria')}>
                  <strong>
                    {t('memory.failureTitle', {
                      step: (latestRun.failedStepIndex ?? 0) + 1,
                      error: latestRun.error ?? t('memory.unknownError'),
                    })}
                  </strong>
                  {latestRun.screenshotBase64 ? (
                    <img
                      className="memory-failure-shot"
                      alt={t('memory.failureShotAlt')}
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
                          {t('memory.retryStep')}
                        </Button>
                      ) : null}
                      <Button size="small" disabled={running} onClick={() => void handleRun()}>
                        {t('memory.rerun')}
                      </Button>
                      {onRerecord ? (
                        <Button size="small" disabled={running} onClick={onRerecord}>
                          {t('memory.rerecord')}
                        </Button>
                      ) : null}
                    </Space>
                  </div>
                </div>
              ) : null}
            </section>

            <section className="memory-section" aria-label={t('memory.scheduleTitle')}>
              <h2>{t('memory.scheduleTitle')}</h2>
              <div className="memory-schedule">
                <label className="memory-schedule-toggle">
                  <Switch
                    size="small"
                    checked={form.enabled}
                    aria-label={t('memory.scheduleEnable')}
                    onChange={(checked) => setForm((current) => ({ ...current, enabled: checked }))}
                  />
                  <span>{t('memory.scheduleEnableShort')}</span>
                </label>
                <Select
                  size="small"
                  aria-label={t('memory.scheduleType')}
                  value={form.kind}
                  options={scheduleKindOptions}
                  onChange={(kind: ScheduleRule['kind']) =>
                    setForm((current) => ({ ...current, kind }))
                  }
                />
                {form.kind === 'interval' ? (
                  <InputNumber
                    size="small"
                    min={1}
                    aria-label={t('memory.intervalMinutes')}
                    value={form.everyMinutes}
                    addonAfter={t('memory.minutes')}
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
                    aria-label={t('memory.scheduleTime')}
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
                    aria-label={t('memory.scheduleDays')}
                    value={form.days}
                    options={weekdayOptions}
                    onChange={(days: number[]) => setForm((current) => ({ ...current, days }))}
                  />
                ) : null}
                <Button
                  size="small"
                  loading={savingSchedule}
                  onClick={() => void handleSaveSchedule()}
                >
                  {t('memory.saveSchedule')}
                </Button>
              </div>
              <p className="memory-schedule-hint">
                {memory.schedule?.enabled
                  ? t('memory.scheduleCurrent', {
                      schedule: describeSchedule(memory.schedule, t),
                      next: memory.nextRunAt
                        ? t('memory.scheduleNext', { time: formatTimestamp(memory.nextRunAt) })
                        : '',
                    })
                  : t('memory.scheduleDisabled')}
              </p>
            </section>

            <section
              className="memory-section"
              aria-label={t('memory.historyTitle', { count: runs.length })}
            >
              <h2>{t('memory.historyTitle', { count: runs.length })}</h2>
              {runs.length === 0 ? (
                <p className="memory-empty">{t('memory.noRuns')}</p>
              ) : (
                <ul className="memory-runs">
                  {runs.map((run) => (
                    <li key={run.id} className={`memory-run is-${run.status}`}>
                      <span className="memory-run-time">{formatTimestamp(run.finishedAt)}</span>
                      <span className="memory-run-status">
                        {run.status === 'ok'
                          ? t('memory.runOk')
                          : run.status === 'cancelled'
                            ? t('memory.runCancelled')
                            : t('memory.runFailed', { step: (run.failedStepIndex ?? 0) + 1 })}
                      </span>
                      <span>
                        {t('memory.runProgress', {
                          done: run.steps.length,
                          total: memory.steps.length,
                        })}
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
        title={t('memory.renameTitle')}
        open={renaming}
        onOk={() => void handleRenameConfirm()}
        onCancel={() => setRenaming(false)}
        okText={t('common.confirm')}
        cancelText={t('common.cancel')}
      >
        <Input
          aria-label={t('memory.nameLabel')}
          value={nameDraft}
          onChange={(event) => setNameDraft(event.target.value)}
          onPressEnter={() => void handleRenameConfirm()}
          placeholder={t('memory.namePlaceholder')}
          autoFocus
        />
      </Modal>
    </section>
  );
}
