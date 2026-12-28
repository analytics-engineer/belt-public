import React from 'react';

// Base pictograms match the tab icons in Tabs.js, so a button and the tab it opens look alike.
const BASE = {
  conn: 'M8 7v5M16 7v5M7 12h10v3a5 5 0 0 1-10 0v-3ZM12 20v2',
  flow: 'M5 12h12M13 8l4 4-4 4M5 6h6M5 18h6',
  transform: 'M7 8c-2.2 0-4 1.8-4 4s1.8 4 4 4c2.8 0 4.2-4 5-4s2.2 4 5 4c2.2 0 4-1.8 4-4s-1.8-4-4-4c-2.8 0-4.2 4-5 4S9.8 8 7 8Z',
  chain: 'M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1',
  monitor: 'M7 18V12M12 18V8M17 18V4',
  operations: 'M5 7h14M5 12h14M5 17h14M8 5v14M16 5v14',
  lineage: 'M6 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm12-3a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM18 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 10l8-3M8 11l8 6',
  deploy: 'M14.5 4.5c2.5-1 4.5-.5 5-.5 0 .5.5 2.5-.5 5l-4 4-4-4 3.5-4.5ZM9 11l-4 1-2 3 5 1M13 15l-1 4-3 2-1-5M10 14l-2-2M14 10l-4 4',
  docs: 'M5 4h9l5 5v11H5V4Zm9 0v5h5M8 13h8M8 17h6',
  plus: 'M12 4v16M4 12h16',
  refresh: 'M20 11a8 8 0 0 0-14.3-4L3 10M3 4v6h6M4 13a8 8 0 0 0 14.3 4L21 14M21 20v-6h-6',
  details: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  check: 'M5 13l4 4L19 7',
  save: 'M5 4h11l3 3v13H5V4ZM8 4v5h7V4M8 20v-6h8v6',
  run: 'M7 5l12 7-12 7V5Z',
  pause: 'M9 5v14M15 5v14',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2ZM10 21h4',
  back: 'M20 12H5M11 6l-6 6 6 6',
  down: 'M12 4v15M6 13l6 6 6-6',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  upload: 'M12 16V5M7 9l5-5 5 5M5 20h14',
  pack: 'M12 3 21 8v9l-9 5-9-5V8l9-5ZM3 8l9 5 9-5M12 13v9',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  collapse: 'M4 5v14M20 12H9M13 8l-4 4 4 4',
  expand: 'M4 5v14M9 12h11M16 8l4 4-4 4',
  folder: 'M3 6a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6Z',
  folderOpen: 'M3 18V6a1 1 0 0 1 1-1h5l2 3h7a1 1 0 0 1 1 1v2M3 18l3-7h16l-3 8H4a1 1 0 0 1-1-1Z',
  chevronDown: 'M5 9l7 7 7-7',
  chevronRight: 'M9 5l7 7-7 7',
  logout: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17.5v.01'
};

// Small badges drawn in the bottom-right corner over a shrunken base icon.
const BADGE = {
  plus: 'M19 14v8M15 18h8',
  monitor: 'M15 23v-3M19 23v-6M23 23v-9'
};

export function TopbarIcon({ icon, badge, size = 18 }) {
  const base = BASE[icon];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flex: '0 0 auto' }}
      aria-hidden="true"
    >
      {badge ? (
        <>
          <g transform="scale(0.68)">
            <path d={base} strokeWidth="2.4" />
          </g>
          <path d={BADGE[badge]} strokeWidth="2.2" />
        </>
      ) : (
        <path d={base} />
      )}
    </svg>
  );
}

// Shows the icon and the label; in compact mode only the icon, with the label as a tooltip.
export default function TopbarButton({ icon, badge, label, compactPrefix, compactSuffix, compact, className = 'belt-topbar-button', style, ...rest }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        whiteSpace: 'nowrap',
        flex: '0 0 auto',
        ...(compact ? { padding: '5px 8px' } : null),
        ...style
      }}
      {...rest}
    >
      {compact ? (
        <>
          {compactPrefix}
          <TopbarIcon icon={icon} badge={badge} />
          {compactSuffix}
        </>
      ) : (
        <>
          <TopbarIcon icon={icon} badge={badge} />
          {label}
        </>
      )}
    </button>
  );
}
