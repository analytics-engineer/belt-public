import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TopbarIcon } from './TopbarButton';

const CLOSE_DELAY_MS = 150;

// "+" в шапке: меню создания объектов открывается при наведении, по клику и с клавиатуры.
export default function CreateMenu({ items }) {
  const [position, setPosition] = useState(null);
  const buttonRef = useRef(null);
  const closeTimerRef = useRef(null);

  const open = () => {
    clearTimeout(closeTimerRef.current);
    const button = buttonRef.current.getBoundingClientRect();
    const bar = buttonRef.current.closest('.belt-topbar').getBoundingClientRect();
    setPosition({ left: button.left, top: bar.bottom });
  };

  const close = () => {
    clearTimeout(closeTimerRef.current);
    setPosition(null);
  };

  // Небольшая задержка, чтобы меню не пропадало по пути от кнопки к пунктам.
  const closeLater = () => {
    clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => setPosition(null), CLOSE_DELAY_MS);
  };

  useEffect(() => () => clearTimeout(closeTimerRef.current), []);

  return (
    <div
      style={{ display: 'flex', alignSelf: 'stretch', flex: '0 0 auto' }}
      onMouseEnter={open}
      onMouseLeave={closeLater}
      onBlur={(e) => {
        // React-события меню всплывают сюда и через портал.
        if (!e.relatedTarget?.closest?.('.belt-create-menu, .belt-create-button')) closeLater();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          buttonRef.current.focus();
          close();
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="belt-topbar-button belt-create-button"
        aria-label="Create"
        aria-haspopup="menu"
        aria-expanded={Boolean(position)}
        onClick={open}
      >
        <TopbarIcon icon="plus" size={20} />
        <TopbarIcon icon="chevronDown" size={12} />
      </button>

      {position && createPortal(
        <div className="belt-create-menu" role="menu" aria-label="Create" style={position}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                close();
                item.onClick();
              }}
            >
              <TopbarIcon icon={item.icon} />
              {item.label}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}
