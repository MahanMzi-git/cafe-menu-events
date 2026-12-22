const paths = {
  home: 'm3 10 9-7 9 7M5 9v12h5v-7h4v7h5V9',
  coffee: 'M4 8h13v7a6.5 6.5 0 0 1-13 0ZM17 9h2a3 3 0 0 1 0 6h-2M7 2v2m4-2v2m4-2v2M2 22h18',
  calendar: 'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2 10h2m4 0h2m-8 4h2',
  gem: 'm3 8 4-5h10l4 5-9 13Zm0 0h18M7 3l5 18 5-18',
  file: 'M14 2H5v20h14V7ZM14 2v6h5M8 12h8m-8 4h8',
  settings: 'm9 3 1-1h4l1 3 3 1 3 1v4l-2 2-1 3 1 3-3 2-3-1-3 1-3-2 1-3-1-3-2-2V7l3-1Zm6 9a3 3 0 1 0-6 0 3 3 0 0 0 6 0',
  search: 'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 10h18c0-3-3-3-3-10M10 22h4',
  arrow: 'M20 12H4m6-6-6 6 6 6',
  plus: 'M12 4v16M4 12h16',
  close: 'm5 5 14 14M5 19 19 5',
  edit: 'm15 3 6 6M3 21l5-1L21 7a2 2 0 0 0-4-4L4 16Z',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  more: 'M4 12h.01M12 12h.01M20 12h.01',
  check: 'm4 12 5 5L20 6',
  grid: 'M3 3h7v7H3Zm11 0h7v7h-7ZM3 14h7v7H3Zm11 0h7v7h-7Z',
  star: 'm12 2 3 6 7 1-5 5 1 8-6-4-6 4 1-8-5-5 7-1Z',
  chevron: 'm8 10 4 4 4-4',
  up: 'm6 14 6-6 6 6',
  down: 'm6 10 6 6 6-6',
  image: 'M3 3h18v18H3Zm0 13 6-6 6 6 3-3 3 3M15 7h.01',
  leaf: 'M20 3C9 2 2 7 5 15c6 7 16 1 15-12ZM3 22 16 8',
  receipt: 'M5 3v18l3-2 3 2 3-2 3 2 2-1.5V3H5Zm4 5h6M9 12h6M9 16h4',
  clock: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 5v5l3.5 2',
  user: 'M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4Zm-7 9a7 7 0 0 1 14 0',
  wifi: 'M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m4-1v5l3 2',
  wallet: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm13 5h5m-3 0h.01',
  chart: 'M4 20h16M7 16v-5m5 5V6m5 10v-8',
  download: 'M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2',
  shield: 'M12 3 4 6v6c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V6l-8-3Z',
  lock: 'M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5V11Z'
};
export default function Icon({
  name,
  size = 22,
  ...props
}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d={paths[name] || paths.file} /></svg>;
}
