/**
 * [INPUT]: Three hand positions, a coastal photograph and the current GT locale.
 * [OUTPUT]: An inert MacBook scene in which the browser window becomes a draft attachment.
 * [POS]: Illustration inside the SnapShots settings player. No capture or desktop bridge.
 * [PROTOCOL]: Update this header when making changes.
 */
import { T, useGT, useLocale } from "gt-react";
import {
  ArrowUpIcon,
  BatteryFullIcon,
  CameraIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CompassIcon,
  CopyIcon,
  EllipsisIcon,
  FolderIcon,
  GitBranchIcon,
  ImageIcon,
  LayoutGridIcon,
  LockIcon,
  MailIcon,
  MapIcon,
  MessageCircleIcon,
  MicIcon,
  MusicIcon,
  NotebookIcon,
  PanelLeftIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  SettingsIcon,
  ShareIcon,
  ShieldOffIcon,
  SmileIcon,
  SquarePenIcon,
  SquareTerminalIcon,
  Trash2Icon,
  WifiIcon,
  XIcon,
} from "lucide-react";
import { useId } from "react";

import wordmark from "~/bottega/sidebar/wordmark.png";
import approach from "./approach.webp";
import coast from "./coast.webp";
import press from "./press.webp";
import rest from "./rest.webp";
import styles from "./snapShot.module.css";

// The illustrated Mac is always in light mode, even when the host app is dark.
const art = {
  ink: "#18191b",
  secondary: "#646568",
  placeholder: "#89898e",
  paper: "#fff",
  chrome: "#f8f8f9",
  selection: "#e9e9ec",
  border: "#dcdce0",
  divider: "#0003",
  dockBorder: "#ffffffaa",
  close: "#ff5f57",
  minimize: "#ffbd2e",
  zoom: "#28c840",
  ocean: "#081a2d",
  flash: "#ffffff50",
  badge: "#000b",
  icon: "#258de8",
  subtitle: "#fffd",
};
const site = "Weekend";
const destination = "Big Sur";
const app = "Bottega";

const dock = [
  [SmileIcon, "#218ae7"],
  [CompassIcon, "#279ce8"],
  [MessageCircleIcon, "#44ce52"],
  [MailIcon, "#318afa"],
  [MapIcon, "#52b69a"],
  [ImageIcon, "#fc904b"],
  [CameraIcon, "#3ed35c"],
  [NotebookIcon, "#f4b930"],
  [MusicIcon, "#f13c61"],
  [SettingsIcon, "#737883"],
  [Trash2Icon, "#9a9ca8"],
] as const;

function WindowControls() {
  return (
    <g transform="translate(20 21)">
      <circle r="5.5" fill={art.close} />
      <circle cx="17" r="5.5" fill={art.minimize} />
      <circle cx="34" r="5.5" fill={art.zoom} />
    </g>
  );
}

function Desktop() {
  const gt = useGT();
  const locale = useLocale();
  const time = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(Date.UTC(2026, 11, 12, 10, 8));
  return (
    <g transform="translate(322 27)">
      <g fill={art.ink} fontSize="12">
        <text x="15" y="16" fontWeight="600">
          <tspan className={styles.sourceName}>Safari</tspan>
          <tspan x="15" className={styles.draftName}>
            {app}
          </tspan>
        </text>
        <text x="78" y="16">
          <tspan>{gt`File`}</tspan>
          <tspan dx="15">{gt`Edit`}</tspan>
          <tspan dx="15">{gt({ context: "desktop menu" })`View`}</tspan>
          <tspan dx="15">{gt`Window`}</tspan>
          <tspan dx="15">{gt`Help`}</tspan>
        </text>
        <BatteryFullIcon x="734" y="3" size={18} />
        <WifiIcon x="765" y="5" size={14} />
        <SearchIcon x="791" y="5" size={13} />
        <text x="920" y="16" textAnchor="end">
          {time}
        </text>
      </g>
      <g transform="translate(223 456)">
        <rect
          width="492"
          height="48"
          rx="15"
          fill={art.paper}
          fillOpacity=".45"
          stroke={art.dockBorder}
        />
        {dock.map(([Icon, fill], index) => (
          <g key={fill} transform={`translate(${Icon === Trash2Icon ? 449 : 10 + index * 39} 7)`}>
            <rect width="32" height="32" rx="8" fill={fill} />
            <Icon x="5" y="5" size={22} color={art.paper} />
          </g>
        ))}
        <image href="/favicon-32x32.png" x="400" y="7" width="32" height="32" />
        <path d="M440 9v28" stroke={art.divider} />
        {[26, 65, 416].map((x) => (
          <circle key={x} cx={x} cy="44" r="1.7" fill={art.ink} />
        ))}
      </g>
    </g>
  );
}

function TravelWindow() {
  const gt = useGT();
  const clip = useId();
  const shade = useId();
  return (
    <g className={styles.window}>
      <defs>
        <clipPath id={clip}>
          <rect width="652" height="380" rx="14" />
        </clipPath>
        <linearGradient id={shade} x2="0" y2="1">
          <stop stopColor={art.ocean} stopOpacity=".4" />
          <stop offset=".38" stopColor={art.ocean} stopOpacity="0" />
          <stop offset="1" stopColor={art.ocean} stopOpacity=".72" />
        </linearGradient>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <rect width="652" height="380" fill={art.chrome} />
        <WindowControls />
        <g color={art.secondary} fill={art.secondary}>
          <PanelLeftIcon x="81" y="14" size={16} />
          <ChevronLeftIcon x="111" y="14" size={16} />
          <ChevronRightIcon x="140" y="14" size={16} />
          <rect x="186" y="9" width="280" height="26" rx="7" fill={art.selection} />
          <LockIcon x="275" y="17" size={10} />
          <text x="291" y="26" fontSize="12">
            weekend.guide
          </text>
          <RefreshCwIcon x="446" y="16" size={12} />
          <ShareIcon x="553" y="14" size={16} />
          <PlusIcon x="586" y="14" size={17} />
          <CopyIcon x="620" y="14" size={15} />
        </g>
        <image href={coast} y="44" width="652" height="336" preserveAspectRatio="xMidYMid slice" />
        <rect y="44" width="652" height="336" fill={`url(#${shade})`} />
        <g fill={art.paper} color={art.paper}>
          <text
            x="28"
            y="91"
            fontFamily="Georgia,serif"
            fontWeight="bold"
            fontStyle="italic"
            fontSize="22"
          >
            {site}
          </text>
          <text x="585" y="87" fontSize="12" textAnchor="end" fontWeight="500">
            <tspan>{gt`Destinations`}</tspan>
            <tspan dx="18">{gt({ context: "travel itineraries" })`Routes`}</tspan>
            <tspan dx="18">{gt({ context: "travel website bookmarks" })`Saved`}</tspan>
          </text>
          <SearchIcon x="606" y="76" size={14} />
          <text x="25" y="316" fontFamily="Georgia,serif" fontSize="82" letterSpacing="-4">
            {destination}
          </text>
          <text
            x="30"
            y="349"
            fontSize="15"
          >{gt`Follow California’s Highway 1 along the Pacific.`}</text>
        </g>
        <rect
          className={styles.flash}
          x="2"
          y="2"
          width="648"
          height="376"
          rx="13"
          fill={art.flash}
          stroke={art.paper}
          strokeWidth="5"
        />
      </g>
    </g>
  );
}

function DraftWindow() {
  const gt = useGT();
  const trip = gt`Weekend road trip`;
  return (
    <g className={styles.draft} fontSize="13" color={art.secondary} fill={art.secondary}>
      <rect width="800" height="414" rx="14" fill={art.chrome} />
      <WindowControls />
      <PanelLeftIcon x="146" y="14" size={14} />
      <image href={wordmark} x="14" y="51" width="80" height="28" />
      <FolderIcon x="122" y="57" size={14} />
      <SearchIcon x="147" y="57" size={14} />
      <SquarePenIcon x="15" y="98" size={14} />
      <text x="39" y="110">{gt`New thread`}</text>
      <LayoutGridIcon x="15" y="130" size={14} />
      <text x="39" y="142">{gt`Apps`}</text>
      <FolderIcon x="15" y="179" size={14} />
      <text x="39" y="191" fontSize="12">
        {trip}
      </text>
      <rect x="9" y="207" width="159" height="30" rx="8" fill={art.selection} />
      <MessageCircleIcon x="15" y="215" size={14} />
      <text x="39" y="227" fill={art.ink}>{gt`New thread`}</text>
      <SettingsIcon x="15" y="385" size={15} />
      <rect x="178" y="4" width="618" height="406" rx="10" fill={art.paper} stroke={art.border} />
      <text x="198" y="30">
        {trip}
        <tspan dx="12">/</tspan>
        <tspan dx="12" fill={art.ink}>{gt`New thread`}</tspan>
      </text>
      <SquareTerminalIcon x="714" y="17" size={15} />
      <PanelLeftIcon x="740" y="17" size={15} />
      <EllipsisIcon x="766" y="17" size={15} />
      <text x="487" y="112" fontSize="21" fontWeight="500" textAnchor="middle" fill={art.ink}>
        <T>What should we work on?</T>
      </text>
      <rect x="226" y="157" width="522" height="46" rx="12" fill={art.chrome} />
      <FolderIcon x="240" y="165" size={12} />
      <text x="258" y="175" fontSize="11.5">{gt`Current checkout`}</text>
      <GitBranchIcon x="410" y="165" size={12} />
      <text x="427" y="175" fontSize="11.5">
        main
      </text>
      <rect x="217" y="185" width="540" height="202" rx="16" fill={art.paper} stroke={art.border} />
      <text x="232" y="330" fontSize="15" fill={art.placeholder}>{gt`Ask anything...`}</text>
      <PlusIcon x="231" y="356" size={16} />
      <ShieldOffIcon x="259" y="357" size={14} />
      <text x="282" y="369">{gt`Full access`}</text>
      <MicIcon x="688" y="357" size={14} />
      <circle cx="732" cy="364" r="14" fill={art.selection} />
      <ArrowUpIcon x="724" y="356" size={16} />
    </g>
  );
}

function ShiftKeys() {
  const gt = useGT();
  const keys = [
    { x: 409, label: gt`Left Shift`, direction: 1 },
    { x: 1173, label: gt`Right Shift`, direction: -1 },
  ];
  return keys.map(({ x, label, direction }) => (
    <g key={x} transform={`translate(${x} 814)`}>
      <g className={styles.keys}>
        <g className={styles.label}>
          <rect x="-108" y="-111" width="216" height="49" rx="14" fill={art.paper} />
          <text y="-78" fontSize="25" fontWeight="540" textAnchor="middle">
            {label}
          </text>
          <path d="M0 -63v26" stroke={art.paper} strokeWidth="3" />
          <circle cy="-37" r="4" fill={art.paper} />
        </g>
        <g transform={`scale(${direction} 1) skewX(-4)`}>
          <rect
            className={styles.outline}
            x="-68"
            y="-24"
            width="136"
            height="48"
            rx="7"
            fill="none"
            stroke={art.paper}
            strokeWidth="2.5"
          />
          <path
            className={styles.light}
            d="M-68 -6V-16Q-68 -24 -60 -24H60Q68 -24 68 -16V16Q68 24 60 24H-58"
            fill="none"
            stroke={art.paper}
            strokeLinecap="round"
            strokeWidth="3.5"
          />
        </g>
      </g>
    </g>
  ));
}

export function SnapShotScene() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1586 972"
      className="block w-full bg-muted"
      color={art.ink}
    >
      <g className={styles.camera}>
        <image href={rest} width="1586" height="992" preserveAspectRatio="none" />
        <image
          className={styles.approach}
          href={approach}
          y="676"
          width="1586"
          height="296"
          preserveAspectRatio="none"
        />
        <image
          className={styles.press}
          href={press}
          y="676"
          width="1586"
          height="296"
          preserveAspectRatio="none"
        />
        <ShiftKeys />
        <Desktop />
        <DraftWindow />
        <TravelWindow />
        <g className={styles.attachment} transform="translate(623 262)">
          <rect y="69" width="178" height="35" rx="4" fill={art.badge} />
          <circle cx="19" cy="87" r="11" fill={art.icon} />
          <CompassIcon x="10" y="78" size={18} color={art.paper} />
          <text x="36" y="84" fontSize="11" fill={art.paper} fontWeight="550">
            Safari
          </text>
          <text x="36" y="97" fontSize="10" fill={art.subtitle}>
            {destination} · {site}
          </text>
          <circle cx="175" cy="3" r="9" fill={art.paper} stroke={art.border} />
          <XIcon x="169" y="-3" size={12} />
        </g>
      </g>
    </svg>
  );
}
