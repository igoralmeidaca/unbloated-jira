import { useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import type { PeriodMode } from "@/hooks/use-work-logs"

export function localDate(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${String(date.getFullYear()).padStart(4, "0")}-${month}-${day}`
}

export function useWorkPeriod() {
  const [mode, setMode] = useState<PeriodMode>("month")
  const [month, setMonth] = useState(() => localDate().slice(0, 7))
  const date = new Date(`${month}-01T00:00:00`)
  return {
    mode,
    setMode,
    period: mode === "month" ? month : month.slice(0, 4),
    label:
      mode === "month"
        ? date.toLocaleDateString(undefined, { month: "long", year: "numeric" })
        : month.slice(0, 4),
    monthName: date.toLocaleDateString(undefined, { month: "long" }),
    move(step: number) {
      const next = new Date(date)
      next.setMonth(next.getMonth() + step * (mode === "month" ? 1 : 12))
      if (next.getFullYear() >= 1 && next.getFullYear() <= 9999) {
        setMonth(localDate(next).slice(0, 7))
      }
    },
  }
}

export function PeriodControls({
  period,
}: {
  period: ReturnType<typeof useWorkPeriod>
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1">
        <Button
          type="button"
          size="icon-sm"
          variant="outline"
          aria-label={`Previous ${period.mode}`}
          onClick={() => period.move(-1)}
        >
          <ChevronLeft data-icon="inline-start" />
        </Button>
        <span
          className="min-w-24 text-center text-sm font-medium whitespace-nowrap"
          aria-live="polite"
        >
          {period.label}
        </span>
        <Button
          type="button"
          size="icon-sm"
          variant="outline"
          aria-label={`Next ${period.mode}`}
          onClick={() => period.move(1)}
        >
          <ChevronRight data-icon="inline-start" />
        </Button>
      </div>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        spacing={0}
        aria-label="Period granularity"
        value={period.mode}
        onValueChange={(value) => {
          if (value === "month" || value === "year") period.setMode(value)
        }}
      >
        <ToggleGroupItem value="month">Month</ToggleGroupItem>
        <ToggleGroupItem value="year">Year</ToggleGroupItem>
      </ToggleGroup>
    </div>
  )
}
