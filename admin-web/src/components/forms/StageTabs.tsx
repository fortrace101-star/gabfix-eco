import { cx } from '../../lib/format';
import { Icon } from '../Icon';

const LOCKED = ['Schedule', 'Address', 'Summary', 'Payment'];

export function StageTabs({
  stage, onStage, stage1Errors, stage2Errors,
}: {
  stage: 'details' | 'scope';
  onStage: (next: 'details' | 'scope') => void;
  stage1Errors: number;
  stage2Errors: number;
}) {
  const tab = (id: 'details' | 'scope', n: number, label: string, errors: number) => (
    <button
      type="button"
      role="tab"
      aria-selected={stage === id}
      className={cx('stage-tab', stage === id && 'is-active', errors > 0 && 'has-error')}
      onClick={() => onStage(id)}
    >
      <span className="stage-num">{n}</span>
      <strong>{label}</strong>
      {errors > 0 ? <Icon name="alert" size={13} /> : <Icon name="check" size={13} />}
    </button>
  );
  return (
    <nav className="stage-tabs" role="tablist" aria-label="Booking stages">
      {tab('details', 1, 'Details', stage1Errors)}
      <span className="stage-line" aria-hidden="true" />
      {tab('scope', 2, 'Job scope', stage2Errors)}
      {LOCKED.map((label, i) => (
        <span key={label} className="stage-tab is-locked" title="Same for every service">
          <span className="stage-num">{i + 3}</span>
          {label}
        </span>
      ))}
    </nav>
  );
}
