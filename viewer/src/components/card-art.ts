import type { ActionCardId } from '../types.js';

// Original miniature heraldic illustrations. All geometry is inline so cards can
// repeat freely without SVG IDs, shared definitions, or external image requests.
const ink = '#42392f';
const parchment = '#f2e5c7';
const cream = '#fff5db';
const gold = '#c49a48';
const red = '#934e4e';
const blue = '#4d7180';
const green = '#627b60';
const gray = '#7b7c77';

const illustrations: Record<ActionCardId, string> = {
  permit: `
    <path d="M50 17h57q8 0 8 8H65v30q0 7-8 7H43q9 0 9-9V25q0-8-8-8Z" fill="${gold}"/>
    <path d="M48 17h51q-7 0-7 9v29H54V26q0-9-6-9Z" fill="${cream}"/>
    <path d="M42 54h50q0 8-8 8H48q-7 0-6-8Z" fill="${parchment}"/>
    <path d="M64 28h19m-19 7h19m-19 7h12" fill="none"/>
    <path d="m94 49-6 17 10-4 7 5 1-19" fill="${red}"/>
    <circle cx="99" cy="46" r="11" fill="${red}"/>
    <path d="m99 39 2 4 5 1-4 3 1 5-4-3-4 3 1-5-4-3 5-1Z" fill="${gold}" stroke-width="1.2"/>
  `,
  ordinance: `
    <path d="M34 59V33l15-12 15 12v26m31 0V30l14-10 15 10v29" fill="${gold}"/>
    <path d="m31 34 18-15 17 15m27-3 16-14 18 14" fill="none"/>
    <path d="M42 59V45h13v14m47-20h7v8m5-13h4v6" fill="${blue}"/>
    <path d="M64 61V21h31v40" fill="${red}"/>
    <path d="m61 22 18-12 19 12Z" fill="${blue}"/>
    <path d="M68 29h23v25H68Z" fill="${cream}"/>
    <path d="M73 35h13m-13 6h13m-13 6h8M30 62h99" fill="none"/>
    <circle cx="86" cy="53" r="4" fill="${gold}"/>
  `,
  doctor: `
    <path d="M69 14h22v9H69Z" fill="${gold}"/>
    <path d="M73 23v12c-18 10-23 27-9 30h32c14-3 9-20-9-30V23Z" fill="${cream}"/>
    <path d="M65 45c9 4 18-4 30 0 7 9 6 16-1 16H66c-7 0-8-7-1-16Z" fill="${green}" stroke="none"/>
    <path d="M77 46h6v5h5v6h-5v5h-6v-5h-5v-6h5Z" fill="${cream}" stroke="none"/>
    <path d="M58 62c-13-7-19-19-18-32m2 14c-11 0-12-9-12-9 9-1 12 4 12 9Zm4 9c-1-11 7-14 7-14 3 9 0 13-7 14Z" fill="${green}"/>
    <circle cx="110" cy="29" r="3" fill="${gold}"/>
    <path d="M119 39v8m-4-4h8" fill="none" stroke="${gold}"/>
  `,
  promotion: `
    <path d="m46 24 6 18h43l6-18-15 8-13-17-12 17Z" fill="${gold}"/>
    <path d="M53 42h41v7H53Z" fill="${red}"/>
    <circle cx="73" cy="35" r="3" fill="${red}"/>
    <path d="m88 51 24-37 1 16-20 25Z" fill="${cream}"/>
    <path d="m82 48 16 11m-9-5-8 10" fill="none" stroke="${gold}" stroke-width="5"/>
    <circle cx="79" cy="66" r="3" fill="${gold}"/>
    <path d="m38 59 7-7 7 7m-7-7v14m72-24 6-6 6 6m-6-6v16" fill="none" stroke="${gold}"/>
  `,
  foreign_kings_daughter: `
    <path d="M58 59V34c0-15 10-20 22-20s22 5 22 20v25" fill="${gold}"/>
    <path d="M49 66c4-15 16-23 31-23s27 8 31 23Z" fill="${red}"/>
    <path d="m69 45 11 15 11-15-6-7H75Z" fill="${cream}"/>
    <path d="M66 26v9c0 11 8 17 14 17s14-6 14-17v-9" fill="${parchment}"/>
    <path d="M65 29c9-1 14-5 17-11 1 7 5 11 13 13V20H65Z" fill="${gold}"/>
    <path d="m64 13 7 5 9-9 9 9 7-5-3 13H67Z" fill="${gold}"/>
    <path d="M73 35h1m12 0h1m-11 9q4 2 8 0" fill="none"/>
    <circle cx="80" cy="23" r="2.5" fill="${red}" stroke="none"/>
    <path d="m61 53 7 13m31-13-7 13M37 24l4 4-4 4-4-4Zm84 13 4 4-4 4-4-4Z" fill="${gold}"/>
  `,
  move: `
    <path d="M33 59c3-17 42-5 44-21s29-19 48-15" fill="none" stroke="${gold}" stroke-width="9"/>
    <path d="M33 59c3-17 42-5 44-21s29-19 48-15" fill="none" stroke-dasharray="3 6"/>
    <path d="m118 15 10 8-11 7" fill="none" stroke-width="3"/>
    <path d="M45 42V12m1 2h30l-7 9 7 9H46Z" fill="${red}"/>
    <path d="m57 17 5 6-5 6" fill="none" stroke="${gold}"/>
    <path d="M104 61V43h8v6h7v-6h8v18Z" fill="${blue}"/>
    <path d="M113 61v-7q3-5 6 0v7" fill="${cream}"/>
    <circle cx="33" cy="59" r="4" fill="${red}"/>
  `,
  pope: `
    <path d="m61 49-9 17 13-3 5 4 4-16m25-2 9 17-13-3-5 4-4-16" fill="${cream}"/>
    <path d="M58 55c0-22 8-39 22-39s22 17 22 39Z" fill="${cream}"/>
    <path d="M80 9v12m-5-8h10" fill="none" stroke="${gold}" stroke-width="3"/>
    <path d="M66 29q14 6 28 0l3 7q-17 6-34 0Zm-5 13q19 6 38 0l2 7q-21 7-42 0Z" fill="${gold}"/>
    <path d="M58 54q22 7 44 0v7q-22 8-44 0Z" fill="${gold}"/>
    <path d="m80 30 3 4-3 4-3-4Zm0 14 3 4-3 4-3-4Zm0 12 3 4-3 4-3-4Z" fill="${red}" stroke="none"/>
    <path d="M39 32h10m-5-5v10m67-5h10m-5-5v10" fill="none" stroke="${gold}"/>
  `,
  church_influence: `
    <path d="M42 63V29h18v34m40 0V29h18v34" fill="${gold}"/>
    <path d="m40 29 11-17 11 17m36 0 11-17 11 17" fill="${blue}"/>
    <path d="M60 63V33l20-15 20 15v30Z" fill="${cream}"/>
    <path d="m57 34 23-19 23 19M80 8v12m-5-8h10" fill="none"/>
    <circle cx="80" cy="36" r="7" fill="${red}"/>
    <path d="M80 29v14m-7-7h14" fill="none" stroke="${gold}"/>
    <path d="M72 63V53q8-13 16 0v10m-40-26h6v10h-6Zm58 0h6v10h-6Z" fill="${blue}"/>
    <path d="M37 64h86m-43-14v13" fill="none"/>
  `,
  excommunication: `
    <path d="M49 15h59v43H49Z" fill="${cream}"/>
    <path d="M59 24h37m-37 7h17m12 0h8M59 38h10" fill="none"/>
    <path d="m68 51-5 16 12-5m14-11 7 16-12-5" fill="${red}"/>
    <path d="M77 34c-16-2-24 19-9 27l8-10-5-7 8-5Z" fill="${red}"/>
    <path d="m84 34-6 10 6 7-7 12c19 3 27-20 7-29Z" fill="${red}"/>
    <path d="m44 19 70 42m0-42L44 61" fill="none" stroke="${ink}" stroke-width="7"/>
    <path d="m44 19 70 42m0-42L44 61" fill="none" stroke="${red}" stroke-width="3"/>
  `,
  indulgence: `
    <path d="M49 16h52q9 0 9 9H62v27q0 8-8 8H41q8 0 8-9V25q0-9-7-9Z" fill="${gold}"/>
    <path d="M48 16h47q-7 0-7 9v35H49q7-2 7-10V25q0-9-8-9Z" fill="${cream}"/>
    <path d="M72 25v15m-6-10h12m-13 16h15m-15 6h11" fill="none"/>
    <path d="M92 48h25v12c0 6-25 6-25 0Z" fill="${gold}"/>
    <ellipse cx="104.5" cy="48" rx="12.5" ry="5" fill="${gold}"/>
    <path d="M93 54q12 6 23 0" fill="none"/>
    <circle cx="90" cy="58" r="10" fill="${gold}"/>
    <path d="M90 52v12m-4-8h8m-8 4h8" fill="none" stroke-width="1.5"/>
  `,
  knight: `
    <path d="M45 32h37v18c0 13-18 19-18 19S45 63 45 50Z" fill="${blue}"/>
    <path d="M60 33h8v12h14v8H68v13l-4 3-4-3V53H45v-8h15Z" fill="${gold}"/>
    <path d="M88 24c-9-14 7-17 22-10-11 0-7 8-16 13Z" fill="${red}"/>
    <path d="M78 42V29c0-16 30-16 30 0v13l-7 13H84Z" fill="${gray}"/>
    <path d="m78 32 14 5 16-5v11l-16 7-14-7Z" fill="${cream}"/>
    <path d="M92 20v30m-10-12 6 2m10 0 6-2m-19 15-6 9h30l-8-9" fill="none"/>
  `,
  rival: `
    <path d="m32 27 7 22h35l6-22-13 9-11-18-11 18Z" fill="${gold}"/>
    <path d="M39 49h35v8H39Z" fill="${red}"/>
    <path d="m83 27 6 22h35l7-22-13 9-11-18-11 18Z" fill="${gold}"/>
    <path d="M89 49h35v8H89Z" fill="${blue}"/>
    <path d="m81 14-6 13 10 10-10 10 7 16" fill="none" stroke="${ink}" stroke-width="3"/>
    <circle cx="56" cy="43" r="3" fill="${red}"/>
    <circle cx="107" cy="43" r="3" fill="${blue}"/>
  `,
  gray_eminence: `
    <path d="M48 66c1-15 13-19 14-29 1-15 9-26 18-27 9 1 17 12 18 27 1 10 13 14 14 29Z" fill="${gray}"/>
    <path d="M63 39c2-13 10-23 17-25 7 2 15 12 17 25L80 54Z" fill="${ink}"/>
    <path d="m70 38 10 5 10-5-3 12-7 6-7-6Z" fill="${parchment}" stroke="none"/>
    <path d="m62 44 18 16 18-16m-18 16v6" fill="none"/>
    <path d="M108 61V41m-7 5 7-5 8 5m-8-5 5-12" fill="none" stroke="${gold}"/>
    <path d="m104 24 4 4 5-7 5 7 5-4-3 12h-13Z" fill="${gold}"/>
    <path d="M37 28h13m-10 7h10m-6 7h6" fill="none" stroke="${gray}"/>
  `,
};

/** Decorative artwork; the card's visible title supplies its accessible name. */
export function renderCardArt(cardId: ActionCardId): string {
  return `<svg class="card-item-art" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 76" aria-hidden="true" focusable="false">
    <rect width="160" height="76" rx="6" fill="${parchment}"/>
    <path d="M8 23V8h20m104 0h20v15M8 53v15h20m104 0h20V53" fill="none" stroke="${gold}" stroke-width="1" opacity=".55"/>
    <ellipse cx="80" cy="39" rx="45" ry="32" fill="${gold}" opacity=".12"/>
    <path d="m17 34 3 4-3 4-3-4Zm126 0 3 4-3 4-3-4Z" fill="${gold}" opacity=".7"/>
    <g stroke="${ink}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${illustrations[cardId]}</g>
  </svg>`;
}
