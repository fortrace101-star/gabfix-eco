import { useRef } from 'react';
import { Icon } from '../Icon';
import { AutoTextarea } from './AutoTextarea';

type Glyph = 'check' | 'cross' | 'info' | 'box';

/** One input per bullet. Enter adds a row, Backspace on an empty row removes it. */
export function BulletListEditor({
  value,
  onChange,
  glyph,
  max = 8,
  maxLength = 120,
  placeholder = 'Add an item',
  label,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  glyph: Glyph;
  max?: number;
  maxLength?: number;
  placeholder?: string;
  label: string;
}) {
  const refs = useRef<(HTMLTextAreaElement | null)[]>([]);
  const set = (index: number, text: string) =>
    onChange(value.map((item, i) => (i === index ? text : item)));
  const insertAfter = (index: number) => {
    if (value.length >= max) return;
    const next = [...value.slice(0, index + 1), '', ...value.slice(index + 1)];
    onChange(next);
    requestAnimationFrame(() => refs.current[index + 1]?.focus());
  };
  const remove = (index: number) => {
    onChange(value.filter((_, i) => i !== index));
    requestAnimationFrame(() => refs.current[Math.max(index - 1, 0)]?.focus());
  };
  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= value.length) return;
    const next = [...value];
    [next[index], next[target]] = [next[target]!, next[index]!];
    onChange(next);
  };

  return (
    <div className="bullet-editor" role="group" aria-label={label}>
      {value.map((item, index) => (
        <div className="bullet-row" key={index}>
          <span className={`bullet-glyph is-${glyph}`} aria-hidden="true">
            <Icon name={glyph === 'cross' ? 'close' : 'check'} size={13} />
          </span>
          <AutoTextarea
            ref={(node) => { refs.current[index] = node; }}
            value={item}
            maxLength={maxLength}
            placeholder={placeholder}
            onChange={(value) => set(index, value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); insertAfter(index); }
              if (event.key === 'Backspace' && item === '') { event.preventDefault(); remove(index); }
            }}
          />
          <button type="button" className="icon-btn" aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)}>
            <Icon name="arrowUp" size={13} />
          </button>
          <button type="button" className="icon-btn" aria-label="Move down" disabled={index === value.length - 1} onClick={() => move(index, 1)}>
            <Icon name="arrowDown" size={13} />
          </button>
          <button type="button" className="icon-btn" aria-label="Remove" onClick={() => remove(index)}>
            <Icon name="close" size={13} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn btn-warning"
        disabled={value.length >= max}
        onClick={() => { onChange([...value, '']); requestAnimationFrame(() => refs.current[value.length]?.focus()); }}
      >
        Add item · {value.length}/{max}
      </button>
    </div>
  );
}
