import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  Circle,
  CircleDot,
  Minus,
  ChevronsUpDown,
  Settings,
} from "lucide-react"
import { Fragment, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { usePreferences } from "@/hooks/use-preferences"
import {
  ColumnsPicker,
  columnLabels,
  defaultOrder,
  defaultWidths,
  type ColumnID,
} from "./table-columns"
import {
  IssueTypeBadge,
  priorityRank,
  statusTone,
  toneText,
  type Tone,
} from "./issue-tones"
import { Nothing, SearchBox, UserAvatar } from "@/components/common"
import { detailQuery, transitionQuery, useTransition } from "@/hooks/use-data"
import type { Issue, JiraUser, Status, Transition } from "@/lib/types"
import { cn, relativeTime } from "@/lib/utils"

import { hasTransitionFields, TransitionFields } from "./transition-fields"

function StatusIcon({
  status,
  useJiraIcon,
}: {
  status?: Status
  useJiraIcon?: boolean
}) {
  const tone = statusTone(status?.name, status?.statusCategory)
  const [failedUrl, setFailedUrl] = useState<string>()
  const iconUrl = status?.iconUrl
  if (useJiraIcon && iconUrl?.startsWith("https://") && failedUrl !== iconUrl) {
    return (
      <img
        src={`/api/jira/avatar?url=${encodeURIComponent(iconUrl)}`}
        alt=""
        data-icon="inline-start"
        className="size-3 shrink-0 object-contain"
        onError={() => setFailedUrl(iconUrl)}
      />
    )
  }
  const Icon =
    tone === "green" ? CheckCircle2 : tone === "gray" ? Circle : CircleDot
  return (
    <Icon data-icon="inline-start" className={cn("shrink-0", toneText[tone])} />
  )
}

export function StatusBadge({
  status,
  compact,
}: {
  status?: Status
  compact?: boolean
}) {
  const tone = statusTone(status?.name, status?.statusCategory)
  const name = status?.name ?? "No status"
  return (
    <Badge
      variant={tone}
      className={cn("max-w-full", compact && "min-w-0 shrink justify-start")}
    >
      <StatusIcon status={status} useJiraIcon={compact} />
      <span className="min-w-0 truncate" title={name}>
        {name}
      </span>
    </Badge>
  )
}

export function StatusMenu({
  issue,
  transitions,
  compact = false,
}: {
  issue: Issue
  transitions?: Transition[]
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  const change = useTransition()
  const [required, setRequired] = useState<Transition>()
  const query = useQuery({
    ...transitionQuery(issue.key),
    enabled: open && transitions === undefined,
  })
  const available = transitions ?? query.data
  return (
    <>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <Button
            variant={compact ? "property" : "ghost"}
            className={
              compact
                ? "h-auto min-h-8 w-full min-w-0 justify-between overflow-hidden px-2.5 py-1.5"
                : "max-w-full min-w-0"
            }
            size={compact ? "default" : "sm"}
            disabled={change.isPending}
            aria-label={`Change status for ${issue.key}`}
          >
            {change.isPending ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <StatusBadge status={issue.fields.status} compact={compact} />
            )}
            <ChevronDown data-icon="inline-end" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuGroup>
            {available?.map((transition) => (
              <DropdownMenuItem
                key={transition.id}
                onSelect={() => {
                  if (hasTransitionFields(transition)) setRequired(transition)
                  else change.mutate({ key: issue.key, transition })
                }}
              >
                {compact ? (
                  <StatusIcon status={transition.to} useJiraIcon />
                ) : (
                  <CircleDot />
                )}
                {transition.name}
              </DropdownMenuItem>
            ))}
            {!available && query.isPending && (
              <DropdownMenuItem disabled>
                <Skeleton className="h-4 w-28" />
              </DropdownMenuItem>
            )}
            {query.isError && (
              <DropdownMenuItem disabled>
                {query.error.message}
              </DropdownMenuItem>
            )}
            {available?.length === 0 && (
              <DropdownMenuItem disabled>
                No available transitions
              </DropdownMenuItem>
            )}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {required && (
        <TransitionFields
          issueKey={issue.key}
          transition={required}
          close={() => setRequired(undefined)}
        />
      )}
    </>
  )
}

export function Priority({ name }: { name?: string }) {
  if (!name) return <span className="text-muted-foreground">—</span>
  const rank = priorityRank(name)
  const tone: Tone = (["red", "amber", "blue", "gray", "gray"] as const)[rank]
  const Icon = rank < 2 ? ArrowUp : rank === 3 ? ArrowDown : Minus
  return (
    <Badge variant={tone}>
      <Icon
        data-icon="inline-start"
        className={rank === 1 ? "text-orange" : toneText[tone]}
      />
      {name}
    </Badge>
  )
}

const names = new Intl.Collator(undefined, {
  sensitivity: "base",
  numeric: true,
})
const alphabetical = (a?: string, b?: string) => names.compare(a ?? "", b ?? "")
const timestamp = (value?: string) => Date.parse(value ?? "") || 0
const compare: Partial<Record<ColumnID, (a: Issue, b: Issue) => number>> = {
  issue: (a, b) => alphabetical(a.key, b.key),
  type: (a, b) =>
    alphabetical(a.fields.issuetype?.name, b.fields.issuetype?.name),
  status: (a, b) => alphabetical(a.fields.status?.name, b.fields.status?.name),
  priority: (a, b) =>
    priorityRank(a.fields.priority?.name) -
      priorityRank(b.fields.priority?.name) ||
    alphabetical(a.fields.priority?.name, b.fields.priority?.name),
  assignee: (a, b) =>
    alphabetical(
      a.fields.assignee?.displayName,
      b.fields.assignee?.displayName
    ),
  reporter: (a, b) =>
    alphabetical(
      a.fields.reporter?.displayName,
      b.fields.reporter?.displayName
    ),
  project: (a, b) =>
    alphabetical(a.fields.project?.name, b.fields.project?.name),
  updated: (a, b) => timestamp(a.fields.updated) - timestamp(b.fields.updated),
}

function PersonCell({
  person,
  fallback,
}: {
  person?: JiraUser | null
  fallback: string
}) {
  if (!person)
    return <span className="text-xs text-muted-foreground">{fallback}</span>
  return (
    <div className="flex items-center gap-2 text-xs">
      <UserAvatar user={person} size="sm" />
      <span className="max-w-32 truncate" title={person.displayName}>
        {person.displayName}
      </span>
    </div>
  )
}

function IssueCell({
  issue,
  column,
  prefetch,
}: {
  issue: Issue
  column: ColumnID
  prefetch: () => void
}) {
  const { fields } = issue
  const url = `/issues/${encodeURIComponent(issue.key)}`
  switch (column) {
    case "issue":
      return (
        <Link
          to={url}
          onFocus={prefetch}
          className="font-mono text-xs font-medium text-brand hover:underline"
        >
          {issue.key}
        </Link>
      )
    case "type":
      return fields.issuetype ? (
        <IssueTypeBadge name={fields.issuetype.name} />
      ) : (
        "—"
      )
    case "summary":
      return (
        <Link
          to={url}
          onFocus={prefetch}
          className="block truncate font-medium hover:underline"
          title={fields.summary}
        >
          {fields.summary}
        </Link>
      )
    case "status":
      return <StatusMenu issue={issue} />
    case "priority":
      return <Priority name={fields.priority?.name} />
    case "assignee":
      return <PersonCell person={fields.assignee} fallback="Unassigned" />
    case "reporter":
      return <PersonCell person={fields.reporter} fallback="—" />
    case "project":
      return (
        <span className="block truncate text-xs" title={fields.project?.name}>
          {fields.project?.name ?? "—"}
        </span>
      )
    case "updated":
      return (
        <span className="text-xs text-muted-foreground" title={fields.updated}>
          {relativeTime(fields.updated)}
        </span>
      )
  }
}

const minColumnWidth = 60
const maxColumnWidth = 1200
const clampWidth = (width: number) =>
  Math.min(maxColumnWidth, Math.max(minColumnWidth, Math.round(width)))

function ColumnResizeHandle({
  column,
  width,
  active,
  disabled,
  onStart,
  onMove,
  onCommit,
  onReset,
  onCancel,
  onStep,
}: {
  column: ColumnID
  width: number
  active: boolean
  disabled: boolean
  onStart: () => void
  onMove: (deltaX: number) => void
  onCommit: (deltaX: number) => void
  onReset: () => void
  onCancel: () => void
  onStep: (deltaX: number) => void
}) {
  const pointer = useRef<{ id: number; x: number }>(undefined)
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${columnLabels[column]} column`}
      title={`Resize ${columnLabels[column]} · Double-click to reset`}
      aria-valuemin={minColumnWidth}
      aria-valuemax={maxColumnWidth}
      aria-valuenow={Math.round(width)}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      className={cn(
        "group/resize absolute inset-y-1 right-0 flex w-3 touch-none items-center justify-center outline-none",
        disabled ? "cursor-default" : "cursor-col-resize",
        "focus-visible:ring-2 focus-visible:ring-ring"
      )}
      onPointerDown={(event) => {
        if (disabled || event.button !== 0 || !event.isPrimary) return
        event.preventDefault()
        event.currentTarget.focus()
        event.currentTarget.setPointerCapture(event.pointerId)
        pointer.current = { id: event.pointerId, x: event.clientX }
        onStart()
      }}
      onPointerMove={(event) => {
        const start = pointer.current
        if (start?.id === event.pointerId) onMove(event.clientX - start.x)
      }}
      onPointerUp={(event) => {
        const start = pointer.current
        if (start?.id !== event.pointerId) return
        pointer.current = undefined
        const delta = event.clientX - start.x
        if (delta === 0) onCancel()
        else onCommit(delta)
      }}
      onLostPointerCapture={() => {
        if (pointer.current) {
          pointer.current = undefined
          onCancel()
        }
      }}
      onDoubleClick={() => {
        if (!disabled) onReset()
      }}
      onKeyDown={(event) => {
        if (
          disabled ||
          (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
        )
          return
        event.preventDefault()
        onStep(event.key === "ArrowRight" ? 12 : -12)
      }}
    >
      <span
        aria-hidden
        className={cn(
          "h-4/5 w-px rounded-full bg-border",
          !disabled && "group-hover/resize:bg-brand",
          active && "w-0.5 bg-brand"
        )}
      />
    </span>
  )
}

function TableSettings({
  groupByStatus,
  disabled,
  onToggleGroup,
}: {
  groupByStatus: boolean
  disabled: boolean
  onToggleGroup: (value: boolean) => void
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label="Table settings"
          title="Table settings"
        >
          <Settings data-icon="inline-start" />
          Settings
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60">
        <FieldGroup className="gap-3">
          <Field
            orientation="horizontal"
            className="justify-between"
            data-disabled={disabled || undefined}
          >
            <FieldLabel htmlFor="table-group-by-status">
              Group by status
            </FieldLabel>
            <Switch
              id="table-group-by-status"
              checked={groupByStatus}
              disabled={disabled}
              onCheckedChange={onToggleGroup}
            />
          </Field>
        </FieldGroup>
      </PopoverContent>
    </Popover>
  )
}

function statusCategoryOrder(status?: Status) {
  const key = status?.statusCategory?.key
  if (key === "indeterminate") return 0
  if (key === "new") return 1
  if (key === "done") return 2
  return 3
}

export function IssueTable({
  issues,
  loading,
  message = "No issues match this view",
  filter,
}: {
  issues?: Issue[]
  loading?: boolean
  message?: string
  filter?: {
    value: string
    onChange: (value: string) => void
    label?: string
    placeholder?: string
  }
}) {
  const client = useQueryClient()
  const { preferences, save } = usePreferences()
  const tableRef = useRef<HTMLTableElement>(null)
  const dragSnapshot = useRef<Record<string, number>>(undefined)
  const [sort, setSort] = useState<{
    column: ColumnID
    direction: "ascending" | "descending"
  }>()
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    () => new Set()
  )
  const [resize, setResize] = useState<{
    column: ColumnID
    widths: Record<string, number>
  }>()
  const configured = preferences.data?.columns
  const groupByStatus = preferences.data?.groupByStatus ?? true
  const order = Array.from(
    new Set([...(configured?.order ?? []), ...defaultOrder])
  ).filter((id): id is ColumnID => defaultOrder.includes(id as ColumnID))
  const hidden = configured?.hidden ?? []
  const storedWidths = configured?.widths ?? {}
  const visible = order.filter((id) => !hidden.includes(id))
  const columns = visible.length ? visible : defaultOrder
  const activeWidths = resize?.widths ?? storedWidths
  const weightOf = (column: ColumnID) =>
    activeWidths[column] ?? defaultWidths[column]
  const totalWeight =
    columns.reduce((total, column) => total + weightOf(column), 0) || 1
  const disabled = !preferences.isSuccess || save.isPending

  function snapshotPixels(): Record<string, number> {
    const measured = tableRef.current?.getBoundingClientRect().width
    const baseTotal =
      columns.reduce(
        (sum, col) => sum + (storedWidths[col] ?? defaultWidths[col]),
        0
      ) || 1
    const targetTotal = measured && measured > 0 ? measured : baseTotal
    return Object.fromEntries(
      columns.map((col) => [
        col,
        ((storedWidths[col] ?? defaultWidths[col]) / baseTotal) * targetTotal,
      ])
    )
  }

  function computeAdjusted(
    base: Record<string, number>,
    column: ColumnID,
    deltaX: number
  ): Record<string, number> {
    const index = columns.indexOf(column)
    if (index === -1 || columns.length < 2) return storedWidths
    const neighbor =
      index < columns.length - 1 ? columns[index + 1] : columns[index - 1]
    const direction = index < columns.length - 1 ? 1 : -1
    const colStart = base[column] ?? defaultWidths[column]
    const neighborStart = base[neighbor] ?? defaultWidths[neighbor]
    const pairSum = colStart + neighborStart
    const minW = Math.min(minColumnWidth, pairSum / 2)
    const nextCol = Math.min(
      pairSum - minW,
      Math.max(minW, colStart + deltaX * direction)
    )
    const nextNeighbor = pairSum - nextCol
    const scaled = { ...base, [column]: nextCol, [neighbor]: nextNeighbor }
    const sum = Object.values(scaled).reduce((acc, value) => acc + value, 0)
    const scale = sum > 0 ? Math.min(1, 1000 / Math.max(...Object.values(scaled))) : 1
    const normalized: Record<string, number> = { ...storedWidths }
    for (const col of columns) {
      normalized[col] = clampWidth((scaled[col] ?? defaultWidths[col]) * scale)
    }
    return normalized
  }

  function commitWidths(nextWidths: Record<string, number>) {
    save.mutate(
      { columns: { order, hidden, widths: nextWidths } },
      { onSettled: () => setResize(undefined) }
    )
  }

  function resetColumnWidth(column: ColumnID) {
    const next = { ...storedWidths }
    delete next[column]
    commitWidths(next)
  }
  const comparator = sort && compare[sort.column]
  const rows =
    sort && comparator
      ? issues?.toSorted(
          (a, b) => comparator(a, b) * (sort.direction === "ascending" ? 1 : -1)
        )
      : issues

  function setColumnSort(column: ColumnID) {
    setSort((old) =>
      old?.column !== column
        ? { column, direction: "ascending" }
        : old.direction === "ascending"
          ? { column, direction: "descending" }
          : undefined
    )
  }

  const statusGroups = (() => {
    if (!groupByStatus || !rows?.length) return undefined
    const map = new Map<string, { status?: Status; label: string; issues: Issue[] }>()
    for (const issue of rows) {
      const label = issue.fields.status?.name ?? "No status"
      const existing = map.get(label)
      if (existing) existing.issues.push(issue)
      else map.set(label, { status: issue.fields.status, label, issues: [issue] })
    }
    const list = Array.from(map.values())
    if (sort?.column === "status") {
      list.sort(
        (a, b) =>
          alphabetical(a.label, b.label) *
          (sort.direction === "ascending" ? 1 : -1)
      )
    } else {
      list.sort(
        (a, b) =>
          statusCategoryOrder(a.status) - statusCategoryOrder(b.status) ||
          alphabetical(a.label, b.label)
      )
    }
    return list
  })()

  function toggleGroup(label: string) {
    setCollapsedGroups((old) => {
      const next = new Set(old)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      return next
    })
  }

  function renderIssueRow(issue: Issue) {
    const prefetch = () =>
      void client.prefetchQuery(detailQuery(issue.key, { trace: false }))
    return (
      <TableRow key={issue.key} onMouseEnter={prefetch}>
        {columns.map((column) => (
          <TableCell key={column} className="overflow-hidden px-3">
            <IssueCell issue={issue} column={column} prefetch={prefetch} />
          </TableCell>
        ))}
      </TableRow>
    )
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        {filter && (
          <FieldGroup className="w-full sm:w-64">
            <SearchBox
              label={filter.label ?? "Filter issues"}
              placeholder={filter.placeholder ?? "Filter issues…"}
              value={filter.value}
              onChange={filter.onChange}
            />
          </FieldGroup>
        )}
        <div className="ml-auto flex items-center gap-2">
          <TableSettings
            groupByStatus={groupByStatus}
            disabled={disabled}
            onToggleGroup={(value) => save.mutate({ groupByStatus: value })}
          />
          <ColumnsPicker
            order={order}
            hidden={hidden}
            widths={storedWidths}
            disabled={disabled || Boolean(resize)}
            save={(columns) => save.mutate({ columns })}
          />
        </div>
      </div>
      <Table ref={tableRef} className="w-full table-fixed">
        <colgroup>
          {columns.map((column) => (
            <col
              key={column}
              style={{ width: `${(weightOf(column) / totalWeight) * 100}%` }}
            />
          ))}
        </colgroup>
        <TableHeader>
          <TableRow>
            {columns.map((column, index) => {
              const direction =
                sort?.column === column ? sort.direction : undefined
              const Icon =
                direction === "ascending"
                  ? ArrowUp
                  : direction === "descending"
                    ? ArrowDown
                    : ChevronsUpDown
              return (
                <TableHead
                  key={column}
                  className="relative overflow-hidden pr-4 pl-3 text-xs"
                  aria-sort={direction}
                >
                  {compare[column] ? (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="-ml-2 max-w-full"
                      onClick={() => setColumnSort(column)}
                    >
                      <span className="truncate">{columnLabels[column]}</span>
                      <Icon data-icon="inline-end" />
                    </Button>
                  ) : (
                    <span className="block truncate">
                      {columnLabels[column]}
                    </span>
                  )}
                  {index < columns.length - 1 && (
                    <ColumnResizeHandle
                      column={column}
                      width={weightOf(column)}
                      active={resize?.column === column}
                      disabled={disabled}
                      onStart={() => {
                        const snap = snapshotPixels()
                        dragSnapshot.current = snap
                        setResize({ column, widths: computeAdjusted(snap, column, 0) })
                      }}
                      onMove={(deltaX) => {
                        const snap = dragSnapshot.current ?? snapshotPixels()
                        setResize({
                          column,
                          widths: computeAdjusted(snap, column, deltaX),
                        })
                      }}
                      onCancel={() => {
                        dragSnapshot.current = undefined
                        setResize(undefined)
                      }}
                      onCommit={(deltaX) => {
                        const snap = dragSnapshot.current ?? snapshotPixels()
                        dragSnapshot.current = undefined
                        commitWidths(computeAdjusted(snap, column, deltaX))
                      }}
                      onReset={() => resetColumnWidth(column)}
                      onStep={(deltaX) => {
                        const snap = snapshotPixels()
                        commitWidths(computeAdjusted(snap, column, deltaX))
                      }}
                    />
                  )}
                </TableHead>
              )
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading &&
            Array.from({ length: 7 }, (_, index) => (
              <TableRow key={index}>
                {columns.map((column) => (
                  <TableCell key={column} className="px-3 py-3">
                    <Skeleton
                      className={cn(
                        "h-4",
                        column === "summary" ? "w-full" : "w-12"
                      )}
                    />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          {!loading && rows?.length === 0 && (
            <TableRow>
              <TableCell colSpan={columns.length}>
                <Nothing title={message} />
              </TableCell>
            </TableRow>
          )}
          {!loading &&
            statusGroups &&
            statusGroups.map((group) => {
              const collapsed = collapsedGroups.has(group.label)
              const tone = statusTone(
                group.status?.name,
                group.status?.statusCategory
              )
              const StatusIcon =
                tone === "green"
                  ? CheckCircle2
                  : tone === "gray"
                    ? Circle
                    : CircleDot
              return (
                <Fragment key={group.label}>
                  <TableRow className="bg-tray/70 hover:bg-tray/70">
                    <TableCell
                      colSpan={columns.length}
                      className="h-9 px-3 py-0"
                    >
                      <button
                        type="button"
                        aria-expanded={!collapsed}
                        onClick={() => toggleGroup(group.label)}
                        className="-ml-1 flex max-w-full items-center gap-2 rounded-lg px-1 py-1 text-sm font-medium hover:bg-muted"
                      >
                        <ChevronDown
                          className={cn(
                            "size-3.5 shrink-0 text-muted-foreground transition-transform",
                            collapsed && "-rotate-90"
                          )}
                        />
                        <StatusIcon
                          className={cn("size-3.5 shrink-0", toneText[tone])}
                        />
                        <span className="truncate">{group.label}</span>
                        <span className="text-xs font-normal text-subtle-foreground tabular-nums">
                          {group.issues.length}
                        </span>
                      </button>
                    </TableCell>
                  </TableRow>
                  {!collapsed && group.issues.map(renderIssueRow)}
                </Fragment>
              )
            })}
          {!loading && !statusGroups && rows?.map(renderIssueRow)}
        </TableBody>
      </Table>
    </>
  )
}
