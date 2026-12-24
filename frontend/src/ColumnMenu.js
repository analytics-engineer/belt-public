import React, { useEffect, useRef, useState } from 'react';
import { t } from './i18n';

export default function ColumnMenu({
  locale,
  columns,
  hidden,
  saveFailed,
  onHiddenChange,
  onReset
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    const handleMouseDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const visibleCount = columns.filter((key) => !hidden.includes(key)).length;
  const title = t(locale, 'common.columnsTitle');

  const toggle = (key) => onHiddenChange(
    hidden.includes(key) ? hidden.filter((item) => item !== key) : [...hidden, key]
  );

  return (
    <div
      ref={rootRef}
      style={{ position: 'relative', marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '6px' }}
    >
      {visibleCount < columns.length && (
        <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>
          {title} {visibleCount}/{columns.length}
        </span>
      )}

      <button
        type="button"
        className="belt-icon-button"
        title={title}
        aria-label={title}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        ⚙
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            right: 0,
            zIndex: 20,
            marginTop: '4px',
            minWidth: '220px',
            background: 'var(--workspace-bg)',
            color: 'var(--text)',
            border: '1px solid var(--border)',
            borderRadius: '4px',
            fontSize: '13px'
          }}
        >
          <div style={{ maxHeight: '400px', overflowY: 'auto', padding: '6px 0' }}>
            {columns.map((key) => (
              <label
                key={key}
                style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 12px', cursor: 'pointer' }}
              >
                <input type="checkbox" checked={!hidden.includes(key)} onChange={() => toggle(key)} />
                <span>{key}</span>
              </label>
            ))}
          </div>

          {saveFailed && (
            <div style={{ padding: '6px 12px', color: 'var(--danger-text)' }}>
              {t(locale, 'common.columnsSaveFailed')}
            </div>
          )}

          <div style={{ display: 'flex', gap: '8px', padding: '8px 12px', borderTop: '1px solid var(--border)' }}>
            <button type="button" className="belt-button belt-button-small" onClick={() => onHiddenChange([])}>
              {t(locale, 'common.columnsShowAll')}
            </button>
            <button type="button" className="belt-button belt-button-small" onClick={onReset}>
              {t(locale, 'common.columnsReset')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
