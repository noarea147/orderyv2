'use client';

import { currencySymbol, parseTND, toTNDInput } from '@ordery/shared/money';
import * as React from 'react';
import { cn } from '../cn';
import { inputClasses } from './input';

export interface MoneyInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange' | 'type'> {
  /** Amount in integer millimes (`4500` = 4,500 DT); `null` = empty. */
  value: number | null;
  /** Called with the parsed amount whenever the text is a valid price (or `null` when emptied). */
  onValueChange: (millimes: number | null) => void;
  /** Called on blur with the committed amount: handy for "save on blur" inline editing. */
  onCommit?: (millimes: number | null) => void;
  /**
   * Currency suffix. Default: the symbol of the `MoneyLocaleProvider` locale (`DT`, or `د.ت` in
   * Arabic). `null` hides it.
   */
  suffix?: string | null;
  /** Largest accepted amount in millimes. */
  max?: number;
  /** Set when the typed text is not a valid price. */
  onValidityChange?: (valid: boolean) => void;
}

const MoneyLocaleContext = React.createContext<string>('fr');

/** UI locale for money fields below it (default currency suffix of `MoneyInput`). */
export function MoneyLocaleProvider({ locale, children }: { locale: string; children: React.ReactNode }) {
  return <MoneyLocaleContext.Provider value={locale}>{children}</MoneyLocaleContext.Provider>;
}

function display(value: number | null): string {
  return value === null ? '' : toTNDInput(value);
}

/**
 * Price field with the TND mask: the user types `4,5`, `4.5` or `4500` millimes as `4,500`, and on
 * blur the text is normalised to `4,500`. The value is always an **integer in millimes** — floats
 * never leave this component (parsing is `parseTND` from `@ordery/shared`).
 */
export const MoneyInput = React.forwardRef<HTMLInputElement, MoneyInputProps>(
  (
    { value, onValueChange, onCommit, suffix: suffixProp, max, onValidityChange, className, onBlur, onFocus, ...props },
    ref,
  ) => {
    const locale = React.useContext(MoneyLocaleContext);
    const suffix = suffixProp === undefined ? currencySymbol(locale) : suffixProp;
    const [text, setText] = React.useState(() => display(value));
    const [focused, setFocused] = React.useState(false);
    const [invalid, setInvalid] = React.useState(false);

    // Follow external changes (form reset, bulk update) while the user is not typing.
    React.useEffect(() => {
      if (!focused) setText(display(value));
    }, [value, focused]);

    const setValidity = (valid: boolean) => {
      setInvalid(!valid);
      onValidityChange?.(valid);
    };

    const parse = (raw: string): { ok: boolean; millimes: number | null } => {
      if (raw.trim() === '') return { ok: true, millimes: null };
      const millimes = parseTND(raw);
      if (millimes === null || millimes < 0) return { ok: false, millimes: null };
      if (max !== undefined && millimes > max) return { ok: false, millimes: null };
      return { ok: true, millimes };
    };

    return (
      <div className="relative" dir="ltr">
        <input
          ref={ref}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0,000"
          {...props}
          value={text}
          aria-invalid={invalid || props['aria-invalid'] || undefined}
          className={cn(inputClasses, 'ltr-nums text-end', suffix ? 'pe-11' : null, className)}
          onFocus={(event) => {
            setFocused(true);
            event.currentTarget.select();
            onFocus?.(event);
          }}
          onChange={(event) => {
            // Keep digits and one separator; Arabic-Indic digits are understood by parseTND.
            const raw = event.target.value.replace(/[^\d٠-٩۰-۹.,٫]/g, '');
            setText(raw);
            const parsed = parse(raw);
            setValidity(parsed.ok);
            if (parsed.ok) onValueChange(parsed.millimes);
          }}
          onBlur={(event) => {
            setFocused(false);
            const parsed = parse(text);
            if (parsed.ok) {
              setText(display(parsed.millimes));
              setValidity(true);
              onCommit?.(parsed.millimes);
            }
            onBlur?.(event);
          }}
        />
        {suffix ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground"
          >
            {suffix}
          </span>
        ) : null}
      </div>
    );
  },
);
MoneyInput.displayName = 'MoneyInput';
