/**
 * [INPUT]: Original Space folder illustrations.
 * [OUTPUT]: Standalone vector artwork for the uncategorized and empty project folders.
 * [POS]: Shared by the web image renderer and native SVG renderer.
 * [PROTOCOL]: Update this header when making changes.
 */

export const emptyProjectsArt = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
<defs>
<linearGradient id="emptyGray-shell" x1=".5" y1="0" x2=".5" y2="1">
<stop offset="0" stop-color="#e1e9f3" stop-opacity="1"/>
<stop offset="0.14" stop-color="#b6c5d8" stop-opacity="1"/>
<stop offset="0.32" stop-color="#8194ad" stop-opacity="1"/>
<stop offset="0.55" stop-color="#515f78" stop-opacity="1"/>
<stop offset="1" stop-color="#515f78" stop-opacity="1"/>
</linearGradient>
<linearGradient id="emptyGray-inside" x1=".5" y1="0" x2=".5" y2="1">
<stop offset="0" stop-color="#b6c5d8" stop-opacity="1"/>
<stop offset="0.16" stop-color="#8194ad" stop-opacity="1"/>
<stop offset="0.69" stop-color="#515f78" stop-opacity="1"/>
<stop offset="1" stop-color="#233955" stop-opacity="1"/>
</linearGradient>
<linearGradient id="emptyGray-front" x1=".5" y1="0" x2=".5" y2="1">
<stop offset="0" stop-color="#e2eaf4" stop-opacity="1"/>
<stop offset="0.12" stop-color="#d2ddeb" stop-opacity="1"/>
<stop offset="0.82" stop-color="#b0c0d6" stop-opacity="1"/>
<stop offset="0.95" stop-color="#94a6bf" stop-opacity="1"/>
<stop offset="1" stop-color="#e8f3ff" stop-opacity="1"/>
</linearGradient>
<linearGradient id="emptyGray-inlay" x1=".5" y1="0" x2=".5" y2="1">
<stop offset="0" stop-color="#515f78" stop-opacity="1"/>
<stop offset="1" stop-color="#8194ad" stop-opacity="1"/>
</linearGradient>
<linearGradient id="emptyGray-tab" x1=".5" y1="0" x2=".5" y2="1">
<stop offset="0" stop-color="#e8f3ff" stop-opacity="1"/>
<stop offset="0.04" stop-color="#b6c5d8" stop-opacity="1"/>
<stop offset="0.28" stop-color="#8194ad" stop-opacity="1"/>
<stop offset="0.75" stop-color="#515f78" stop-opacity="1"/>
</linearGradient>
<filter id="emptyGray-floor" x="-17%" y="-24%" width="134%" height="162%">
<feDropShadow dx="0" dy="2.2" stdDeviation="2.3" flood-color="#233955" flood-opacity=".24"/>
</filter>
<filter id="emptyGray-inset" x="-16%" y="-32%" width="132%" height="176%">
<feDropShadow dx="0" dy="-1.3" stdDeviation="1.6" flood-color="#233955" flood-opacity=".23"/>
</filter>
</defs>
<g filter="url(#emptyGray-floor)">
<path d="M5 24a8 8 0 0 1 8-8h29q4 0 6.5 3l4.5 5q2 2.5 6.5 2.5H115q8 0 8 8v66q0 8-8 8H13q-8 0-8-8Z" fill="url(#emptyGray-shell)"/>
<path d="M6 27v-3a7 7 0 0 1 7-7h29q3.5 0 5.7 2.7l4.6 5q2.4 2.9 7.2 2.9h55.6q6 0 6.9 6.5" fill="none" stroke="#fafdff" stroke-width="1.45" opacity=".63"/>
<path d="M9 58V39Q9 31 17 31H111Q119 31 119 39V69H9Z" fill="url(#emptyGray-inside)"/>
<path d="M9.5 54V39Q9.5 31.5 17 31.5H111Q118.5 31.5 118.5 39V54" fill="none" stroke="#e8f3ff" stroke-width="1.3" opacity=".5"/>
<path d="M5 53Q5 44 14 44H36Q40.5 44 43.5 48.5L47.2 53.6Q50 57 54 57H74Q78 57 80.8 53.6L84.5 48.5Q87.5 44 92 44H114Q123 44 123 53V100Q123 108 115 108H13Q5 108 5 100Z" transform="translate(0 2)" fill="#6e819b"/>
<path d="M5 53Q5 44 14 44H36Q40.5 44 43.5 48.5L47.2 53.6Q50 57 54 57H74Q78 57 80.8 53.6L84.5 48.5Q87.5 44 92 44H114Q123 44 123 53V100Q123 108 115 108H13Q5 108 5 100Z" fill="url(#emptyGray-front)" filter="url(#emptyGray-inset)"/>
<path d="M5 53Q5 44 14 44H36Q40.5 44 43.5 48.5L47.2 53.6Q50 57 54 57H74Q78 57 80.8 53.6L84.5 48.5Q87.5 44 92 44H114Q123 44 123 53" transform="translate(0 .6)" fill="none" stroke="#fafdff" stroke-width="1.6" stroke-linecap="round"/>
<path d="M8 103q1 3.3 6 3.3h100q5 0 6-3.3" fill="none" stroke="#e8f3ff" stroke-width="1.3" opacity=".66"/>
<path d="M47 78H81" fill="none" stroke="#e8f3ff" stroke-width="5" stroke-linecap="round"/>
<path d="M47 76H81" fill="none" stroke="#6e819b" stroke-width="4.5" opacity=".8" stroke-linecap="round"/>
</g>
</svg>`;

export const uncategorizedArt = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="flap" x1="0" x2="0.1" y1="0" y2="1">
      <stop stop-color="#bbaeff"/><stop offset=".21" stop-color="#9087ef"/><stop offset="1" stop-color="#6658b8"/>
    </linearGradient>
    <linearGradient id="pocket" x1="0.25" x2=".31" y1="0" y2="1">
      <stop stop-color="#b7adff"/><stop offset=".1" stop-color="#b1a5ff"/><stop offset=".84" stop-color="#9489f7"/><stop offset=".98" stop-color="#8374e0"/><stop offset="1" stop-color="#aea4ff"/>
    </linearGradient>
    <linearGradient id="sheet" x1="0" x2="0" y1="0" y2="1">
      <stop stop-color="#fff"/><stop offset=".55" stop-color="#f3f3ff"/><stop offset="1" stop-color="#d0d1f7"/>
    </linearGradient>
    <linearGradient id="recess" x1=".4" x2=".4" y1="0" y2="1">
      <stop stop-color="#5953b5"/><stop offset="1" stop-color="#897ade"/>
    </linearGradient>
    <filter id="paperShadow" x="-10%" y="-25%" width="120%" height="160%">
      <feDropShadow dx="0" dy="-.5" stdDeviation="1.2" flood-color="#4d4099" flood-opacity=".22"/>
    </filter>
    <filter id="softShadow" x="-15%" y="-22%" width="130%" height="155%">
      <feDropShadow dx="0" dy="2.2" stdDeviation="2.3" flood-color="#231658" flood-opacity=".24"/>
    </filter>
  </defs>
  <g filter="url(#softShadow)">
    <path fill="url(#flap)" d="M5 24a8 8 0 0 1 8-8h29q4 0 6.5 3l4.5 5q2 2.5 6.5 2.5H115q8 0 8 8v66q0 8-8 8H13q-8 0-8-8Z"/>
    <g filter="url(#paperShadow)">
      <rect x="16" y="24" width="97" height="54" rx="5" fill="#ebe9ff" transform="rotate(-4 64 48)"/>
      <rect x="12" y="30" width="104" height="52" rx="4.5" fill="url(#sheet)" transform="rotate(2 64 48)"/>
      <rect x="11" y="37" width="106" height="52" rx="4" fill="url(#sheet)"/>
    </g>
    <path d="M5 52Q5 45 12 45H116Q123 45 123 52V102Q123 110 115 110H13Q5 110 5 102Z" fill="#7367cb"/>
    <rect x="5" y="44" width="118" height="64" rx="7.6" fill="url(#pocket)"/>
    <path d="M6 50q1-5.6 7-5.6h102q6 0 7 5.6" fill="none" stroke="#e1d9ff" stroke-width="1.45"/>
    <path d="M8 103q1 3.3 6 3.3h100q5 0 6-3.3" fill="none" stroke="#d2cbff" stroke-width="1.3" opacity=".6"/>
    <rect x="45" y="70.5" width="38" height="10.5" rx="5.25" fill="#c5bcff"/>
    <rect x="45" y="69" width="38" height="10.5" rx="5.25" fill="url(#recess)"/>
    <rect x="48" y="71.6" width="32" height="5.4" rx="2.7" fill="#f9f9ff"/>
  </g>
</svg>`;
