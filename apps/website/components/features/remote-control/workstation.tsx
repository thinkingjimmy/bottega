/**
 * [INPUT]: The Bottega sidebar, conversation, composer and Mac hardware silhouettes.
 * [OUTPUT]: A static desk with animated skeleton rows and completion paths controlled by the parent phase.
 * [POS]: Server-rendered artwork in the Remote Control notification scene.
 * [PROTOCOL]: Update this header when making changes.
 */

export function Workstation() {
  return (
    <>
      {" "}
      <div className="workstation">
        <div className="desk-light"></div>
        <div className="stand-shade"></div>
        <div className="stand"></div>
        <div className="foot"></div>
        <div className="monitor">
          <div className="face">
            <i className="camera"></i>
            <div className="screen">
              <svg
                className="work-wall"
                viewBox="0 0 464 260"
                fill="none"
                preserveAspectRatio="xMidYMid slice"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="blue-hour" x1="0.1" y1="0" x2=".95" y2="1">
                    <stop stopColor="#6383ea" />
                    <stop offset=".37" stopColor="#4658bb" />
                    <stop offset=".72" stopColor="#564b9a" />
                    <stop offset="1" stopColor="#d697ad" />
                  </linearGradient>
                  <radialGradient id="window-glow" cx="1" cy=".85" r=".83">
                    <stop stopColor="#ffda97" />
                    <stop offset=".21" stopColor="#fcac87" />
                    <stop offset=".45" stopColor="#e88187" stopOpacity=".8" />
                    <stop offset=".75" stopColor="#ca5a91" stopOpacity=".21" />
                    <stop offset="1" stopColor="#d76ea1" stopOpacity="0" />
                  </radialGradient>
                  <linearGradient id="back-range" x1="0" y1=".1" x2=".25" y2=".94">
                    <stop stopColor="#8bb7ef" />
                    <stop offset=".23" stopColor="#547de3" />
                    <stop offset=".76" stopColor="#213d9f" />
                    <stop offset="1" stopColor="#202d86" />
                  </linearGradient>
                  <linearGradient id="edge-range" x1=".54" y1="0" x2=".27" y2=".85">
                    <stop stopColor="#fbbaaa" />
                    <stop offset=".25" stopColor="#eb94ab" />
                    <stop offset=".51" stopColor="#9a6ec0" />
                    <stop offset=".83" stopColor="#514cb5" />
                    <stop offset="1" stopColor="#4043ae" />
                  </linearGradient>
                  <linearGradient id="sea-fold" x1="0.1" y1=".15" x2=".8" y2=".95">
                    <stop stopColor="#486efd" />
                    <stop offset=".36" stopColor="#2344b9" />
                    <stop offset="1" stopColor="#24206f" />
                  </linearGradient>
                  <linearGradient id="near-fold" x1=".46" y1=".1" x2=".31" y2="1">
                    <stop stopColor="#9791dd" />
                    <stop offset=".36" stopColor="#514fc7" />
                    <stop offset="1" stopColor="#262989" />
                  </linearGradient>
                </defs>
                <path fill="url(#blue-hour)" d="M0 0h464v260H0z" />
                <path fill="url(#window-glow)" d="M0 0h464v260H0z" />
                <path
                  fill="url(#edge-range)"
                  d="M156 260c59-31 99-20 159-66 59-45 84-128 149-138v204Z"
                />
                <path
                  fill="url(#back-range)"
                  d="M0-15c77 14 104 57 136 118 41 80 89 123 213 145l49 16H0Z"
                />
                <path
                  fill="url(#near-fold)"
                  d="M175 266c57-12 133-17 185-51 51-33 70-68 104-83v134Z"
                />
                <path fill="url(#sea-fold)" d="M0 69c57 60 92 122 158 153 53 25 85 18 168 44H0Z" />
                <path fill="#18226c" opacity=".53" d="M464 218v42H217c83-18 155-4 247-42Z" />
              </svg>
              <div className="app-skeleton">
                <svg
                  className="window-outline"
                  viewBox="0 0 352 202"
                  fill="none"
                  aria-hidden="true"
                >
                  <g className="nav-skeleton">
                    <rect width="96" height="202" fill="var(--sk-rail)" />
                    <circle cx="13.5" cy="14" r="3.5" fill="#ff5f57" />
                    <circle cx="25.5" cy="14" r="3.5" fill="#febc2e" />
                    <circle cx="37.5" cy="14" r="3.5" fill="#28c840" />
                    <g stroke="var(--sk-tool)" strokeWidth="1.5">
                      <rect x="74" y="9.5" width="11" height="9" rx="2" />
                      <path d="M78 10v8" />
                    </g>
                    <g fill="var(--sk-muted)">
                      <rect
                        x="11"
                        y="32"
                        width="43"
                        height="7.5"
                        rx="3.75"
                        fill="var(--sk-strong)"
                      />
                      <rect x="68" y="32.5" width="7" height="7" rx="2.2" />
                      <rect x="79" y="32.5" width="7" height="7" rx="2.2" />
                      <rect x="11" y="51" width="9" height="9" rx="2.7" />
                      <rect x="26" y="52.5" width="44" height="6" rx="3" />
                      <rect x="11" y="67" width="9" height="9" rx="2.7" />
                      <rect x="26" y="68.5" width="31" height="6" rx="3" />
                    </g>
                    <g className="nav-threads" fill="currentColor">
                      <g transform="translate(0 86)">
                        <rect
                          x="5"
                          width="86"
                          height="20"
                          rx="5"
                          fill="var(--selected-fill, transparent)"
                        />
                        <rect x="11" y="5.5" width="9" height="9" rx="2.7" />
                        <rect x="26" y="7" width="52" height="6" rx="3" />
                      </g>
                      <g transform="translate(0 105)">
                        <rect
                          x="5"
                          width="86"
                          height="20"
                          rx="5"
                          fill="var(--selected-fill, transparent)"
                        />
                        <rect x="11" y="5.5" width="9" height="9" rx="2.7" />
                        <rect x="26" y="7" width="40" height="6" rx="3" />
                      </g>
                      <g transform="translate(0 124)">
                        <rect
                          x="5"
                          width="86"
                          height="20"
                          rx="5"
                          fill="var(--selected-fill, transparent)"
                        />
                        <rect x="11" y="5.5" width="9" height="9" rx="2.7" />
                        <rect x="26" y="7" width="47" height="6" rx="3" />
                      </g>
                      <g transform="translate(0 143)">
                        <rect
                          x="5"
                          width="86"
                          height="20"
                          rx="5"
                          fill="var(--selected-fill, transparent)"
                        />
                        <rect x="11" y="5.5" width="9" height="9" rx="2.7" />
                        <rect x="26" y="7" width="34" height="6" rx="3" />
                      </g>
                      <circle cx="16" cy="186" r="5.5" />
                      <rect x="27" y="183" width="30" height="6" rx="3" />
                    </g>
                  </g>
                  <g className="thread-skeleton">
                    <g fill="var(--sk-muted)">
                      <rect x="110" y="10" width="11" height="11" rx="3.4" />
                      <rect x="127" y="12" width="67" height="7" rx="3.5" fill="var(--sk-strong)" />
                      <rect x="308" y="11" width="10" height="9" rx="2.6" />
                      <rect x="326" y="11" width="11" height="9" rx="2.6" />
                    </g>
                    <g className="request-skeleton">
                      <rect
                        x="191"
                        y="37"
                        width="137"
                        height="32"
                        rx="10"
                        fill="var(--sk-bubble)"
                      />
                      <rect
                        x="202"
                        y="45.5"
                        width="113"
                        height="5.5"
                        rx="2.75"
                        fill="var(--sk-muted)"
                      />
                      <rect
                        x="202"
                        y="55.5"
                        width="72"
                        height="5.5"
                        rx="2.75"
                        fill="var(--sk-muted)"
                      />
                    </g>
                    <g className="reply-skeleton" fill="var(--sk-text)">
                      <rect x="144" y="86" width="162" height="7" rx="3.5" />
                      <rect x="144" y="101" width="138" height="7" rx="3.5" />
                      <rect x="144" y="116" width="95" height="7" rx="3.5" />
                    </g>
                    <g transform="translate(125 89.5)">
                      <circle r="11.75" fill="var(--sk-blue)" />
                      <g className="thinking-dots" fill="#fff">
                        <circle cx="-5" r="1.8" />
                        <circle r="1.8" />
                        <circle cx="5" r="1.8" />
                      </g>
                      <path
                        className="done-mark"
                        d="M-4.8-.4l3.35 3.45 6.4-6.65"
                        stroke="white"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2.45"
                      />
                    </g>
                    <g className="composer-skeleton">
                      <rect
                        x="111"
                        y="143"
                        width="226"
                        height="47"
                        rx="12"
                        stroke="var(--sk-frame)"
                        strokeWidth="1.35"
                      />
                      <rect
                        x="122"
                        y="152.5"
                        width="77"
                        height="5.5"
                        rx="2.75"
                        fill="var(--sk-muted)"
                      />
                      <path
                        d="M122.5 176h9m-4.5-4.5v9"
                        stroke="var(--sk-tool)"
                        strokeLinecap="round"
                        strokeWidth="1.85"
                      />
                      <rect
                        x="140"
                        y="173.5"
                        width="27"
                        height="5"
                        rx="2.5"
                        fill="var(--sk-muted)"
                      />
                      <rect
                        x="173"
                        y="173.5"
                        width="18"
                        height="5"
                        rx="2.5"
                        fill="var(--sk-muted)"
                      />
                      <circle cx="320" cy="173.5" r="10" fill="var(--sk-send)" />
                      <path
                        d="M320 178v-9m-4 4 4-4 4 4"
                        stroke="var(--sk-paper)"
                        strokeWidth="1.85"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  </g>
                </svg>
              </div>
            </div>
          </div>
        </div>
        <div className="input-set" aria-hidden="true">
          <div className="keys">
            <div className="keys-top"></div>
            <div className="keys-base"></div>
          </div>
          <div className="mouse"></div>
        </div>
        <Plant />
      </div>
      <svg className="route across" viewBox="0 0 226 144" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="blue-across" x1="0" x2="0.2" y1="0" y2="1">
            <stop stopColor="#5a9aff" />
            <stop offset=".6" stopColor="#2867f6" />
            <stop offset="1" stopColor="#134edc" />
          </linearGradient>
        </defs>
        <path
          d="M8 77C38 -14 164 -20 216 132"
          stroke="currentColor"
          opacity=".62"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray=".5 9.5"
        />
        <path
          d="M202 126l14 8 6-14"
          stroke="currentColor"
          strokeLinejoin="round"
          strokeLinecap="round"
          strokeWidth="2.8"
        />
        <g className="parcel">
          <g className="receipt">
            <circle r="20" fill="url(#blue-across)" stroke="#fff" strokeWidth="2.5" />
            <circle r="18" stroke="#bedaff" strokeWidth=".85" opacity=".86" />
            <path
              d="M-8 0l5.5 5.5L8.5-6"
              stroke="white"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        </g>
      </svg>
      <svg className="route vertical" viewBox="0 0 105 182" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="blue-vertical" x1="0" x2="0.2" y1="0" y2="1">
            <stop stopColor="#5a9aff" />
            <stop offset=".6" stopColor="#2867f6" />
            <stop offset="1" stopColor="#134edc" />
          </linearGradient>
        </defs>
        <path
          d="M8 13C103 5 111 120 25 169"
          stroke="currentColor"
          opacity=".62"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray=".5 9.5"
        />
        <path
          d="M29 155l-5 15 16 1"
          stroke="currentColor"
          strokeLinejoin="round"
          strokeLinecap="round"
          strokeWidth="2.8"
        />
        <g className="parcel">
          <g className="receipt">
            <circle r="20" fill="url(#blue-vertical)" stroke="#fff" strokeWidth="2.5" />
            <circle r="18" stroke="#bedaff" strokeWidth=".85" opacity=".86" />
            <path
              d="M-8 0l5.5 5.5L8.5-6"
              stroke="white"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        </g>
      </svg>
    </>
  );
}
function Plant() {
  return (
    <div className="plant" aria-hidden="true">
      <svg viewBox="0 0 155 198" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="porcelain">
            <stop stopColor="#cb9d7b" />
            <stop offset=".07" stopColor="#e6c5a0" />
            <stop offset=".29" stopColor="#ffe9c9" />
            <stop offset=".62" stopColor="#f0c9a2" />
            <stop offset=".91" stopColor="#d09d77" />
            <stop offset="1" stopColor="#c69370" />
          </linearGradient>
          <linearGradient id="pot-shadow" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#692b16" stopOpacity=".32" />
            <stop offset=".25" stopColor="#b37840" stopOpacity="0" />
            <stop offset=".87" stopColor="#ac7445" stopOpacity=".04" />
            <stop offset="1" stopColor="#682f13" stopOpacity=".31" />
          </linearGradient>
          <linearGradient id="leaf" x1=".3" y1="0" x2=".7" y2="1">
            <stop stopColor="#7bb657" />
            <stop offset=".48" stopColor="#3c904d" />
            <stop offset="1" stopColor="#0e563d" />
          </linearGradient>
          <linearGradient id="leaf-dark" x1=".25" x2=".8" y1=".98" y2=".1">
            <stop stopColor="#104a32" />
            <stop offset=".55" stopColor="#2d7e40" />
            <stop offset="1" stopColor="#62a54d" />
          </linearGradient>
          <linearGradient id="leaf-lit" x1=".5" y1="0" x2=".35" y2="1">
            <stop stopColor="#a9c85e" />
            <stop offset=".54" stopColor="#639e3e" />
            <stop offset="1" stopColor="#277246" />
          </linearGradient>
          <radialGradient id="pot-ground">
            <stop stopColor="#381e14" stopOpacity=".39" />
            <stop offset="1" stopColor="#222331" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx="80" cy="187" rx="76" ry="11" fill="url(#pot-ground)" />
        <ellipse cx="79" cy="187" rx="41" ry="4.5" fill="url(#pot-ground)" />
        <path
          d="M36 126q42-9 83 0l-8 54q-1 7-10 7.5-24 2.5-47 0-9-.6-10-7Z"
          fill="url(#porcelain)"
        />
        <path
          d="M36 126q42-9 83 0l-8 54q-1 7-10 7.5-24 2.5-47 0-9-.6-10-7Z"
          fill="url(#pot-shadow)"
        />
        <path
          d="M33 123q42-7 89 0l-1 9q0 2-4 2-37 4-80 0-3 0-3-2Z"
          fill="url(#porcelain)"
          stroke="#8f664d"
          strokeOpacity=".27"
        />
        <ellipse cx="77.5" cy="123" rx="44.4" ry="4.7" fill="#edcfad" />
        <ellipse cx="77.5" cy="123.1" rx="40" ry="3.4" fill="#65473a" />
        <g strokeLinecap="round">
          <path
            d="M75 124c4-37-16-57-9-101M80 124c0-35 5-48 25-75M89 124q5-18 35-35M66 124Q61 94 28 71"
            stroke="#34643b"
            strokeWidth="2.7"
          />
          <path
            d="M75 124c4-37-16-57-9-101M80 124c0-35 5-48 25-75"
            stroke="#91ae58"
            strokeWidth="1"
          />
        </g>
        <path d="M70 67C33 59 39 17 62 6q45 13 8 61Z" fill="url(#leaf)" />
        <path d="M62 6c-6 21-1 45 8 61C45 55 34 22 62 6" fill="#c3de73" opacity=".23" />
        <path d="M72 71Q59 42 62 11" stroke="#c8dc7a" strokeOpacity=".54" />
        <path d="M93 71c-12-36 21-56 45-42 7 24-20 52-45 42Z" fill="url(#leaf-dark)" />
        <path d="M93 71q25-34 45-42-40-14-45 42Z" fill="#cfdf82" opacity=".26" />
        <path d="M89 78q18-29 43-45" stroke="#c5d879" strokeOpacity=".48" />
        <path d="M50 90C23 94 3 70 11 44Q58 36 50 90Z" fill="url(#leaf-lit)" />
        <path d="M11 44c4 18 23 37 39 46-27 5-44-17-39-46Z" fill="#113f30" opacity=".22" />
        <path d="M54 96C39 72 27 62 14 48" stroke="#e1eaa6" strokeOpacity=".55" />
        <path d="M90 106c3-31 49-47 62-27-7 27-37 39-62 27Z" fill="url(#leaf)" />
        <path d="M90 106c24-21 43-26 62-27-9 21-32 35-62 27Z" fill="#145439" opacity=".36" />
        <path d="M89 107q23-23 60-28" stroke="#b8da8b" strokeOpacity=".64" />
        <path d="M85 121c-1-34-55-34-75-6 35-8 42 21 75 6Z" fill="url(#leaf-dark)" />
        <path d="M10 115c19-25 51-26 70-1-31-12-41-10-70 1Z" fill="#d6e289" opacity=".26" />
        <path d="M74 121C54 94 60 74 87 61c13 16 5 48-13 60Z" fill="url(#leaf-lit)" />
        <path d="M74 121Q75 93 87 61c10 20 7 43-13 60Z" fill="#317637" opacity=".5" />
        <path d="M103 123q13-12 26-9c-9 4-14 9-26 9Z" fill="#477d39" />
      </svg>
    </div>
  );
}
