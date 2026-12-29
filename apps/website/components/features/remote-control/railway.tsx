/**
 * [INPUT]: Theme colors and the project’s evening train artwork.
 * [OUTPUT]: The city behind the device switcher, shared by the phone wallpaper via SVG use.
 * [POS]: Server-rendered illustration on the Remote Control page.
 * [PROTOCOL]: Update this header when making changes.
 */

export function Railway() {
  return (
    <div className="commute-scenery" aria-hidden="true">
      <svg className="city-scene" viewBox="0 0 1440 700" fill="none">
        <defs>
          <linearGradient id="dusk-gradient" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="var(--sky-high)" stopOpacity="0" />
            <stop offset=".2" stopColor="var(--sky-high)" stopOpacity=".86" />
            <stop offset=".39" stopColor="var(--sky-mid)" />
            <stop offset=".56" stopColor="var(--sky-low)" />
            <stop offset=".89" stopColor="var(--sky-low)" stopOpacity=".05" />
          </linearGradient>
          <radialGradient id="sundown">
            <stop stopColor="#ffad53" stopOpacity=".62" />
            <stop offset=".53" stopColor="#ffd89b" stopOpacity=".46" />
            <stop offset="1" stopColor="#ffcea4" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="sun-disk" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#ffa06a" />
            <stop offset="1" stopColor="#ffce77" />
          </linearGradient>
          <linearGradient id="train-hull" x1="0" y1="0" x2=".04" y2="1">
            <stop stopColor="#ffffff" />
            <stop offset=".55" stopColor="#f3f7fc" />
            <stop offset="1" stopColor="#a9bbce" />
          </linearGradient>
          <linearGradient id="cabin" x1="0" y1="0" x2=".8" y2="1">
            <stop stopColor="#fff9e2" />
            <stop offset=".29" stopColor="#ffe1aa" />
            <stop offset=".34" stopColor="#b5bfd0" />
            <stop offset="1" stopColor="#768db0" />
          </linearGradient>
          <pattern id="evening-windows" patternUnits="userSpaceOnUse" width="17" height="21">
            <path fill="var(--glasslit)" d="M2 1h4v4H2zm8 8h4v3h-4zM2 15h4v4H2z" />
            <path fill="var(--glassoff)" opacity=".65" d="M10 1h4v4h-4zM2 9h4v3H2zm8 6h4v4h-4z" />
          </pattern>
          <pattern id="track" patternUnits="userSpaceOnUse" width="16" height="24">
            <path d="M2 8 14 22H2ZM15 20 3 6h12" fill="var(--span-edge)" opacity=".45" />
          </pattern>
          <g id="commuter-car">
            <rect x="37" y="37" width="35" height="8" rx="3" fill="#6a7896" />
            <circle cx="42" cy="43" r="5" fill="#404e6c" />
            <circle cx="68" cy="43" r="5" fill="#404e6c" />
            <rect x="211" y="37" width="35" height="8" rx="3" fill="#6a7896" />
            <circle cx="216" cy="43" r="5" fill="#404e6c" />
            <circle cx="242" cy="43" r="5" fill="#404e6c" />
            <rect x="338" y="37" width="35" height="8" rx="3" fill="#6a7896" />
            <circle cx="343" cy="43" r="5" fill="#404e6c" />
            <circle cx="369" cy="43" r="5" fill="#404e6c" />
            <rect x="461" y="37" width="35" height="8" rx="3" fill="#6a7896" />
            <circle cx="466" cy="43" r="5" fill="#404e6c" />
            <circle cx="492" cy="43" r="5" fill="#404e6c" />
            <path
              d="M0 42V7Q0 2 7 2H490C504 2 516 10 526 24L540 38Q541 42 535 42Z"
              fill="url(#train-hull)"
              stroke="#8192ae"
              strokeWidth=".7"
            />
            <path d="M0 30V10H496Q506 11 523 30Z" fill="#455c81" />
            <rect x="16" y="14" width="30" height="13" rx="2" fill="url(#cabin)" />
            <path d="M31 14v13" stroke="#6182ad" strokeWidth=".9" />
            <rect x="51" y="14" width="30" height="13" rx="2" fill="url(#cabin)" />
            <path d="M66 14v13" stroke="#6182ad" strokeWidth=".9" />
            <rect x="128" y="14" width="30" height="13" rx="2" fill="url(#cabin)" />
            <path d="M143 14v13" stroke="#6182ad" strokeWidth=".9" />
            <rect x="165" y="14" width="30" height="13" rx="2" fill="url(#cabin)" />
            <path d="M180 14v13" stroke="#6182ad" strokeWidth=".9" />
            <rect x="202" y="14" width="30" height="13" rx="2" fill="url(#cabin)" />
            <path d="M217 14v13" stroke="#6182ad" strokeWidth=".9" />
            <rect x="276" y="14" width="30" height="13" rx="2" fill="url(#cabin)" />
            <path d="M291 14v13" stroke="#6182ad" strokeWidth=".9" />
            <rect x="314" y="14" width="30" height="13" rx="2" fill="url(#cabin)" />
            <path d="M329 14v13" stroke="#6182ad" strokeWidth=".9" />
            <rect x="351" y="14" width="30" height="13" rx="2" fill="url(#cabin)" />
            <path d="M366 14v13" stroke="#6182ad" strokeWidth=".9" />
            <rect x="426" y="14" width="30" height="13" rx="2" fill="url(#cabin)" />
            <path d="M441 14v13" stroke="#6182ad" strokeWidth=".9" />
            <rect x="463" y="14" width="30" height="13" rx="2" fill="url(#cabin)" />
            <path d="M478 14v13" stroke="#6182ad" strokeWidth=".9" />
            <path d="M0 31H525L530 35H0Z" fill="#4169cb" />
            <path d="M0 36.8H528" stroke="#e49267" strokeWidth="1.8" />
            <g transform="translate(86 7)">
              <rect
                width="35"
                height="32"
                fill="#dae3eb"
                stroke="#889fb8"
                strokeWidth=".8"
                rx="1"
              />
              <path d="M17.5 0v32" stroke="#909fb2" />
              <rect x="3" y="4" width="12" height="16" rx="2" fill="#4d638a" />
              <rect x="20" y="4" width="12" height="16" rx="2" fill="#4d638a" />
              <path d="M5 6h6m11 0h6" stroke="#fff1c5" strokeWidth="2" />
            </g>
            <g transform="translate(239 7)">
              <rect
                width="35"
                height="32"
                fill="#dae3eb"
                stroke="#889fb8"
                strokeWidth=".8"
                rx="1"
              />
              <path d="M17.5 0v32" stroke="#909fb2" />
              <rect x="3" y="4" width="12" height="16" rx="2" fill="#4d638a" />
              <rect x="20" y="4" width="12" height="16" rx="2" fill="#4d638a" />
              <path d="M5 6h6m11 0h6" stroke="#fff1c5" strokeWidth="2" />
            </g>
            <g transform="translate(390 7)">
              <rect
                width="35"
                height="32"
                fill="#dae3eb"
                stroke="#889fb8"
                strokeWidth=".8"
                rx="1"
              />
              <path d="M17.5 0v32" stroke="#909fb2" />
              <rect x="3" y="4" width="12" height="16" rx="2" fill="#4d638a" />
              <rect x="20" y="4" width="12" height="16" rx="2" fill="#4d638a" />
              <path d="M5 6h6m11 0h6" stroke="#fff1c5" strokeWidth="2" />
            </g>
            <path d="M504 7Q513 9 525 23l6 6h-8l-17-16Z" fill="#303f60" />
            <path d="M522 32h8l4 4h-8Z" fill="#fff9ce" />
            <path d="M22 4h301m8 0h133" stroke="white" opacity=".88" />
            <path d="M69 2v-4h37v4M296 2v-5h51v5" fill="#8194ad" />
            <path
              d="m145 2-12-10 13-9m-4 0h13m187 19-11-9 13-10h8"
              stroke="#6a7e9c"
              fill="none"
              strokeWidth="1.45"
            />
          </g>
        </defs>
        <g id="railway-view">
          <rect width="1440" height="650" fill="url(#dusk-gradient)" />
          <ellipse cx="1226" cy="251" rx="288" ry="220" fill="url(#sundown)" />
          <circle cx="1239" cy="253" r="46" fill="url(#sun-disk)" className="sun-disc" />
          <g fill="var(--sky-cloud)" opacity=".61">
            <path d="M0 174c62-5 57-1 87-12 15-7 37-7 53-2 23-19 61-16 83 0l213 17H0zm1099 20 130-6c22-10 38-13 61-7 27-15 44-11 61-4l89-3v16zm-52 75 82-3q20-6 54-4l91 5z" />
            <path d="M0 217q48 1 112-3l164 6H0zm947 8 112-4 46 5z" />
          </g>
          <g stroke="var(--rail-ink)" strokeLinecap="round" strokeWidth="1.7" opacity=".66">
            <path d="M242 205q5 0 9 4 3-6 9-7m13 13q4-1 7 2 2-4 7-5m-63 6q4 0 6 3 1-4 6-4" />
          </g>
          <g opacity="0.29">
            <path
              d="M-37 463V326h5v-9h13v9h9V463ZM-9 463V327h5v-10h13v10h9V463ZM22 463V388h5v-6h12v6h8V463ZM32 388v-20h1v20ZM52 463V357h5v-3h16v3h13V463ZM62 357v-17h1v17ZM90 463V367h5v-6h8v6h3V463ZM108 463V402h5v-7h14v7h10V463ZM118 402v-21h1v21ZM139 463V429h5v-5h17v5h14V463ZM176 463V354h5v-6h14v6h11V463ZM209 463V357h5v-3h17v3h14V463ZM219 357v-17h1v17ZM250 463V396h5v-4h13v4h10V463ZM281 463V396h5v-9h9v9h5V463ZM304 463V433h5v-3h10v3h7V463ZM331 463V404h5v-10h9v10h6V463ZM355 463V375h5v-2h11v2h8V463ZM381 463V371h5v-8h16v8h12V463ZM417 463V413h5v-9h13v9h10V463ZM450 463V393h5v-2h10v2h7V463ZM460 393v-16h1v16ZM474 463V399h5v-9h13v9h9V463ZM504 463V441h5v-8h15v8h11V463ZM539 463V391h5v-5h11v5h8V463ZM565 463V402h5v-10h17v10h14V463ZM604 463V412h5v-8h15v8h11V463ZM640 463V428h5v-7h10v7h6V463ZM666 463V431h5v-9h12v9h9V463ZM695 463V443h5v-3h8v3h3V463ZM713 463V441h5v-3h9v3h6V463ZM737 463V395h5v-8h10v8h6V463ZM762 463V428h5v-4h9v4h5V463ZM784 463V394h5v-4h10v4h6V463ZM794 394v-18h1v18ZM809 463V436h5v-6h11v6h7V463ZM837 463V385h5v-10h16v10h12V463ZM873 463V419h5v-4h9v4h6V463ZM898 463V432h5v-9h11v9h7V463ZM923 463V417h5v-3h13v3h10V463ZM933 417v-17h1v17ZM956 463V379h5v-8h16v8h13V463ZM993 463V395h5v-4h11v4h8V463ZM1021 463V428h5v-8h10v8h6V463ZM1044 463V375h5v-5h15v5h12V463ZM1078 463V396h5v-10h11v10h7V463ZM1104 463V388h5v-4h13v4h10V463ZM1134 463V395h5v-3h8v3h3V463ZM1151 463V350h5v-5h14v5h11V463ZM1182 463V408h5v-3h13v3h9V463ZM1192 408v-17h1v17ZM1212 463V366h5v-3h11v3h8V463ZM1240 463V347h5v-6h9v6h6V463ZM1261 463V369h5v-8h14v8h11V463ZM1294 463V375h5v-2h9v2h5V463ZM1316 463V347h5v-5h9v5h6V463ZM1337 463V320h5v-3h7v3h2V463ZM1352 463V365h5v-9h13v9h10V463ZM1383 463V420h5v-2h7v2h3V463ZM1399 463V340h5v-7h14v7h10V463ZM1409 340v-21h1v21ZM1431 463V390h5v-7h14v7h11V463ZM1465 463V377h5v-8h14v8h10V463Z"
              fill="var(--sky-0)"
            />
          </g>
          <g opacity="0.36">
            <path
              d="M-37 476V376h5v-9h14v9h10V476ZM-27 376v-23h1v23ZM-6 476V396h5v-6h18v6h16V476ZM36 476V427h5v-9h24v9h23V476ZM90 476V374h5v-3h17v3h14V476ZM130 476V440h5v-9h16v9h13V476ZM167 476V392h5v-6h21v6h18V476ZM212 476V421h5v-8h22v8h19V476ZM261 476V428h5v-8h22v8h19V476ZM309 476V407h5v-3h21v3h19V476ZM355 476V446h5v-8h15v8h12V476ZM391 476V405h5v-7h17v7h15V476ZM429 476V456h5v-9h22v9h19V476ZM477 476V430h5v-6h24v6h22V476ZM487 430v-20h1v20ZM530 476V421h5v-3h17v3h14V476ZM540 421v-17h1v17ZM569 476V410h5v-5h17v5h15V476ZM610 476V407h5v-8h15v8h12V476ZM645 476V454h5v-7h25v7h23V476ZM701 476V427h5v-3h11v3h7V476ZM727 476V414h5v-5h13v5h10V476ZM758 476V414h5v-4h24v4h23V476ZM811 476V408h5v-4h23v4h21V476ZM863 476V417h5v-8h18v8h16V476ZM906 476V416h5v-9h13v9h9V476ZM916 416v-23h1v23ZM937 476V456h5v-4h10v4h6V476ZM962 476V417h5v-9h21v9h18V476ZM1007 476V446h5v-5h19v5h16V476ZM1017 446v-19h1v19ZM1050 476V395h5v-6h13v6h9V476ZM1079 476V432h5v-8h24v8h22V476ZM1132 476V374h5v-4h15v4h11V476ZM1166 476V393h5v-2h16v2h14V476ZM1176 393v-16h1v16ZM1203 476V377h5v-3h11v3h8V476ZM1229 476V417h5v-4h18v4h16V476ZM1239 417v-18h1v18ZM1272 476V432h5v-5h13v5h9V476ZM1301 476V436h5v-5h18v5h15V476ZM1341 476V399h5v-5h18v5h16V476ZM1351 399v-19h1v19ZM1383 476V344h5v-2h18v2h15V476ZM1425 476V401h5v-4h21v4h19V476ZM1435 401v-18h1v18Z"
              fill="var(--sky-1)"
            />
            <rect
              x="-35"
              y="379"
              width="26"
              height="97"
              fill="url(#evening-windows)"
              opacity="0.63"
            />
            <rect
              x="-4"
              y="399"
              width="36"
              height="77"
              fill="url(#evening-windows)"
              opacity="0.34"
            />
            <rect
              x="38"
              y="430"
              width="49"
              height="46"
              fill="url(#evening-windows)"
              opacity="0.56"
            />
            <rect
              x="92"
              y="377"
              width="33"
              height="99"
              fill="url(#evening-windows)"
              opacity="0.28"
            />
            <rect
              x="132"
              y="443"
              width="31"
              height="33"
              fill="url(#evening-windows)"
              opacity="0.48"
            />
            <rect
              x="169"
              y="395"
              width="41"
              height="81"
              fill="url(#evening-windows)"
              opacity="0.63"
            />
            <rect
              x="311"
              y="410"
              width="42"
              height="66"
              fill="url(#evening-windows)"
              opacity="0.58"
            />
            <rect
              x="357"
              y="449"
              width="29"
              height="27"
              fill="url(#evening-windows)"
              opacity="0.54"
            />
            <rect
              x="393"
              y="408"
              width="34"
              height="68"
              fill="url(#evening-windows)"
              opacity="0.62"
            />
            <rect
              x="431"
              y="459"
              width="43"
              height="17"
              fill="url(#evening-windows)"
              opacity="0.36"
            />
            <rect
              x="479"
              y="433"
              width="48"
              height="43"
              fill="url(#evening-windows)"
              opacity="0.67"
            />
            <rect
              x="532"
              y="424"
              width="33"
              height="52"
              fill="url(#evening-windows)"
              opacity="0.30"
            />
            <rect
              x="571"
              y="413"
              width="34"
              height="63"
              fill="url(#evening-windows)"
              opacity="0.70"
            />
            <rect
              x="612"
              y="410"
              width="29"
              height="66"
              fill="url(#evening-windows)"
              opacity="0.29"
            />
            <rect
              x="647"
              y="457"
              width="50"
              height="19"
              fill="url(#evening-windows)"
              opacity="0.28"
            />
            <rect
              x="703"
              y="430"
              width="20"
              height="46"
              fill="url(#evening-windows)"
              opacity="0.62"
            />
            <rect
              x="729"
              y="417"
              width="25"
              height="59"
              fill="url(#evening-windows)"
              opacity="0.58"
            />
            <rect
              x="760"
              y="417"
              width="49"
              height="59"
              fill="url(#evening-windows)"
              opacity="0.39"
            />
            <rect
              x="813"
              y="411"
              width="46"
              height="65"
              fill="url(#evening-windows)"
              opacity="0.42"
            />
            <rect
              x="865"
              y="420"
              width="36"
              height="56"
              fill="url(#evening-windows)"
              opacity="0.42"
            />
            <rect
              x="939"
              y="459"
              width="18"
              height="17"
              fill="url(#evening-windows)"
              opacity="0.63"
            />
            <rect
              x="964"
              y="420"
              width="41"
              height="56"
              fill="url(#evening-windows)"
              opacity="0.45"
            />
            <rect
              x="1052"
              y="398"
              width="24"
              height="78"
              fill="url(#evening-windows)"
              opacity="0.64"
            />
            <rect
              x="1081"
              y="435"
              width="48"
              height="41"
              fill="url(#evening-windows)"
              opacity="0.62"
            />
            <rect
              x="1168"
              y="396"
              width="32"
              height="80"
              fill="url(#evening-windows)"
              opacity="0.50"
            />
            <rect
              x="1205"
              y="380"
              width="21"
              height="96"
              fill="url(#evening-windows)"
              opacity="0.67"
            />
            <rect
              x="1231"
              y="420"
              width="36"
              height="56"
              fill="url(#evening-windows)"
              opacity="0.68"
            />
            <rect
              x="1274"
              y="435"
              width="24"
              height="41"
              fill="url(#evening-windows)"
              opacity="0.33"
            />
            <rect
              x="1303"
              y="439"
              width="35"
              height="37"
              fill="url(#evening-windows)"
              opacity="0.35"
            />
            <rect
              x="1343"
              y="402"
              width="36"
              height="74"
              fill="url(#evening-windows)"
              opacity="0.70"
            />
            <rect
              x="1385"
              y="347"
              width="35"
              height="129"
              fill="url(#evening-windows)"
              opacity="0.74"
            />
            <rect
              x="1427"
              y="404"
              width="42"
              height="72"
              fill="url(#evening-windows)"
              opacity="0.70"
            />
          </g>
          <g opacity="0.39">
            <path
              d="M-37 515V466h5v-7h32v7h32V515ZM34 515V461h5v-6h16v6h13V515ZM44 461v-20h1v20ZM70 515V414h5v-8h31v8h31V515ZM80 414v-22h1v22ZM139 515V461h5v-10h16v10h14V515ZM178 515V445h5v-7h14v7h11V515ZM211 515V459h5v-8h24v8h21V515ZM221 459v-22h1v22ZM263 515V414h5v-6h14v6h10V515ZM273 414v-20h1v20ZM295 515V486h5v-8h13v8h10V515ZM326 515V419h5v-4h15v4h12V515ZM360 515V455h5v-6h13v6h9V515ZM391 515V441h5v-7h16v7h12V515ZM401 441v-21h1v21ZM428 515V452h5v-4h33v4h32V515ZM503 515V443h5v-6h20v6h17V515ZM513 443v-20h1v20ZM550 515V437h5v-3h23v3h21V515ZM603 515V474h5v-10h24v10h21V515ZM658 515V450h5v-6h29v6h28V515ZM723 515V481h5v-6h21v6h18V515ZM771 515V465h5v-5h16v5h14V515ZM781 465v-19h1v19ZM808 515V475h5v-7h14v7h10V515ZM818 475v-21h1v21ZM841 515V483h5v-10h25v10h24V515ZM897 515V462h5v-2h25v2h23V515ZM907 462v-16h1v16ZM955 515V431h5v-2h30v2h29V515ZM1021 515V457h5v-10h13v10h10V515ZM1051 515V427h5v-9h18v9h16V515ZM1092 515V473h5v-5h14v5h11V515ZM1123 515V429h5v-5h14v5h11V515ZM1133 429v-19h1v19ZM1158 515V447h5v-5h31v5h29V515ZM1228 515V465h5v-5h27v5h25V515ZM1288 515V391h5v-7h14v7h10V515ZM1298 391v-21h1v21ZM1319 515V466h5v-9h16v9h14V515ZM1356 515V485h5v-6h33v6h32V515ZM1428 515V451h5v-6h24v6h21V515Z"
              fill="var(--sky-2)"
            />
            <rect
              x="-35"
              y="469"
              width="66"
              height="46"
              fill="url(#evening-windows)"
              opacity="0.64"
            />
            <rect
              x="36"
              y="464"
              width="31"
              height="51"
              fill="url(#evening-windows)"
              opacity="0.56"
            />
            <rect
              x="72"
              y="417"
              width="64"
              height="98"
              fill="url(#evening-windows)"
              opacity="0.34"
            />
            <rect
              x="141"
              y="464"
              width="32"
              height="51"
              fill="url(#evening-windows)"
              opacity="0.59"
            />
            <rect
              x="213"
              y="462"
              width="47"
              height="53"
              fill="url(#evening-windows)"
              opacity="0.31"
            />
            <rect
              x="265"
              y="417"
              width="26"
              height="98"
              fill="url(#evening-windows)"
              opacity="0.51"
            />
            <rect
              x="297"
              y="489"
              width="25"
              height="26"
              fill="url(#evening-windows)"
              opacity="0.41"
            />
            <rect
              x="362"
              y="458"
              width="24"
              height="57"
              fill="url(#evening-windows)"
              opacity="0.74"
            />
            <rect
              x="393"
              y="444"
              width="30"
              height="71"
              fill="url(#evening-windows)"
              opacity="0.60"
            />
            <rect
              x="430"
              y="455"
              width="67"
              height="60"
              fill="url(#evening-windows)"
              opacity="0.49"
            />
            <rect
              x="505"
              y="446"
              width="39"
              height="69"
              fill="url(#evening-windows)"
              opacity="0.59"
            />
            <rect
              x="552"
              y="440"
              width="46"
              height="75"
              fill="url(#evening-windows)"
              opacity="0.40"
            />
            <rect
              x="660"
              y="453"
              width="59"
              height="62"
              fill="url(#evening-windows)"
              opacity="0.56"
            />
            <rect
              x="725"
              y="484"
              width="41"
              height="31"
              fill="url(#evening-windows)"
              opacity="0.43"
            />
            <rect
              x="773"
              y="468"
              width="32"
              height="47"
              fill="url(#evening-windows)"
              opacity="0.44"
            />
            <rect
              x="843"
              y="486"
              width="51"
              height="29"
              fill="url(#evening-windows)"
              opacity="0.57"
            />
            <rect
              x="899"
              y="465"
              width="50"
              height="50"
              fill="url(#evening-windows)"
              opacity="0.81"
            />
            <rect
              x="957"
              y="434"
              width="61"
              height="81"
              fill="url(#evening-windows)"
              opacity="0.61"
            />
            <rect
              x="1023"
              y="460"
              width="25"
              height="55"
              fill="url(#evening-windows)"
              opacity="0.32"
            />
            <rect
              x="1094"
              y="476"
              width="27"
              height="39"
              fill="url(#evening-windows)"
              opacity="0.43"
            />
            <rect
              x="1125"
              y="432"
              width="27"
              height="83"
              fill="url(#evening-windows)"
              opacity="0.58"
            />
            <rect
              x="1160"
              y="450"
              width="62"
              height="65"
              fill="url(#evening-windows)"
              opacity="0.31"
            />
            <rect
              x="1230"
              y="468"
              width="54"
              height="47"
              fill="url(#evening-windows)"
              opacity="0.41"
            />
            <rect
              x="1290"
              y="394"
              width="26"
              height="121"
              fill="url(#evening-windows)"
              opacity="0.37"
            />
            <rect
              x="1321"
              y="469"
              width="32"
              height="46"
              fill="url(#evening-windows)"
              opacity="0.64"
            />
            <rect
              x="1358"
              y="488"
              width="67"
              height="27"
              fill="url(#evening-windows)"
              opacity="0.61"
            />
            <rect
              x="1430"
              y="454"
              width="47"
              height="61"
              fill="url(#evening-windows)"
              opacity="0.52"
            />
          </g>
          <g opacity=".7">
            <path d="M-11 220v-12h48v12zm5-12v-5h18v5" fill="var(--tower-side)" />
            <path d="M1 204v-19" stroke="var(--tower-side)" strokeWidth="1.6" />
            <g>
              <path d="M-20 493V219l66 0V493Z" fill="var(--tower-face)" />
              <path d="M25 219v274h21V219Z" fill="var(--tower-side)" />
              <rect
                x="-17"
                y="228"
                width="61"
                height="252"
                fill="url(#evening-windows)"
                opacity=".54"
              />
            </g>
            <path d="M61 281v-12h38v12zm5-12v-5h18v5" fill="var(--tower-side)" />
            <path d="M73 265v-19" stroke="var(--tower-side)" strokeWidth="1.6" />
            <g>
              <path d="M52 493V285l56 -5V493Z" fill="var(--tower-face)" />
              <path d="M90 280v213h18V285Z" fill="var(--tower-side)" />
              <rect
                x="55"
                y="289"
                width="51"
                height="191"
                fill="url(#evening-windows)"
                opacity=".54"
              />
            </g>
            <g>
              <path d="M126 493V240l39 10V493Z" fill="var(--tower-face)" />
              <path d="M153 250v243h12V240Z" fill="var(--tower-side)" />
              <rect
                x="129"
                y="259"
                width="34"
                height="221"
                fill="url(#evening-windows)"
                opacity=".54"
              />
            </g>
            <g>
              <path d="M167 493V327l51 0V493Z" fill="var(--tower-face)" />
              <path d="M202 327v166h16V327Z" fill="var(--tower-side)" />
              <rect
                x="170"
                y="336"
                width="46"
                height="144"
                fill="url(#evening-windows)"
                opacity=".54"
              />
            </g>
            <g>
              <path d="M1304 493V298l53 -9V493Z" fill="var(--tower-face)" />
              <path d="M1304 298v204h17V298Z" fill="var(--tower-side)" />
              <rect
                x="1307"
                y="298"
                width="48"
                height="182"
                fill="url(#evening-windows)"
                opacity=".54"
              />
            </g>
            <path d="M1419 255v-12h48v12zm5-12v-5h18v5" fill="var(--tower-side)" />
            <path d="M1431 239v-19" stroke="var(--tower-side)" strokeWidth="1.6" />
            <g>
              <path d="M1410 493V254l66 0V493Z" fill="var(--tower-face)" />
              <path d="M1410 254v239h21V254Z" fill="var(--tower-side)" />
              <rect
                x="1413"
                y="263"
                width="61"
                height="217"
                fill="url(#evening-windows)"
                opacity=".54"
              />
            </g>
            <g>
              <path d="M1243 493V343l38 0V493Z" fill="var(--tower-face)" />
              <path d="M1243 343v150h12V343Z" fill="var(--tower-side)" />
              <rect
                x="1246"
                y="352"
                width="33"
                height="128"
                fill="url(#evening-windows)"
                opacity=".54"
              />
            </g>
            <g>
              <path d="M1359 493V340l36 5V493Z" fill="var(--tower-face)" />
              <path d="M1359 340v148h12V340Z" fill="var(--tower-side)" />
              <rect
                x="1362"
                y="354"
                width="31"
                height="126"
                fill="url(#evening-windows)"
                opacity=".54"
              />
            </g>
          </g>
          <path d="M-20 501h1480v83H-20z" fill="var(--sky-2)" opacity=".18" />
          <g opacity=".67">
            <path
              d="M23 411v-61m-2 5h24m-21 10 19-10m0 1v20h-3"
              fill="none"
              stroke="var(--rail-ink)"
              strokeWidth="1.65"
            />
            <path d="M23 350q103 23 214 0" fill="none" stroke="var(--rail-ink)" strokeWidth=".95" />
            <path
              d="M237 411v-61m-2 5h24m-21 10 19-10m0 1v20h-3"
              fill="none"
              stroke="var(--rail-ink)"
              strokeWidth="1.65"
            />
            <path
              d="M237 350q103 23 214 0"
              fill="none"
              stroke="var(--rail-ink)"
              strokeWidth=".95"
            />
            <path
              d="M451 411v-61m-2 5h24m-21 10 19-10m0 1v20h-3"
              fill="none"
              stroke="var(--rail-ink)"
              strokeWidth="1.65"
            />
            <path
              d="M451 350q103 23 214 0"
              fill="none"
              stroke="var(--rail-ink)"
              strokeWidth=".95"
            />
            <path
              d="M665 411v-61m-2 5h24m-21 10 19-10m0 1v20h-3"
              fill="none"
              stroke="var(--rail-ink)"
              strokeWidth="1.65"
            />
            <path
              d="M665 350q103 23 214 0"
              fill="none"
              stroke="var(--rail-ink)"
              strokeWidth=".95"
            />
            <path
              d="M879 411v-61m-2 5h24m-21 10 19-10m0 1v20h-3"
              fill="none"
              stroke="var(--rail-ink)"
              strokeWidth="1.65"
            />
            <path
              d="M879 350q103 23 214 0"
              fill="none"
              stroke="var(--rail-ink)"
              strokeWidth=".95"
            />
            <path
              d="M1093 411v-61m-2 5h24m-21 10 19-10m0 1v20h-3"
              fill="none"
              stroke="var(--rail-ink)"
              strokeWidth="1.65"
            />
            <path
              d="M1093 350q103 23 214 0"
              fill="none"
              stroke="var(--rail-ink)"
              strokeWidth=".95"
            />
            <path
              d="M1307 411v-61m-2 5h24m-21 10 19-10m0 1v20h-3"
              fill="none"
              stroke="var(--rail-ink)"
              strokeWidth="1.65"
            />
            <path
              d="M1307 350q103 23 214 0"
              fill="none"
              stroke="var(--rail-ink)"
              strokeWidth=".95"
            />
            <path
              d="M1521 411v-61m-2 5h24m-21 10 19-10m0 1v20h-3"
              fill="none"
              stroke="var(--rail-ink)"
              strokeWidth="1.65"
            />
            <path
              d="M1521 350q103 23 214 0"
              fill="none"
              stroke="var(--rail-ink)"
              strokeWidth=".95"
            />
            <path d="M0 375h1440m-1440 2h1440" stroke="var(--rail-ink)" strokeWidth="1.1" />
          </g>
          <g className="moving-train">
            <use href="#commuter-car" transform="translate(571 393) scale(-1 1)" />
            <use href="#commuter-car" transform="translate(570 393) scale(.59 1)" />
            <use href="#commuter-car" x="858" y="393" />
          </g>
          <g>
            <path
              d="M-3 444h135v15h-39q-21 0-21 23v159H60V482q0-23-20-23h-40Z"
              fill="var(--span-face)"
              opacity=".84"
            />
            <path
              d="m33 459h13l18 17v164h-7V480q0-20-24-21"
              fill="var(--span-edge)"
              opacity=".32"
            />
            <path
              d="M137 444h135v15h-39q-21 0-21 23v159H60V482q0-23-20-23h-40Z"
              fill="var(--span-face)"
              opacity=".84"
            />
            <path
              d="m173 459h13l18 17v164h-7V480q0-20-24-21"
              fill="var(--span-edge)"
              opacity=".32"
            />
            <path
              d="M277 444h135v15h-39q-21 0-21 23v159H60V482q0-23-20-23h-40Z"
              fill="var(--span-face)"
              opacity=".84"
            />
            <path
              d="m313 459h13l18 17v164h-7V480q0-20-24-21"
              fill="var(--span-edge)"
              opacity=".32"
            />
            <path
              d="M417 444h135v15h-39q-21 0-21 23v159H60V482q0-23-20-23h-40Z"
              fill="var(--span-face)"
              opacity=".84"
            />
            <path
              d="m453 459h13l18 17v164h-7V480q0-20-24-21"
              fill="var(--span-edge)"
              opacity=".32"
            />
            <path
              d="M557 444h135v15h-39q-21 0-21 23v159H60V482q0-23-20-23h-40Z"
              fill="var(--span-face)"
              opacity=".84"
            />
            <path
              d="m593 459h13l18 17v164h-7V480q0-20-24-21"
              fill="var(--span-edge)"
              opacity=".32"
            />
            <path
              d="M697 444h135v15h-39q-21 0-21 23v159H60V482q0-23-20-23h-40Z"
              fill="var(--span-face)"
              opacity=".84"
            />
            <path
              d="m733 459h13l18 17v164h-7V480q0-20-24-21"
              fill="var(--span-edge)"
              opacity=".32"
            />
            <path
              d="M837 444h135v15h-39q-21 0-21 23v159H60V482q0-23-20-23h-40Z"
              fill="var(--span-face)"
              opacity=".84"
            />
            <path
              d="m873 459h13l18 17v164h-7V480q0-20-24-21"
              fill="var(--span-edge)"
              opacity=".32"
            />
            <path
              d="M977 444h135v15h-39q-21 0-21 23v159H60V482q0-23-20-23h-40Z"
              fill="var(--span-face)"
              opacity=".84"
            />
            <path
              d="m1013 459h13l18 17v164h-7V480q0-20-24-21"
              fill="var(--span-edge)"
              opacity=".32"
            />
            <path
              d="M1117 444h135v15h-39q-21 0-21 23v159H60V482q0-23-20-23h-40Z"
              fill="var(--span-face)"
              opacity=".84"
            />
            <path
              d="m1153 459h13l18 17v164h-7V480q0-20-24-21"
              fill="var(--span-edge)"
              opacity=".32"
            />
            <path
              d="M1257 444h135v15h-39q-21 0-21 23v159H60V482q0-23-20-23h-40Z"
              fill="var(--span-face)"
              opacity=".84"
            />
            <path
              d="m1293 459h13l18 17v164h-7V480q0-20-24-21"
              fill="var(--span-edge)"
              opacity=".32"
            />
            <path
              d="M1397 444h135v15h-39q-21 0-21 23v159H60V482q0-23-20-23h-40Z"
              fill="var(--span-face)"
              opacity=".84"
            />
            <path
              d="m1433 459h13l18 17v164h-7V480q0-20-24-21"
              fill="var(--span-edge)"
              opacity=".32"
            />
            <rect y="441" width="1440" height="6" fill="var(--rail-ink)" />
            <rect y="448" width="1440" height="15" fill="var(--span-face)" />
            <rect y="450" width="1440" height="10" fill="url(#track)" />
            <path d="M0 464h1440" stroke="var(--span-edge)" strokeWidth="2.5" />
          </g>
        </g>
      </svg>
    </div>
  );
}
