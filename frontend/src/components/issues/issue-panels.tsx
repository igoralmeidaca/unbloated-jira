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
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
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
} from "@/lib/types"
import { relativeTime } from "@/lib/utils"
import { ADF, plainText } from "./adf"
import { StatusBadge } from "./issue-list"

import {
  editCommentDraft,
  emptyDraft,
  MentionTextarea,
} from "./comment-mentions"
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
                      void client.prefetchQuery(detailQuery(row.key))
                    }
                    onFocus={() =>
                      void client.prefetchQuery(detailQuery(row.key))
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

export function CommentsPanel({
  issueKey,
  currentUser,
  attachments,
  mediaIds,
}: {
  issueKey: string
  currentUser: JiraUser
  attachments?: Attachment[]
  mediaIds?: Record<string, string>
}) {
  const [page, setPage] = useState(0)
  const [draft, setDraft] = useState(emptyDraft)
  const text = draft.text
  const [reply, setReply] = useState<Comment>()
  const [edit, setEdit] = useState<Comment>()
  const [remove, setRemove] = useState<Comment>()
  const client = useQueryClient()
  const path = `${issuePath(issueKey)}/comments`
  const query = useQuery({
    queryKey: ["jira", "comments", issueKey, page],
    queryFn: ({ signal }) =>
      api<{
        comments: Comment[]
        total: number
        maxResults: number
        mediaIds?: Record<string, string>
      }>(`${path}?startAt=${page}`, "GET", undefined, signal),
  })
  const commentMediaIds = { ...mediaIds, ...query.data?.mediaIds }
  function reset() {
    setDraft(emptyDraft)
    setReply(undefined)
    setEdit(undefined)
  }
  const mutation = useMutation({
    mutationFn: (command: {
      id?: string
      remove?: boolean
    }): Promise<Comment | void> =>
      command.remove
        ? api<void>(`${path}/${command.id}`, "DELETE")
        : api<Comment>(
            command.id ? `${path}/${command.id}` : path,
            command.id ? "PUT" : "POST",
            {
              markdown: text,
              mentions: draft.mentions.map((mention) => ({
                ...mention,
                start: Array.from(text.slice(0, mention.start)).length,
              })),
              ...(reply && { replyTo: reply.id }),
            }
          ),
    onSuccess: (_, command) => {
      if (!command.remove) reset()
      if (command.remove && query.data?.comments.length === 1 && page > 0)
        setPage(Math.max(0, page - query.data.maxResults))
      if (!command.id && query.data)
        setPage(
          Math.floor(query.data.total / Math.max(1, query.data.maxResults)) *
            query.data.maxResults
        )
      return client.invalidateQueries({
        queryKey: ["jira", "comments", issueKey],
      })
    },
    onError: (error) => toast.error(error.message),
  })
  const size = query.data?.maxResults || 50
  return (
    <div className="flex flex-col gap-5">
      <form
        className="flex items-start gap-3"
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            (event.metaKey || event.ctrlKey) &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault()
            event.currentTarget.requestSubmit()
          }
        }}
        onSubmit={(event) => {
          event.preventDefault()
          if (text.trim() && !mutation.isPending)
            mutation.mutate({ id: edit?.id })
        }}
      >
        <UserAvatar user={currentUser} size="sm" className="mt-1" />
        <FieldGroup className="min-w-0 flex-1 gap-2 rounded-2xl bg-input/50 p-2 focus-within:ring-3 focus-within:ring-ring/30">
          <Field>
            <FieldLabel htmlFor="comment-text">
              {edit
                ? "Edit comment"
                : reply
                  ? `Reply to ${reply.author.displayName}`
                  : "Add a comment"}
            </FieldLabel>
            {reply && (
              <blockquote className="border-l-2 border-border px-3 text-sm text-muted-foreground">
                {plainText(reply.body).slice(0, 240)}
              </blockquote>
            )}
            <MentionTextarea
              key={edit?.id ?? reply?.id ?? "new"}
              draft={draft}
              onChange={setDraft}
            />
            <FieldDescription>
              Markdown and @mentions supported. Use ⌘/Ctrl+Enter to post.
            </FieldDescription>
          </Field>
          <Field orientation="horizontal">
            <Button type="submit" disabled={!text.trim() || mutation.isPending}>
              {mutation.isPending && <Spinner data-icon="inline-start" />}
              {edit ? "Save comment" : reply ? "Post reply" : "Post comment"}
            </Button>
            {(edit || reply) && (
              <Button type="button" variant="outline" onClick={reset}>
                Cancel
              </Button>
            )}
          </Field>
        </FieldGroup>
      </form>
      {query.isPending && <LoadingRows count={3} />}
      {query.isError && <Failure error={query.error} />}
      {query.data?.comments.length === 0 && <Nothing title="No comments yet" />}
      {!!query.data?.comments.length && (
        <Timeline>
          {query.data.comments.map((comment) => (
            <li key={comment.id} className="relative flex gap-3">
              <UserAvatar
                user={comment.author}
                size="sm"
                className="relative ring-4 ring-card"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-2 rounded-2xl rounded-tl-md border bg-tray px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-1">
                  <strong className="mr-1 min-w-0 truncate text-xs font-medium">
                    {comment.author?.displayName ?? "Jira user"}
                  </strong>
                  <TimelineTime date={comment.created} />
                  <div className="ml-auto flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setEdit(undefined)
                        setReply(comment)
                        setDraft(emptyDraft)
                        requestAnimationFrame(() =>
                          document.getElementById("comment-text")?.focus()
                        )
                      }}
                    >
                      <MessageSquareReply data-icon="inline-start" />
                      Reply
                    </Button>
                    {currentUser.accountId &&
                      currentUser.accountId === comment.author?.accountId && (
                        <>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label="Edit comment"
                            onClick={() => {
                              setReply(undefined)
                              setEdit(comment)
                              setDraft(editCommentDraft(comment.body))
                              requestAnimationFrame(() =>
                                document.getElementById("comment-text")?.focus()
                              )
                            }}
                          >
                            <Pencil />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label="Delete comment"
                            onClick={() => setRemove(comment)}
                          >
                            <Trash2 />
                          </Button>
                        </>
                      )}
                  </div>
                </div>
                <ADF
                  document={comment.body}
                  attachments={attachments}
                  mediaIds={commentMediaIds}
                />
              </div>
            </li>
          ))}
        </Timeline>
      )}
      {query.data && (page > 0 || page + size < query.data.total) && (
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={!page}
            onClick={() => setPage(Math.max(0, page - size))}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={page + size >= query.data.total}
            onClick={() => setPage(page + size)}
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
                remove && mutation.mutate({ id: remove.id, remove: true })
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
