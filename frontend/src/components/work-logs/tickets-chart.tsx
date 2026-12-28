import { Bar, BarChart, CartesianGrid, Rectangle, XAxis, YAxis } from "recharts"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import type { PeriodMode, WorkLogSummary } from "@/hooks/use-work-logs"
import { resolveWorkColor } from "@/lib/work-colors"

export function TicketsChart({
  summary,
  mode,
  period,
}: {
  summary: WorkLogSummary
  mode: PeriodMode
  period: string
}) {
  const series = summary.byClassification.map((item, index) => ({
    ...item,
    key: `classification-${index}`,
  }))
  const config: ChartConfig = Object.fromEntries(
    series.map((item) => [
      item.key,
      { label: item.name, color: resolveWorkColor(item.color) },
    ])
  )
  const shortMonth = new Intl.DateTimeFormat(undefined, {
    month: "short",
    timeZone: "UTC",
  })
  const tooltipDate = new Intl.DateTimeFormat(undefined, {
    ...(mode === "month"
      ? { month: "short", day: "numeric" }
      : { month: "long" }),
    timeZone: "UTC",
  })
  const chartData = summary.buckets.map(({ bucket, byClassification }) => {
    const visible = series.filter((item) => byClassification[item.id] > 0)
    const date = new Date(
      mode === "month"
        ? `${period}-${bucket}T00:00:00Z`
        : `${period}-${bucket}-01T00:00:00Z`
    )
    return {
      label:
        mode === "month" ? String(Number(bucket)) : shortMonth.format(date),
      tooltipLabel: tooltipDate.format(date),
      bottom: visible[0]?.key,
      top: visible.at(-1)?.key,
      ...Object.fromEntries(
        visible.map((item) => [item.key, byClassification[item.id]])
      ),
    }
  })
  return (
    <ChartContainer config={config} className="h-60 w-full">
      <BarChart
        accessibilityLayer
        data={chartData}
        barGap={0}
        barCategoryGap="25%"
        margin={{ top: 5, right: 4, left: 0, bottom: 0 }}
      >
        <CartesianGrid
          vertical={false}
          stroke="var(--border)"
          strokeDasharray="3 4"
        />
        <XAxis
          dataKey="label"
          axisLine={false}
          tickLine={false}
          tickMargin={7}
          minTickGap={2}
          interval={mode === "year" ? 0 : "preserveStartEnd"}
        />
        <YAxis
          axisLine={false}
          tickLine={false}
          allowDecimals={false}
          width={30}
          tickCount={5}
        />
        <ChartTooltip
          content={({ active, payload, label }) => (
            <ChartTooltipContent
              active={active}
              payload={payload.toReversed()}
              label={label}
              labelFormatter={(label, items) =>
                items?.[0]?.payload?.tooltipLabel ?? label
              }
              footer={
                <div className="mt-1 flex items-center justify-between gap-4 border-t pt-1.5 font-medium text-foreground">
                  <span>Total</span>
                  <span className="font-mono font-medium tabular-nums">
                    {payload
                      .reduce((sum, item) => sum + Number(item.value ?? 0), 0)
                      .toLocaleString()}
                  </span>
                </div>
              }
            />
          )}
        />
        {series.map((item) => (
          <Bar
            key={item.key}
            dataKey={item.key}
            stackId="tickets"
            fill={resolveWorkColor(item.color)}
            maxBarSize={24}
            isAnimationActive={false}
            shape={({ x, y, width, height, fill, originalDataIndex }) => {
              if (!height || height <= 0) return null
              const bucket = chartData[originalDataIndex]
              const top = bucket?.top === item.key ? 4 : 0
              const bottom = bucket?.bottom === item.key ? 4 : 0
              // Snap shared boundaries to pixels so subpixel antialiasing cannot reveal the grid.
              const topPixel = Math.round(y)
              return (
                <Rectangle
                  x={x}
                  y={topPixel}
                  width={width}
                  height={Math.round(y + height) - topPixel}
                  fill={fill}
                  radius={[top, top, bottom, bottom]}
                />
              )
            }}
          />
        ))}
      </BarChart>
    </ChartContainer>
  )
}
