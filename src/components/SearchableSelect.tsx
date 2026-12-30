import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import type { ComboTemplate, Customer, Product, Supplier } from '../types';
import { formatINR } from '../lib/format';

export interface SearchOption {
  value: string;
  label: string;
  sublabel?: string;
  rightLabel?: string;
  keywords?: string;
}

interface SearchableSelectProps {
  options: SearchOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  className?: string;
  disabled?: boolean;
  allowClear?: boolean;
  compact?: boolean;
  /** When true, picking an option calls onChange and keeps trigger showing placeholder (ideal for quick-add pickers). */
  resetOnSelect?: boolean;
  /** Renders a compact search icon button trigger (ideal for inline row swap actions). */
  triggerIconOnly?: boolean;
  triggerTitle?: string;
  /** Minimum popover width in px so narrow triggers still display comfortable results. */
  minDropdownWidth?: number;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Select...',
  searchPlaceholder = 'Type to search...',
  emptyText = 'No matches found',
  className = '',
  disabled = false,
  allowClear = false,
  compact = false,
  resetOnSelect = false,
  triggerIconOnly = false,
  triggerTitle = 'Search & select',
  minDropdownWidth = 260,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [coords, setCoords] = useState<{ top?: number; bottom?: number; left: number; width: number; maxHeight: number }>({
    left: 0,
    width: minDropdownWidth,
    maxHeight: 260,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const selected = useMemo(
    () => (resetOnSelect ? undefined : options.find((o) => o.value === value)),
    [options, value, resetOnSelect],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const tokens = q.split(/\s+/).filter(Boolean);
    return options.filter((o) => {
      const haystack = `${o.label} ${o.sublabel || ''} ${o.rightLabel || ''} ${o.keywords || ''}`.toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [options, query]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const width = Math.min(Math.max(rect.width, minDropdownWidth), vw - margin * 2);
    let left = rect.left;
    if (left + width > vw - margin) {
      left = Math.max(margin, vw - margin - width);
    }
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    const avail = Math.max(140, Math.min(280, (openUp ? spaceAbove : spaceBelow) - 52));
    if (openUp) {
      setCoords({ bottom: vh - rect.top + 4, left, width, maxHeight: avail });
    } else {
      setCoords({ top: rect.bottom + 4, left, width, maxHeight: avail });
    }
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);

    const onDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onScrollOrResize = (e: Event) => {
      if (popoverRef.current && e.target instanceof Node && popoverRef.current.contains(e.target)) return;
      updatePosition();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const row = listRef.current.querySelector<HTMLElement>(`[data-opt-idx="${activeIdx}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx, open]);

  const handleToggle = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    if (!open) {
      setQuery('');
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

  const handleSelect = (optValue: string, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    onChange(optValue);
    setOpen(false);
    setQuery('');
  };

  const handleClear = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onChange('');
    setQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const pick = filtered[activeIdx];
      if (pick) handleSelect(pick.value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  const triggerCls = triggerIconOnly
    ? `inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-500 hover:text-[#2563EB] hover:border-[#2563EB] transition-colors disabled:opacity-50 ${
        compact ? 'h-[30px] w-[30px]' : 'h-[34px] w-[34px]'
      } ${className}`
    : `w-full flex items-center justify-between gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 ${
        compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs'
      } text-left text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB] disabled:opacity-50 disabled:cursor-not-allowed ${className}`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={handleToggle}
        title={triggerIconOnly ? triggerTitle : selected?.label || placeholder}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={triggerCls}
      >
        {triggerIconOnly ? (
          <Search className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <>
            <span className={`truncate flex-1 ${selected ? 'text-slate-900 dark:text-slate-100' : 'text-slate-400'}`}>
              {selected ? selected.label : placeholder}
            </span>
            <span className="flex items-center gap-1 shrink-0">
              {allowClear && selected && !disabled && (
                <span
                  role="button"
                  tabIndex={-1}
                  onClick={handleClear}
                  className="rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Clear selection"
                >
                  <X className="h-3 w-3" />
                </span>
              )}
              <ChevronDown className={`h-3.5 w-3.5 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
            </span>
          </>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              left: coords.left,
              width: coords.width,
              zIndex: 80,
            }}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden no-print"
          >
            <div className="p-2 border-b border-slate-100 dark:border-slate-800">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={searchPlaceholder}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-7 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
                />
                {query && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setQuery('');
                      inputRef.current?.focus();
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    aria-label="Clear search"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            <div
              ref={listRef}
              role="listbox"
              style={{ maxHeight: coords.maxHeight }}
              className="overflow-y-auto py-1 divide-y divide-slate-50 dark:divide-slate-800/60"
            >
              {filtered.length === 0 ? (
                <div className="px-3 py-5 text-center text-xs text-slate-400">{emptyText}</div>
              ) : (
                filtered.map((opt, idx) => {
                  const isSelected = !resetOnSelect && opt.value === value;
                  const isActive = idx === activeIdx;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      data-opt-idx={idx}
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={(e) => handleSelect(opt.value, e)}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors ${
                        isActive
                          ? 'bg-blue-50 dark:bg-blue-950/50'
                          : isSelected
                          ? 'bg-slate-50 dark:bg-slate-800/70'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {isSelected && <Check className="h-3 w-3 text-[#2563EB] shrink-0" />}
                          <span className={`text-xs truncate ${isSelected ? 'font-semibold text-[#2563EB] dark:text-blue-400' : 'font-medium text-slate-900 dark:text-slate-100'}`}>
                            {opt.label}
                          </span>
                        </div>
                        {opt.sublabel && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{opt.sublabel}</p>
                        )}
                      </div>
                      {opt.rightLabel && (
                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                          {opt.rightLabel}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};

export function toCustomerOption(c: Customer): SearchOption {
  const parts = [c.company_name, c.city, c.phone].filter(Boolean);
  return {
    value: String(c.id),
    label: c.name,
    sublabel: parts.join(' · ') || undefined,
    keywords: [c.name, c.company_name, c.phone, c.alt_phone, c.city, c.state, c.gstin, c.email].filter(Boolean).join(' '),
  };
}

export function toProductOption(p: Product, rateField: 'retail_rate' | 'purchase_rate' = 'retail_rate'): SearchOption {
  const parts = [p.brand, p.model, p.sku, p.category, p.hsn_code ? `HSN ${p.hsn_code}` : ''].filter(Boolean);
  const rate = rateField === 'purchase_rate' ? p.purchase_rate : p.retail_rate;
  return {
    value: String(p.id),
    label: p.name,
    sublabel: parts.join(' · ') || undefined,
    rightLabel: formatINR(rate || 0, false),
    keywords: [p.name, p.sku, p.brand, p.model, p.category, p.hsn_code, p.description, p.unit].filter(Boolean).join(' '),
  };
}

export function toComboOption(cb: ComboTemplate): SearchOption {
  return {
    value: String(cb.id),
    label: cb.name,
    sublabel: `${cb.category} · ${cb.capacity_kw} kW · ${(cb.items || []).length} items`,
    rightLabel: formatINR(cb.selling_price || 0, false),
    keywords: [cb.name, cb.code, cb.category, `${cb.capacity_kw}kw`, cb.description].filter(Boolean).join(' '),
  };
}

export function toSupplierOption(s: Supplier): SearchOption {
  const parts = [s.contact_person, s.phone, s.state].filter(Boolean);
  return {
    value: String(s.id),
    label: s.name,
    sublabel: parts.join(' · ') || undefined,
    keywords: [s.name, s.contact_person, s.phone, s.email, s.gstin, s.state].filter(Boolean).join(' '),
  };
}
