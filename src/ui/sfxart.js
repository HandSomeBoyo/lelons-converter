// (3.25) A small black-and-white picture for each genre, on the play box of every Library sound.
// Line drawings on a 44x44 box in currentColor, so they follow the theme (light on dark, dark on light).
// Sounds without a genre get their category's picture. Loaded before sfx.js.
const SFX_ART = (() => {
  const s = 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
  const f = 'fill="currentColor" stroke="none"';
  const art = {
    // ---- music
    "music|Action": `<g ${s}><path d="M25 7 15 24h8l-4 13 12-19h-8z"/><path d="M6 15h6M4 21h7M6 27h5" opacity=".45"/></g>`,
    "music|Cinematic": `<g ${s}><rect x="8" y="17" width="28" height="18" rx="2"/><path d="M8 17l26-6 1.5 5" /><path d="M14 15.6l3 4M21 14l3 4.4M28 12.4l3 4.6" opacity=".7"/><path d="M13 26h18" opacity=".35"/></g>`,
    "music|Epic": `<g ${s}><path d="M4 34l11-15 6 8 5-6 14 13z"/><path d="M15 19l2.6 4-2.6 1.6-2.4-2" opacity=".6"/><circle cx="31" cy="11" r="3.2" opacity=".7"/></g>`,
    "music|Horror": `<g ${s}><path d="M29 8a8 8 0 1 0 6 12 7 7 0 0 1-6-12z" opacity=".75"/><path d="M14 37V24M14 28l-5-4M14 26l5-5M9 24l-2-2M19 21l1-3"/><path d="M6 37h17" opacity=".5"/></g>`,
    "music|Chill": `<g ${s}><path d="M21 9a9 9 0 1 0 10 13 8 8 0 0 1-10-13z"/><path d="M31 10v3M29.5 11.5h3M35 18v2M34 19h2" opacity=".6"/><path d="M8 35c4-2 8-2 12 0s8 2 12 0" opacity=".45"/></g>`,
    "music|Happy": `<g ${s}><circle cx="22" cy="22" r="6.5"/><path d="M22 8v4M22 32v4M8 22h4M32 22h4M12 12l2.8 2.8M29.2 29.2 32 32M12 32l2.8-2.8M29.2 14.8 32 12" opacity=".65"/></g>`,
    "music|Sad": `<g ${s}><rect x="7" y="14" width="30" height="20" rx="2"/><path d="M13 14v20M19 14v20M25 14v20M31 14v20" opacity=".5"/><g ${f}><rect x="11" y="14" width="3.4" height="11" rx=".8"/><rect x="17" y="14" width="3.4" height="11" rx=".8"/><rect x="29" y="14" width="3.4" height="11" rx=".8"/></g></g>`,
    "music|Hip Hop": `<g ${s}><circle cx="22" cy="22" r="13"/><circle cx="22" cy="22" r="9" opacity=".35"/><circle cx="22" cy="22" r="5.5" opacity=".35"/><circle cx="22" cy="22" r="1.8"/><path d="M33 8l-6 9" opacity=".7"/></g>`,
    "music|Electronic": `<g ${s}><path d="M5 22c3 0 3-9 6-9s3 18 6 18 3-14 6-14 3 10 6 10 3-6 6-6 3 2 4 2"/><path d="M5 36h34" opacity=".35"/></g>`,
    // ---- sound effects
    "sfx|Whooshes": `<g ${s}><path d="M6 27c9-11 20-13 32-9"/><path d="M9 32c8-7 17-8 26-5" opacity=".6"/><path d="M12 22c6-6 13-8 20-7" opacity=".4"/></g>`,
    "sfx|Hits & Impacts": `<g ${s}><path d="M22 7l3.2 8.3 8.6-3.4-4.8 7.8 8.1 4.3-9 1 1.4 9-6.3-6.6-5.9 6.9.9-9.1-9-.4 7.8-4.8-5.2-7.6 8.5 3z"/><circle cx="22" cy="22" r="2" ${f}/></g>`,
    "sfx|Explosions": `<g ${s}><path d="M15 22a6 6 0 0 1 4-9 7 7 0 0 1 11 1 6 6 0 0 1 2 11H15a3.5 3.5 0 0 1 0-3z"/><path d="M20 25v6h5v-6"/><path d="M12 37c3-3 17-3 20 0" opacity=".6"/><path d="M8 13l3 2M36 12l-3 2.5M22 6v3" opacity=".5"/></g>`,
    "sfx|Clicks & UI": `<g ${s}><path d="M17 13l13 9-6 1.4 3.5 7-2.6 1.3-3.4-7-4.5 4z"/><path d="M12 9.5l2 2M17 6.5v3M9 14.5h3" opacity=".6"/></g>`,
    "sfx|Footsteps": `<g ${f} opacity=".9"><ellipse cx="15.5" cy="25" rx="3.6" ry="6" transform="rotate(-8 15.5 25)"/><circle cx="16.8" cy="16.6" r="1.6"/><ellipse cx="28.5" cy="17" rx="3.6" ry="6" transform="rotate(8 28.5 17)" opacity=".6"/><circle cx="27.2" cy="8.6" r="1.6" opacity=".6"/><ellipse cx="18" cy="35.5" rx="2.8" ry="2" opacity=".85"/><ellipse cx="26.4" cy="27.3" rx="2.8" ry="2" opacity=".5"/></g>`,
    "sfx|Horror": `<g ${s}><path d="M12 36V19a10 10 0 0 1 20 0v17l-3.4-3-3.3 3-3.3-3-3.3 3-3.3-3z"/><g ${f}><ellipse cx="18" cy="20" rx="1.8" ry="2.6"/><ellipse cx="26" cy="20" rx="1.8" ry="2.6"/></g><path d="M20 27c1.3 1 2.7 1 4 0" opacity=".6"/></g>`,
    "sfx|Funny": `<g ${s}><circle cx="22" cy="22" r="13"/><path d="M15 18.5c1-1.4 3-1.4 4 0M25 18.5c1-1.4 3-1.4 4 0"/><path d="M14.5 24.5h15a7.5 7.5 0 0 1-15 0z"/></g>`,
    "sfx|Memes": `<g ${s}><path d="M9 11h26a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H21l-7 6v-6H9a3 3 0 0 1-3-3V14a3 3 0 0 1 3-3z"/><path d="M22 15v6"/><circle cx="22" cy="24.5" r="1" ${f}/></g>`,
    // ---- ambience
    "ambience|Nature": `<g ${s}><path d="M15 36V30M15 9l-7 11h4l-5 9h16l-5-9h4z"/><path d="M30 36v-5M30 16l-5 8h3l-4 7h12l-4-7h3z" opacity=".55"/><path d="M5 36h34" opacity=".4"/></g>`,
    "ambience|Rain & Weather": `<g ${s}><path d="M13 23a5 5 0 0 1 1-9.9 7.5 7.5 0 0 1 14.3 1.7A4.6 4.6 0 0 1 31 23z"/><path d="M15 28l-2 5M22 28l-2 5M29 28l-2 5M18.5 33l-1.4 3.5M25.5 33l-1.4 3.5" opacity=".65"/></g>`,
    "ambience|City": `<g ${s}><path d="M5 36h34"/><path d="M8 36V22h7v14M15 36V12h8v24M23 36V18h6v18M29 36V25h7v11"/><path d="M18 16h2M18 20h2M18 24h2M18 28h2M10.5 26h2M10.5 30h2M25 22h2M25 26h2M31.5 29h2" opacity=".55"/></g>`,
    "ambience|Indoor": `<g ${s}><rect x="9" y="9" width="17" height="18" rx="1.5"/><path d="M17.5 9v18M9 18h17" opacity=".5"/><path d="M32 19v14M28.5 12h7l2 7h-11z"/><path d="M28 37h8M6 37h32" opacity=".5"/></g>`,
    "ambience|Creepy": `<g ${s}><path d="M22 6v32M7 13l30 18M7 31l30-18M5 22h34" opacity=".55"/><path d="M22 12l7.5 4.4V27.6L22 32l-7.5-4.4V16.4zM22 17.5l3.8 2.2v4.6L22 26.5l-3.8-2.2v-4.6z"/><circle cx="29" cy="11" r="1.6" ${f}/><path d="M29 6v3.4"/></g>`,
    "ambience|Sci-fi": `<g ${s}><circle cx="22" cy="22" r="8"/><path d="M8.5 27c-2-3 4.5-8 13.5-10.5s14.5-2 13.5 1.5" /><path d="M35.5 18c1 3.4-5 8-13.5 10.5S7.5 31 8.5 27" opacity=".5"/><circle cx="9" cy="10" r="1" ${f}/><circle cx="35" cy="34" r="1" ${f}/><circle cx="34" cy="8" r=".8" ${f}/></g>`,
    // ---- a category without a genre
    "sfx|": `<g ${s}><path d="M6 22h4l3-8 4 16 4-22 4 26 4-18 3 10 2-4h4"/></g>`,
    "music|": `<g ${s}><path d="M17 31V12l15-3v18"/><circle cx="13.5" cy="31" r="3.5"/><circle cx="28.5" cy="27" r="3.5"/></g>`,
    "ambience|": `<g ${s}><path d="M5 18c4-3 7-3 11 0s7 3 11 0 7-3 11 0"/><path d="M5 26c4-3 7-3 11 0s7 3 11 0 7-3 11 0" opacity=".6"/><path d="M5 34c4-3 7-3 11 0s7 3 11 0 7-3 11 0" opacity=".35"/></g>`,
  };
  return (sound) => {
    const g = art[sound.category + "|" + (sound.genre || "")] || art[sound.category + "|"] || art["sfx|"];
    return `<svg class="play-art" viewBox="0 0 44 44" aria-hidden="true">${g}</svg>`;
  };
})();
