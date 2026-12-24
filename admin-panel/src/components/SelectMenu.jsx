import { useEffect, useId, useRef, useState } from 'react';

export default function SelectMenu({
  id,
  name,
  value,
  onChange,
  options = [],
  placeholder = 'انتخاب کنید…',
  ariaLabel,
  ariaInvalid,
  ariaDescribedby,
  compact = false,
  disabled = false,
  className = '',
}) {
  const autoId = useId();
  const listboxId = `${id || autoId}-listbox`;
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const [open, setOpen] = useState(false);

  const strValue = value === null || value === undefined ? '' : String(value);
  const selected = options.find((opt) => String(opt.value) === strValue) || null;
  const selectedIndex = options.findIndex((opt) => String(opt.value) === strValue);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e) {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    function handleKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey, true);
    };
  }, [open]);

  function selectOption(opt) {
    if (opt.disabled) return;
    onChange?.(String(opt.value));
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleTriggerKeyDown(e) {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (!options.length) return;
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      const nextIdx = selectedIndex < 0
        ? (dir > 0 ? 0 : options.length - 1)
        : (selectedIndex + dir + options.length) % options.length;
      if (options[nextIdx] && !options[nextIdx].disabled) {
        onChange?.(String(options[nextIdx].value));
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setOpen((prev) => !prev);
    }
  }

  return (
    <div
      ref={rootRef}
      className={`custom-select ${compact ? 'is-compact' : ''} ${open ? 'is-open' : ''} ${className}`.trim()}
      data-select-name={name || undefined}
      data-value={strValue}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedby}
        disabled={disabled}
        className="custom-select-trigger"
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className={`custom-select-label ${!selected ? 'is-placeholder' : ''}`}>
          {selected ? selected.label : placeholder}
        </span>
        <svg
          className="custom-select-chevron"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className="custom-select-popover"
        >
          {options.map((opt) => {
            const isSelected = String(opt.value) === strValue;
            return (
              <button
                key={String(opt.value)}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                className={`custom-select-option ${isSelected ? 'is-selected' : ''}`}
                onClick={() => selectOption(opt)}
              >
                <span className="custom-select-option-text">
                  {opt.group && <small className="custom-select-group-tag">{opt.group}</small>}
                  <span>{opt.label}</span>
                </span>
                {isSelected && (
                  <svg
                    className="custom-select-check"
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
