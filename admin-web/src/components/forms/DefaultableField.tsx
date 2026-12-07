/**
 * A Stage 1 copy field: a visible label, the app's live default as placeholder, and a
 * blank value meaning "use the default". Overridden fields get a Reset action.
 */
export function DefaultableField({
  id,
  label,
  hint,
  value,
  placeholder,
  onChange,
  multiline = false,
  maxLength,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  placeholder: string;
  onChange: (next: string) => void;
  multiline?: boolean;
  maxLength?: number;
}) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="defaultable">
        {multiline ? (
          <textarea
            id={id}
            className="textarea"
            rows={3}
            value={value}
            placeholder={placeholder}
            maxLength={maxLength}
            onChange={(event) => onChange(event.target.value)}
          />
        ) : (
          <input
            id={id}
            className="text-input"
            value={value}
            placeholder={placeholder}
            maxLength={maxLength}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
        {value ? (
          <button
            type="button"
            className="text-btn"
            aria-label={`Reset ${label} to default`}
            onClick={() => onChange('')}
          >
            Reset
          </button>
        ) : (
          <span className="field-default-tag">Default</span>
        )}
      </div>
      {hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}
