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
import { Columns3, GripVertical, RotateCcw } from "lucide-react"
import { useState } from "react"
import { Nothing, SearchBox } from "@/components/common"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import type { TableColumns } from "@/hooks/use-preferences"

export const columnLabels = {
  issue: "Issue",
  type: "Type",
  summary: "Summary",
  status: "Status",
  priority: "Priority",
  assignee: "Assignee",
  reporter: "Reporter",
  project: "Project",
  updated: "Updated",
}
export type ColumnID = keyof typeof columnLabels
export const defaultOrder = Object.keys(columnLabels) as ColumnID[]
export const defaultWidths: Record<ColumnID, number> = {
  issue: 105,
  type: 100,
  summary: 330,
  status: 140,
  priority: 105,
  assignee: 148,
  reporter: 148,
  project: 130,
  updated: 100,
}

function ColumnOption({
  id,
  visible,
  disabled,
  toggle,
}: {
  id: ColumnID
  visible: boolean
  disabled: boolean
  toggle: () => void
}) {
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
  } = useSortable({ id, disabled })
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className="flex items-center gap-2 rounded-md bg-popover"
    >
      <Button
        ref={setActivatorNodeRef}
        type="button"
        variant="ghost"
        size="icon-sm"
        className="touch-none"
        aria-label={`Reorder ${columnLabels[id]}`}
        disabled={disabled}
        {...attributes}
        {...listeners}
      >
        <GripVertical />
      </Button>
      <Field orientation="horizontal" data-disabled={disabled || undefined}>
        <FieldLabel className="flex items-center gap-2">
          <Checkbox
            checked={visible}
            disabled={disabled}
            onCheckedChange={toggle}
          />
          {columnLabels[id]}
        </FieldLabel>
      </Field>
    </li>
  )
}

export function ColumnsPicker({
  order,
  hidden,
  widths,
  save,
  disabled,
}: {
  order: ColumnID[]
  hidden: string[]
  widths: TableColumns["widths"]
  save: (columns: TableColumns) => void
  disabled: boolean
}) {
  const [text, setText] = useState("")
  const options = order.filter((id) =>
    columnLabels[id].toLowerCase().includes(text.trim().toLowerCase())
  )
  const visibleCount = order.filter((id) => !hidden.includes(id)).length
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )
  return (
    <Popover
      onOpenChange={(open) => {
        if (!open) setText("")
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <Columns3 data-icon="inline-start" />
          Columns
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64">
        <FieldSet>
          <FieldLegend variant="label">Table columns</FieldLegend>
          <FieldGroup className="gap-2">
            <SearchBox
              label="Find a column"
              autoFocus
              value={text}
              onChange={setText}
            />
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={({ active, over }) => {
                if (over && active.id !== over.id)
                  save({
                    order: arrayMove(
                      order,
                      order.indexOf(active.id as ColumnID),
                      order.indexOf(over.id as ColumnID)
                    ),
                    hidden,
                    widths,
                  })
              }}
            >
              <SortableContext
                items={options}
                strategy={verticalListSortingStrategy}
              >
                <ul className="flex max-h-60 flex-col gap-1 overflow-y-auto p-1">
                  {options.map((id) => (
                    <ColumnOption
                      key={id}
                      id={id}
                      visible={!hidden.includes(id)}
                      disabled={disabled}
                      toggle={() => {
                        if (hidden.includes(id))
                          save({
                            order,
                            widths,
                            hidden: hidden.filter((item) => item !== id),
                          })
                        else if (visibleCount > 1)
                          save({ order, widths, hidden: [...hidden, id] })
                      }}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
            {options.length === 0 && <Nothing title="No matching columns" />}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => save({ order: [], hidden: [], widths: {} })}
            >
              <RotateCcw data-icon="inline-start" />
              Reset to default
            </Button>
          </FieldGroup>
        </FieldSet>
      </PopoverContent>
    </Popover>
  )
}
