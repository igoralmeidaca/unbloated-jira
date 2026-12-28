import { useQuery } from "@tanstack/react-query"
import { Check, ChevronDown, Pin, Settings } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { Failure, LoadingRows, SearchBox } from "@/components/common"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Separator } from "@/components/ui/separator"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { Spinner } from "@/components/ui/spinner"
import { usePreferences } from "@/hooks/use-preferences"
import { api } from "@/lib/api"
import type { FieldDef, Issue, IssueDetail } from "@/lib/types"
import { cn } from "@/lib/utils"

const secondsFields = new Set([
  "timeoriginalestimate",
  "timespent",
  "timeestimate",
  "aggregatetimeoriginalestimate",
  "aggregatetimespent",
  "aggregatetimeestimate",
])

const fallbackFieldNames: Record<string, string> = {
  timeoriginalestimate: "Original estimate",
  timespent: "Time spent",
  timeestimate: "Remaining estimate",
  aggregatetimeoriginalestimate: "Sum original estimate",
  aggregatetimespent: "Sum time spent",
  aggregatetimeestimate: "Sum remaining estimate",
}

function readNumericField(issue: Issue, fieldId: string): number | undefined {
  const raw = issue.fields[fieldId]
  if (typeof raw === "number" && Number.isFinite(raw)) return raw
  if (typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number(raw)
    if (Number.isFinite(parsed)) return parsed
  }
  const tracking = issue.fields.timetracking as
    | {
        originalEstimateSeconds?: number
        timeSpentSeconds?: number
        remainingEstimateSeconds?: number
      }
    | undefined
  if (tracking && typeof tracking === "object") {
    if (
      fieldId === "timeoriginalestimate" &&
      typeof tracking.originalEstimateSeconds === "number"
    )
      return tracking.originalEstimateSeconds
    if (
      fieldId === "timespent" &&
      typeof tracking.timeSpentSeconds === "number"
    )
      return tracking.timeSpentSeconds
    if (
      fieldId === "timeestimate" &&
      typeof tracking.remainingEstimateSeconds === "number"
    )
      return tracking.remainingEstimateSeconds
  }
  return undefined
}

function formatDuration(seconds: number): string {
  const negative = seconds < 0
  const totalMinutes = Math.round(Math.abs(seconds) / 60)
  if (totalMinutes === 0) return "0m"
  const days = Math.floor(totalMinutes / (8 * 60))
  const hours = Math.floor((totalMinutes % (8 * 60)) / 60)
  const minutes = totalMinutes % 60
  const parts: string[] = []
  if (days > 0) parts.push(`${days}d`)
  if (hours > 0) parts.push(`${hours}h`)
  if (minutes > 0 && days === 0) parts.push(`${minutes}m`)
  return `${negative ? "-" : ""}${parts.join(" ") || "0m"}`
}

function formatNumber(value: number): string {
  const negative = value < 0
  const abs = Math.abs(value)
  const formatted = Number.isInteger(abs)
    ? abs.toLocaleString()
    : abs.toLocaleString(undefined, { maximumFractionDigits: 2 })
  return `${negative ? "-" : ""}${formatted}`
}

function formatMetric(value: number | undefined, isSeconds: boolean): string {
  if (value === undefined) return "—"
  return isSeconds ? formatDuration(value) : formatNumber(value)
}

function FieldSelector({
  label,
  value,
  fields,
  onChange,
}: {
  label: string
  value: string
  fields: FieldDef[]
  onChange: (fieldId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const selected = fields.find((item) => item.id === value)
  const matches = fields.filter((item) =>
    `${item.name} ${item.id}`.toLowerCase().includes(query.trim().toLowerCase())
  )
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (!next) setQuery("")
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className="w-full justify-between"
            aria-label={label}
          >
            <span className="truncate">
              {selected?.name ?? fallbackFieldNames[value] ?? value}
            </span>
            <ChevronDown data-icon="inline-end" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72">
          <div className="flex flex-col gap-2">
            <SearchBox
              autoFocus
              label={`Search ${label.toLowerCase()}`}
              placeholder="Search fields…"
              value={query}
              onChange={setQuery}
            />
            <div className="flex max-h-60 flex-col gap-0.5 overflow-y-auto">
              {matches.length === 0 && (
                <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                  No matching fields.
                </p>
              )}
              {matches.map((item) => {
                const active = item.id === value
                return (
                  <Button
                    key={item.id}
                    type="button"
                    variant={active ? "secondary" : "ghost"}
                    size="sm"
                    className="justify-between font-normal"
                    onClick={() => {
                      onChange(item.id)
                      setOpen(false)
                      setQuery("")
                    }}
                  >
                    <span className="truncate">{item.name}</span>
                    {active && <Check className="shrink-0" />}
                  </Button>
                )
              })}
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </Field>
  )
}

function TimeDonut({
  ratio,
  over,
  percentText,
}: {
  ratio: number
  over: boolean
  percentText: string
}) {
  const radius = 58
  const strokeWidth = 12
  const circumference = 2 * Math.PI * radius
  const clamped = Math.max(0, Math.min(1, ratio))
  const hasBoth = !over && clamped > 0 && clamped < 1
  const gap = hasBoth ? 4 : 0
  const primaryLen = over
    ? circumference
    : Math.max(0, clamped * circumference - gap)
  const restLen = over
    ? 0
    : Math.max(0, (1 - clamped) * circumference - (hasBoth ? gap : 0))
  const primaryColor = over ? "var(--time-over)" : "var(--time-ok)"

  return (
    <div className="relative mx-auto flex size-40 items-center justify-center">
      <svg
        viewBox="0 0 144 144"
        className="size-full -rotate-90"
        role="img"
        aria-label={`${percentText} completed`}
      >
        {restLen > 0 && (
          <circle
            cx="72"
            cy="72"
            r={radius}
            fill="none"
            stroke="var(--time-rest)"
            strokeWidth={strokeWidth}
            strokeDasharray={`${restLen} ${circumference}`}
            strokeDashoffset={
              hasBoth ? -(primaryLen + gap) : 0
            }
          />
        )}
        {primaryLen > 0 && (
          <circle
            cx="72"
            cy="72"
            r={radius}
            fill="none"
            stroke={primaryColor}
            strokeWidth={strokeWidth}
            strokeDasharray={`${primaryLen} ${circumference}`}
            strokeDashoffset={0}
          />
        )}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-2xl leading-none font-semibold tracking-tight tabular-nums">
          {percentText}
        </span>
        <span className="mt-1 text-xs text-muted-foreground">Completed</span>
      </div>
    </div>
  )
}

function TimeTrackingSettings({
  estimateField,
  spentField,
  fields,
  saving,
  onSave,
}: {
  estimateField: string
  spentField: string
  fields: FieldDef[]
  saving: boolean
  onSave: (estimate: string, spent: string) => void
}) {
  const [first, setFirst] = useState(estimateField)
  const [second, setSecond] = useState(spentField)
  const sortedFields = fields.toSorted((a, b) => {
    const rank = (f: FieldDef) =>
      secondsFields.has(f.id)
        ? 0
        : f.schema?.type === "number" || f.schema?.type === "integer"
          ? 1
          : 2
    return rank(a) - rank(b) || a.name.localeCompare(b.name)
  })
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onSave(first, second)
      }}
    >
      <FieldGroup className="gap-4">
        <FieldSelector
          label="First field (estimate)"
          value={first}
          fields={sortedFields}
          onChange={setFirst}
        />
        <FieldSelector
          label="Second field (logged)"
          value={second}
          fields={sortedFields}
          onChange={setSecond}
        />
        <Button type="submit" disabled={saving || !first || !second}>
          {saving && <Spinner data-icon="inline-start" />}
          Save fields
        </Button>
      </FieldGroup>
    </form>
  )
}

export function TimeTracking({
  detail,
  collapsed,
  collapseDisabled,
  onToggleCollapse,
  pinned = true,
  pinDisabled = false,
  onTogglePin,
  className,
}: {
  detail: IssueDetail
  collapsed: boolean
  collapseDisabled: boolean
  onToggleCollapse: () => void
  pinned?: boolean
  pinDisabled?: boolean
  onTogglePin?: () => void
  className?: string
}) {
  const { issue } = detail
  const { preferences, save } = usePreferences()
  const [open, setOpen] = useState(false)
  const fields = useQuery({
    queryKey: ["jira", "fields"],
    queryFn: ({ signal }) =>
      api<FieldDef[]>("/jira/fields", "GET", undefined, signal),
    enabled: open,
  })

  const estimateField =
    preferences.data?.timeTracking?.estimateField || "timeoriginalestimate"
  const spentField =
    preferences.data?.timeTracking?.spentField || "timespent"

  const fieldName = (id: string) =>
    issue.names?.[id] ??
    detail.editmeta.fields?.[id]?.name ??
    fields.data?.find((item) => item.id === id)?.name ??
    fallbackFieldNames[id] ??
    id

  const firstLabel = fieldName(estimateField)
  const secondLabel = fieldName(spentField)

  const firstVal = readNumericField(issue, estimateField)
  const secondVal = readNumericField(issue, spentField)
  const isSeconds =
    secondsFields.has(estimateField) && secondsFields.has(spentField)

  const hasAny = firstVal !== undefined || secondVal !== undefined
  const estimate = firstVal ?? 0
  const spent = secondVal ?? 0
  const remaining = hasAny ? estimate - spent : undefined
  const over = hasAny && (estimate > 0 ? spent > estimate : spent > 0)
  const ratio =
    estimate > 0 ? spent / estimate : spent > 0 ? 1.01 : 0
  const percentText =
    estimate > 0
      ? `${Math.round((spent / estimate) * 100)}%`
      : spent > 0
        ? "100%+"
        : "0%"

  return (
    <section
      aria-labelledby="issue-time-tracking-heading"
      className={cn("min-w-0 rounded-2xl border bg-tray p-1.5", className)}
    >
      <header className="flex min-w-0 items-center justify-between gap-2 px-2 py-1">
        <h2
          id="issue-time-tracking-heading"
          className="min-w-0 text-sm font-semibold"
        >
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="-ml-2 font-semibold aria-expanded:bg-transparent hover:bg-accent"
            aria-expanded={!collapsed}
            aria-controls="issue-time-tracking-body"
            disabled={collapseDisabled}
            onClick={onToggleCollapse}
          >
            Time tracking
            <ChevronDown
              data-icon="inline-end"
              className={cn("transition-transform", collapsed && "-rotate-90")}
            />
          </Button>
        </h2>
        <div className="flex items-center gap-0.5">
          {onTogglePin && (
            <Button
              variant={pinned ? "brandSoft" : "ghost"}
              size="icon-xs"
              aria-label={
                pinned
                  ? "Unpin time tracking card while scrolling"
                  : "Pin time tracking card while scrolling"
              }
              title={pinned ? "Unpin while scrolling" : "Pin while scrolling"}
              aria-pressed={pinned}
              disabled={pinDisabled}
              onClick={onTogglePin}
            >
              <Pin
                className={pinned ? "fill-current" : "text-muted-foreground"}
              />
            </Button>
          )}
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Configure time tracking fields"
                title="Configure time tracking fields"
              >
                <Settings />
              </Button>
            </SheetTrigger>
            <SheetContent className="overflow-y-auto sm:max-w-md">
              <SheetHeader>
                <SheetTitle>Time tracking fields</SheetTitle>
                <SheetDescription>
                  Choose the estimate and logged time fields used to compute
                  remaining time.
                </SheetDescription>
              </SheetHeader>
              <div className="px-4 pb-5">
                {fields.isError && <Failure error={fields.error} />}
                {fields.isPending && <LoadingRows count={3} />}
                {fields.data && (
                  <TimeTrackingSettings
                    key={`${estimateField}:${spentField}`}
                    estimateField={estimateField}
                    spentField={spentField}
                    fields={fields.data}
                    saving={save.isPending}
                    onSave={(nextEstimate, nextSpent) => {
                      save.mutate(
                        {
                          timeTracking: {
                            estimateField: nextEstimate,
                            spentField: nextSpent,
                          },
                        },
                        {
                          onSuccess: () => {
                            toast.success("Time tracking fields saved")
                            setOpen(false)
                          },
                        }
                      )
                    }}
                  />
                )}
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </header>
      <div
        id="issue-time-tracking-body"
        hidden={collapsed}
        className="flex flex-col gap-4 rounded-xl border bg-card p-4"
      >
        <TimeDonut
          ratio={ratio}
          over={over}
          percentText={hasAny ? percentText : "—"}
        />
        <Separator />
        <div className="grid grid-cols-3 divide-x divide-border">
          <div className="flex min-w-0 flex-col gap-1 pr-2">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span
                aria-hidden
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  over ? "bg-time-over" : "bg-time-ok"
                )}
              />
              <span className="truncate" title={firstLabel}>
                {firstLabel}
              </span>
            </span>
            <span className="truncate text-base font-semibold tabular-nums">
              {formatMetric(
                firstVal,
                secondsFields.has(estimateField)
              )}
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-1 px-2">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span
                aria-hidden
                className="size-2 shrink-0 rounded-full bg-time-rest"
              />
              <span className="truncate" title={secondLabel}>
                {secondLabel}
              </span>
            </span>
            <span className="truncate text-base font-semibold tabular-nums">
              {formatMetric(
                secondVal,
                secondsFields.has(spentField)
              )}
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-1 pl-2">
            <span className="truncate text-xs text-muted-foreground">
              Remaining
            </span>
            <span
              className={cn(
                "truncate text-base font-semibold tabular-nums",
                remaining !== undefined && remaining < 0 && "text-destructive"
              )}
            >
              {formatMetric(remaining, isSeconds)}
            </span>
          </div>
        </div>
      </div>
    </section>
  )
}
