import { usePreferences } from "@/hooks/use-preferences"
import { usePageTitle } from "@/hooks/use-page-title"
import {
  StatusIcon,
  statusCategoryTone,
  statusTone,
  transitionLabel,
  type StatusTone,
} from "@/components/issues/issue-tones"
import { Pin } from "lucide-react"
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core"
import { CSS } from "@dnd-kit/utilities"
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import {
  ArrowLeft,
  ArrowUpRight,
  Columns3,
  GripVertical,
  List,
} from "lucide-react"
import { useEffect, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { toast } from "sonner"
import {
  Failure,
  Heading,
  LoadingRows,
  Nothing,
  Picker,
  SearchBox,
} from "@/components/common"
import {
  IssueTable,
  Priority,
  StatusBadge,
} from "@/components/issues/issue-list"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api } from "@/lib/api"
import {
  detailQuery,
  metaQuery,
  transitionQuery,
  useTransition,
} from "@/hooks/use-data"
import type {
  Board,
  BoardWorkspace,
  Column,
  Issue,
  Transition,
} from "@/lib/types"
import { cn } from "@/lib/utils"

import {
  hasTransitionFields,
  TransitionFields,
} from "@/components/issues/transition-fields"

export function BoardsPage() {
  const { boardId } = useParams()
  return boardId ? <Workspace key={boardId} boardId={boardId} /> : <Directory />
}

function Directory() {
  usePageTitle("Boards")
  const { preferences, save } = usePreferences()
  const pins = preferences.data?.pinnedBoards ?? []
  const isPinned = (board: Board) => pins.includes(String(board.id))
  const [text, setText] = useState("")
  const [kind, setKind] = useState("all")
  const boards = useQuery({
    queryKey: ["jira", "boards"],
    queryFn: ({ signal }) =>
      api<Board[]>("/jira/boards", "GET", undefined, signal),
  })
  const search = text.trim().toLowerCase()
  const items = boards.data?.filter(
    (item) =>
      (kind === "all" || item.type === kind) &&
      [
        item.name,
        item.location?.projectKey,
        item.location?.projectName,
        item.location?.displayName,
      ].some((value) => value?.toLowerCase().includes(search))
  )
  const sorted = items?.toSorted(
    (a, b) =>
      Number(isPinned(b)) - Number(isPinned(a)) ||
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
  )
  return (
    <>
      <Heading
        title="Boards"
        description="Browse your Jira Software boards and open a team workspace."
      />
      <Card>
        <CardHeader>
          <CardTitle>Board directory</CardTitle>
          <CardDescription>
            {items
              ? `${items.length} ${items.length === 1 ? "board" : "boards"}`
              : "Available Jira boards"}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <FieldGroup className="flex-row flex-wrap items-center justify-between gap-3">
            <SearchBox
              className="w-full sm:w-72"
              label="Find a board or project"
              value={text}
              onChange={setText}
            />
            <Field className="w-auto">
              <ToggleGroup
                type="single"
                variant="outline"
                spacing={0}
                value={kind}
                aria-label="Board type"
                onValueChange={(value) => value && setKind(value)}
              >
                <ToggleGroupItem value="all">All boards</ToggleGroupItem>
                <ToggleGroupItem value="scrum">Scrum</ToggleGroupItem>
                <ToggleGroupItem value="kanban">Kanban</ToggleGroupItem>
              </ToggleGroup>
            </Field>
          </FieldGroup>
          {boards.isPending && <LoadingRows />}
          {boards.isError && <Failure error={boards.error} />}
          {items?.length === 0 && <Nothing title="No boards match" />}
          {!!items?.length && (
            <div className="rounded-lg border">
              {sorted?.map((board, index) => {
                const id = String(board.id)
                const pinned = isPinned(board)
                return (
                  <div key={board.id}>
                    {index > 0 && <Separator />}
                    <div className="flex items-center gap-1 pr-3">
                      <Link
                        to={`/boards/${board.id}`}
                        className="flex min-w-0 flex-1 items-center gap-2 px-2 py-3 hover:bg-muted sm:gap-3 sm:px-3"
                      >
                        <span className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
                          <Columns3 aria-hidden="true" className="size-4" />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="truncate font-medium">
                            {board.name}
                          </span>
                          {board.location && (
                            <span className="truncate text-xs text-muted-foreground">
                              {[
                                board.location.projectName ||
                                  board.location.displayName,
                                board.location.projectKey,
                              ]
                                .filter(
                                  (value, i, parts) =>
                                    value && parts.indexOf(value) === i
                                )
                                .join(" · ")}
                            </span>
                          )}
                        </span>
                        <Badge variant="outline" className="capitalize">
                          {board.type}
                        </Badge>
                        <ArrowUpRight
                          aria-hidden="true"
                          className="hidden size-4 shrink-0 text-muted-foreground sm:block"
                        />
                      </Link>
                      <Button
                        variant={pinned ? "brandSoft" : "ghost"}
                        size="icon-sm"
                        aria-label={`${pinned ? "Unpin" : "Pin"} board ${board.name}`}
                        title={pinned ? "Unpin board" : "Pin board"}
                        aria-pressed={pinned}
                        disabled={!preferences.isSuccess || save.isPending}
                        onClick={() =>
                          save.mutate({
                            pinnedBoards: pinned
                              ? pins.filter((item) => item !== id)
                              : [...pins, id],
                          })
                        }
                      >
                        <Pin
                          className={
                            pinned ? "fill-current" : "text-muted-foreground"
                          }
                        />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </>
  )
}

function Ticket({ issue }: { issue: Issue }) {
  const client = useQueryClient()
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    isDragging,
  } = useDraggable({ id: issue.key })
  const prefetch = () =>
    void client.prefetchQuery(detailQuery(issue.key, { trace: false }))
  return (
    <article
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform) }}
      className={cn(
        "relative flex flex-col gap-2 rounded-lg border bg-card p-3",
        isDragging && "z-10 shadow-lg"
      )}
      onMouseEnter={prefetch}
    >
      <div className="flex items-center justify-between gap-2">
        <Link
          to={`/issues/${encodeURIComponent(issue.key)}`}
          onFocus={prefetch}
          className="font-mono text-xs font-medium text-brand hover:underline"
        >
          {issue.key}
        </Link>
        <Button
          ref={setActivatorNodeRef}
          variant="ghost"
          size="icon-xs"
          className="cursor-grab touch-none"
          aria-label={`Move ${issue.key}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical />
        </Button>
      </div>
      <Link
        to={`/issues/${encodeURIComponent(issue.key)}`}
        className="line-clamp-3 text-sm font-medium hover:underline"
      >
        {issue.fields.summary}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Priority name={issue.fields.priority?.name} />
        <StatusBadge status={issue.fields.status} />
      </div>
    </article>
  )
}

function columnStatusTone(
  column: Column,
  statusTones: ReadonlyMap<string, StatusTone | undefined>
) {
  const [first, ...rest] = column.statuses ?? []
  const tone = first && statusTones.get(first.id)
  if (tone && rest.every(({ id }) => statusTones.get(id) === tone)) return tone
}

function BoardColumn({
  id,
  column,
  issues,
  tone,
  unmapped,
}: {
  id: string
  column: Column
  issues: Issue[]
  tone?: StatusTone
  unmapped?: boolean
}) {
  const { setNodeRef, isOver } = useDroppable({ id, disabled: unmapped })
  return (
    <section
      ref={setNodeRef}
      className={cn(
        "flex min-h-72 w-64 shrink-0 flex-col gap-3 rounded-xl border bg-tray p-3",
        isOver && "border-brand bg-accent"
      )}
    >
      <h2 className="flex items-center justify-between gap-2 text-sm font-semibold">
        <span className="flex min-w-0 items-center gap-2">
          <StatusIcon tone={tone} className="size-3.5" />
          <span className="truncate">{column.name}</span>
        </span>
        <Badge variant="secondary">{issues.length}</Badge>
      </h2>
      {issues.map((issue) => (
        <Ticket key={issue.key} issue={issue} />
      ))}
      {!issues.length && (
        <div className="grid min-h-20 place-items-center rounded-lg border border-dashed px-3 text-xs text-muted-foreground">
          No issues
        </div>
      )}
    </section>
  )
}

function Workspace({ boardId }: { boardId: string }) {
  const [sprint, setSprint] = useState("all")
  const [mine, setMine] = useState(false)
  const [text, setText] = useState("")
  const [debounced, setDebounced] = useState("")
  const { preferences, save } = usePreferences()
  const mode = preferences.data?.boardViews[boardId] ?? "list"
  const meta = useQuery({ ...metaQuery, enabled: mode === "kanban" })
  const statusTones = new Map(
    meta.data?.statuses?.map(({ id, statusCategory }) => [
      id,
      statusCategoryTone(statusCategory?.key),
    ])
  )
  const [tokens, setTokens] = useState<(string | undefined)[]>([undefined])
  const [choose, setChoose] = useState<{
    key: string
    transitions: Transition[]
  }>()
  const [required, setRequired] = useState<{
    key: string
    transition: Transition
  }>()
  const client = useQueryClient()
  const transition = useTransition()
  function selectTransition(key: string, item: Transition) {
    if (hasTransitionFields(item)) setRequired({ key, transition: item })
    else transition.mutate({ key, transition: item })
  }
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor)
  )
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(text.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [text])
  const params = new URLSearchParams()
  if (sprint !== "all") params.set("sprint", sprint)
  if (mine) params.set("mine", "true")
  if (debounced) params.set("q", debounced)
  const token = tokens.at(-1)
  if (token) params.set("nextPageToken", token)
  const query = useQuery({
    queryKey: ["jira", "board", boardId, params.toString()],
    queryFn: ({ signal }) =>
      api<BoardWorkspace>(
        `/jira/boards/${encodeURIComponent(boardId)}?${params}`,
        "GET",
        undefined,
        signal
      ),
    placeholderData: keepPreviousData,
  })
  const data = query.data
  usePageTitle(data ? `${data.configuration.name} · Boards` : "Boards")
  const columns = data?.configuration.columnConfig?.columns ?? []
  const unmapped =
    data?.issues.filter(
      (issue) =>
        !columns.some((column) =>
          column.statuses?.some(
            (status) => status.id === issue.fields.status?.id
          )
        )
    ) ?? []
  const loading =
    query.isPending || query.isPlaceholderData || text.trim() !== debounced
  async function move(event: DragEndEvent) {
    if (!data || !event.over || loading || transition.isPending) return
    const issue = data.issues.find((item) => item.key === event.active.id)
    const column = columns[Number(event.over.id)]
    if (
      !issue ||
      !column ||
      column.statuses?.some((status) => status.id === issue.fields.status?.id)
    )
      return
    try {
      const available = await client.fetchQuery({
        ...transitionQuery(issue.key),
        staleTime: 0,
      })
      const transitions = available.filter((item) =>
        column.statuses?.some((status) => status.id === item.to.id)
      )
      if (transitions.length === 1) selectTransition(issue.key, transitions[0])
      else if (transitions.length) setChoose({ key: issue.key, transitions })
      else toast.error(`No available transition to ${column.name}`)
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Couldn’t load Jira transitions"
      )
    }
  }
  return (
    <>
      <div className="flex flex-col items-start gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/boards">
            <ArrowLeft data-icon="inline-start" />
            All boards
          </Link>
        </Button>
        <Heading
          title={data?.configuration.name ?? "Board"}
          description="View issues by workflow column or as a list."
        />
      </div>
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>Board workspace</CardTitle>
            <ToggleGroup
              type="single"
              variant="outline"
              spacing={0}
              value={mode}
              aria-label="Board view"
              disabled={!preferences.isSuccess || save.isPending}
              onValueChange={(value) => {
                if (value === "list" || value === "kanban")
                  save.mutate({ boardViews: { [boardId]: value } })
              }}
            >
              <ToggleGroupItem value="kanban">
                <Columns3 data-icon="inline-start" />
                Kanban
              </ToggleGroupItem>
              <ToggleGroupItem value="list">
                <List data-icon="inline-start" />
                List
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
        </CardHeader>
        <CardContent>
          <FieldGroup className="flex-row flex-wrap items-center gap-3">
            <SearchBox
              className="w-full sm:w-64"
              label="Filter board issues"
              placeholder="Find an issue…"
              value={text}
              onChange={(value) => {
                setText(value)
                setTokens([undefined])
              }}
            />
            {data?.configuration.type === "scrum" && (
              <Picker
                className="w-full sm:w-60"
                label="Sprint"
                hiddenLabel
                value={sprint}
                onChange={(value) => {
                  setSprint(value)
                  setTokens([undefined])
                }}
                options={[
                  { value: "all", label: "All sprints" },
                  ...data.sprints.map((item) => ({
                    value: String(item.id),
                    label: `${item.name} · ${item.state}`,
                  })),
                ]}
              />
            )}
            <Field orientation="horizontal" className="w-auto">
              <Switch
                id="board-mine"
                checked={mine}
                onCheckedChange={(value) => {
                  setMine(value)
                  setTokens([undefined])
                }}
              />
              <FieldLabel htmlFor="board-mine">Only my issues</FieldLabel>
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter className="flex justify-between gap-3">
          <Badge variant="secondary">
            {data?.issues.length ?? "—"} on this page
          </Badge>
          <div className="flex gap-2">
            {tokens.length > 1 && (
              <Button
                variant="outline"
                disabled={loading}
                onClick={() => setTokens((old) => old.slice(0, -1))}
              >
                Previous
              </Button>
            )}
            {data?.nextPageToken && (
              <Button
                variant="outline"
                disabled={loading}
                onClick={() => setTokens((old) => [...old, data.nextPageToken])}
              >
                Next
              </Button>
            )}
          </div>
        </CardFooter>
      </Card>
      {query.isError && <Failure error={query.error} />}
      {!query.isError && mode === "list" && (
        <div className="overflow-hidden rounded-lg border">
          <IssueTable issues={data?.issues} loading={loading} />
        </div>
      )}
      {!query.isError &&
        mode === "kanban" &&
        (loading ? (
          <div className="flex gap-3 overflow-hidden">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton className="h-72 w-64 shrink-0" key={index} />
            ))}
          </div>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={(args) => {
              const hits = pointerWithin(args)
              return hits.length || args.pointerCoordinates
                ? hits
                : rectIntersection(args)
            }}
            onDragEnd={(event) => void move(event)}
          >
            <div className="flex min-w-0 gap-3 overflow-x-auto pb-4">
              {columns.map((column, index) => (
                <BoardColumn
                  key={index}
                  id={String(index)}
                  column={column}
                  tone={columnStatusTone(column, statusTones)}
                  issues={
                    data?.issues.filter((issue) =>
                      column.statuses?.some(
                        (status) => status.id === issue.fields.status?.id
                      )
                    ) ?? []
                  }
                />
              ))}
              {!!unmapped.length && (
                <BoardColumn
                  id="unmapped"
                  column={{ name: "Unmapped", statuses: [] }}
                  issues={unmapped}
                  unmapped
                />
              )}
              {!columns.length && !unmapped.length && (
                <Nothing title="No board columns available" />
              )}
            </div>
          </DndContext>
        ))}
      <Dialog
        open={Boolean(choose)}
        onOpenChange={(open) => !open && setChoose(undefined)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Choose a transition</DialogTitle>
            <DialogDescription>
              Jira has multiple workflow transitions into this column.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {choose?.transitions.map((item) => (
              <Button
                variant="outline"
                key={item.id}
                className="h-auto min-h-8 items-start py-1.5 text-left whitespace-normal"
                onClick={() => {
                  setChoose(undefined)
                  selectTransition(choose.key, item)
                }}
              >
                <StatusIcon tone={statusTone(item.to)} className="mt-0.5" />
                <span className="min-w-0 wrap-anywhere">
                  {transitionLabel(item)}
                </span>
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      {required && (
        <TransitionFields
          issueKey={required.key}
          transition={required.transition}
          close={() => setRequired(undefined)}
        />
      )}
    </>
  )
}
