import { Alert, Button, Modal } from 'antd';
import type { Memory } from '../../../server/memory/memory-model';
import { detectRiskSteps } from '../../../server/memory/recording-cleanup';
import { sourceLabel } from '@/components/MemoryList';

export interface RecordingReviewModalProps {
  memory?: Memory;
  /** Keep the recording (close the dialog). */
  onConfirm: () => void;
  /** Delete the freshly recorded memory. */
  onDiscard: () => void;
}

/** Shown right after a manual or agent recording ends: summary, risk hints, keep or discard. */
export function RecordingReviewModal({ memory, onConfirm, onDiscard }: RecordingReviewModalProps) {
  const riskHints = memory ? detectRiskSteps(memory.steps) : [];
  return (
    <Modal
      title="录制完成"
      open={Boolean(memory)}
      onCancel={onConfirm}
      width={520}
      footer={[
        <Button key="discard" danger onClick={onDiscard}>
          丢弃并删除
        </Button>,
        <Button key="keep" type="primary" onClick={onConfirm}>
          确认保存
        </Button>,
      ]}
    >
      {memory ? (
        <div className="record-review">
          <p className="record-review-summary">
            <strong>{memory.name}</strong>
            <span className={`memory-source-badge is-${memory.source}`}>
              {sourceLabel(memory.source)}
            </span>
            <span>{memory.steps.length} 步</span>
          </p>
          {riskHints.length > 0 ? (
            <Alert
              type="warning"
              showIcon
              title="包含可能重复产生副作用的步骤，定时回放前请确认"
              description={riskHints
                .map((hint) => `第 ${hint.stepIndex + 1} 步：${hint.text}（${hint.label}）`)
                .join('；')}
            />
          ) : null}
          {memory.steps.length > 0 ? (
            <ol className="record-review-steps">
              {memory.steps.map((step, index) => (
                <li key={step.id}>
                  {index + 1}. {step.title}
                </li>
              ))}
            </ol>
          ) : (
            <p className="record-review-hint">这次录制没有记录到任何步骤。</p>
          )}
          <p className="record-review-hint">
            之后可以在「记忆」里调整步骤顺序、删除步骤或设置定时计划。
          </p>
        </div>
      ) : null}
    </Modal>
  );
}
