/**
 * Sidebar / mobile navigation entries (SVG path data for 24x24 stroked icons),
 * in the order a newcomer uses them: connect data, ask, check accuracy.
 * Settings lives in the account menu; Monitoring and Notifications stay
 * reachable by URL and the bell.
 */
export const NAV = [
  { href: '/', label: 'Overview', icon: 'M3 12l9-9 9 9M5 10v10h14V10' },
  { href: '/data-sources', label: 'Data sources', icon: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3' },
  { href: '/investigations', label: 'Investigations', icon: 'M11 4a7 7 0 105.3 11.6L21 20M11 8v6M8 11h6' },
  { href: '/evaluation', label: 'Evaluation', icon: 'M4 4v16h16M8 15l3-3 3 2 5-6' },
  { href: '/agents', label: 'How it works', icon: 'M9 3h6M12 3v3M5 7h14v12H5zM9 12v1M15 12v1M9 16h6' },
];

/** Mobile has no account menu, so Settings joins the scrolling nav there. */
export const NAV_MOBILE_EXTRA = [
  { href: '/settings', label: 'Settings', icon: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-2.9 1.2V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-2.9-1.2l-.1.1a2 2 0 11-2.8-2.8l.1-.1A1.7 1.7 0 003 15H3a2 2 0 110-4h.1a1.7 1.7 0 001.2-2.9l-.1-.1a2 2 0 112.8-2.8l.1.1A1.7 1.7 0 009 4.6V4a2 2 0 114 0v.1a1.7 1.7 0 002.9 1.2l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 001.2 2.9h.1a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z' },
];

export const BELL_ICON = 'M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0';
