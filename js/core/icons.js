// Inline line icons — one visual language for the shell, dock and launcher.
const P = {
  arena: '<circle cx="12" cy="12" r="7"/><path d="M12 1.8v3.6M12 18.6v3.6M1.8 12h3.6M18.6 12h3.6"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/>',
  breaker: '<rect x="3" y="4" width="5" height="3" rx=".6"/><rect x="9.5" y="4" width="5" height="3" rx=".6"/><rect x="16" y="4" width="5" height="3" rx=".6"/><rect x="3" y="9" width="5" height="3" rx=".6"/><rect x="9.5" y="9" width="5" height="3" rx=".6"/><rect x="16" y="9" width="5" height="3" rx=".6"/><rect x="7.5" y="19" width="9" height="2" rx="1"/>',
  serpent: '<path d="M3.5 17.5c3-6.5 5.5 2 8.5-3.5s5.5 2 8.5-4.5"/><circle cx="20.4" cy="9.5" r="1.1" fill="currentColor" stroke="none"/><path d="M6.5 20.5h4"/>',
  reflex: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.6"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
  display: '<rect x="2.5" y="4" width="19" height="12.5" rx="2"/><path d="M8 20.5h8M12 16.5v4"/><path d="M6 11h3l1.8-3 2.2 5 1.8-3H18"/>',
  remote: '<rect x="2.5" y="6" width="16" height="11" rx="2"/><path d="M7 20.5h7M10.5 17v3.5"/><path d="M18 10.5a4 4 0 013.8 0M18 7.5a7 7 0 016 0"/>',
  settings: '<path d="M4 6.5h8M16 6.5h4M4 12h3M11 12h9M4 17.5h11M18.5 17.5h1.5"/><circle cx="14" cy="6.5" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="16.5" cy="17.5" r="2"/>',
  home: '<rect x="2" y="7" width="20" height="10" rx="5"/><path d="M7 10v4M5 12h4"/><circle cx="15.5" cy="11" r="1" fill="currentColor" stroke="none"/><circle cx="17.5" cy="13" r="1" fill="currentColor" stroke="none"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  minimize: '<path d="M5 12h14"/>',
  expand: '<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>',
  shrink: '<path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/>',
  play: '<path d="M8 5.5l11 6.5-11 6.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
  fullscreen: '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>',
  sound: '<path d="M4 9.5h3l4-3.5v12l-4-3.5H4z"/><path d="M15 9a4.2 4.2 0 010 6M17.6 6.4a7.8 7.8 0 010 11.2"/>',
  mute: '<path d="M4 9.5h3l4-3.5v12l-4-3.5H4z"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5"/>',
  reset: '<path d="M4 12a8 8 0 101.8-5M4 4v5h5"/>',
  power: '<path d="M12 3v8"/><path d="M6.3 6.3a8 8 0 1011.4 0"/>',
  bolt: '<path d="M13 2L4.5 13.5H11L9.5 22 19 10h-6.5z"/>',
  trophy: '<path d="M8 4h8v4a4 4 0 01-8 0zM8 5H5a2 2 0 002 3M16 5h3a2 2 0 01-2 3M12 12v4M8.5 20.5h7M10 16.5h4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  cpu: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><path d="M9.5 3v3.5M14.5 3v3.5M9.5 17.5V21M14.5 17.5V21M3 9.5h3.5M3 14.5h3.5M17.5 9.5H21M17.5 14.5H21"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.6" r="1" fill="currentColor" stroke="none"/>',
  check: '<path d="M4.5 12.5l5 5 10-11"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  gamepad: '<rect x="2" y="7" width="20" height="10" rx="5"/><path d="M7 10v4M5 12h4"/><circle cx="15.5" cy="11" r="1" fill="currentColor" stroke="none"/><circle cx="17.5" cy="13" r="1" fill="currentColor" stroke="none"/>',
  touch: '<path d="M9 11V6a1.5 1.5 0 013 0v5"/><path d="M12 11V9.5a1.5 1.5 0 013 0V15a5 5 0 01-5 5h-1a5 5 0 01-4-2l-2.2-3.3a1.4 1.4 0 012.2-1.7L9 15"/>',
  arrow: '<path d="M4 12h15M13 6l6 6-6 6"/>',
};

export function icon(name, className = '') {
  const body = P[name] || P.bolt;
  return `<svg class="ico ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
