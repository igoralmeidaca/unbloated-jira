import { useId, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Pencil, Plus, Trash2 } from "lucide-react"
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
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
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
import {
  classificationsQuery,
  workLogsQuery,
  type Classification,
  type WorkLog,
  type WorkLogFields,
} from "@/hooks/use-work-logs"
import { api } from "@/lib/api"
import { formatDuration, parseDuration } from "@/lib/work-colors"

export function WorkLogsPage() {
  usePageTitle("Work logs")
  const classifications = useQuery(classificationsQuery)
  return (
    <>
      <Heading title="Work logs">
        <SyncTempoDialog />
      </Heading>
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

function ConfirmedLogs({
  classifications,
}: {
  classifications?: Classification[]
}) {
  const period = useWorkPeriod()
  const [classification, setClassification] = useState("")
  const [text, setText] = useState("")
  const activeClassification =
    !classifications || classifications.some(({ id }) => id === classification)
      ? classification
      : ""
  const logs = useQuery(
    workLogsQuery(period.mode, period.period, activeClassification, text.trim())
  )
  const total = logs.data?.reduce((sum, item) => sum + item.seconds, 0) ?? 0
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <PeriodControls period={period} />
        <FieldGroup className="flex w-auto flex-row flex-wrap gap-2">
          <Field className="w-auto">
            <ClassificationSelect
              value={activeClassification}
              onChange={setClassification}
              items={classifications ?? []}
              all
              disabled={!classifications}
              label="Filter by classification"
            />
          </Field>
          <SearchBox
            className="w-auto"
            label="Search tickets"
            value={text}
            onChange={setText}
          />
        </FieldGroup>
      </CardHeader>
      <CardContent>
        {logs.isPending && <LoadingRows count={4} />}
        {logs.isError && <Failure error={logs.error} />}
        {logs.data?.length === 0 && (
          <Nothing title="No confirmed work logs for these filters" />
        )}
        {Boolean(logs.data?.length) && (
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ticket</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Classification</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Note</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.data?.map((row) => {
                  const item = classifications?.find(
                    ({ id }) => id === row.classificationId
                  )
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="min-w-40 whitespace-normal">
                        <Link
                          className="font-medium underline-offset-4 hover:underline"
                          to={`/issues/${encodeURIComponent(row.issueKey)}`}
                        >
                          {row.issueKey}
                        </Link>
                        <div className="text-muted-foreground">
                          {row.issueSummary}
                        </div>
                      </TableCell>
                      <TableCell>{row.workedDate}</TableCell>
                      <TableCell>
                        {item && (
                          <Badge variant="secondary">
                            <ColorDot color={item.color} /> {item.name}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>{formatDuration(row.seconds)}</TableCell>
                      <TableCell className="max-w-56 truncate" title={row.note}>
                        {row.note || "—"}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <EditWorkLog
                            item={row}
                            classifications={classifications ?? []}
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
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
      {logs.data && (
        <CardFooter className="justify-between gap-3 border-t">
          <span>
            {logs.data.length} {logs.data.length === 1 ? "entry" : "entries"}
          </span>
          <strong>Total {formatDuration(total)}</strong>
        </CardFooter>
      )}
    </Card>
  )
}

function EditWorkLog({
  item,
  classifications,
}: {
  item: WorkLog
  classifications: Classification[]
}) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Edit work log for ${item.issueKey}`}
          disabled={!classifications.length}
        >
          <Pencil data-icon="inline-start" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit work log</DialogTitle>
          <DialogDescription>
            {item.issueKey} {item.issueSummary}
          </DialogDescription>
        </DialogHeader>
        {open && (
          <WorkLogForm
            item={item}
            classifications={classifications}
            onSaved={() => setOpen(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function WorkLogForm({
  item,
  classifications,
  onSaved,
}: {
  item: WorkLog
  classifications: Classification[]
  onSaved: () => void
}) {
  const fieldId = useId()
  const [duration, setDuration] = useState(formatDuration(item.seconds))
  const [classificationId, setClassification] = useState(item.classificationId)
  const [workedDate, setWorkedDate] = useState(item.workedDate)
  const [note, setNote] = useState(item.note)
  const client = useQueryClient()
  const seconds = parseDuration(duration)
  const save = useMutation({
    mutationFn: (fields: WorkLogFields) =>
      api<void>(`/work-logs/${encodeURIComponent(item.id)}`, "PUT", fields),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["work-logs"] })
      toast.success("Work log updated")
      onSaved()
    },
  })
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (seconds && workedDate && classificationId && !save.isPending) {
          save.mutate({ classificationId, seconds, workedDate, note })
        }
      }}
    >
      <FieldGroup>
        <Field data-invalid={seconds === null || undefined}>
          <FieldLabel htmlFor={`${fieldId}-time`}>Duration</FieldLabel>
          <Input
            id={`${fieldId}-time`}
            required
            value={duration}
            aria-invalid={seconds === null}
            aria-describedby={`${fieldId}-time-help`}
            onChange={(event) => setDuration(event.target.value)}
          />
          <FieldDescription id={`${fieldId}-time-help`}>
            Use a duration such as 1h 30m.
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${fieldId}-class`}>Classification</FieldLabel>
          <ClassificationSelect
            id={`${fieldId}-class`}
            label="Classification"
            value={classificationId}
            onChange={setClassification}
            items={classifications}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${fieldId}-date`}>Date</FieldLabel>
          <Input
            id={`${fieldId}-date`}
            type="date"
            required
            value={workedDate}
            onChange={(event) => setWorkedDate(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${fieldId}-note`}>Note</FieldLabel>
          <Textarea
            id={`${fieldId}-note`}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </Field>
      </FieldGroup>
      {save.isError && (
        <Failure title="Couldn’t update work log" error={save.error} />
      )}
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={save.isPending}>
            Cancel
          </Button>
        </DialogClose>
        <Button
          type="submit"
          disabled={
            !seconds || !workedDate || !classificationId || save.isPending
          }
        >
          {save.isPending && <Spinner data-icon="inline-start" />} Save changes
        </Button>
      </DialogFooter>
    </form>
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
