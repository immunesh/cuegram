// Inline stroke icons (24x24, currentColor).
const I = ({ d, size = 20, fill = 'none', sw = 1.8, children, ...rest }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
    {d ? <path d={d} /> : children}
  </svg>
);

export const IconEar = (p) => <I {...p} d="M6 8.5a6 6 0 1 1 12 0c0 3-2 4.2-3 5.5-1 1.3-1 3-2.5 4.2A3 3 0 0 1 8 16M9 9a3 3 0 0 1 6 0c0 1.5-1.5 2-2 3" />;
export const IconMic = (p) => <I {...p}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></I>;
export const IconHeadset = (p) => <I {...p}><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><rect x="3" y="14" width="4" height="6" rx="1.5" /><rect x="17" y="14" width="4" height="6" rx="1.5" /><path d="M8 21h3M11 17v4M14 17v4" /></I>;
export const IconBrain = (p) => <I {...p} d="M9.5 3a3 3 0 0 0-3 3 3 3 0 0 0-2.5 4.5A3.5 3.5 0 0 0 6 17a3 3 0 0 0 3.5 4V3zM14.5 3a3 3 0 0 1 3 3 3 3 0 0 1 2.5 4.5A3.5 3.5 0 0 1 18 17a3 3 0 0 1-3.5 4V3z" />;
export const IconHome = (p) => <I {...p} d="M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />;
export const IconKey = (p) => <I {...p}><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M17 6l3 3M14 9l2 2" /></I>;
export const IconChart = (p) => <I {...p} d="M3 3v18h18M7 15l4-4 3 3 6-6" />;
export const IconUsers = (p) => <I {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6" /></I>;
export const IconDollar = (p) => <I {...p}><circle cx="12" cy="12" r="9" /><path d="M15 9.5c0-1.4-1.3-2.5-3-2.5s-3 1-3 2.5 1.3 2 3 2.5 3 1.1 3 2.5-1.3 2.5-3 2.5-3-1.1-3-2.5M12 5.5v13" /></I>;
export const IconChevron = (p) => <I {...p} d="m6 9 6 6 6-6" />;
export const IconChevronRight = (p) => <I {...p} d="m9 6 6 6-6 6" />;
export const IconSidebar = (p) => <I {...p}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M5.5 8h1.5M5.5 11h1.5" /></I>;
export const IconSparkle = (p) => <I {...p} d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />;
export const IconBook = (p) => <I {...p} d="M4 5a2 2 0 0 1 2-2h5v17H6a2 2 0 0 0-2 2zM20 5a2 2 0 0 0-2-2h-5v17h5a2 2 0 0 1 2 2z" />;
export const IconCopy = (p) => <I {...p}><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></I>;
export const IconCheck = (p) => <I {...p} d="m5 12 5 5L20 7" />;
export const IconX = (p) => <I {...p} d="M6 6l12 12M18 6 6 18" />;
export const IconPlus = (p) => <I {...p} d="M12 5v14M5 12h14" />;
export const IconTrash = (p) => <I {...p} d="M4 7h16M10 11v6M14 11v6M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M9 7V4h6v3" />;
export const IconPlay = (p) => <I {...p} fill="currentColor" sw={0} d="M8 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.7l-10-6.6A1 1 0 0 0 8 5.5z" />;
export const IconStop = (p) => <I {...p} fill="currentColor" sw={0}><rect x="6" y="6" width="12" height="12" rx="2" /></I>;
export const IconPause = (p) => <I {...p} fill="currentColor" sw={0}><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></I>;
export const IconDownload = (p) => <I {...p} d="M12 3v12m0 0-5-5m5 5 5-5M4 17v3h16v-3" />;
export const IconUpload = (p) => <I {...p} d="M12 21V9m0 0-5 5m5-5 5 5M4 7V4h16v3" />;
export const IconFile = (p) => <I {...p} d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 13h6M9 17h6" />;
export const IconLink = (p) => <I {...p} d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />;
export const IconCode = (p) => <I {...p} d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" />;
export const IconLines = (p) => <I {...p} d="M4 6h16M4 12h16M4 18h10" />;
export const IconExternal = (p) => <I {...p} d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />;
export const IconBuilding = (p) => <I {...p}><rect x="5" y="3" width="14" height="18" rx="1" /><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1M10 21v-3h4v3" /></I>;
export const IconMenu = (p) => <I {...p} d="M4 7h16M4 12h16M4 17h16" />;
export const IconSearch = (p) => <I {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></I>;
export const IconFilter = (p) => <I {...p} d="M4 5h16l-6 7v6l-4 2v-8z" />;
export const IconWave = (p) => <I {...p} d="M3 12h2M7 8v8M11 5v14M15 9v6M19 11v2M21 12h0" />;
export const IconArrowRight = (p) => <I {...p} d="M5 12h14m-6-6 6 6-6 6" />;
export const IconRocket = (p) => <I {...p} d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2M9 15l-3-3c1-4 4-8 11-9-1 7-5 10-9 11zM14.5 9.5h0" />;
export const IconShield = (p) => <I {...p} d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" />;
export const IconBolt = (p) => <I {...p} d="M13 3 4 14h7l-1 7 9-11h-7z" />;
export const IconGlobe = (p) => <I {...p}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 3 2.5 15 0 18M12 3c-2.5 3-2.5 15 0 18" /></I>;
export const IconUser = (p) => <I {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></I>;
export const IconLogout = (p) => <I {...p} d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h10" />;
export const IconRefresh = (p) => <I {...p} d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4" />;
export const IconSettings = (p) => <I {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></I>;

export function Logo({ size = 22, text = true }) {
  return (
    <span className="logo" style={{ fontSize: size }}>
      <svg width={size + 4} height={size + 4} viewBox="0 0 32 32" aria-hidden="true">
        <g fill="var(--accent)">
          <rect x="4" y="12" width="4" height="8" rx="2" />
          <rect x="10" y="7" width="4" height="18" rx="2" />
          <rect x="16" y="3" width="4" height="26" rx="2" />
          <rect x="22" y="9" width="4" height="14" rx="2" />
        </g>
      </svg>
      {text && <span className="logo-text">Cuegram</span>}
    </span>
  );
}
