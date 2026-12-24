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
import { useState } from "react"
import { Link } from "react-router-dom"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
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
  type ColumnID,
} from "./table-columns"
import {
  IssueTypeBadge,
  priorityRank,
  statusTone,
  toneText,
  type Tone,
} from "./issue-tones"
import { Nothing } from "@/components/common"
import { detailQuery, transitionQuery, useTransition } from "@/hooks/use-data"
import type { Issue, JiraUser, Status, Transition } from "@/lib/types"
import { cn, initials, relativeTime } from "@/lib/utils"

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
}: {
  issue: Issue
  transitions?: Transition[]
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
            variant="ghost"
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
      <Avatar size="sm">
        <AvatarFallback>{initials(person.displayName)}</AvatarFallback>
      </Avatar>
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
          className="block min-w-32 truncate font-medium hover:underline"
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
      return <span className="text-xs">{fields.project?.name ?? "—"}</span>
    case "updated":
      return (
        <span className="text-xs text-muted-foreground" title={fields.updated}>
          {relativeTime(fields.updated)}
        </span>
      )
  }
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
  const configured = preferences.data?.columns
  const order = Array.from(
    new Set([...(configured?.order ?? []), ...defaultOrder])
  ).filter((id): id is ColumnID => defaultOrder.includes(id as ColumnID))
  const hidden = configured?.hidden ?? []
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
          disabled={!preferences.isSuccess || save.isPending}
          save={(columns) => save.mutate({ columns })}
        />
      </div>
      <Table>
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
                  className="px-3 text-xs"
                  aria-sort={direction}
                >
                  {compare[column] ? (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="-ml-2"
                      onClick={() => setColumnSort(column)}
                    >
                      {columnLabels[column]}
                      <Icon data-icon="inline-end" />
                    </Button>
                  ) : (
                    columnLabels[column]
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
                        column === "summary" ? "w-full min-w-24" : "w-12"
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
                    <TableCell
                      key={column}
                      className={cn(
                        "px-3",
                        column === "summary" && "w-full max-w-[46rem]"
                      )}
                    >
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
