import React, { useEffect, useRef, useState } from 'react';

export interface PilotSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface PilotSelectProps {
  id?: string;
  value: string;
  options: PilotSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  buttonClassName?: string;
  menuClassName?: string;
  align?: 'left' | 'right';
  onOpenSound?: () => void;
}

export const PilotSelect: React.FC<PilotSelectProps> = ({
  id,
  value,
  options,
  onChange,
  placeholder = 'Seleziona...',
  disabled = false,
  className = '',
  buttonClassName = '',
  menuClassName = '',
  align = 'left',
  onOpenSound,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const selectedOption = options.find((o) => o.value === value);
  const displayLabel = selectedOption ? selectedOption.label : placeholder;

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (disabled) return;
          if (onOpenSound) onOpenSound();
          setOpen((prev) => !prev);
        }}
        className={`w-full inline-flex items-center justify-between gap-2.5 bg-[#1b1c24] hover:bg-[#23242f] border border-[#2f303d] text-white text-xs font-bold px-3.5 py-2.5 rounded-lg shadow-sm transition-colors ${
          disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
        } ${buttonClassName}`}
      >
        <span className="truncate text-left">{displayLabel}</span>
        <span className="text-[10px] text-zinc-300 leading-none shrink-0">
          {open ? '?' : '?'}
        </span>
      </button>

      {open && !disabled && (
        <div
          role="listbox"
          className={`absolute ${
            align === 'right' ? 'right-0' : 'left-0'
          } mt-2 min-w-full w-64 max-h-72 overflow-y-auto rounded-xl bg-[#181922] border border-[#2c2d3a] shadow-2xl py-2 z-50 ${menuClassName}`}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                onClick={() => {
                  if (opt.disabled) return;
                  if (onOpenSound) onOpenSound();
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left text-xs transition-colors ${
                  opt.disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
                } ${
                  isSelected
                    ? 'bg-[#2a2744] text-white font-semibold'
                    : 'text-zinc-200 hover:bg-[#22232f]'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                <span
                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                    isSelected ? 'border-indigo-400' : 'border-zinc-500'
                  }`}
                >
                  {isSelected && (
                    <span className="w-2 h-2 rounded-full bg-indigo-400" />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default PilotSelect;
