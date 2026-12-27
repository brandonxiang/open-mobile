import { Alert, Button, Modal } from 'antd';
import type { Memory } from '../../../server/memory/memory-model';
import { detectRiskSteps } from '../../../server/memory/recording-cleanup';
import { sourceLabel } from '@/components/MemoryList';
import { useI18n, type MessageKey } from '@/i18n';

export interface RecordingReviewModalProps {
  memory?: Memory;
  /** Keep the recording (close the dialog). */
  onConfirm: () => void;
  /** Delete the freshly recorded memory. */
  onDiscard: () => void;
}

/** Shown right after a manual or agent recording ends: summary, risk hints, keep or discard. */
export function RecordingReviewModal({ memory, onConfirm, onDiscard }: RecordingReviewModalProps) {
  const { t } = useI18n();
  const riskHints = memory ? detectRiskSteps(memory.steps) : [];
  return (
    <Modal
      title={t('review.title')}
      open={Boolean(memory)}
      onCancel={onConfirm}
      width={520}
      footer={[
        <Button key="discard" danger onClick={onDiscard}>
          {t('review.discard')}
        </Button>,
        <Button key="keep" type="primary" onClick={onConfirm}>
          {t('review.keep')}
        </Button>,
      ]}
    >
      {memory ? (
        <div className="record-review">
          <p className="record-review-summary">
            <strong>{memory.name}</strong>
            <span className={`memory-source-badge is-${memory.source}`}>
              {sourceLabel(memory.source, t)}
            </span>
            <span>{t('memory.stepsCount', { count: memory.steps.length })}</span>
          </p>
          {riskHints.length > 0 ? (
            <Alert
              type="warning"
              showIcon
              title={t('review.riskTitle')}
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
          {memory.steps.length > 0 ? (
            <ol className="record-review-steps">
              {memory.steps.map((step, index) => (
                <li key={step.id}>
                  {index + 1}. {step.title}
                </li>
              ))}
            </ol>
          ) : (
            <p className="record-review-hint">{t('review.noSteps')}</p>
          )}
          <p className="record-review-hint">{t('review.hint')}</p>
        </div>
      ) : null}
    </Modal>
  );
}
