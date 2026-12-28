import { useQuery } from "@tanstack/react-query"
import { Link } from "react-router-dom"
import { ArrowRight } from "lucide-react"
import { lazy, Suspense } from "react"
import { Failure, Nothing } from "@/components/common"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { workLogSummaryQuery, type WorkLogSummary } from "@/hooks/use-work-logs"
import {
  formatDuration,
  needsDarkWorkColorLabel,
  resolveWorkColor,
} from "@/lib/work-colors"
import { cn } from "@/lib/utils"
import { ColorDot } from "./classification-fields"
import { PeriodControls, useWorkPeriod } from "./period-controls"
import { SyncTempoDialog } from "./sync-tempo-dialog"

const TicketsChart = lazy(() =>
  import("./tickets-chart").then((module) => ({ default: module.TicketsChart }))
)

export function WorkBreakdownCard() {
  const period = useWorkPeriod()
  const summary = useQuery(workLogSummaryQuery(period.mode, period.period))
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle>Work breakdown</CardTitle>
          <CardDescription>{period.label}</CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodControls period={period} />
          <SyncTempoDialog />
        </div>
      </CardHeader>
      <CardContent>
        {summary.isPending && (
          <Skeleton
            className="h-52 w-full"
            aria-label="Loading work breakdown"
          />
        )}
        {summary.isError && (
          <Failure
            error={summary.error}
            title="Couldn’t load the work breakdown"
          />
        )}
        {summary.data && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_auto_minmax(0,2fr)]">
            <section
              aria-label="Tickets"
              className="flex min-w-0 flex-col gap-3"
            >
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <h2 className="font-semibold">Tickets</h2>
                  <Badge variant="secondary">
                    {summary.data.distinctTicketCount}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  Unique tickets by classification each{" "}
                  {period.mode === "month" ? "day" : "month"}
                </p>
              </div>
              {summary.data.entryCount ? (
                <Suspense
                  fallback={
                    <Skeleton
                      className="h-44 w-full"
                      aria-label="Loading tickets chart"
                    />
                  }
                >
                  <TicketsChart
                    summary={summary.data}
                    mode={period.mode}
                    period={period.period}
                  />
                </Suspense>
              ) : (
                <Nothing title="No tickets for this period" />
              )}
            </section>
            <Separator
              orientation="vertical"
              className="hidden self-stretch lg:block"
            />
            <Separator className="lg:hidden" />
            <section
              aria-label="Time spent"
              className="flex min-w-0 flex-col gap-3"
            >
              <div className="flex flex-col gap-1">
                <h2 className="font-semibold">Time spent</h2>
                <p className="text-sm text-muted-foreground">
                  Total hours logged in{" "}
                  {period.mode === "month" ? period.monthName : period.label}
                </p>
              </div>
              <div className="flex flex-col gap-3 lg:flex-1 lg:justify-center">
                <p className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-muted-foreground">
                  <strong className="text-3xl font-bold tracking-tight text-foreground tabular-nums">
                    {formatDuration(summary.data.totalSeconds)}
                  </strong>
                  <span>
                    across {summary.data.entryCount} synced{" "}
                    {summary.data.entryCount === 1 ? "entry" : "entries"}
                  </span>
                </p>
                <TimeBar summary={summary.data} />
              </div>
            </section>
          </div>
        )}
      </CardContent>
      <CardFooter className="justify-between gap-2 border-t">
        <ul
          className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground"
          aria-label="Classification legend"
        >
          {summary.data?.byClassification.map((item) => (
            <li key={item.id} className="flex items-center gap-1.5">
              <ColorDot color={item.color} /> {item.name}
            </li>
          ))}
        </ul>
        <Button asChild size="sm" variant="link" className="ml-auto shrink-0">
          <Link to="/work-logs">
            View all work logs <ArrowRight data-icon="inline-end" />
          </Link>
        </Button>
      </CardFooter>
    </Card>
  )
}

function TimeBar({ summary }: { summary: WorkLogSummary }) {
  if (!summary.entryCount)
    return <div className="h-10 rounded-lg bg-muted" aria-hidden="true" />
  const percent = new Intl.NumberFormat(undefined, {
    style: "percent",
    maximumFractionDigits: 1,
  })
  return (
    <div
      className="flex h-10 gap-0.5 overflow-hidden rounded-lg bg-card"
      aria-label="Time spent by classification"
    >
      {summary.byClassification.map((item) => {
        const label = percent.format(item.percentage / 100)
        const details = `${item.name}, ${formatDuration(item.seconds)}, ${label}, ${item.entryCount} ${item.entryCount === 1 ? "entry" : "entries"}`
        return (
          <Tooltip key={item.id}>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={details}
                className="@container grid min-w-0 place-items-center overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                style={{
                  backgroundColor: resolveWorkColor(item.color),
                  flex: `${item.seconds} 1 0px`,
                }}
              >
                <span
                  className={cn(
                    "hidden text-center text-xs font-semibold whitespace-nowrap @min-[3rem]:block",
                    needsDarkWorkColorLabel(item.color)
                      ? "text-black"
                      : "text-white"
                  )}
                >
                  {label}
                </span>
              </button>
            </TooltipTrigger>
            <TooltipContent>{details}</TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}
