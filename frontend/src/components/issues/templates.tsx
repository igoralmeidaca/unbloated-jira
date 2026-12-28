import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core"
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronDown, GripVertical, Pin, Settings, X } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  Failure,
  LoadingRows,
  Nothing,
  Picker,
  SearchBox,
} from "@/components/common"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field"
import { Separator } from "@/components/ui/separator"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/lib/api"
import { cn } from "@/lib/utils"
import { metaQuery, templatesQuery } from "@/hooks/use-data"
import { usePreferences } from "@/hooks/use-preferences"
import type { FieldDef, IssueDetail, Templates } from "@/lib/types"
import { StatusMenu } from "./issue-list"
import { PropertyEditor } from "./property-editor"

const defaultScope = "__default__"
const fallbackName = (id: string) =>
  ({ issuetype: "Issue type", fixVersions: "Fix versions" })[id] ??
  id.replace(/^./, (value) => value.toUpperCase())
const layout = (templates?: Templates, issueType?: string) =>
  (issueType ? templates?.byIssueType[issueType]?.fields : undefined) ??
  templates?.default?.fields ??
  []

function SortableField({
  id,
  name,
  remove,
}: {
  id: string
  name: string
  remove: () => void
}) {
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
  } = useSortable({ id })
  return (
    <li
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      className="flex min-w-0 items-center gap-2 rounded-lg border bg-card p-1.5"
    >
      <Button
        size="icon-sm"
        variant="ghost"
        ref={setActivatorNodeRef}
        aria-label={`Reorder ${name}`}
        className="touch-none"
        {...attributes}
        {...listeners}
      >
        <GripVertical data-icon="inline-start" />
      </Button>
      <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
      <Button
        size="icon-sm"
        variant="ghost"
        onClick={remove}
        aria-label={`Remove ${name}`}
      >
        <X data-icon="inline-start" />
      </Button>
    </li>
  )
}

export function TemplateEditor({
  initial,
  activeScope,
  templates,
  issueTypes,
  fields,
  layout: editorLayout = "stacked",
  onApplyScope,
  onSave,
}: {
  initial?: string
  activeScope?: string
  templates: Templates
  issueTypes: string[]
  fields: FieldDef[]
  layout?: "stacked" | "split"
  onApplyScope?: (scope: string) => Promise<unknown>
  onSave?: () => void
}) {
  const [scope, setScope] = useState(activeScope || initial || defaultScope)
  const [drafts, setDrafts] = useState<Record<string, string[]>>({})
  const [text, setText] = useState("")
  const type = scope === defaultScope ? "" : scope
  const selected = drafts[scope] ?? layout(templates, type)
  const client = useQueryClient()
  const names = new Map(fields.map((field) => [field.id, field.name]))
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )
  const save = useMutation({
    mutationFn: async (remove: boolean) => {
      if (remove) {
        await api<void>(`/templates/${encodeURIComponent(type)}`, "DELETE")
        if (onApplyScope) await onApplyScope(defaultScope)
        return
      }
      await api<void>("/templates", "PUT", {
        issueType: type,
        fields: selected,
      })
      if (onApplyScope) await onApplyScope(scope)
    },
    onSuccess: async (_, remove) => {
      await client.invalidateQueries({ queryKey: templatesQuery.queryKey })
      setDrafts((old) =>
        Object.fromEntries(Object.entries(old).filter(([key]) => key !== scope))
      )
      toast.success(
        remove ? "Switched to default template" : "Template applied"
      )
      onSave?.()
    },
  })
  const types = [
    ...new Set([
      ...(initial ? [initial] : []),
      ...issueTypes,
      ...Object.keys(templates.byIssueType),
    ]),
  ]
  const matching = fields.filter((field) =>
    `${field.name} ${field.id}`
      .toLowerCase()
      .includes(text.trim().toLowerCase())
  )
  function change(ids: string[]) {
    setDrafts((old) => ({ ...old, [scope]: ids }))
  }
  const split = editorLayout === "split"
  const actions = (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => save.mutate(false)} disabled={save.isPending}>
        {save.isPending && <Spinner data-icon="inline-start" />}Save template
      </Button>
      {type && templates.byIssueType[type] && (
        <Button
          variant="outline"
          onClick={() => save.mutate(true)}
          disabled={save.isPending}
        >
          Use default template
        </Button>
      )}
    </div>
  )
  const issueTypePicker = (
    <FieldGroup className={cn("gap-3", split && "lg:w-[calc(50%-0.75rem)]")}>
      <Picker
        label="Issue type"
        value={scope}
        onChange={setScope}
        options={[
          { value: defaultScope, label: "All issue types (default)" },
          ...types.map((name) => ({ label: name, value: name })),
        ]}
      />
    </FieldGroup>
  )
  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-4">
      {save.isError && (
        <Failure error={save.error} title="Couldn’t save template" />
      )}
      {split && issueTypePicker}
      <div
        className={cn(
          "grid min-w-0 items-start gap-4",
          split && "lg:grid-cols-2 lg:gap-6"
        )}
      >
        <div className="flex min-w-0 flex-col gap-4">
          {!split && issueTypePicker}
          <section className="flex min-h-0 flex-col gap-2">
            <h3 className="text-sm font-semibold">Property order</h3>
            {selected.length === 0 ? (
              <div
                className={cn(
                  split && "flex items-center justify-center lg:h-96"
                )}
              >
                <Nothing title="No fields selected" />
              </div>
            ) : (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={({ active, over }) => {
                  if (over && active.id !== over.id)
                    change(
                      arrayMove(
                        selected,
                        selected.indexOf(String(active.id)),
                        selected.indexOf(String(over.id))
                      )
                    )
                }}
              >
                <SortableContext
                  items={selected}
                  strategy={verticalListSortingStrategy}
                >
                  <ul
                    className={cn(
                      "flex max-h-60 min-h-0 flex-col gap-1.5 overflow-y-auto p-1",
                      split && "lg:h-96 lg:max-h-none"
                    )}
                  >
                    {selected.map((id) => (
                      <SortableField
                        key={id}
                        id={id}
                        name={names.get(id) ?? fallbackName(id)}
                        remove={() =>
                          change(selected.filter((field) => field !== id))
                        }
                      />
                    ))}
                  </ul>
                </SortableContext>
              </DndContext>
            )}
          </section>
          {split && actions}
        </div>
        {!split && <Separator />}
        <FieldSet className="min-h-0 min-w-0 gap-0">
          <FieldLegend variant="label" className="mb-2 font-semibold">
            Available fields
          </FieldLegend>
          <FieldGroup
            className={cn("min-h-0 gap-2", split && "lg:h-96")}
          >
            <SearchBox
              autoFocus
              label="Find a field"
              value={text}
              onChange={setText}
              className="shrink-0"
            />
            <FieldGroup
              className={cn(
                "max-h-60 min-h-0 gap-2 overflow-y-auto p-1",
                split && "lg:max-h-none lg:flex-1"
              )}
            >
              {!matching.length && <Nothing title="No matching fields" />}
              {matching.map((field) => (
                <Field key={field.id} orientation="horizontal">
                  <FieldLabel className="flex min-w-0 items-center gap-2">
                    <Checkbox
                      checked={selected.includes(field.id)}
                      onCheckedChange={(checked) =>
                        change(
                          checked
                            ? [...selected, field.id]
                            : selected.filter((item) => item !== field.id)
                        )
                      }
                    />
                    <span className="truncate">{field.name}</span>
                  </FieldLabel>
                </Field>
              ))}
            </FieldGroup>
          </FieldGroup>
        </FieldSet>
      </div>
      {!split && actions}
    </div>
  )
}

export function Properties({
  detail,
  collapsed,
  collapseDisabled,
  onToggleCollapse,
  pinned = true,
  pinDisabled = false,
  onTogglePin,
  className,
}: {
  detail: IssueDetail
  collapsed: boolean
  collapseDisabled: boolean
  onToggleCollapse: () => void
  pinned?: boolean
  pinDisabled?: boolean
  onTogglePin?: () => void
  className?: string
}) {
  const { issue } = detail
  const issueType = issue.fields.issuetype?.name
  const templates = useQuery(templatesQuery)
  const { preferences, save: savePreferences } = usePreferences()
  const [open, setOpen] = useState(false)
  const fields = useQuery({
    queryKey: ["jira", "fields"],
    queryFn: ({ signal }) =>
      api<FieldDef[]>("/jira/fields", "GET", undefined, signal),
    enabled: open,
  })
  const meta = useQuery({ ...metaQuery, enabled: open })
  const preferredScope = issueType
    ? preferences.data?.issueTemplates?.[issueType]
    : undefined
  const activeScope =
    preferredScope === defaultScope
      ? defaultScope
      : preferredScope && templates.data?.byIssueType[preferredScope]
        ? preferredScope
        : issueType && templates.data?.byIssueType[issueType]
          ? issueType
          : defaultScope
  const propertyFields =
    activeScope === defaultScope
      ? (templates.data?.default?.fields ?? [])
      : layout(templates.data, activeScope)
  return (
    <section
      aria-labelledby="issue-properties-heading"
      className={cn("min-w-0 rounded-2xl border bg-tray p-1.5", className)}
    >
      <header className="flex min-w-0 items-center justify-between gap-2 px-2 py-1">
        <h2
          id="issue-properties-heading"
          className="min-w-0 text-sm font-semibold"
        >
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="-ml-2 font-semibold aria-expanded:bg-transparent hover:bg-accent"
            aria-expanded={!collapsed}
            aria-controls="issue-properties-body"
            disabled={collapseDisabled}
            onClick={onToggleCollapse}
          >
            Properties
            <ChevronDown
              data-icon="inline-end"
              className={cn("transition-transform", collapsed && "-rotate-90")}
            />
          </Button>
        </h2>
        <div className="flex items-center gap-0.5">
          {onTogglePin && (
            <Button
              variant={pinned ? "brandSoft" : "ghost"}
              size="icon-xs"
              aria-label={
                pinned
                  ? "Unpin properties card while scrolling"
                  : "Pin properties card while scrolling"
              }
              title={pinned ? "Unpin while scrolling" : "Pin while scrolling"}
              aria-pressed={pinned}
              disabled={pinDisabled}
              onClick={onTogglePin}
            >
              <Pin
                className={pinned ? "fill-current" : "text-muted-foreground"}
              />
            </Button>
          )}
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Customize properties"
                title="Customize properties"
              >
                <Settings />
              </Button>
            </SheetTrigger>
            <SheetContent className="overflow-hidden sm:max-w-md">
              <SheetHeader>
                <SheetTitle>Customize properties</SheetTitle>
                <SheetDescription>
                  Choose a template and reorder fields for this issue type.
                </SheetDescription>
              </SheetHeader>
              <div className="flex min-h-0 flex-1 flex-col px-4 pb-5">
                {fields.isError && <Failure error={fields.error} />}
                {(fields.isPending || templates.isPending) && (
                  <LoadingRows count={4} />
                )}
                {fields.data && templates.data && (
                  <TemplateEditor
                    key={`${issueType ?? ""}:${activeScope}`}
                    initial={issueType}
                    activeScope={activeScope}
                    issueTypes={
                      meta.data?.issueTypes.map((item) => item.name) ?? []
                    }
                    templates={templates.data}
                    fields={fields.data}
                    onApplyScope={
                      issueType
                        ? (nextScope) =>
                            savePreferences.mutateAsync({
                              issueTemplates: { [issueType]: nextScope },
                            })
                        : undefined
                    }
                    onSave={() => setOpen(false)}
                  />
                )}
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </header>
      <div
        id="issue-properties-body"
        hidden={collapsed}
        className={cn(
          "rounded-xl border bg-card p-3",
          pinned && "lg:max-h-[calc(100svh-10rem)] lg:overflow-y-auto"
        )}
      >
        {templates.isPending && <LoadingRows count={5} />}
        {templates.isError && <Failure error={templates.error} />}
        {templates.data && !propertyFields.length && (
          <Nothing title="No properties selected" />
        )}
        {templates.data &&
          propertyFields.map((id) => {
            const meta = detail.editmeta.fields?.[id]
            if (id === "status")
              return (
                <div
                  key={id}
                  className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2 py-1"
                >
                  <span className="text-xs text-muted-foreground">Status</span>
                  <StatusMenu
                    compact
                    issue={issue}
                    transitions={detail.transitions.transitions}
                  />
                </div>
              )
            return (
              <PropertyEditor
                key={id}
                field={id}
                issue={issue}
                meta={meta}
                name={meta?.name ?? issue.names?.[id] ?? fallbackName(id)}
              />
            )
          })}
      </div>
    </section>
  )
}
