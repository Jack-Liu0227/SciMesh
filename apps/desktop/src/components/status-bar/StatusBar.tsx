import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import * as Popover from "@radix-ui/react-popover";
import { RefreshCw } from "lucide-react";
import {
  formatTokens,
  totalTokens,
  useUsageStore,
  windowFigure,
  type AgentUsage,
  type SessionSpend,
  type UsageSummary,
} from "@/lib/usage";
import { cn } from "@/lib/cn";
import { isTauri } from "@/lib/tauri";
import { useRuntimeStore } from "@/lib/runtime";
import {
  AwakeSegment,
  HostsSegment,
  PortsSegment,
  ResourceSegment,
} from "./SystemSegments";

/** How often a fresh scan runs while the app is open. Spend moves in minutes,
 *  not seconds, and each scan walks the transcript directory — a tighter loop
 *  would burn disk for a number nobody is watching that closely. */
const REFRESH_INTERVAL_MS = 5 * 60_000;

interface UsageRow {
  key: string;
  label: string;
  usage: AgentUsage;
  sessions: SessionSpend[];
}

/** This release reports the bundled OpenCode runtime's usage. */
function usageRows(summary: UsageSummary | null): UsageRow[] {
  return (summary?.agents ?? []).filter((usage) => usage.agent === "workbench")
    .filter((usage) => windowFigure(usage.today) !== null || windowFigure(usage.week) !== null)
    .map((usage) => ({
      key: "workbench",
      label: "OpenCode",
      usage,
      sessions: summary?.sessions ?? [],
    }));
}

/** OpenCode totals on one line, with session accounting in the popover. */
function UsageSegment({ rows }: { rows: UsageRow[] }) {
  const { t } = useTranslation("nav");
  const refresh = useUsageStore((s) => s.refresh);
  const loading = useUsageStore((s) => s.loading);
  const onBar = rows.filter((row) => row.usage && rowFigure(row.usage));

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={t("status.usage.title")}
          className="inline-flex items-center gap-2.5 rounded px-1 py-0.5 text-muted hover:bg-surface-2 hover:text-text"
        >
          {/* Nothing selected to show: still a way into the popover. */}
          {onBar.length === 0 && <span className="text-[11px]">{t("status.usage.title")}</span>}
          {onBar.map((row, index) => (
            <span key={row.key} className="inline-flex items-center gap-1.5">
              {index > 0 && <span className="text-muted/40">·</span>}
              <span className="text-[11px]">{row.label}</span>
              <CollapsedMetric row={row} />
            </span>
          ))}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          // eslint-disable-next-line i18next/no-literal-string -- Radix placement, not UI copy
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={8}
          className="z-50 w-[360px] overflow-hidden rounded-card border border-border bg-surface text-text shadow-pop"
        >
          <div className="flex items-center justify-between px-3.5 pb-2 pt-3">
            <span className="text-[13px] font-semibold">{t("status.usage.title")}</span>
            <button
              type="button"
              onClick={() => void refresh()}
              aria-label={t("status.usage.refresh")}
              title={t("status.usage.refresh")}
              className="rounded p-0.5 text-muted hover:bg-surface-2 hover:text-text"
            >
              <RefreshCw size={12} strokeWidth={1.5} className={cn(loading && "animate-spin")} />
            </button>
          </div>
          <div className="border-t border-faint" />
          {rows.map((row) => (
            <UsageRosterRow key={row.key} row={row} />
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Today's spend, else the week's: a quiet morning must not read as "$0". */
function rowFigure(usage: AgentUsage): string | null {
  return windowFigure(usage.today) ?? windowFigure(usage.week);
}

/** What a row shows on the bar itself: a meter for its tightest window,
 *  otherwise the figure it spent. */
function CollapsedMetric({ row }: { row: UsageRow }) {
  return <span className="text-[11px] tabular-nums text-text/70">{rowFigure(row.usage)}</span>;
}

/** How many conversations are worth naming before the popover becomes a list.
 *  The rest are folded into the row above them, which already totals them. */
const SESSION_ROWS = 5;

/** One runtime's totals and its recorded session spend. */
function UsageRosterRow({ row }: { row: UsageRow }) {
  return (
    <div className="flex flex-col gap-1 border-b border-faint px-3.5 py-2.5 last:border-b-0">
      <div className="text-[13px] font-medium">{row.label}</div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
        <SpendMetrics usage={row.usage} />
      </div>
      {row.sessions.length > 0 && (
        <div className="mt-0.5 flex flex-col gap-0.5">
          {row.sessions.slice(0, SESSION_ROWS).map((spend) => <SessionRow key={spend.sessionId} spend={spend} />)}
        </div>
      )}
    </div>
  );
}

/**
 * The window's bottom strip: a 24px bar of quiet segments, each highlighting on
 * hover and opening a small popover on click.
 *
 * This is Orca's status bar (`StatusBarSurface` / `UsageRosterPanel`), not a
 * panel of our own. The rule it encodes is that ambient numbers belong on ONE
 * line at the edge of the window and their detail belongs behind a click — a
 * sidebar block listing every figure at once costs permanent space for
 * something read occasionally.
 */
export function StatusBar() {
  const summary = useUsageStore((s) => s.summary);
  const refresh = useUsageStore((s) => s.refresh);

  // Scan on mount, on a slow timer, and whenever the window is focused again —
  // the agent that spent the tokens usually ran while this window was in the
  // background, so a return to it is exactly when the figure is stale.
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_INTERVAL_MS);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  const rows = usageRows(summary);
  // Nothing to say and no machine to report on (the web gateway): the bar takes
  // no space at all rather than drawing an empty 24px strip.
  if (rows.length === 0 && !isTauri) return null;

  return (
    <div className="flex h-6 min-h-[24px] shrink-0 select-none items-center gap-4 border-t border-border bg-surface px-3 text-xs">
      {rows.length > 0 && <UsageSegment rows={rows} />}
      {/* What the machine is doing, on the right — Orca's arrangement: spend on
          the left, the machine on the right, and nothing in between. */}
      <div className="ml-auto flex items-center gap-3">
        <AwakeSegment />
        <ResourceSegment />
        <PortsSegment />
        <HostsSegment />
      </div>
    </div>
  );
}

function SpendMetrics({ usage }: { usage: AgentUsage }) {
  const { t } = useTranslation("nav");
  const today = windowFigure(usage.today);
  const week = windowFigure(usage.week);
  return (
    <>
      {today && <Metric label={t("status.usage.today")} value={today} />}
      {week && <Metric label={t("status.usage.days7")} value={week} />}
      <Metric label={t("status.usage.tokens")} value={formatTokens(totalTokens(usage.week))} />
    </>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <span className="text-[10px] text-muted">{label}</span>
      <span className="tabular-nums text-text/70">{value}</span>
    </span>
  );
}

/** One conversation's line: what it is called, and what it cost. */
function SessionRow({ spend }: { spend: SessionSpend }) {
  const title = useRuntimeStore(
    (s) => s.sessions.find((session) => session.id === spend.sessionId)?.title,
  );
  const figure = windowFigure(spend.week);
  if (!figure) return null;
  return (
    <div className="flex items-baseline gap-2 pl-0.5 text-[11px]">
      <span className="min-w-0 flex-1 truncate text-muted">{title ?? spend.sessionId}</span>
      <span className="shrink-0 tabular-nums text-text/70">{figure}</span>
    </div>
  );
}
