/**
 * [INPUT]: The active table, the table switcher, write permissions, and table-level or merged-card host actions.
 * [OUTPUT]: TableHeader for desktop Row 1 and narrow Base, plus TableActionsMenu, TableDescriptionInfo, and MobileTableBar.
 * [POS]: Table-level chrome shared across touch and desktop Base layouts.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  ChevronLeft,
  Download,
  Ellipsis,
  ExternalLink,
  Info,
  Pencil,
  Pin,
  PinOff,
  Search,
  Sigma,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "../../components/controls/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/overlays/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/overlays/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../components/overlays/tooltip";
import type { BaseTable } from "../../data/catalog";
import type { BasePinState } from "../../data/sdk";
import type { StructureAction } from "../../data/schema/structure";
import { useBaseText } from "../i18n/translate";

export type TableActionMenuProps = {
  canWrite: boolean;
  writable: boolean;
  exporting: boolean;
  exportCsv: () => void;
  importCsv: () => void;
  showStats: () => void;
  changeStructure: (action: StructureAction) => void;
  hostPin?: BasePinState | undefined;
  onTogglePin?: (() => void) | undefined;
  onOpenInNewWindow?: (() => void) | undefined;
  onCloseCard?: (() => void) | undefined;
  compact?: boolean | undefined;
};

export function TableActionsMenu({
  canWrite,
  writable,
  exporting,
  exportCsv,
  importCsv,
  showStats,
  changeStructure,
  hostPin,
  onTogglePin,
  onOpenInNewWindow,
  onCloseCard,
  compact = false,
}: TableActionMenuProps) {
  const t = useBaseText();
  const showSidebarToggle = Boolean(hostPin && onTogglePin);
  const showOpenInNewWindow = Boolean(onOpenInNewWindow);
  const showCloseCard = Boolean(onCloseCard);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size={compact ? "icon-sm" : "icon"}
          aria-label={t("tableActions")}
        >
          <Ellipsis size={compact ? 14 : 16} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-auto min-w-48">
        {canWrite ? (
          <DropdownMenuItem disabled={!writable} onSelect={() => changeStructure("renameTable")}>
            <Pencil size={14} />
            {t("renameTable")}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={showStats}>
          <Sigma size={14} />
          {t("columnStats")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {canWrite ? (
          <DropdownMenuItem onSelect={importCsv}>
            <Upload size={14} />
            {t("importCsv")}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem disabled={exporting} onSelect={exportCsv}>
          <Download size={14} />
          {t("exportCsv")}
        </DropdownMenuItem>
        {showSidebarToggle || showOpenInNewWindow || showCloseCard ? (
          <>
            <DropdownMenuSeparator />
            {showSidebarToggle && hostPin && onTogglePin ? (
              <DropdownMenuItem disabled={!hostPin.canToggle} onSelect={onTogglePin}>
                {hostPin.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                {hostPin.pinned ? t("removeFromSidebar") : t("addToSidebar")}
              </DropdownMenuItem>
            ) : null}
            {showOpenInNewWindow && onOpenInNewWindow ? (
              <DropdownMenuItem onSelect={onOpenInNewWindow}>
                <ExternalLink size={14} />
                {t("openInNewWindow")}
              </DropdownMenuItem>
            ) : null}
            {showCloseCard && onCloseCard ? (
              <DropdownMenuItem onSelect={onCloseCard}>
                <X size={14} />
                {t("closeTable")}
              </DropdownMenuItem>
            ) : null}
          </>
        ) : null}
        {canWrite ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              disabled={!writable}
              onSelect={() => changeStructure("deleteTable")}
            >
              <Trash2 size={14} />
              {t("deleteTable")}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TableDescriptionInfo({ description }: { description: string }) {
  const t = useBaseText();
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="table-info-trigger"
              aria-label={t("tableDescription")}
            >
              <Info size={14} aria-hidden />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{t("tableDescription")}</TooltipContent>
      </Tooltip>
      <PopoverContent align="start" className="table-description-popover">
        <p className="table-description-popover-title">{t("tableDescription")}</p>
        <p className="table-description-popover-body">{description}</p>
      </PopoverContent>
    </Popover>
  );
}

export function MobileTableBar({
  title,
  subtitle,
  onBack,
  onFind,
  onMore,
}: {
  title: string;
  subtitle: string;
  onBack: () => void;
  onFind?: (() => void) | undefined;
  onMore: () => void;
}) {
  const t = useBaseText();
  return (
    <header className="mobile-table-bar">
      <button type="button" className="mobile-bar-circle" aria-label={t("tables")} onClick={onBack}>
        <ChevronLeft size={20} aria-hidden />
      </button>
      <div className="mobile-bar-heading">
        <h1>{title}</h1>
        <span className="row-count">{subtitle}</span>
      </div>
      <div className="mobile-bar-actions">
        {onFind ? (
          <button
            type="button"
            className="mobile-bar-circle"
            aria-label={t("findRecords")}
            onClick={onFind}
          >
            <Search size={17} aria-hidden />
          </button>
        ) : null}
        <button
          type="button"
          className="mobile-bar-circle"
          aria-label={t("moreActions")}
          onClick={onMore}
        >
          <Ellipsis size={18} aria-hidden />
        </button>
      </div>
    </header>
  );
}

export function TableHeader({
  switcher,
  table,
  compact = false,
  headerUnfocused = false,
  headerHoveredByHost = false,
  onHeaderHover,
  ...actions
}: TableActionMenuProps & {
  switcher: ReactNode;
  table: BaseTable;
  headerUnfocused?: boolean | undefined;
  headerHoveredByHost?: boolean | undefined;
  onHeaderHover?: ((hovered: boolean) => void) | undefined;
}) {
  const [expanded, setExpanded] = useState(false);
  const compactHeaderRef = useRef<HTMLElement | null>(null);
  const leaveTimerRef = useRef<number | null>(null);
  const emittedHoverRef = useRef(false);

  const reportHeaderHover = useEffectEvent((hovered: boolean) => {
    if (emittedHoverRef.current === hovered) return;
    emittedHoverRef.current = hovered;
    onHeaderHover?.(hovered);
  });

  const clearPendingLeave = useEffectEvent(() => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  });

  const clearLocalHover = useEffectEvent(() => {
    clearPendingLeave();
    compactHeaderRef.current?.removeAttribute("data-local-hover");
    reportHeaderHover(false);
  });

  useEffect(() => {
    if (!compact || !headerUnfocused) {
      clearLocalHover();
      return;
    }
    window.addEventListener("blur", clearLocalHover);
    document.documentElement.addEventListener("mouseleave", clearLocalHover);
    return () => {
      window.removeEventListener("blur", clearLocalHover);
      document.documentElement.removeEventListener("mouseleave", clearLocalHover);
      clearLocalHover();
    };
  }, [compact, headerUnfocused]);

  useEffect(() => {
    if (headerHoveredByHost && leaveTimerRef.current !== null) {
      clearLocalHover();
    }
  }, [headerHoveredByHost]);

  const handleCompactPointerEnter = (event: PointerEvent<HTMLElement>) => {
    if (!headerUnfocused) return;
    clearPendingLeave();
    event.currentTarget.setAttribute("data-local-hover", "true");
    reportHeaderHover(true);
  };

  const handleCompactPointerLeave = (event: PointerEvent<HTMLElement>) => {
    if (!headerUnfocused) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const horizontalExit = event.clientY >= 0 && event.clientY < rect.bottom;
    if (!horizontalExit) {
      clearLocalHover();
      return;
    }
    clearPendingLeave();
    leaveTimerRef.current = window.setTimeout(() => {
      leaveTimerRef.current = null;
      clearLocalHover();
    }, 60);
  };

  if (compact) {
    return (
      <header
        ref={compactHeaderRef}
        className="table-header desktop-table-bar"
        onPointerEnter={handleCompactPointerEnter}
        onPointerLeave={handleCompactPointerLeave}
      >
        <h1 className="sr-only">{table.name}</h1>
        <div className="table-header-row">
          {switcher}
          {table.description ? <TableDescriptionInfo description={table.description} /> : null}
          <TableActionsMenu {...actions} compact />
        </div>
      </header>
    );
  }
  return (
    <header className="table-header">
      <h1 className="sr-only">{table.name}</h1>
      <div className="table-header-row">
        {switcher}
        <TableActionsMenu {...actions} />
      </div>
      {table.description ? (
        <button
          type="button"
          className="table-description"
          data-expanded={expanded || undefined}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {table.description}
        </button>
      ) : null}
    </header>
  );
}
