import type { ReactNode } from 'react';

export function Slider({
  label,
  value,
  min,
  max,
  step = 0.01,
  onChange,
  onCommit,
  format,
  disabled,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  onCommit?: () => void;
  format?: (v: number) => string;
  disabled?: boolean;
}) {
  return (
    <label className="block select-none">
      <div className="flex items-baseline justify-between mb-1">
        <span className="field-label">{label}</span>
        <span className="text-[11px] font-mono text-ink-300 tabular-nums">
          {format ? format(value) : value.toFixed(2)}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
      />
    </label>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className = '',
}: {
  value: T;
  options: Array<{ value: T; label: ReactNode; title?: string }>;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={`inline-flex rounded-[10px] bg-ink-850 border border-ink-800 p-0.5 ${className}`}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.title}
          onClick={() => onChange(o.value)}
          className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
            value === o.value ? 'bg-ink-700 text-ink-100' : 'text-ink-400 hover:text-ink-200'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex items-center justify-between w-full group"
    >
      <span className="field-label group-hover:text-ink-300 transition-colors">{label}</span>
      <span
        className={`relative w-9 h-5 rounded-full transition-colors ${checked ? 'bg-rec-500' : 'bg-ink-700'}`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-4' : ''
          }`}
        />
      </span>
    </button>
  );
}

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="px-4 py-3.5 border-b border-ink-800/80">
      <header className="flex items-center justify-between mb-2.5">
        <h3 className="text-[11px] font-semibold tracking-[0.08em] uppercase text-ink-300">{title}</h3>
        {action}
      </header>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="px-1.5 py-0.5 rounded-md bg-ink-800 border border-ink-700 text-[10px] font-mono text-ink-300">
      {children}
    </kbd>
  );
}
