import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ArrowUpRight, Link2, Unlink2 } from "lucide-react"
import { useState } from "react"
import { Link } from "react-router-dom"
import { toast } from "sonner"
import { Failure } from "@/components/common"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription } from "@/components/ui/empty"
import { Separator } from "@/components/ui/separator"
import { Spinner } from "@/components/ui/spinner"
import { detailQuery, invalidateIssueLinks } from "@/hooks/use-data"
import { api, issuePath } from "@/lib/api"
import type { Issue, IssuePage } from "@/lib/types"
import { StatusBadge } from "./issue-list"
import { LinkWorkItems } from "./link-work-items"

type LinkedRow = { issue: Issue; linkId?: string }
type LinkedGroup = { label: string; rows: LinkedRow[] }

function UnlinkButton({
  issueKey,
  targetKey,
  linkId,
  relationship,
}: {
  issueKey: string
  targetKey: string
  linkId: string
  relationship: string
}) {
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const unlink = useMutation({
    mutationFn: () =>
      api<void>(
        `${issuePath(issueKey)}/links/${encodeURIComponent(linkId)}`,
        "DELETE"
      ),
    onSuccess: async () => {
      setOpen(false)
      toast.success(`Unlinked ${targetKey}`)
      await invalidateIssueLinks(client, [issueKey, targetKey])
    },
    onError: (error) =>
      toast.error(`Couldn’t unlink ${targetKey}`, {
        description: error.message,
      }),
  })

  return (
    <AlertDialog
      open={open}
      onOpenChange={(value) => {
        if (!unlink.isPending) setOpen(value)
      }}
    >
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="text-muted-foreground"
          aria-label={`Unlink ${targetKey}`}
          title={`Unlink ${targetKey}`}
          disabled={unlink.isPending}
        >
          <Unlink2 />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Unlink {targetKey}?</AlertDialogTitle>
          <AlertDialogDescription>
            This will remove the relationship “{issueKey} {relationship}{" "}
            {targetKey}”.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={unlink.isPending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={unlink.isPending}
            onClick={(event) => {
              event.preventDefault()
              unlink.mutate()
            }}
          >
            {unlink.isPending && <Spinner data-icon="inline-start" />}
            Unlink
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function LinkedItems({
  issue,
  children,
  token,
}: {
  issue: Issue
  children: Issue[]
  token?: string
}) {
  const client = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [more, setMore] = useState<Issue[]>([])
  const [next, setNext] = useState(token)
  const load = useMutation({
    mutationFn: () =>
      api<IssuePage>(
        `${issuePath(issue.key)}/children?nextPageToken=${encodeURIComponent(next ?? "")}`
      ),
    onSuccess: (page) => {
      setMore((items) => [...items, ...page.issues])
      setNext(page.nextPageToken)
    },
  })
  const groups = new Map<string, LinkedGroup>()
  function add(
    groupKey: string,
    label: string,
    value?: Issue,
    linkId?: string
  ) {
    if (!value) return
    const group = groups.get(groupKey) ?? { label, rows: [] }
    if (
      !group.rows.some(
        (row) => row.issue.key === value.key && row.linkId === linkId
      )
    ) {
      group.rows.push({ issue: value, linkId })
      groups.set(groupKey, group)
    }
  }
  add("parent", "Parent / Epic", issue.fields.parent)
  for (const child of [
    ...(issue.fields.subtasks ?? []),
    ...children,
    ...more,
  ]) {
    add("children", "Subtasks and children", child)
  }
  for (const link of issue.fields.issuelinks ?? []) {
    const outward = link.type?.outward?.trim() || "Linked issues"
    const inward = link.type?.inward?.trim() || "Linked issues"
    add(`link:${outward}`, outward, link.outwardIssue, link.id)
    add(`link:${inward}`, inward, link.inwardIssue, link.id)
  }
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Linked items</CardTitle>
          {!adding && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setAdding(true)}
            >
              <Link2 data-icon="inline-start" />
              Link work item
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {adding && (
          <LinkWorkItems
            issueKey={issue.key}
            onClose={() => setAdding(false)}
          />
        )}
        {!adding && !groups.size && !next && (
          <Empty className="items-start p-0 text-left">
            <EmptyDescription>No linked items yet.</EmptyDescription>
          </Empty>
        )}
        {Array.from(groups, ([groupKey, { label, rows }]) => (
          <section key={groupKey} className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
              {label}
            </h3>
            <div className="rounded-lg border">
              {rows.map(({ issue: row, linkId }, i) => {
                const prefetch = () =>
                  void client.prefetchQuery(
                    detailQuery(row.key, { trace: false })
                  )
                return (
                  <div key={linkId ? `${row.key}:${linkId}` : row.key}>
                    {i > 0 && <Separator />}
                    <div className="flex min-w-0 items-center gap-1">
                      <Link
                        to={`/issues/${encodeURIComponent(row.key)}`}
                        className="flex min-w-0 flex-1 items-center gap-3 p-2.5 text-sm hover:bg-muted"
                        onMouseEnter={prefetch}
                        onFocus={prefetch}
                      >
                        <Badge
                          variant="issueKey"
                          className="shrink-0 font-mono"
                        >
                          {row.key}
                        </Badge>
                        <span className="flex-1 truncate">
                          {row.fields?.summary ?? row.key}
                        </span>
                        {row.fields?.status && (
                          <StatusBadge status={row.fields.status} />
                        )}
                        <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" />
                      </Link>
                      {linkId && (
                        <div className="pr-1">
                          <UnlinkButton
                            issueKey={issue.key}
                            targetKey={row.key}
                            linkId={linkId}
                            relationship={label}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        ))}
        {load.isError && <Failure error={load.error} />}
        {next && (
          <Button
            variant="outline"
            className="self-start"
            disabled={load.isPending}
            onClick={() => load.mutate()}
          >
            {load.isPending && <Spinner data-icon="inline-start" />}
            Load more children
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
