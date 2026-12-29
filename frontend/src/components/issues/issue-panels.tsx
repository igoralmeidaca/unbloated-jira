import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Download,
  FileText,
  MessageSquareReply,
  Pencil,
  Trash2,
} from "lucide-react"
import { useEffect, useId, useRef, useState, type ReactNode } from "react"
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
import {
  Attachment as AttachmentTile,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from "@/components/ui/attachment"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { api, attachmentPath, issuePath } from "@/lib/api"
import { activityQueryKey, detailQuery } from "@/hooks/use-data"
import { usePreferences } from "@/hooks/use-preferences"
import type { Activity, Attachment, Comment, JiraUser, Node } from "@/lib/types"
import { cn, relativeTime } from "@/lib/utils"
import { ADF } from "./adf"

import { CommentEditor } from "./comment-editor"
import { IssueSection } from "./issue-section"
import { Lightbox, previewable } from "./lightbox"

export function Attachments({ attachments }: { attachments: Attachment[] }) {
  const [active, setActive] = useState<Attachment>()
  if (!attachments.length) return null
  return (
    <IssueSection
      title="Attachments"
      metadata={`${attachments.length} ${attachments.length === 1 ? "file" : "files"}`}
    >
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-3">
        {attachments.map((item) => {
          const image = previewable(item.mimeType)
          const extensionIndex = item.filename.lastIndexOf(".")
          const type =
            extensionIndex > 0 && extensionIndex < item.filename.length - 1
              ? item.filename.slice(extensionIndex + 1).toUpperCase()
              : "File"
          const size =
            item.size >= 1024 * 1024
              ? `${(item.size / (1024 * 1024)).toLocaleString(undefined, { maximumFractionDigits: 1 })} MB`
              : `${Math.ceil(item.size / 1024).toLocaleString()} KB`

          return (
            <li key={item.id} className="min-w-0">
              <AttachmentTile className="w-full min-w-0 flex-nowrap">
                <AttachmentMedia variant={image ? "image" : "icon"}>
                  {image ? (
                    <img
                      loading="lazy"
                      src={attachmentPath(item.id, "?thumbnail=true")}
                      alt=""
                    />
                  ) : (
                    <FileText aria-hidden />
                  )}
                </AttachmentMedia>
                <AttachmentContent>
                  <AttachmentTitle title={item.filename}>
                    {item.filename}
                  </AttachmentTitle>
                  <AttachmentDescription>
                    {type} · {size}
                  </AttachmentDescription>
                </AttachmentContent>
                {image && (
                  <AttachmentTrigger
                    className="rounded-2xl focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`Preview ${item.filename}`}
                    title={item.filename}
                    onClick={() => setActive(item)}
                  />
                )}
                <AttachmentActions>
                  <AttachmentAction asChild>
                    <a
                      href={attachmentPath(item.id, "?download=true")}
                      download={item.filename}
                      aria-label={`Download ${item.filename}`}
                    >
                      <Download />
                    </a>
                  </AttachmentAction>
                </AttachmentActions>
              </AttachmentTile>
            </li>
          )
        })}
      </ul>
      <Lightbox attachment={active} close={() => setActive(undefined)} />
    </IssueSection>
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
  const { preferences } = usePreferences()
  const animate =
    !preferences.isPending && preferences.data?.beamAnimations !== false
  const [page, setPage] = useState(0)
  const [composer, setComposer] = useState<{
    kind: "reply" | "edit"
    id: string
  }>()
  const [newCommentOpen, setNewCommentOpen] = useState(false)
  const newCommentBar = useRef<HTMLDivElement>(null)
  const newCommentTrigger = useRef<HTMLButtonElement>(null)
  const restoreTriggerFocus = useRef(false)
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

  useEffect(() => {
    function openWithShortcut(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.key.toLowerCase() !== "m"
      ) {
        return
      }

      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest(
            "input, textarea, select, [role=textbox], [role=combobox], [role=menu], [role=listbox]"
          ))
      ) {
        return
      }

      const trigger = newCommentTrigger.current
      if (
        !trigger ||
        document.querySelector(
          "[data-state=open]:is([role=dialog], [role=alertdialog], [role=menu], [role=listbox])"
        )
      ) {
        return
      }

      const { top, bottom } = trigger.getBoundingClientRect()
      if (top < 0 || bottom > window.innerHeight) return

      event.preventDefault()
      setNewCommentOpen(true)
    }

    window.addEventListener("keydown", openWithShortcut)
    return () => window.removeEventListener("keydown", openWithShortcut)
  }, [])

  useEffect(() => {
    if (newCommentOpen) {
      newCommentBar.current?.scrollIntoView({ block: "nearest" })
    } else if (restoreTriggerFocus.current) {
      restoreTriggerFocus.current = false
      newCommentTrigger.current?.focus({ preventScroll: true })
    }
  }, [newCommentOpen])

  function closeNewComment() {
    restoreTriggerFocus.current = true
    setNewCommentOpen(false)
  }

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
        closeNewComment()
        setPage(0)
        toast.success("Comment posted")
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

  function renderThread(
    { comment, replies }: CommentThread,
    connector?: ReactNode
  ): ReactNode {
    const id = String(comment.id)
    const parentId = String(comment.parentId ?? "").trim()
    const orphaned =
      parentId !== "" && parentId !== "0" && !visible.has(parentId)
    const active = composer?.id === id ? composer.kind : undefined
    const ours =
      currentUser.accountId &&
      currentUser.accountId === comment.author?.accountId
    return (
      <li key={id} className="relative flex min-w-0 flex-col gap-3">
        {connector}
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
            <UserAvatar user={comment.author} size="sm" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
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
          <div className="ml-6 flex min-w-0 flex-col gap-3 sm:ml-9">
            {replies.length > 0 && (
              <ul aria-label="Replies" className="flex flex-col gap-3">
                {replies.map((reply) => renderThread(reply))}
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
      {query.isPending && <LoadingRows count={3} />}
      {query.isError && <Failure error={query.error} />}
      {query.data && !threads.length && <Nothing title="No comments yet" />}
      {threads.length > 0 && (
        <ul aria-label="Comments" className="flex flex-col gap-6">
          {threads.map((thread, index) =>
            renderThread(
              thread,
              index < threads.length - 1 && (
                <ActivityBeam
                  index={index}
                  count={threads.length - 1}
                  single={false}
                  animate={animate}
                />
              )
            )
          )}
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
      <div
        ref={newCommentBar}
        hidden={Boolean(composer)}
        className={cn(
          "sticky bottom-0 z-20 bg-background pb-4",
          !newCommentOpen && "pt-3"
        )}
      >
        {newCommentOpen ? (
          <div className="-mx-3 max-h-[min(36rem,calc(100svh-2rem))] overflow-y-auto px-3 pt-3 pb-1">
            <CommentEditor
              {...editorProps}
              label="Add a comment"
              action="Post comment"
              showHeader={false}
              onCancel={closeNewComment}
              onSubmit={(body) => mutation.mutate({ kind: "new", body })}
            />
          </div>
        ) : !composer ? (
          <Button
            ref={newCommentTrigger}
            type="button"
            variant="outline"
            aria-keyshortcuts="M"
            className="h-11 w-full justify-between rounded-xl bg-card px-3 shadow-sm dark:bg-card"
            onClick={() => setNewCommentOpen(true)}
          >
            Add a comment
            <kbd
              aria-hidden="true"
              className="rounded-md border bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground"
            >
              M
            </kbd>
          </Button>
        ) : null}
      </div>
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

const BEAM_STEP_MS = 500

function ActivityBeam({
  index,
  count,
  single,
  animate,
}: {
  index: number
  count: number
  single: boolean
  animate: boolean
}) {
  const gradient = useId()

  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute top-6 left-3 w-1 -translate-x-1/2",
        single ? "bottom-0" : "-bottom-6"
      )}
    >
      <svg
        viewBox="0 0 4 100"
        preserveAspectRatio="none"
        className="block size-full"
        data-slot="activity-beam"
      >
        <defs>
          <linearGradient
            id={gradient}
            gradientUnits="userSpaceOnUse"
            x2="0"
            y2="100"
          >
            <stop offset="0%" stopColor="var(--success)" />
            <stop offset="100%" stopColor="var(--info)" />
          </linearGradient>
        </defs>
        <path d="M2 0V100" stroke="var(--border)" strokeWidth="2" />
        {animate && (
          <path
            d="M2 0V100"
            stroke={`url(#${gradient})`}
            strokeWidth="4"
            strokeDasharray="40 160"
            className="activity-beam-pulse"
            style={{
              animationDuration: `${count * BEAM_STEP_MS}ms`,
              animationDelay: `${index * BEAM_STEP_MS}ms`,
              // Move during this connector's slot, then wait for the others.
              animationTimingFunction: `linear(0, 1 ${100 / count}%, 1)`,
            }}
          />
        )}
      </svg>
    </span>
  )
}

export function ActivityPanel({ issueKey }: { issueKey: string }) {
  const [page, setPage] = useState(0)
  const { preferences } = usePreferences()
  const animate =
    !preferences.isPending && preferences.data?.beamAnimations !== false

  const activity = useQuery({
    queryKey: [...activityQueryKey(issueKey), page],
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
  const beamCount = Math.max(1, data.values.length - 1)

  return (
    <div className="flex flex-col gap-4">
      {!data.values.length && <Nothing title="No field changes yet" />}
      {!!data.values.length && (
        <ol className="flex flex-col gap-6">
          {data.values.map((entry, index) => (
            <li
              key={entry.id}
              className="relative flex items-start gap-3 text-xs only:min-h-11"
            >
              {(index < data.values.length - 1 || data.values.length === 1) && (
                <ActivityBeam
                  index={index}
                  count={beamCount}
                  single={data.values.length === 1}
                  animate={animate}
                />
              )}
              <UserAvatar user={entry.author} size="sm" className="bg-card" />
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
        </ol>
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
