import { Fragment, useId, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronsUpDown,
  Pencil,
  Plus,
  Settings,
  Trash2,
} from "lucide-react"
import { Link } from "react-router-dom"
import { toast } from "sonner"
import {
  Failure,
  Heading,
  LoadingRows,
  Nothing,
  SearchBox,
} from "@/components/common"
import {
  AlertDialog,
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
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  ClassificationForm,
  ClassificationSelect,
  ColorDot,
} from "@/components/work-logs/classification-fields"
import {
  PeriodControls,
  useWorkPeriod,
} from "@/components/work-logs/period-controls"
import { SyncTempoDialog } from "@/components/work-logs/sync-tempo-dialog"
import { usePageTitle } from "@/hooks/use-page-title"
import { usePreferences } from "@/hooks/use-preferences"
import {
  classificationsQuery,
  workLogsQuery,
  type Classification,
  type WorkLog,
} from "@/hooks/use-work-logs"
import { api } from "@/lib/api"
import { cn, dateLabel } from "@/lib/utils"
import { formatDuration } from "@/lib/work-colors"

export function WorkLogsPage() {
  usePageTitle("Work logs")
  const classifications = useQuery(classificationsQuery)
  return (
    <>
      <Heading title="Work logs" />
      {classifications.isError && (
        <Failure
          error={classifications.error}
          title="Couldn’t load classifications"
        />
      )}
      <Tabs defaultValue="confirmed" className="gap-4">
        <TabsList className="w-fit">
          <TabsTrigger value="confirmed">Confirmed logs</TabsTrigger>
          <TabsTrigger value="classifications">Classifications</TabsTrigger>
        </TabsList>
        <TabsContent
          value="confirmed"
          forceMount
          className="data-[state=inactive]:hidden"
        >
          <ConfirmedLogs classifications={classifications.data} />
        </TabsContent>
        <TabsContent value="classifications">
          <ClassificationList
            items={classifications.data}
            loading={classifications.isPending}
          />
        </TabsContent>
      </Tabs>
    </>
  )
}

const columns = [
  ["issueKey", "Ticket", "26%"],
  ["note", "Note", "auto"],
  ["workedDate", "Date", "8rem"],
  ["classification", "Classification", "10.5rem"],
  ["seconds", "Duration", "7.5rem"],
] as const

type WorkLogColumn = (typeof columns)[number][0]

function ConfirmedLogs({
  classifications,
}: {
  classifications?: Classification[]
}) {
  const period = useWorkPeriod()
  const { preferences, save } = usePreferences()
  const [classification, setClassification] = useState("")
  const [text, setText] = useState("")
  const [sort, setSort] = useState<{
    column: WorkLogColumn
    direction: "ascending" | "descending"
  }>()
  const [collapsedDays, setCollapsedDays] = useState(() => new Set<string>())
  const groupByDay = preferences.data?.groupWorkLogsByDay ?? true
  const byId = new Map(classifications?.map((item) => [item.id, item]))
  const activeClassification =
    !classifications || byId.has(classification) ? classification : ""
  const logs = useQuery(
    workLogsQuery(period.mode, period.period, activeClassification, text.trim())
  )
  const total = logs.data?.reduce((sum, item) => sum + item.seconds, 0) ?? 0
  const rows = logs.data ?? []
  const ordered = sort
    ? rows.toSorted((a, b) => {
        const { column, direction } = sort
        const order = direction === "ascending" ? 1 : -1
        if (column === "seconds") return (a.seconds - b.seconds) * order
        if (column === "classification") {
          return (
            (byId.get(a.classificationId)?.name ?? "").localeCompare(
              byId.get(b.classificationId)?.name ?? ""
            ) * order
          )
        }
        return (
          a[column].localeCompare(b[column], undefined, {
            numeric: column === "issueKey",
            sensitivity: "base",
          }) * order
        )
      })
    : rows
  const days = new Map<string, { rows: WorkLog[]; seconds: number }>()
  if (groupByDay) {
    for (const row of ordered) {
      const group = days.get(row.workedDate) ?? { rows: [], seconds: 0 }
      group.rows.push(row)
      group.seconds += row.seconds
      days.set(row.workedDate, group)
    }
  }
  const dayGroups = Array.from(days.entries()).sort(([a], [b]) =>
    sort?.column === "workedDate" && sort.direction === "ascending"
      ? a.localeCompare(b)
      : b.localeCompare(a)
  )

  function setColumnSort(column: WorkLogColumn) {
    setSort((old) =>
      old?.column !== column
        ? { column, direction: "ascending" }
        : old.direction === "ascending"
          ? { column, direction: "descending" }
          : undefined
    )
  }

  function toggleDay(day: string) {
    setCollapsedDays((old) => {
      const next = new Set(old)
      if (next.has(day)) next.delete(day)
      else next.add(day)
      return next
    })
  }

  function renderRow(row: WorkLog) {
    const item = byId.get(row.classificationId)
    return (
      <TableRow key={row.id}>
        <TableCell className="overflow-hidden px-3">
          <Link
            className="font-mono text-xs font-medium text-brand hover:underline"
            to={`/issues/${encodeURIComponent(row.issueKey)}`}
          >
            {row.issueKey}
          </Link>
          <div
            className="truncate text-xs text-muted-foreground"
            title={row.issueSummary}
          >
            {row.issueSummary}
          </div>
        </TableCell>
        <TableCell
          className="truncate px-3 text-xs text-muted-foreground"
          title={row.note}
        >
          {row.note || "—"}
        </TableCell>
        <TableCell className="px-3 text-xs text-muted-foreground">
          <time dateTime={row.workedDate}>
            {dateLabel(row.workedDate)?.text ?? row.workedDate}
          </time>
        </TableCell>
        <TableCell className="overflow-hidden px-3">
          {item && (
            <Badge variant="secondary" className="max-w-full">
              <ColorDot color={item.color} />
              <span className="truncate" title={item.name}>
                {item.name}
              </span>
            </Badge>
          )}
        </TableCell>
        <TableCell className="px-3 text-xs text-muted-foreground tabular-nums">
          {formatDuration(row.seconds)}
        </TableCell>
        <TableCell className="px-3 text-right">
          <div className="flex justify-end gap-1">
            <ChangeWorkLogClassification
              item={row}
              classifications={classifications}
            />
            <DeleteItem
              path={`/work-logs/${encodeURIComponent(row.id)}`}
              title="Delete work log"
              description={`Remove the ${formatDuration(row.seconds)} entry for ${row.issueKey} from your confirmed logs?`}
            />
          </div>
        </TableCell>
      </TableRow>
    )
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PeriodControls period={period} />
          <div className="ml-auto">
            <SyncTempoDialog />
          </div>
        </div>
      </CardHeader>
      <CardContent className="min-w-0">
        <div className="overflow-hidden rounded-lg border">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
            <div className="flex min-w-0 flex-[1_1_28rem] flex-wrap gap-2">
              <FieldGroup className="max-w-full min-w-0 sm:w-56">
                <SearchBox
                  label="Search tickets"
                  value={text}
                  onChange={setText}
                />
              </FieldGroup>
              <FieldGroup className="max-w-full min-w-0 sm:w-52">
                <Field>
                  <ClassificationSelect
                    value={activeClassification}
                    onChange={setClassification}
                    items={classifications ?? []}
                    all
                    disabled={!classifications}
                    label="Filter by classification"
                  />
                </Field>
              </FieldGroup>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <WorkLogTableSettings
                groupByDay={groupByDay}
                disabled={!preferences.isSuccess || save.isPending}
                onToggleGroup={(value) =>
                  save.mutate({ groupWorkLogsByDay: value })
                }
              />
            </div>
          </div>
          {logs.isPending && <LoadingRows count={4} />}
          {logs.isError && (
            <div className="p-3">
              <Failure error={logs.error} />
            </div>
          )}
          {logs.data?.length === 0 && (
            <Nothing title="No confirmed work logs for these filters" />
          )}
          {rows.length > 0 && (
            <Table className="min-w-[51rem] table-fixed">
              <colgroup>
                {columns.map(([column, , width]) => (
                  <col key={column} style={{ width }} />
                ))}
                <col style={{ width: "6rem" }} />
              </colgroup>
              <TableHeader>
                <TableRow>
                  {columns.map(([column, label]) => {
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
                        <Button
                          variant="ghost"
                          size="xs"
                          className="-ml-2 max-w-full"
                          onClick={() => setColumnSort(column)}
                        >
                          <span className="truncate">{label}</span>
                          <Icon data-icon="inline-end" />
                        </Button>
                      </TableHead>
                    )
                  })}
                  <TableHead className="px-3 text-right text-xs">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {groupByDay
                  ? dayGroups.map(([day, group]) => {
                      const collapsed = collapsedDays.has(day)
                      return (
                        <Fragment key={day}>
                          <TableRow className="bg-tray/70 hover:bg-tray/70">
                            <TableCell
                              colSpan={columns.length + 1}
                              className="h-9 px-3 py-0"
                            >
                              <button
                                type="button"
                                aria-expanded={!collapsed}
                                onClick={() => toggleDay(day)}
                                className="-ml-1 flex max-w-full items-center gap-2 rounded-lg px-1 py-1 text-sm font-medium hover:bg-muted"
                              >
                                <ChevronDown
                                  className={cn(
                                    "size-3.5 shrink-0 text-muted-foreground transition-transform",
                                    collapsed && "-rotate-90"
                                  )}
                                />
                                <time dateTime={day}>
                                  {dateLabel(day)?.text ?? day}
                                </time>
                                <span className="text-xs font-normal text-subtle-foreground tabular-nums">
                                  {group.rows.length}{" "}
                                  {group.rows.length === 1
                                    ? "entry"
                                    : "entries"}
                                </span>
                                <span className="text-xs font-normal text-subtle-foreground tabular-nums">
                                  {formatDuration(group.seconds)}
                                </span>
                              </button>
                            </TableCell>
                          </TableRow>
                          {!collapsed && group.rows.map(renderRow)}
                        </Fragment>
                      )
                    })
                  : ordered.map(renderRow)}
              </TableBody>
            </Table>
          )}
        </div>
      </CardContent>
      {logs.data && (
        <CardFooter className="justify-between gap-3 border-t tabular-nums">
          <span>
            {logs.data.length} {logs.data.length === 1 ? "entry" : "entries"}
          </span>
          <strong>Total {formatDuration(total)}</strong>
        </CardFooter>
      )}
    </Card>
  )
}

function ChangeWorkLogClassification({
  item,
  classifications,
}: {
  item: WorkLog
  classifications?: Classification[]
}) {
  const [open, setOpen] = useState(false)
  const [classificationId, setClassificationId] = useState(
    item.classificationId
  )
  const fieldId = useId()
  const client = useQueryClient()
  const save = useMutation({
    mutationFn: (id: string) =>
      api<void>(`/work-logs/${encodeURIComponent(item.id)}`, "PUT", {
        classificationId: id,
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["work-logs"] })
      toast.success("Classification updated")
      setOpen(false)
    },
  })
  const canSave =
    classificationId !== item.classificationId &&
    classifications?.some(({ id }) => id === classificationId)
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (save.isPending) return
        if (next) {
          save.reset()
          setClassificationId(item.classificationId)
        }
        setOpen(next)
      }}
    >
      <DialogTrigger asChild>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Change classification"
          disabled={!classifications?.length}
        >
          <Pencil data-icon="inline-start" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change classification</DialogTitle>
          <DialogDescription>
            <span className="font-mono font-medium text-brand">
              {item.issueKey}
            </span>{" "}
            {item.issueSummary}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (canSave && !save.isPending) save.mutate(classificationId)
          }}
        >
          <FieldGroup>
            <Field data-disabled={save.isPending || undefined}>
              <FieldLabel htmlFor={fieldId}>Classification</FieldLabel>
              <ClassificationSelect
                id={fieldId}
                label="Classification"
                items={classifications ?? []}
                value={classificationId}
                onChange={setClassificationId}
                disabled={save.isPending}
              />
            </Field>
          </FieldGroup>
          {save.isError && (
            <Failure
              error={save.error}
              title="Couldn’t update classification"
            />
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={save.isPending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={!canSave || save.isPending}>
              {save.isPending && <Spinner data-icon="inline-start" />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function WorkLogTableSettings({
  groupByDay,
  disabled,
  onToggleGroup,
}: {
  groupByDay: boolean
  disabled: boolean
  onToggleGroup: (value: boolean) => void
}) {
  const groupToggleId = "work-logs-group-by-day"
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
            <FieldLabel htmlFor={groupToggleId}>Group by day</FieldLabel>
            <Switch
              id={groupToggleId}
              checked={groupByDay}
              disabled={disabled}
              onCheckedChange={onToggleGroup}
            />
          </Field>
        </FieldGroup>
      </PopoverContent>
    </Popover>
  )
}

function ClassificationList({
  items,
  loading,
}: {
  items?: Classification[]
  loading: boolean
}) {
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle>Classifications</CardTitle>
        <ClassificationEditor />
      </CardHeader>
      <CardContent>
        {loading && <LoadingRows count={3} />}
        {items?.length === 0 && <Nothing title="No classifications yet" />}
        {Boolean(items?.length) && (
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items?.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <Badge variant="secondary">
                        <ColorDot color={item.color} /> {item.name}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <ClassificationEditor item={item} />
                        <DeleteItem
                          path={`/classifications/${encodeURIComponent(item.id)}`}
                          title="Delete classification"
                          description={`Delete “${item.name}” from your classifications?`}
                          classification={item}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function ClassificationEditor({ item }: { item?: Classification }) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {item ? (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`Edit ${item.name}`}
          >
            <Pencil data-icon="inline-start" />
          </Button>
        ) : (
          <Button>
            <Plus data-icon="inline-start" /> New classification
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {item ? "Edit classification" : "New classification"}
          </DialogTitle>
          <DialogDescription>
            Choose a name and a color for this category of work.
          </DialogDescription>
        </DialogHeader>
        {open && (
          <ClassificationForm
            item={item}
            onSaved={() => setOpen(false)}
            onCancel={() => setOpen(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function DeleteItem({
  path,
  title,
  description,
  classification,
}: {
  path: string
  title: string
  description: string
  classification?: Classification
}) {
  const [open, setOpen] = useState(false)
  const client = useQueryClient()
  const remove = useMutation({
    mutationFn: () => api<void>(path, "DELETE"),
    onSuccess: () => {
      setOpen(false)
      if (classification) {
        client.setQueryData(classificationsQuery.queryKey, (old) =>
          old?.filter(({ id }) => id !== classification.id)
        )
        void client.invalidateQueries({
          queryKey: classificationsQuery.queryKey,
        })
      }
      void client.invalidateQueries({ queryKey: ["work-logs"] })
      toast.success(
        classification ? "Classification deleted" : "Work log deleted"
      )
    },
  })
  return (
    <AlertDialog
      open={open}
      onOpenChange={(value) => {
        if (!remove.isPending) {
          setOpen(value)
          if (value) remove.reset()
        }
      }}
    >
      <AlertDialogTrigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label={title}>
          <Trash2 data-icon="inline-start" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}?</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {remove.isError && (
          <Failure title="Couldn’t delete" error={remove.error} />
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>
            Cancel
          </AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            {remove.isPending && <Spinner data-icon="inline-start" />} Delete
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
