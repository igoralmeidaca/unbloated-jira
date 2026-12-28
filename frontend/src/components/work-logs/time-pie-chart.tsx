import { Pie, PieChart, useChartHeight, useChartWidth } from "recharts"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import type { WorkLogSummary } from "@/hooks/use-work-logs"
import { formatDuration, resolveWorkColor } from "@/lib/work-colors"

const formatPercentage = new Intl.NumberFormat(undefined, {
  style: "percent",
  maximumFractionDigits: 1,
})

export default function TimePieChart({ summary }: { summary: WorkLogSummary }) {
  const data = summary.byClassification
    .filter((item) => item.seconds > 0)
    .map((item, index) => ({
      name: item.name,
      classification: `classification-${index}`,
      seconds: item.seconds,
      fill: resolveWorkColor(item.color),
    }))
  const config: ChartConfig = Object.fromEntries(
    data.map(({ classification, name, fill }) => [
      classification,
      { label: name, color: fill },
    ])
  )
  return (
    <ChartContainer
      config={config}
      className="h-60 w-full"
      aria-label="Time spent by classification"
    >
      <PieChart
        accessibilityLayer
        margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
      >
        <ChartTooltip
          content={
            <ChartTooltipContent
              hideLabel
              nameKey="classification"
              valueFormatter={(value) => formatDuration(Number(value))}
            />
          }
        />
        <TimeSlices data={data} />
      </PieChart>
    </ChartContainer>
  )
}

type TimeSlice = {
  name: string
  classification: string
  seconds: number
  fill: string
}

function TimeSlices({ data }: { data: TimeSlice[] }) {
  const width = useChartWidth()
  const height = useChartHeight()
  if (!width || !height || !data.length) return null

  const cx = width / 2
  const cy = height / 2
  const radius = Math.max(0, Math.min(height * 0.37, cx - 64))
  const labels = layoutSliceLabels(data, cx, cy, radius)

  return (
    <Pie
      data={data}
      dataKey="seconds"
      nameKey="name"
      cx={cx}
      cy={cy}
      startAngle={90}
      endAngle={-270}
      outerRadius={radius}
      stroke="var(--card)"
      strokeWidth={1}
      isAnimationActive={false}
      label={({ index }) => {
        const label = labels[index]
        const slice = data[index]
        if (!label || !slice) return <g />

        return (
          <text
            x={label.lineX + 4 * label.direction}
            y={label.y}
            textAnchor={label.direction === 1 ? "start" : "end"}
            dominantBaseline="central"
            fill="var(--foreground)"
            className="text-xs tabular-nums"
          >
            {label.text}
          </text>
        )
      }}
      labelLine={({ index }: { index: number }) => {
        const label = labels[index]
        const slice = data[index]
        if (!label || !slice) return <g />

        return (
          <polyline
            points={`${label.edgeX},${label.edgeY} ${label.elbowX},${label.elbowY} ${label.lineX - 4 * label.direction},${label.y} ${label.lineX},${label.y}`}
            stroke={slice.fill}
            fill="none"
          />
        )
      }}
    />
  )
}

function layoutSliceLabels(
  data: TimeSlice[],
  cx: number,
  cy: number,
  radius: number
) {
  const total = data.reduce((seconds, item) => seconds + item.seconds, 0)
  let start = -Math.PI / 2
  const labels = data.map((item) => {
    const fraction = item.seconds / total
    const sweep = fraction * 2 * Math.PI
    const angle = start + sweep / 2
    start += sweep
    const x = Math.cos(angle)
    const y = Math.sin(angle)
    const direction = x < 0 ? -1 : 1
    return {
      direction,
      text: formatPercentage.format(fraction),
      edgeX: cx + radius * x,
      edgeY: cy + radius * y,
      elbowX: cx + (radius + 8) * x,
      elbowY: cy + (radius + 8) * y,
      lineX: cx + (radius + 16) * direction,
      y: cy + (radius + 16) * y,
    }
  })

  // Keep clustered small slices legible by spacing labels independently on each side.
  for (const direction of [-1, 1]) {
    const side = labels
      .filter((label) => label.direction === direction)
      .sort((a, b) => a.y - b.y)
    const top = 10
    const bottom = 2 * cy - 10
    const gap = Math.min(16, (bottom - top) / Math.max(1, side.length - 1))
    side.forEach((label, index) => {
      label.y = Math.max(label.y, index ? side[index - 1].y + gap : top)
    })
    for (let index = side.length - 1; index >= 0; index--) {
      const limit = index === side.length - 1 ? bottom : side[index + 1].y - gap
      side[index].y = Math.min(side[index].y, limit)
    }
  }
  return labels
}
