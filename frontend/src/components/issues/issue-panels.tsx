import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowUpRight,
  Download,
  File,
  MessageSquareReply,
  Pencil,
  Trash2,
} from "lucide-react"
import { useState, type ReactNode } from "react"
import { Link } from "react-router-dom"
import { toast } from "sonner"
import { Failure, LoadingRows, Nothing, UserAvatar } from "@/components/common"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { Spinner } from "@/components/ui/spinner"
import { api, attachmentPath, issuePath } from "@/lib/api"
import { detailQuery } from "@/hooks/use-data"
import type {
  Activity,
  Attachment,
  Comment,
  Issue,
  IssuePage,
  JiraUser,
  Node,
} from "@/lib/types"
import { relativeTime } from "@/lib/utils"
import { ADF } from "./adf"
import { StatusBadge } from "./issue-list"

import { CommentEditor } from "./comment-editor"
import { Lightbox, previewable } from "./lightbox"

export function Attachments({ attachments }: { attachments: Attachment[] }) {
  const [active, setActive] = useState<Attachment>()
  if (!attachments.length) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Attachments</CardTitle>
        <CardDescription>
          {attachments.length} {attachments.length === 1 ? "file" : "files"}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        {attachments.map((item) => (
          <div
            key={item.id}
            className="flex min-w-0 items-center gap-2 rounded-lg border p-2"
          >
            {previewable(item.mimeType) ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Preview ${item.filename}`}
                onClick={() => setActive(item)}
              >
                <img
                  className="size-full rounded object-cover"
                  loading="lazy"
                  src={attachmentPath(item.id, "?thumbnail=true")}
                  alt=""
                />
              </Button>
            ) : (
              <File
                aria-hidden
                className="size-5 shrink-0 text-muted-foreground"
              />
            )}
            <div className="flex min-w-0 flex-1 flex-col">
              <span
                className="truncate text-sm font-medium"
                title={item.filename}
              >
                {item.filename}
              </span>
              <span className="text-xs text-muted-foreground">
                {Math.round(item.size / 1024).toLocaleString()} KB
              </span>
            </div>
            <Button asChild size="icon-sm" variant="ghost">
              <a
                href={attachmentPath(item.id, "?download=true")}
                download={item.filename}
                aria-label={`Download ${item.filename}`}
              >
                <Download />
              </a>
            </Button>
          </div>
        ))}
        <Lightbox attachment={active} close={() => setActive(undefined)} />
      </CardContent>
    </Card>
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
  const groups = new Map<string, Issue[]>()
  function add(name: string, value?: Issue) {
    if (!value) return
    const list = groups.get(name) ?? []
    if (!list.some((item) => item.key === value.key))
      groups.set(name, [...list, value])
  }
  add("Parent / Epic", issue.fields.parent)
  for (const child of [...(issue.fields.subtasks ?? []), ...children, ...more])
    add("Subtasks and children", child)
  for (const link of issue.fields.issuelinks ?? []) {
    add(link.type.outward || "Linked issues", link.outwardIssue)
    add(link.type.inward || "Linked issues", link.inwardIssue)
  }
  if (!groups.size && !next) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Linked items</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {Array.from(groups, ([name, list]) => (
          <section key={name} className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
              {name}
            </h3>
            <div className="rounded-lg border">
              {list.map((row, i) => (
                <div key={row.key}>
                  {i > 0 && <Separator />}
                  <Link
                    to={`/issues/${encodeURIComponent(row.key)}`}
                    className="flex min-w-0 items-center gap-3 p-2.5 text-sm hover:bg-muted"
                    onMouseEnter={() =>
                      void client.prefetchQuery(
                        detailQuery(row.key, { trace: false })
                      )
                    }
                    onFocus={() =>
                      void client.prefetchQuery(
                        detailQuery(row.key, { trace: false })
                      )
                    }
                  >
                    <Badge variant="issueKey" className="shrink-0 font-mono">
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
                </div>
              ))}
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
            {load.isPending && <Spinner data-icon="inline-start" />}Load more
            children
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

function Timeline({ children }: { children: ReactNode }) {
  return (
    <div className="relative">
      <span
        aria-hidden
        className="absolute top-2 bottom-2 left-[11px] w-px bg-border"
      />
      <ol className="relative flex flex-col gap-4">{children}</ol>
    </div>
  )
}

function TimelineTime({ date }: { date: string }) {
  return (
    <time
      className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums"
      dateTime={date}
      title={new Date(date).toLocaleString()}
    >
      {relativeTime(date)}
    </time>
  )
}

interface CommentThread {
  comment: Comment
  replies: CommentThread[]
}

function commentThreads(comments: Comment[]) {
  const oldestFirst = (a: CommentThread, b: CommentThread) =>
    new Date(a.comment.created).getTime() -
    new Date(b.comment.created).getTime()
  const byId = new Map<string, CommentThread>(
    comments.map((comment) => [String(comment.id), { comment, replies: [] }])
  )
  const roots: CommentThread[] = []
  for (const [id, thread] of byId) {
    const parent = byId.get(String(thread.comment.parentId))
    const seen = new Set([id])
    let ancestor = parent
    while (ancestor && !seen.has(String(ancestor.comment.id))) {
      seen.add(String(ancestor.comment.id))
      ancestor = byId.get(String(ancestor.comment.parentId))
    }
    if (parent && !ancestor) parent.replies.push(thread)
    else roots.push(thread)
  }
  for (const thread of byId.values()) thread.replies.sort(oldestFirst)
  return roots.sort((a, b) => oldestFirst(b, a))
}

type CommentCommand =
  | { kind: "new"; body: Node }
  | { kind: "reply" | "edit"; id: string; body: Node }
  | { kind: "remove"; id: string }

export function CommentsPanel({
  issueKey,
  currentUser,
  attachments = [],
  mediaIds,
}: {
  issueKey: string
  currentUser: JiraUser
  attachments?: Attachment[]
  mediaIds?: Record<string, string>
}) {
  const [page, setPage] = useState(0)
  const [composer, setComposer] = useState<{
    kind: "reply" | "edit"
    id: string
  }>()
  const [newComposer, setNewComposer] = useState(0)
  const [remove, setRemove] = useState<Comment>()
  const [uploads, setUploads] = useState<Attachment[]>([])
  const [postedReplies, setPostedReplies] = useState<
    { page: number; comment: Comment }[]
  >([])
  const client = useQueryClient()
  const path = `${issuePath(issueKey)}/comments`
  const commentsKey = ["jira", "comments", issueKey]
  const detailKey = detailQuery(issueKey).queryKey
  const query = useQuery({
    queryKey: [...commentsKey, page],
    queryFn: ({ signal }) =>
      api<{
        comments: Comment[]
        total: number
        maxResults: number
        mediaIds?: Record<string, string>
      }>(`${path}?startAt=${page}`, "GET", undefined, signal),
  })
  const comments = query.data?.comments ?? []
  const visible = new Map(
    comments.map((comment) => [String(comment.id), comment])
  )
  for (const posted of postedReplies) {
    if (posted.page === page && !visible.has(String(posted.comment.id))) {
      visible.set(String(posted.comment.id), posted.comment)
    }
  }
  const threads = commentThreads([...visible.values()])
  const availableAttachments = [
    ...new Map(
      [...attachments, ...uploads].map((item) => [String(item.id), item])
    ).values(),
  ]
  const commentMediaIds = { ...mediaIds, ...query.data?.mediaIds }

  const mutation = useMutation({
    mutationFn: (command: CommentCommand): Promise<Comment | void> => {
      if (command.kind === "remove")
        return api<void>(`${path}/${command.id}`, "DELETE")
      if (command.kind === "edit")
        return api<Comment>(`${path}/${command.id}`, "PUT", {
          body: command.body,
        })
      return api<Comment>(path, "POST", {
        body: command.body,
        ...(command.kind === "reply" && { replyTo: command.id }),
      })
    },
    onSuccess: (comment, command) => {
      if (command.kind === "new") {
        setNewComposer((previous) => previous + 1)
        setPage(0)
      }
      if (command.kind === "reply" || command.kind === "edit")
        setComposer(undefined)
      if (command.kind === "reply" && comment?.created && page > 0) {
        setPostedReplies((previous) => [...previous, { page, comment }])
      }
      if (command.kind === "edit" && comment?.created) {
        setPostedReplies((previous) =>
          previous.map((entry) =>
            entry.comment.id === comment.id ? { ...entry, comment } : entry
          )
        )
      }
      if (command.kind === "remove") {
        if (composer?.id === command.id) setComposer(undefined)
        setPostedReplies((previous) =>
          previous.filter((entry) => entry.comment.id !== command.id)
        )
        if (visible.size === 1 && page > 0)
          setPage(Math.max(0, page - (query.data?.maxResults || 50)))
      }
      return Promise.all([
        client.invalidateQueries({ queryKey: commentsKey }),
        client.invalidateQueries({ queryKey: detailKey }),
      ])
    },
    onError: (error) => toast.error(error.message),
  })
  const size = query.data?.maxResults || 50
  const editorProps = {
    issueKey,
    user: currentUser,
    attachments: availableAttachments,
    mediaIds: commentMediaIds,
    saving: mutation.isPending,
    onUpload: (attachment: Attachment) =>
      setUploads((previous) => [...previous, attachment]),
    onUploadFinished: () => {
      void client.invalidateQueries({ queryKey: detailKey })
    },
  }

  function renderThread({ comment, replies }: CommentThread): ReactNode {
    const id = String(comment.id)
    const parentId = String(comment.parentId ?? "").trim()
    const orphaned =
      parentId !== "" && parentId !== "0" && !visible.has(parentId)
    const active = composer?.id === id ? composer.kind : undefined
    const ours =
      currentUser.accountId &&
      currentUser.accountId === comment.author?.accountId
    return (
      <li key={id} className="flex min-w-0 flex-col gap-3">
        {active === "edit" ? (
          <CommentEditor
            key={`edit-${id}`}
            {...editorProps}
            label="Edit comment"
            action="Save comment"
            initial={comment.body}
            onCancel={() => setComposer(undefined)}
            onSubmit={(body) => mutation.mutate({ kind: "edit", id, body })}
          />
        ) : (
          <article className="flex min-w-0 items-start gap-3">
            <UserAvatar user={comment.author} size="sm" className="mt-1" />
            <div className="flex min-w-0 flex-1 flex-col gap-2 rounded-xl border bg-tray px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="min-w-0 truncate text-xs font-medium">
                  {comment.author?.displayName ?? "Jira user"}
                </strong>
                <TimelineTime date={comment.created} />
                {orphaned && (
                  <Badge variant="secondary">Reply to earlier comment</Badge>
                )}
                <div className="ml-auto flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={mutation.isPending}
                    onClick={() => setComposer({ kind: "reply", id })}
                  >
                    <MessageSquareReply data-icon="inline-start" />
                    Reply
                  </Button>
                  {ours && (
                    <>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Edit comment"
                        disabled={mutation.isPending}
                        onClick={() => setComposer({ kind: "edit", id })}
                      >
                        <Pencil data-icon="inline-start" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Delete comment"
                        disabled={mutation.isPending}
                        onClick={() => setRemove(comment)}
                      >
                        <Trash2 data-icon="inline-start" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
              <ADF
                document={comment.body}
                attachments={availableAttachments}
                mediaIds={commentMediaIds}
              />
            </div>
          </article>
        )}
        {(replies.length > 0 || active === "reply") && (
          <div className="ml-3 flex min-w-0 flex-col gap-3 border-l pl-3 sm:ml-4 sm:pl-4">
            {replies.length > 0 && (
              <ul aria-label="Replies" className="flex flex-col gap-3">
                {replies.map(renderThread)}
              </ul>
            )}
            {active === "reply" && (
              <CommentEditor
                key={`reply-${id}`}
                {...editorProps}
                label={`Reply to ${comment.author?.displayName ?? "Jira user"}`}
                action="Post reply"
                onCancel={() => setComposer(undefined)}
                onSubmit={(body) =>
                  mutation.mutate({ kind: "reply", id, body })
                }
              />
            )}
          </div>
        )}
      </li>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <CommentEditor
        key={newComposer}
        {...editorProps}
        label="Add a comment"
        action="Post comment"
        onSubmit={(body) => mutation.mutate({ kind: "new", body })}
      />
      {query.isPending && <LoadingRows count={3} />}
      {query.isError && <Failure error={query.error} />}
      {query.data && !threads.length && <Nothing title="No comments yet" />}
      {threads.length > 0 && (
        <ul aria-label="Comments" className="flex flex-col gap-4">
          {threads.map(renderThread)}
        </ul>
      )}
      {query.data && (page > 0 || page + size < query.data.total) && (
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={!page || mutation.isPending}
            onClick={() => {
              setComposer(undefined)
              setPage(Math.max(0, page - size))
            }}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={page + size >= query.data.total || mutation.isPending}
            onClick={() => {
              setComposer(undefined)
              setPage(page + size)
            }}
          >
            Next
          </Button>
        </div>
      )}
      <AlertDialog
        open={Boolean(remove)}
        onOpenChange={(open) => !open && setRemove(undefined)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this comment?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the comment from Jira.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                remove &&
                mutation.mutate({ id: String(remove.id), kind: "remove" })
              }
            >
              Delete comment
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

export function ActivityPanel({ issueKey }: { issueKey: string }) {
  const [page, setPage] = useState(0)
  const activity = useQuery({
    queryKey: ["jira", "activity", issueKey, page],
    queryFn: ({ signal }) =>
      api<{
        values: Activity[]
        total: number
        maxResults: number
        isLast: boolean
      }>(
        `${issuePath(issueKey)}/activity?startAt=${page}`,
        "GET",
        undefined,
        signal
      ),
  })
  if (activity.isPending) return <LoadingRows count={4} />
  if (activity.isError) return <Failure error={activity.error} />
  const data = activity.data
  return (
    <div className="flex flex-col gap-4">
      {!data.values.length && <Nothing title="No field changes yet" />}
      {!!data.values.length && (
        <Timeline>
          {data.values.map((entry) => (
            <li
              key={entry.id}
              className="relative flex items-start gap-3 text-xs"
            >
              <UserAvatar
                user={entry.author}
                size="sm"
                className="relative bg-card ring-4 ring-card"
              />
              <div className="min-w-0 flex-1 pt-1.5 leading-relaxed wrap-break-word text-muted-foreground">
                <strong className="font-medium text-foreground">
                  {entry.author?.displayName ?? "Jira user"}
                </strong>
                {" changed "}
                {entry.items.map((item, index) => (
                  <span key={index}>
                    {index > 0 && <span aria-hidden> · </span>}
                    <span className="font-medium text-foreground">
                      {item.field}
                    </span>
                    {" from "}
                    {item.fromString || "empty"}
                    {" to "}
                    {item.toString || "empty"}
                  </span>
                ))}
              </div>
              <div className="pt-1.5 text-right">
                <TimelineTime date={entry.created} />
              </div>
            </li>
          ))}
        </Timeline>
      )}
      {(page > 0 || !data.isLast) && (
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={!page}
            onClick={() => setPage(Math.max(0, page - data.maxResults))}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={data.isLast}
            onClick={() => setPage(page + data.maxResults)}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  )
}
