import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  Circle,
  CircleDot,
  Minus,
  SquareCheck,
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
import { Nothing } from "@/components/common"
import { detailQuery, transitionQuery, useTransition } from "@/hooks/use-data"
import type { Issue, Status, Transition } from "@/lib/types"
import { cn, initials, relativeTime } from "@/lib/utils"

import { hasTransitionFields, TransitionFields } from "./transition-fields"

export function StatusBadge({ status }: { status?: Status }) {
  const category = status?.statusCategory?.key
  const Icon =
    category === "done"
      ? CheckCircle2
      : category === "indeterminate"
        ? CircleDot
        : Circle
  return (
    <Badge
      variant={category === "indeterminate" ? "secondary" : "outline"}
      className="max-w-full"
    >
      <Icon data-icon="inline-start" />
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
  const high = /^(high|highest|critical|blocker)$/i.test(name)
  const Icon = high ? ArrowUp : /low/i.test(name) ? ArrowDown : Minus
  return (
    <span
      className={cn(
        "flex items-center gap-1.5 text-xs whitespace-nowrap",
        high && "text-accent-ink"
      )}
    >
      <Icon className="size-3.5" />
      {name}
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
  const heads = [
    "Issue",
    "Type",
    "Summary",
    "Status",
    "Priority",
    "Assignee",
    "Project",
    "Updated",
  ]
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {heads.map((head) => (
            <TableHead
              key={head}
              className={cn(
                "px-3 text-xs",
                ["Type", "Assignee", "Project"].includes(head) &&
                  "hidden xl:table-cell",
                head === "Updated" && "hidden md:table-cell"
              )}
            >
              {head}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {loading &&
          Array.from({ length: 7 }, (_, index) => (
            <TableRow key={index}>
              {heads.map((head) => (
                <TableCell
                  key={head}
                  className={cn(
                    "px-3 py-3",
                    ["Type", "Assignee", "Project"].includes(head) &&
                      "hidden xl:table-cell",
                    head === "Updated" && "hidden md:table-cell"
                  )}
                >
                  <Skeleton
                    className={cn(
                      "h-4",
                      head === "Summary" ? "w-full min-w-24" : "w-12"
                    )}
                  />
                </TableCell>
              ))}
            </TableRow>
          ))}
        {!loading && issues?.length === 0 && (
          <TableRow>
            <TableCell colSpan={8}>
              <Nothing title={message} />
            </TableCell>
          </TableRow>
        )}
        {!loading &&
          issues?.map((issue) => {
            const { fields } = issue
            const url = `/issues/${encodeURIComponent(issue.key)}`
            const prefetch = () =>
              void client.prefetchQuery(detailQuery(issue.key))
            return (
              <TableRow key={issue.key} onMouseEnter={prefetch}>
                <TableCell className="px-3">
                  <Link
                    to={url}
                    onFocus={prefetch}
                    className="font-mono text-xs font-medium text-accent-ink hover:underline"
                  >
                    {issue.key}
                  </Link>
                </TableCell>
                <TableCell className="hidden px-3 text-xs text-muted-foreground xl:table-cell">
                  <span className="flex items-center gap-1.5">
                    <SquareCheck className="size-3.5" />
                    {fields.issuetype?.name ?? "—"}
                  </span>
                </TableCell>
                <TableCell className="w-full min-w-32 px-3">
                  <Link
                    to={url}
                    className="block max-w-[46rem] truncate font-medium hover:underline"
                    title={fields.summary}
                  >
                    {fields.summary}
                  </Link>
                </TableCell>
                <TableCell className="px-2">
                  <StatusMenu issue={issue} />
                </TableCell>
                <TableCell className="px-3">
                  <Priority name={fields.priority?.name} />
                </TableCell>
                <TableCell className="hidden px-3 xl:table-cell">
                  {fields.assignee ? (
                    <div className="flex items-center gap-2 text-xs">
                      <Avatar size="sm">
                        <AvatarFallback>
                          {initials(fields.assignee.displayName)}
                        </AvatarFallback>
                      </Avatar>
                      <span className="max-w-32 truncate">
                        {fields.assignee.displayName}
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      Unassigned
                    </span>
                  )}
                </TableCell>
                <TableCell className="hidden px-3 text-xs xl:table-cell">
                  {fields.project?.name ?? "—"}
                </TableCell>
                <TableCell className="hidden px-3 text-xs text-muted-foreground md:table-cell">
                  {relativeTime(fields.updated)}
                </TableCell>
              </TableRow>
            )
          })}
      </TableBody>
    </Table>
  )
}
