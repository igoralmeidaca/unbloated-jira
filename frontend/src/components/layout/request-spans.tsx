import {
  Activity,
  ChevronRight,
  Cloud,
  Cpu,
  Database,
  Globe,
  Trash2,
} from "lucide-react"
import { useMemo, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Separator } from "@/components/ui/separator"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"
import {
  useRequestSpans,
  type BackendSpan,
  type RequestTrace,
} from "@/lib/trace"
import { cn } from "@/lib/utils"

const BURST_GAP_MS = 500

function formatMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0 ms"
  if (ms < 10) return `${ms.toFixed(1)} ms`
  return `${Math.round(ms)} ms`
}

function formatBytes(bytes?: number): string | null {
  if (!bytes || bytes <= 0) return null
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

function mergedSpanDuration(spans: BackendSpan[]): number {
  if (spans.length === 0) return 0
  const intervals = spans
    .map((span) => [span.startMs, span.startMs + Math.max(0, span.durationMs)])
    .sort((a, b) => a[0] - b[0])
  let total = 0
  let [curStart, curEnd] = intervals[0]
  for (let i = 1; i < intervals.length; i++) {
    const [nextStart, nextEnd] = intervals[i]
    if (nextStart <= curEnd) {
      curEnd = Math.max(curEnd, nextEnd)
    } else {
      total += curEnd - curStart
      curStart = nextStart
      curEnd = nextEnd
    }
  }
  return total + (curEnd - curStart)
}

interface TraceBreakdown {
  jiraMs: number
  goMs: number
  networkMs: number
}

function breakdownForRequest(trace: RequestTrace): TraceBreakdown {
  const jiraSpans = trace.spans.filter((span) => span.kind === "jira")
  const backendMs = trace.backendMs
  if (backendMs === undefined) {
    return { jiraMs: 0, goMs: 0, networkMs: trace.durationMs }
  }
  const jiraMs = Math.min(backendMs, mergedSpanDuration(jiraSpans))
  const goMs = Math.max(0, backendMs - jiraMs)
  const networkMs = Math.max(0, trace.durationMs - backendMs)
  return { jiraMs, goMs, networkMs }
}

interface TraceBurst {
  id: string
  originMs: number
  wallMs: number
  slowestId: string
  traces: RequestTrace[]
}

function groupIntoBursts(traces: RequestTrace[]): TraceBurst[] {
  if (traces.length === 0) return []
  const sorted = [...traces].sort((a, b) => a.startedAt - b.startedAt)
  const raw: { originMs: number; endMs: number; items: RequestTrace[] }[] = []

  for (const trace of sorted) {
    const end = trace.startedAt + Math.max(0, trace.durationMs)
    const current = raw[raw.length - 1]
    if (current && trace.startedAt <= current.endMs + BURST_GAP_MS) {
      current.endMs = Math.max(current.endMs, end)
      current.items.push(trace)
    } else {
      raw.push({ originMs: trace.startedAt, endMs: end, items: [trace] })
    }
  }

  return raw.map((group, index) => {
    let slowest = group.items[0]
    for (const item of group.items) {
      if (item.durationMs > slowest.durationMs) slowest = item
    }
    return {
      id: `burst-${index}`,
      originMs: group.originMs,
      wallMs: Math.max(0, group.endMs - group.originMs),
      slowestId: group.items.length > 1 ? slowest.id : "",
      traces: group.items,
    }
  })
}

function SpanBar({
  startMs,
  durationMs,
  totalMs,
  tone,
}: {
  startMs: number
  durationMs: number
  totalMs: number
  tone: "brand" | "blue" | "green" | "amber" | "muted" | "destructive"
}) {
  const safeTotal = Math.max(totalMs, 1)
  const leftPct = Math.min(98, Math.max(0, (startMs / safeTotal) * 100))
  const rawWidthPct = (Math.max(0, durationMs) / safeTotal) * 100
  const widthPct = Math.min(100 - leftPct, Math.max(1.5, rawWidthPct))

  const barTone = {
    brand: "bg-brand",
    blue: "bg-blue",
    green: "bg-green",
    amber: "bg-amber",
    muted: "bg-muted-foreground/40",
    destructive: "bg-destructive",
  }[tone]

  return (
    <div className="relative h-2.5 w-20 shrink-0 overflow-hidden rounded-full bg-track sm:w-28">
      <div
        className={cn("absolute inset-y-0 rounded-full", barTone)}
        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
      />
    </div>
  )
}

function RequestSpanRow({
  trace,
  originMs,
  wallMs,
  isSlowest,
  defaultOpen,
}: {
  trace: RequestTrace
  originMs: number
  wallMs: number
  isSlowest: boolean
  defaultOpen: boolean
}) {
  const offsetMs = Math.max(0, trace.startedAt - originMs)
  const breakdown = breakdownForRequest(trace)
  const status = trace.ok ? "default" : "error"

  return (
    <TraceCollapsible defaultOpen={defaultOpen}>
      <TraceCollapsibleTrigger>
        <TraceLine status={status} className="gap-2">
          <TraceIcon>
            <ChevronRight className="transition-transform group-data-[state=open]/trace-trigger:rotate-90" />
          </TraceIcon>
          <span className="shrink-0 font-mono text-[11px] font-semibold text-muted-foreground">
            {trace.method}
          </span>
          <TraceTitle className="font-mono text-xs" title={trace.path}>
            {trace.path}
          </TraceTitle>
          {!trace.ok && (
            <Badge variant="red">{trace.status || "ERR"}</Badge>
          )}
          {isSlowest && trace.ok && (
            <Badge variant="violet">Slowest</Badge>
          )}
          <SpanBar
            startMs={offsetMs}
            durationMs={trace.durationMs}
            totalMs={wallMs}
            tone={trace.ok ? "brand" : "destructive"}
          />
          <TraceDescription className="w-16 text-right font-medium text-foreground">
            {formatMs(trace.durationMs)}
          </TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>

      <TraceCollapsibleContent>
        <Trace>
          {trace.spans.map((span, index) => {
            const bytes = formatBytes(span.bytes)
            const isCache = span.kind === "cache"
            const isError = Boolean(span.error) || (span.status ?? 200) >= 400
            const tone = isError
              ? "destructive"
              : isCache
                ? span.hit
                  ? "green"
                  : "amber"
                : "blue"
            return (
              <TraceLine
                key={`${trace.id}-span-${index}`}
                status={isError ? "error" : "default"}
              >
                <TraceIcon>
                  {isCache ? <Database /> : <Cloud />}
                </TraceIcon>
                <TraceTitle
                  className="font-mono text-[11px] font-normal"
                  title={span.name}
                >
                  {span.name}
                </TraceTitle>
                {isCache && span.hit !== undefined && (
                  <Badge variant={span.hit ? "green" : "amber"}>
                    {span.hit ? "HIT" : "MISS"}
                  </Badge>
                )}
                {!isCache && (span.status || bytes) && (
                  <Badge variant={isError ? "red" : "gray"}>
                    {[span.status, bytes].filter(Boolean).join(" · ")}
                  </Badge>
                )}
                <SpanBar
                  startMs={offsetMs + span.startMs}
                  durationMs={span.durationMs}
                  totalMs={wallMs}
                  tone={tone}
                />
                <TraceDescription className="w-16 text-right">
                  {formatMs(span.durationMs)}
                </TraceDescription>
              </TraceLine>
            )
          })}

          {trace.backendMs !== undefined && (
            <TraceLine>
              <TraceIcon>
                <Cpu />
              </TraceIcon>
              <TraceTitle className="text-[11px] font-normal text-muted-foreground">
                Go handler &amp; JSON
              </TraceTitle>
              <SpanBar
                startMs={offsetMs}
                durationMs={breakdown.goMs}
                totalMs={wallMs}
                tone="brand"
              />
              <TraceDescription className="w-16 text-right">
                {formatMs(breakdown.goMs)}
              </TraceDescription>
            </TraceLine>
          )}

          <TraceLine>
            <TraceIcon>
              <Globe />
            </TraceIcon>
            <TraceTitle
              className="text-[11px] font-normal text-muted-foreground"
              title={
                trace.parseMs && trace.parseMs >= 0.2
                  ? `Network & parse (${formatMs(trace.parseMs)} parse)`
                  : "Network & browser parse"
              }
            >
              {trace.parseMs && trace.parseMs >= 0.2
                ? `Network & parse (${formatMs(trace.parseMs)} parse)`
                : "Network & browser parse"}
            </TraceTitle>
            <SpanBar
              startMs={offsetMs + (trace.backendMs ?? 0)}
              durationMs={breakdown.networkMs}
              totalMs={wallMs}
              tone="muted"
            />
            <TraceDescription className="w-16 text-right">
              {formatMs(breakdown.networkMs)}
            </TraceDescription>
          </TraceLine>

          {trace.error && (
            <TraceLine status="error">
              <TraceTitle
                className="text-[11px] font-normal"
                title={trace.error}
              >
                {trace.error}
              </TraceTitle>
            </TraceLine>
          )}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

export function RequestSpansMenu() {
  const { enabled, route, traces, clear } = useRequestSpans()
  const [open, setOpen] = useState(false)

  const summary = useMemo(() => {
    const bursts = groupIntoBursts(traces)
    if (bursts.length === 0) {
      return {
        bursts,
        pageLoadMs: 0,
        activeMs: 0,
        hasError: false,
        jiraPct: 0,
        goPct: 0,
        networkPct: 0,
      }
    }

    let hasError = false
    let jiraMs = 0
    let goMs = 0
    let networkMs = 0

    for (const trace of traces) {
      if (!trace.ok) hasError = true
      const part = breakdownForRequest(trace)
      jiraMs += part.jiraMs
      goMs += part.goMs
      networkMs += part.networkMs
    }

    const activeMs = bursts.reduce((acc, burst) => acc + burst.wallMs, 0)
    const sum = Math.max(jiraMs + goMs + networkMs, 0.01)
    const jiraPct = Math.round((jiraMs / sum) * 100)
    const goPct = Math.round((goMs / sum) * 100)
    const networkPct = Math.max(0, 100 - jiraPct - goPct)

    return {
      bursts,
      pageLoadMs: bursts[0].wallMs,
      activeMs,
      hasError,
      jiraPct,
      goPct,
      networkPct,
    }
  }, [traces])

  if (!enabled) return null

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label="Open request spans"
          className="font-mono tabular-nums"
        >
          <Activity
            data-icon="inline-start"
            className={cn(
              summary.hasError ? "text-destructive" : "text-brand"
            )}
          />
          <span>
            {traces.length > 0 ? formatMs(summary.pageLoadMs) : "Spans"}
          </span>
        </Button>
      </SheetTrigger>

      <SheetContent
        side="right"
        className="w-full gap-0 p-0 data-[side=right]:sm:max-w-2xl"
      >
        <SheetHeader className="border-b pr-14">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SheetTitle>Request spans</SheetTitle>
              <Badge variant="green">Tracing on</Badge>
            </div>
            {traces.length > 0 && (
              <Button variant="ghost" size="sm" onClick={clear}>
                <Trash2 data-icon="inline-start" />
                Clear
              </Button>
            )}
          </div>
          <SheetDescription className="truncate font-mono text-xs tabular-nums">
            {route} · {traces.length}{" "}
            {traces.length === 1 ? "request" : "requests"}
            {traces.length > 0 &&
              ` · ${formatMs(summary.pageLoadMs)} page load`}
            {summary.bursts.length > 1 &&
              ` · ${formatMs(summary.activeMs)} active`}
          </SheetDescription>
        </SheetHeader>

        {traces.length === 0 ? (
          <Empty className="p-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Activity />
              </EmptyMedia>
              <EmptyTitle>No request spans yet</EmptyTitle>
              <EmptyDescription>
                Interact with this page or reload to capture API, Jira Cloud,
                and cache timings. Spans clear automatically when you move to
                another page.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex flex-col gap-2.5 border-b px-6 py-4">
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-track">
                {summary.jiraPct > 0 && (
                  <div
                    className="h-full bg-blue"
                    style={{ width: `${summary.jiraPct}%` }}
                  />
                )}
                {summary.goPct > 0 && (
                  <div
                    className="h-full bg-brand"
                    style={{ width: `${summary.goPct}%` }}
                  />
                )}
                {summary.networkPct > 0 && (
                  <div
                    className="h-full bg-muted-foreground/40"
                    style={{ width: `${summary.networkPct}%` }}
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-blue" />
                  Jira API{" "}
                  <span className="font-mono tabular-nums text-foreground">
                    {summary.jiraPct}%
                  </span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-brand" />
                  Go backend{" "}
                  <span className="font-mono tabular-nums text-foreground">
                    {summary.goPct}%
                  </span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-muted-foreground/40" />
                  Network &amp; parse{" "}
                  <span className="font-mono tabular-nums text-foreground">
                    {summary.networkPct}%
                  </span>
                </span>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
              <div className="flex min-w-0 flex-col gap-4 p-4">
                {summary.bursts.map((burst, burstIndex) => (
                  <div key={burst.id} className="flex min-w-0 flex-col gap-2">
                    {burstIndex > 0 && <Separator />}
                    <div className="flex min-w-0 items-center justify-between gap-2 px-2 font-mono text-[11px] tabular-nums text-muted-foreground">
                      <span className="truncate">
                        {burstIndex === 0
                          ? "Page load"
                          : `Follow-up #${burstIndex}`}
                      </span>
                      <div className="flex shrink-0 items-center gap-2">
                        <div className="flex w-20 justify-between sm:w-28">
                          <span>0 ms</span>
                          <span>{formatMs(burst.wallMs)}</span>
                        </div>
                        <span className="w-16 text-right">Duration</span>
                      </div>
                    </div>
                    <Trace>
                      {burst.traces.map((trace) => (
                        <RequestSpanRow
                          key={trace.id}
                          trace={trace}
                          originMs={burst.originMs}
                          wallMs={burst.wallMs}
                          isSlowest={trace.id === burst.slowestId}
                          defaultOpen={
                            burst.traces.length === 1 ||
                            trace.id === burst.slowestId
                          }
                        />
                      ))}
                    </Trace>
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t px-6 py-3 text-xs text-muted-foreground">
              Hover prefetches are excluded. Spans clear automatically when you
              navigate to another page.
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
