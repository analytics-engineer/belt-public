import React, { useRef, useState } from 'react';
import useStore from '../../store';
import { t } from '../../i18n';

// Text field with a dropdown read from the connected database each time it is opened.
// The value can still be typed by hand, e.g. when the database is unavailable.
function DbObjectInput({ label, value, onChange, loadOptions, hint, inputStyle }) {
  const locale = useStore((state) => state.locale);
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState([]);
  const [status, setStatus] = useState('');
  // The whole list is shown on open; it is filtered only by what is typed after that.
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState(-1);
  const requestRef = useRef(0);

  const openList = async () => {
    if (open) return;

    setOpen(true);
    setTyped(false);
    setActive(-1);
    setOptions([]);

    if (hint) {
      setStatus(hint);
      return;
    }

    const request = ++requestRef.current;
    setStatus(t(locale, 'common.dbObjectsLoading'));

    try {
      const rows = await loadOptions();
      if (request !== requestRef.current) return;
      setOptions(rows.map((row) => (typeof row === 'string' ? { name: row } : row)));
      setStatus('');
    } catch {
      if (request !== requestRef.current) return;
      setStatus(t(locale, 'common.dbObjectsFailed'));
    }
  };

  const closeList = () => {
    requestRef.current += 1;
    setOpen(false);
  };

  const pick = (name) => {
    onChange(name);
    closeList();
  };

  const shown = typed
    ? options.filter((option) => option.name.toLowerCase().includes(value.trim().toLowerCase()))
    : options;

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      closeList();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        openList();
      } else if (shown.length) {
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setActive((index) => (index < 0 && step < 0 ? shown.length - 1 : (index + step + shown.length) % shown.length));
      }
    } else if (e.key === 'Enter' && open && shown[active]) {
      e.preventDefault();
      pick(shown[active].name);
    }
  };

  return (
    <div style={{ position: 'relative' }}>
      <input
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        autoComplete="off"
        value={value}
        onClick={openList}
        onChange={(e) => {
          onChange(e.target.value);
          openList();
          setTyped(true);
          setActive(-1);
        }}
        onKeyDown={handleKeyDown}
        onBlur={closeList}
        style={{ ...inputStyle, paddingRight: '28px' }}
      />
      <span className="belt-combobox-arrow" aria-hidden="true" />

      {open && (
        // preventDefault keeps focus in the input, so a click or scrolling does not close the list.
        <div className="belt-combobox-list" role="listbox" onMouseDown={(e) => e.preventDefault()}>
          {shown.map((option, index) => (
            <div
              key={option.name}
              ref={index === active ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
              role="option"
              aria-selected={option.name === value}
              className={`belt-combobox-option${index === active ? ' belt-combobox-option-active' : ''}`}
              onClick={() => pick(option.name)}
            >
              <span>{option.name}</span>
              {option.type === 'view' && <span className="belt-combobox-type">view</span>}
            </div>
          ))}
          {!shown.length && (
            <div className="belt-combobox-status">{status || t(locale, 'common.dbObjectsEmpty')}</div>
          )}
        </div>
      )}
    </div>
  );
}

const fetchList = async (apiUrl, connectionId, path) => {
  const res = await fetch(`${apiUrl}/connections/${connectionId}/${path}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

export function SchemaInput({ apiUrl, connectionId, ...props }) {
  return <DbObjectInput {...props} loadOptions={() => fetchList(apiUrl, connectionId, 'schemas')} />;
}

// Tables and views of the selected schema.
export function TableInput({ apiUrl, connectionId, schemaName, ...props }) {
  const locale = useStore((state) => state.locale);

  return (
    <DbObjectInput
      {...props}
      loadOptions={() => fetchList(apiUrl, connectionId, `tables?schema_name=${encodeURIComponent(schemaName)}`)}
      hint={schemaName ? '' : t(locale, 'common.dbSchemaFirst')}
    />
  );
}

// Tables and views of the database set in the ClickHouse connection.
export function ClickHouseTableInput({ apiUrl, connectionId, ...props }) {
  return <DbObjectInput {...props} loadOptions={() => fetchList(apiUrl, connectionId, 'tables')} />;
}
