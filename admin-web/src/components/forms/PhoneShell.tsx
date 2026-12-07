import { useRef, type ReactNode } from 'react';

import { cx } from '../../lib/format';
import { Icon } from '../Icon';
import { PHONE_HEIGHT, PHONE_WIDTH, useFitScale } from './use-fit-scale';

export const CLIENT_STAGES = ['Details', 'Job scope', 'Schedule', 'Address', 'Summary', 'Payment'];

/** The 390 × 844 frame, stepper and footer. The active page supplies the body. */
export function PhoneShell({
  mode,
  onMode,
  stageIndex,
  title,
  pageLabel,
  onBack,
  backDisabled,
  onNext,
  nextLabel,
  nextDisabled,
  ariaLabel,
  under,
  children,
}: {
  mode: 'edit' | 'customer';
  onMode: (mode: 'edit' | 'customer') => void;
  stageIndex: number;
  title: string;
  pageLabel: string;
  onBack?: () => void;
  backDisabled?: boolean;
  onNext: () => void;
  nextLabel: string;
  nextDisabled?: boolean;
  ariaLabel: string;
  under?: ReactNode;
  children: ReactNode;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const scale = useFitScale(wrapRef);

  return (
    <div className="phone-wrap" ref={wrapRef}>
      <div className="phone-mode" role="tablist" aria-label="Preview mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'edit'}
          className={cx('phone-mode-btn', mode === 'edit' && 'is-on')}
          onClick={() => onMode('edit')}
        >
          Edit
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'customer'}
          className={cx('phone-mode-btn', mode === 'customer' && 'is-on')}
          onClick={() => onMode('customer')}
        >
          Customer
        </button>
      </div>

      <div
        className="phone-fit"
        style={{ width: PHONE_WIDTH * scale, height: PHONE_HEIGHT * scale }}
      >
        <div
          className="phone-frame"
          style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }}
        >
          <div className="phone-status" aria-hidden="true">
            <span>9:41</span>
            <span className="phone-status-icons">▮▮▮ ⌁ ▰</span>
          </div>
        <div className="phone-screen" aria-label={ariaLabel}>
          <header className="phone-top">
            <button
              type="button"
              className="phone-icon"
              aria-label="Back"
              disabled={backDisabled}
              onClick={onBack}
            >
              <Icon name="chevronRight" size={16} className="phone-back" />
            </button>
            <strong>{title}</strong>
            <span className="phone-close" aria-hidden="true">
              <Icon name="close" size={16} />
            </span>
          </header>

          <ol className="phone-stepper" aria-label="Booking stages">
            {CLIENT_STAGES.map((stageName, index) => (
              <li
                key={stageName}
                className={cx(
                  'phone-stage',
                  index === stageIndex && 'is-active',
                  index < stageIndex && 'is-done',
                )}
                title={index <= 1 ? stageName : `${stageName}: same for every service`}
              >
                <span>{index + 1}</span>
                <em>{index <= 1 ? stageName : `${stageName}: same for every service`}</em>
              </li>
            ))}
          </ol>

          <div className="phone-body">
            <p className="phone-step-line">{pageLabel}</p>
            {children}
          </div>

          <footer className="phone-foot">
            {onBack ? (
              <button
                type="button"
                className="phone-btn phone-btn-secondary"
                disabled={backDisabled}
                onClick={onBack}
              >
                Back
              </button>
            ) : null}
            <button
              type="button"
              className="phone-btn phone-btn-primary"
              disabled={nextDisabled}
              onClick={onNext}
            >
              {nextLabel}
            </button>
          </footer>
          </div>
        </div>
      </div>

      {under ? <div className="phone-under">{under}</div> : null}
    </div>
  );
}
