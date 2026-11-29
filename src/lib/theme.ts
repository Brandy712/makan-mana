/** Shared colours and text styles, so screens stay consistent. Black + orange. */

export const colors = {
  bg: '#0E0E0E',        // near-black background
  card: '#1A1A1A',      // raised surfaces
  cardWarm: '#24170D',  // orange-tinted panel behind restaurant art
  ink: '#F5F5F5',       // main text
  muted: '#9A9A9A',     // secondary text
  faint: '#5A5A5A',     // placeholders
  line: '#2E2E2E',      // borders and dividers
  primary: '#FF7A1A',   // orange
  primaryInk: '#0E0E0E',// text on orange
  yes: '#FF7A1A',
  no: '#9A9A9A',
  danger: '#FF5A4E',
  dangerBg: '#2A1412',
};

export const radius = { sm: 10, md: 16, lg: 24 };

export const text = {
  title: { fontSize: 30, fontWeight: '800' as const, color: colors.ink },
  heading: { fontSize: 20, fontWeight: '700' as const, color: colors.ink },
  body: { fontSize: 16, color: colors.ink },
  muted: { fontSize: 14, color: colors.muted },
};
