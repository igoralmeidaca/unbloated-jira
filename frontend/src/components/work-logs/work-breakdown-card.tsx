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
import { workLogSummaryQuery } from "@/hooks/use-work-logs"
import { formatDuration } from "@/lib/work-colors"
import { ColorDot } from "./classification-fields"
import { PeriodControls, useWorkPeriod } from "./period-controls"
import { SyncTempoDialog } from "./sync-tempo-dialog"

const TicketsChart = lazy(() =>
  import("./tickets-chart").then((module) => ({ default: module.TicketsChart }))
)

const TimePieChart = lazy(() => import("./time-pie-chart"))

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
                      className="h-52 w-full lg:mt-auto"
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
              <div className="flex flex-col gap-3">
                <p className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-muted-foreground">
                  <strong className="text-3xl font-bold tracking-tight text-foreground tabular-nums">
                    {formatDuration(summary.data.totalSeconds)}
                  </strong>
                  <span>
                    across {summary.data.entryCount} synced{" "}
                    {summary.data.entryCount === 1 ? "entry" : "entries"}
                  </span>
                </p>
                {summary.data.entryCount ? (
                  <Suspense
                    fallback={
                      <Skeleton
                        className="h-52 w-full"
                        aria-label="Loading time spent chart"
                      />
                    }
                  >
                    <TimePieChart summary={summary.data} />
                  </Suspense>
                ) : (
                  <Nothing title="No time logged for this period" />
                )}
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
