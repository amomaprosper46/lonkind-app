'use client';

import React, { useRef, useState, useEffect } from 'react';
import { cn } from '@/lib/utils';

interface SixDigitOtpInputProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  hasError?: boolean;
  onComplete?: (code: string) => void;
  ariaLabel?: string;
}

export function SixDigitOtpInput({
  value = '',
  onChange,
  disabled = false,
  autoFocus = true,
  hasError = false,
  onComplete,
  ariaLabel = 'Six-digit verification code',
}: SixDigitOtpInputProps) {
  const [digits, setDigits] = useState<string[]>(Array(6).fill(''));
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const lastCompletedRef = useRef<string>('');

  // Sync internal digits array when controlled value changes
  useEffect(() => {
    const valDigits = (value || '').replace(/\D/g, '').slice(0, 6).split('');
    const nextDigits = Array(6).fill('');
    valDigits.forEach((d, i) => {
      nextDigits[i] = d;
    });
    setDigits(nextDigits);
    if (valDigits.length < 6) {
      lastCompletedRef.current = '';
    }
  }, [value]);

  // Focus first box on mount if autoFocus is enabled
  useEffect(() => {
    if (autoFocus && !disabled && inputRefs.current[0]) {
      inputRefs.current[0].focus();
    }
  }, [autoFocus, disabled]);

  const commitDigits = (nextDigits: string[]) => {
    setDigits(nextDigits);
    const joined = nextDigits.join('');
    onChange(joined);
    if (joined.length === 6 && onComplete && lastCompletedRef.current !== joined) {
      lastCompletedRef.current = joined;
      onComplete(joined);
    }
  };

  const applyPastedString = (startIndex: number, rawText: string) => {
    const cleaned = rawText.replace(/\D/g, '').slice(0, 6);
    if (!cleaned) return;
    const nextDigits = [...digits];
    // Full 6-digit paste always fills from index 0; shorter paste fills from current box
    const baseIndex = cleaned.length === 6 ? 0 : startIndex;
    for (let i = 0; i < cleaned.length && baseIndex + i < 6; i++) {
      nextDigits[baseIndex + i] = cleaned[i]!;
    }
    commitDigits(nextDigits);
    const focusIndex = Math.min(baseIndex + cleaned.length, 5);
    inputRefs.current[focusIndex]?.focus();
  };

  const handleChange = (index: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const numeric = raw.replace(/\D/g, '');

    // Handle mobile autofill or multi-character paste into a single box
    if (numeric.length > 1) {
      applyPastedString(index, numeric);
      return;
    }

    const singleDigit = numeric.slice(-1);
    const nextDigits = [...digits];
    nextDigits[index] = singleDigit;
    commitDigits(nextDigits);

    if (singleDigit && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (digits[index]) {
        const nextDigits = [...digits];
        nextDigits[index] = '';
        commitDigits(nextDigits);
      } else if (index > 0) {
        const nextDigits = [...digits];
        nextDigits[index - 1] = '';
        commitDigits(nextDigits);
        inputRefs.current[index - 1]?.focus();
      }
    } else if (e.key === 'Delete') {
      e.preventDefault();
      if (digits[index]) {
        const nextDigits = [...digits];
        nextDigits[index] = '';
        commitDigits(nextDigits);
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      inputRefs.current[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      inputRefs.current[5]?.focus();
    }
  };

  const handlePaste = (index: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text');
    applyPastedString(index, pasted);
  };

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="flex justify-center items-center gap-1.5 sm:gap-2.5 my-2"
    >
      {Array.from({ length: 6 }).map((_, index) => (
        <input
          key={index}
          ref={(el) => {
            inputRefs.current[index] = el;
          }}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={6}
          value={digits[index] || ''}
          onChange={(e) => handleChange(index, e)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onPaste={(e) => handlePaste(index, e)}
          onFocus={(e) => e.currentTarget.select()}
          disabled={disabled}
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${index + 1} of 6`}
          aria-invalid={hasError ? 'true' : 'false'}
          className={cn(
            'w-10 h-12 sm:w-12 sm:h-14 text-center text-xl sm:text-2xl font-bold font-mono rounded-xl border-2 outline-none transition-all duration-150 disabled:opacity-50',
            'bg-slate-100/90 dark:bg-slate-900/90 text-slate-900 dark:text-white',
            'focus:ring-2 focus:bg-white dark:focus:bg-slate-950',
            hasError
              ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-500/30'
              : 'border-slate-300 dark:border-slate-700 focus:border-primary focus:ring-primary/35'
          )}
        />
      ))}
    </div>
  );
}
