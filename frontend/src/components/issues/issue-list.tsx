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
} from "lucide-react"
import { useRef, useState } from "react"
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
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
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
import { Nothing, UserAvatar } from "@/components/common"
import { detailQuery, transitionQuery, useTransition } from "@/hooks/use-data"
import type { Issue, JiraUser, Status, Transition } from "@/lib/types"
import { cn, relativeTime } from "@/lib/utils"

import { hasTransitionFields, TransitionFields } from "./transition-fields"

export function StatusBadge({ status }: { status?: Status }) {
  const tone = statusTone(status?.name, status?.statusCategory)
  const Icon =
    tone === "green" ? CheckCircle2 : tone === "gray" ? Circle : CircleDot
  return (
    <Badge variant={tone} className="max-w-full">
      <Icon data-icon="inline-start" className={toneText[tone]} />
      <span className="truncate">{status?.name ?? "No status"}</span>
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
              compact ? "w-full min-w-0 justify-between px-1" : undefined
            }
            size="sm"
            disabled={change.isPending}
            aria-label={`Change status for ${issue.key}`}
          >
            {change.isPending ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <StatusBadge status={issue.fields.status} />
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
                <CircleDot />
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
  preview,
  commit,
  reset,
  cancel,
}: {
  column: ColumnID
  width: number
  active: boolean
  disabled: boolean
  preview: (width: number) => void
  commit: (width: number) => void
  reset: () => void
  cancel: () => void
}) {
  const pointer = useRef<{ id: number; x: number; width: number }>(undefined)
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${columnLabels[column]} column`}
      title={`Resize ${columnLabels[column]} · Double-click to reset`}
      aria-valuemin={minColumnWidth}
      aria-valuemax={maxColumnWidth}
      aria-valuenow={width}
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
        pointer.current = { id: event.pointerId, x: event.clientX, width }
        preview(width)
      }}
      onPointerMove={(event) => {
        const start = pointer.current
        if (start?.id === event.pointerId)
          preview(clampWidth(start.width + event.clientX - start.x))
      }}
      onPointerUp={(event) => {
        const start = pointer.current
        if (start?.id !== event.pointerId) return
        pointer.current = undefined
        const next = clampWidth(start.width + event.clientX - start.x)
        if (next === start.width) cancel()
        else commit(next)
      }}
      onLostPointerCapture={() => {
        if (pointer.current) {
          pointer.current = undefined
          cancel()
        }
      }}
      onDoubleClick={() => {
        if (!disabled) reset()
      }}
      onKeyDown={(event) => {
        if (
          disabled ||
          (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
        )
          return
        event.preventDefault()
        commit(clampWidth(width + (event.key === "ArrowRight" ? 10 : -10)))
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

export function IssueTable({
  issues,
  loading,
  message = "No issues match this view",
}: {
  issues?: Issue[]
  loading?: boolean
  message?: string
}) {
  const client = useQueryClient()
  const { preferences, save } = usePreferences()
  const [sort, setSort] = useState<{
    column: ColumnID
    direction: "ascending" | "descending"
  }>()
  const [resize, setResize] = useState<{ column: ColumnID; width: number }>()
  const configured = preferences.data?.columns
  const order = Array.from(
    new Set([...(configured?.order ?? []), ...defaultOrder])
  ).filter((id): id is ColumnID => defaultOrder.includes(id as ColumnID))
  const hidden = configured?.hidden ?? []
  const widths = configured?.widths ?? {}
  const widthOf = (column: ColumnID) =>
    resize?.column === column
      ? resize.width
      : (widths[column] ?? defaultWidths[column])
  const disabled = !preferences.isSuccess || save.isPending

  function saveWidth(column: ColumnID, width?: number) {
    const next = { ...widths }
    if (width === undefined) delete next[column]
    else next[column] = width
    save.mutate(
      { columns: { order, hidden, widths: next } },
      { onSettled: () => setResize(undefined) }
    )
  }
  const visible = order.filter((id) => !hidden.includes(id))
  const columns = visible.length ? visible : defaultOrder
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

  return (
    <>
      <div className="flex justify-end border-b px-3 py-2">
        <ColumnsPicker
          order={order}
          hidden={hidden}
          widths={widths}
          disabled={disabled || Boolean(resize)}
          save={(columns) => save.mutate({ columns })}
        />
      </div>
      <Table
        className="table-fixed"
        style={{
          width: columns.reduce((total, column) => total + widthOf(column), 0),
        }}
      >
        <colgroup>
          {columns.map((column) => (
            <col key={column} style={{ width: widthOf(column) }} />
          ))}
        </colgroup>
        <TableHeader>
          <TableRow>
            {columns.map((column) => {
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
                    columnLabels[column]
                  )}
                  <ColumnResizeHandle
                    column={column}
                    width={widthOf(column)}
                    active={resize?.column === column}
                    disabled={disabled}
                    preview={(width) => setResize({ column, width })}
                    cancel={() => setResize(undefined)}
                    commit={(width) => saveWidth(column, width)}
                    reset={() => saveWidth(column)}
                  />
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
            rows?.map((issue) => {
              const prefetch = () =>
                void client.prefetchQuery(detailQuery(issue.key))
              return (
                <TableRow key={issue.key} onMouseEnter={prefetch}>
                  {columns.map((column) => (
                    <TableCell key={column} className="overflow-hidden px-3">
                      <IssueCell
                        issue={issue}
                        column={column}
                        prefetch={prefetch}
                      />
                    </TableCell>
                  ))}
                </TableRow>
              )
            })}
        </TableBody>
      </Table>
    </>
  )
}
