import React, { useEffect, useRef, useState } from 'react';
import useStore from '../../store';
import { t } from '../../i18n';

const normalize = (name) => String(name).trim().toLowerCase();

export const parseFileColumns = (value) =>
  (Array.isArray(value) ? value : String(value || '').split(','))
    .map((name) => String(name).trim())
    .filter(Boolean);

// Stored as text, like in other sources; a name with a comma or a quote needs a list.
export const serializeFileColumns = (names) =>
  (names.some((name) => /[,"]/.test(name)) ? names : names.join(', '));

export const sameColumns = (a, b) =>
  a.length === b.length && a.every((name, i) => normalize(name) === normalize(b[i]));

// Dropdown with the file's columns: a checked column is loaded by the flow.
export default function FileColumnsSelect({ columns, value, onChange, loading, error }) {
  const locale = useStore((state) => state.locale);
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const allRef = useRef(null);

  const selected = parseFileColumns(value);
  const selectedKeys = new Set(selected.map(normalize));
  const known = new Set(columns.map(normalize));
  // A saved column that the file does not have stays visible, so it can be unchecked.
  const options = [...columns, ...selected.filter((name) => !known.has(normalize(name)))];
  const checkedCount = options.filter((name) => selectedKeys.has(normalize(name))).length;
  const allChecked = options.length > 0 && checkedCount === options.length;

  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (e) => {
      if (!rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = checkedCount > 0 && !allChecked;
  });

  const toggle = (name) => {
    const key = normalize(name);
    onChange(serializeFileColumns(options.filter((option) => {
      const checked = selectedKeys.has(normalize(option));
      return normalize(option) === key ? !checked : checked;
    })));
  };

  let summary = `${t(locale, 'common.columnsSelected')} ${checkedCount} / ${options.length}`;
  if (loading) summary = t(locale, 'common.dbObjectsLoading');
  else if (!options.length) summary = t(locale, 'common.columnsPickFile');

  return (
    <>
    <div
      ref={rootRef}
      style={{ position: 'relative' }}
      onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}
      onBlur={(e) => {
        if (e.relatedTarget && !rootRef.current.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        className="belt-columns-button"
        aria-expanded={open}
        disabled={loading || !options.length}
        onClick={() => setOpen(!open)}
      >
        {summary}
      </button>
      <span className="belt-combobox-arrow" aria-hidden="true" />

      {open && !loading && options.length > 0 && (
        <div className="belt-combobox-list">
          <label className="belt-combobox-option belt-columns-option belt-columns-all">
            <input
              type="checkbox"
              ref={allRef}
              checked={allChecked}
              onChange={() => onChange(allChecked ? '' : serializeFileColumns(options))}
            />
            <span>{t(locale, 'common.columnsAll')}</span>
          </label>
          {options.map((name) => (
            <label key={name} className="belt-combobox-option belt-columns-option">
              <input
                type="checkbox"
                checked={selectedKeys.has(normalize(name))}
                onChange={() => toggle(name)}
              />
              <span>{name}</span>
              {columns.length > 0 && !known.has(normalize(name)) && (
                <span className="belt-combobox-type">{t(locale, 'common.columnsNotInFile')}</span>
              )}
            </label>
          ))}
        </div>
      )}
    </div>
    {error && !loading && <div className="belt-columns-error">{error}</div>}
    </>
  );
}
