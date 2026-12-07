import React, { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';

export interface NumericFieldProps {
  label: string;
  code?: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  step: number;
  sliderMin?: number;
  sliderMax?: number;
  readOnly?: boolean;
  hint?: string;
  onChange: (val: number) => void;
  onSubmit?: () => void;
}

/**
 * Frictionless numeric input + precision slider:
 * - Uses text input with decimal keypad so clearing, typing "-", ".", or multi-digit
 *   values never snaps or fights the cursor mid-keystroke.
 * - Commits valid clamped values cleanly on blur or Enter.
 */
export const NumericField: React.FC<NumericFieldProps> = ({
  label,
  code,
  unit,
  value,
  min,
  max,
  step,
  sliderMin,
  sliderMax,
  readOnly = false,
  hint,
  onChange,
  onSubmit,
}) => {
  const [text, setText] = useState<string>(() =>
    Number.isFinite(value) ? String(value) : '0'
  );
  const [isFocused, setIsFocused] = useState<boolean>(false);

  // Sync external updates (presets, JSON load, slider drag, speed sync) when not actively typing
  useEffect(() => {
    if (!isFocused) {
      setText(Number.isFinite(value) ? String(value) : '0');
    }
  }, [value, isFocused]);

  const effectiveSliderMin = sliderMin ?? min;
  const effectiveSliderMax = sliderMax ?? max;
  const clampedSliderVal = Math.max(
    effectiveSliderMin,
    Math.min(effectiveSliderMax, Number.isFinite(value) ? value : min)
  );

  const commitText = (raw: string): number => {
    const trimmed = raw.trim();
    const parsed = parseFloat(trimmed);
    if (trimmed === '' || Number.isNaN(parsed) || !Number.isFinite(parsed)) {
      const safeFallback = Number.isFinite(value) ? value : min;
      setText(String(safeFallback));
      return safeFallback;
    }
    const clamped = Math.max(min, Math.min(max, parsed));
    setText(String(clamped));
    if (clamped !== value) {
      onChange(clamped);
    }
    return clamped;
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    // Allow free entry of digits, optional leading minus, and one decimal point
    if (!/^-?\d*\.?\d*$/.test(raw)) return;
    setText(raw);

    // Update draft number silently when complete & within bounds (never clamps mid-typing)
    if (raw !== '' && raw !== '-' && raw !== '.' && raw !== '-.' && !raw.endsWith('.')) {
      const parsed = parseFloat(raw);
      if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
        onChange(parsed);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitText(text);
      e.currentTarget.blur();
      onSubmit?.();
    } else if (e.key === 'Escape') {
      setText(Number.isFinite(value) ? String(value) : '0');
      e.currentTarget.blur();
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5 truncate">
          {code && (
            <span className="font-mono font-semibold text-blue-700 shrink-0">
              {code}
            </span>
          )}
          <span className="truncate">{label}</span>
          {readOnly && (
            <Lock
              className="w-3 h-3 text-slate-400 shrink-0"
              aria-label="Auto-synchronized"
            />
          )}
        </label>
        <div className="flex items-center gap-1 shrink-0">
          <input
            type="text"
            inputMode="decimal"
            value={text}
            readOnly={readOnly}
            onFocus={(e) => {
              setIsFocused(true);
              if (!readOnly) {
                e.currentTarget.select();
              }
            }}
            onBlur={() => {
              setIsFocused(false);
              if (!readOnly) {
                commitText(text);
              }
            }}
            onChange={readOnly ? undefined : handleTextChange}
            onKeyDown={readOnly ? undefined : handleKeyDown}
            aria-label={`${code ? `${code} ` : ''}${label} (${unit})`}
            className={`w-20 px-2 py-1 text-right text-xs font-mono tabular-nums rounded border transition-colors focus:outline-none focus:ring-1 focus:ring-blue-600 focus:border-blue-600 ${
              readOnly
                ? 'bg-slate-100 text-slate-500 border-slate-200 cursor-not-allowed'
                : 'bg-white text-slate-900 border-slate-300 hover:border-slate-400'
            }`}
          />
          <span className="text-[11px] font-mono text-slate-500 w-12 text-left shrink-0">
            {unit}
          </span>
        </div>
      </div>
      {!readOnly && (
        <input
          type="range"
          className="cad-slider w-full block"
          min={effectiveSliderMin}
          max={effectiveSliderMax}
          step={step}
          value={clampedSliderVal}
          onChange={(e) => {
            const val = parseFloat(e.target.value);
            setText(String(val));
            onChange(val);
          }}
          aria-label={`${code ? `${code} ` : ''}${label} slider`}
        />
      )}
      {hint && <p className="text-[11px] text-slate-500 leading-snug">{hint}</p>}
    </div>
  );
};
