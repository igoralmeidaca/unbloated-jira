import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Info, RefreshCw } from "lucide-react"
import { Link } from "react-router-dom"
import { toast } from "sonner"
import { Failure, LoadingRows, Nothing } from "@/components/common"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { viewerQuery } from "@/hooks/use-data"
import { classificationsQuery, type TempoItem } from "@/hooks/use-work-logs"
import { api } from "@/lib/api"
import { formatDuration } from "@/lib/work-colors"
import {
  ClassificationForm,
  ClassificationSelect,
} from "./classification-fields"
import { localDate } from "./period-controls"

interface Preview {
  items: TempoItem[]
  skippedCount: number
}

export function SyncTempoDialog() {
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!saving) setOpen(value)
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <RefreshCw data-icon="inline-start" /> Sync Tempo
        </Button>
      </DialogTrigger>
      {open && (
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:w-[calc(100%-2rem)] sm:max-w-6xl">
          <DialogHeader>
            <DialogTitle>Sync Tempo</DialogTitle>
            <DialogDescription>
              Fetch your Tempo work logs, then select and classify the entries
              you want to save.
            </DialogDescription>
          </DialogHeader>
          <SyncForm
            onSaving={setSaving}
            onSaved={() => {
              setSaving(false)
              setOpen(false)
            }}
          />
        </DialogContent>
      )}
    </Dialog>
  )
}

function SyncForm({
  onSaving,
  onSaved,
}: {
  onSaving: (value: boolean) => void
  onSaved: () => void
}) {
  const client = useQueryClient()
  const viewer = useQuery(viewerQuery)
  const ready = Boolean(
    viewer.data?.jiraConfigured && viewer.data.tempoConfigured
  )
  const classifications = useQuery({ ...classificationsQuery, enabled: ready })
  const [from, setFrom] = useState(localDate)
  const [to, setTo] = useState(localDate)
  const [preset, setPreset] = useState("1")
  const [rows, setRows] = useState<(TempoItem & { selected: boolean })[]>([])
  const [creating, setCreating] = useState<string>()
  const fetchLogs = useMutation({
    mutationFn: () => api<Preview>("/tempo/preview", "POST", { from, to }),
    onSuccess: (data) => {
      setCreating(undefined)
      setRows(
        data.items.map((row) => ({ ...row, selected: Boolean(row.issueKey) }))
      )
    },
  })
  const save = useMutation({
    mutationFn: (items: TempoItem[]) =>
      api<{ savedCount: number; skippedCount: number }>(
        "/work-logs/confirm",
        "POST",
        { items }
      ),
    onMutate: () => onSaving(true),
    onError: () => onSaving(false),
    onSuccess: ({ savedCount, skippedCount }) => {
      void client.invalidateQueries({ queryKey: ["work-logs"] })
      toast.success(
        `${savedCount} work ${savedCount === 1 ? "log" : "logs"} saved`,
        {
          description: skippedCount
            ? `${skippedCount} already synced and skipped.`
            : undefined,
        }
      )
      onSaved()
    },
  })
  const selected = rows.flatMap(({ selected, ...item }) =>
    selected ? [item] : []
  )
  const missingClassification = selected.some((item) => !item.classificationId)
  const selectable = rows.filter((row) => Boolean(row.issueKey))
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1
  const valid = days >= 1 && days <= 31
  const busy = fetchLogs.isPending || save.isPending

  function changeDates(nextFrom: string, nextTo: string, nextPreset = "") {
    setFrom(nextFrom)
    setTo(nextTo)
    setPreset(nextPreset)
    setRows([])
    setCreating(undefined)
    fetchLogs.reset()
    save.reset()
  }

  if (viewer.isPending) return <LoadingRows count={2} />
  if (viewer.isError) return <Failure error={viewer.error} />
  if (!ready)
    return (
      <Alert>
        <Info />
        <AlertDescription>
          Connect Jira and Tempo in{" "}
          <Link
            to="/settings?tab=connections"
            className="underline"
            onClick={onSaved}
          >
            Settings
          </Link>{" "}
          to sync work logs.
        </AlertDescription>
      </Alert>
    )

  return (
    <>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (valid && !busy) {
            setRows([])
            save.reset()
            fetchLogs.mutate()
          }
        }}
      >
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          spacing={0}
          value={preset}
          aria-label="Date range presets"
          disabled={busy}
          onValueChange={(value) => {
            if (!value) return
            const date = new Date()
            const today = localDate(date)
            date.setDate(date.getDate() - Number(value) + 1)
            changeDates(localDate(date), today, value)
          }}
        >
          <ToggleGroupItem value="1">Today</ToggleGroupItem>
          <ToggleGroupItem value="7">Last 7 days</ToggleGroupItem>
          <ToggleGroupItem value="30">Last 30 days</ToggleGroupItem>
        </ToggleGroup>
        <FieldGroup className="grid gap-3 sm:grid-cols-2">
          <Field data-invalid={!valid || undefined}>
            <FieldLabel htmlFor="tempo-from">From</FieldLabel>
            <Input
              id="tempo-from"
              type="date"
              value={from}
              aria-invalid={!valid}
              required
              disabled={busy}
              onChange={(event) => changeDates(event.target.value, to)}
            />
          </Field>
          <Field data-invalid={!valid || undefined}>
            <FieldLabel htmlFor="tempo-to">To</FieldLabel>
            <Input
              id="tempo-to"
              type="date"
              value={to}
              aria-invalid={!valid}
              required
              disabled={busy}
              onChange={(event) => changeDates(from, event.target.value)}
            />
          </Field>
        </FieldGroup>
        {!valid && (
          <Alert variant="destructive">
            <AlertDescription>
              Choose an inclusive date range of 1 to 31 days.
            </AlertDescription>
          </Alert>
        )}
        <Button
          type="submit"
          variant="outline"
          className="self-start"
          disabled={!valid || busy}
        >
          {fetchLogs.isPending && <Spinner data-icon="inline-start" />}
          Fetch worklogs
        </Button>
      </form>
      {fetchLogs.isPending && <LoadingRows count={3} />}
      {fetchLogs.isError && (
        <Failure
          error={fetchLogs.error}
          title="Couldn’t fetch Tempo work logs"
        />
      )}
      {classifications.isError && (
        <Failure
          error={classifications.error}
          title="Couldn’t load classifications"
        />
      )}
      {Boolean(fetchLogs.data?.skippedCount) && (
        <Alert>
          <Info />
          <AlertDescription>
            {fetchLogs.data?.skippedCount}{" "}
            {fetchLogs.data?.skippedCount === 1
              ? "worklog in this range was"
              : "worklogs in this range were"}{" "}
            already synced and skipped.
          </AlertDescription>
        </Alert>
      )}
      {fetchLogs.isSuccess && rows.length === 0 && (
        <Nothing title="No unsynced work logs" />
      )}
      {rows.length > 0 && (
        <div className="min-w-0 overflow-hidden rounded-lg border">
          <Table className="min-w-[48rem] table-fixed">
            <colgroup>
              <col className="w-10" />
              <col className="w-[28%]" />
              <col />
              <col className="w-28" />
              <col className="w-24" />
              <col className="w-52" />
            </colgroup>
            <TableHeader>
              <TableRow>
                <TableHead>
                  <Checkbox
                    aria-label="Select all available work logs"
                    disabled={save.isPending || !selectable.length}
                    checked={
                      selected.length === 0
                        ? false
                        : selected.length === selectable.length
                          ? true
                          : "indeterminate"
                    }
                    onCheckedChange={(checked) =>
                      setRows((current) =>
                        current.map((row) => ({
                          ...row,
                          selected: checked === true && Boolean(row.issueKey),
                        }))
                      )
                    }
                  />
                </TableHead>
                <TableHead className="px-3 text-xs">Ticket</TableHead>
                <TableHead className="px-3 text-xs">Note</TableHead>
                <TableHead className="px-3 text-xs">Date</TableHead>
                <TableHead className="px-3 text-xs">Duration</TableHead>
                <TableHead className="px-3 text-xs">Classification</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.tempoWorklogId}>
                  <TableCell>
                    <Checkbox
                      aria-label={`Select work log ${row.tempoWorklogId}`}
                      checked={row.selected}
                      disabled={save.isPending || !row.issueKey}
                      onCheckedChange={(checked) =>
                        setRows((current) =>
                          current.map((item) =>
                            item.tempoWorklogId === row.tempoWorklogId
                              ? { ...item, selected: checked === true }
                              : item
                          )
                        )
                      }
                    />
                  </TableCell>
                  <TableCell className="overflow-hidden px-3">
                    {row.issueKey ? (
                      <div className="font-mono text-xs font-medium text-brand">
                        {row.issueKey}
                      </div>
                    ) : (
                      <div className="text-xs font-medium">
                        Ticket unavailable
                      </div>
                    )}
                    <div
                      className="truncate text-xs text-muted-foreground"
                      title={row.issueSummary}
                    >
                      {row.issueSummary ||
                        (!row.issueKey &&
                          "Jira could not resolve this ticket.")}
                    </div>
                  </TableCell>
                  <TableCell
                    className="truncate px-3 text-xs text-muted-foreground"
                    title={row.note}
                  >
                    {row.note || "—"}
                  </TableCell>
                  <TableCell className="px-3 text-xs text-muted-foreground">
                    {row.workedDate}
                  </TableCell>
                  <TableCell className="px-3 text-xs text-muted-foreground tabular-nums">
                    {formatDuration(row.seconds)}
                  </TableCell>
                  <TableCell className="px-3">
                    <ClassificationSelect
                      label={`Classification for work log ${row.tempoWorklogId}`}
                      value={row.classificationId}
                      items={classifications.data ?? []}
                      disabled={
                        save.isPending ||
                        classifications.isPending ||
                        !row.issueKey
                      }
                      onChange={(classificationId) =>
                        setRows((current) =>
                          current.map((item) =>
                            item.tempoWorklogId === row.tempoWorklogId
                              ? { ...item, classificationId }
                              : item
                          )
                        )
                      }
                      onCreate={() => setCreating(row.tempoWorklogId)}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {creating && (
        <div className="rounded-lg border p-3">
          <ClassificationForm
            key={creating}
            onCancel={() => setCreating(undefined)}
            onSaved={(classification) => {
              setRows((current) =>
                current.map((item) =>
                  item.tempoWorklogId === creating
                    ? { ...item, classificationId: classification.id }
                    : item
                )
              )
              setCreating(undefined)
            }}
          />
        </div>
      )}
      {save.isError && (
        <Failure error={save.error} title="Couldn’t save work logs" />
      )}
      {rows.length > 0 && (
        <DialogFooter className="items-center gap-2">
          <div className="flex flex-col gap-1 text-sm text-muted-foreground sm:mr-auto">
            <span>{selected.length} selected</span>
            {missingClassification && (
              <p role="status">
                Assign a classification to all selected entries to save.
              </p>
            )}
          </div>
          <Button
            disabled={
              busy ||
              Boolean(creating) ||
              !selected.length ||
              missingClassification
            }
            onClick={() => {
              save.mutate(selected)
            }}
          >
            {save.isPending && <Spinner data-icon="inline-start" />} Confirm
            &amp; save
          </Button>
        </DialogFooter>
      )}
    </>
  )
}
