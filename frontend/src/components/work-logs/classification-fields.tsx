import { useId, useState } from "react"
import { Failure } from "@/components/common"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import {
  useSaveClassification,
  type Classification,
} from "@/hooks/use-work-logs"
import { workColors, type WorkColor } from "@/lib/work-colors"

export function ColorDot({ color }: { color: WorkColor }) {
  return (
    <span
      aria-hidden="true"
      className="size-2.5 shrink-0 rounded-full"
      style={{ backgroundColor: workColors[color] }}
    />
  )
}

const newClassification = "new-classification"

export function ClassificationSelect({
  value,
  onChange,
  items,
  label,
  id,
  all,
  onCreate,
  disabled,
}: {
  value: string
  onChange: (value: string) => void
  items: Classification[]
  label: string
  id?: string
  all?: boolean
  onCreate?: () => void
  disabled?: boolean
}) {
  return (
    <Select
      value={value || (all ? "all" : "")}
      onValueChange={(key) => {
        if (key === newClassification) onCreate?.()
        else onChange(key === "all" ? "" : key)
      }}
      disabled={disabled}
    >
      <SelectTrigger id={id} aria-label={label} className="w-full min-w-36">
        <SelectValue placeholder="Choose classification" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {all && <SelectItem value="all">All classifications</SelectItem>}
          {items.map((item) => (
            <SelectItem key={item.id} value={item.id}>
              <ColorDot color={item.color} /> {item.name}
            </SelectItem>
          ))}
          {onCreate && (
            <SelectItem value={newClassification}>
              + New classification
            </SelectItem>
          )}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

export function ClassificationForm({
  item,
  onSaved,
  onCancel,
}: {
  item?: Classification
  onSaved: (item: Classification) => void
  onCancel: () => void
}) {
  const nameId = useId()
  const colorId = useId()
  const [name, setName] = useState(item?.name ?? "")
  const [color, setColor] = useState<WorkColor>(item?.color ?? "violet")
  const save = useSaveClassification(item?.id)
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (name.trim()) save.mutate({ name, color }, { onSuccess: onSaved })
      }}
    >
      <FieldGroup className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={nameId}>Name</FieldLabel>
          <Input
            id={nameId}
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={150}
            required
            disabled={save.isPending}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={colorId}>Color</FieldLabel>
          <Select
            value={color}
            onValueChange={(key: WorkColor) => setColor(key)}
            disabled={save.isPending}
          >
            <SelectTrigger id={colorId} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {(Object.keys(workColors) as WorkColor[]).map((key) => (
                  <SelectItem key={key} value={key}>
                    <ColorDot color={key} />{" "}
                    {key[0].toUpperCase() + key.slice(1)}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      </FieldGroup>
      {save.isError && (
        <Failure error={save.error} title="Couldn’t save classification" />
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={save.isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={!name.trim() || save.isPending}>
          {save.isPending && <Spinner data-icon="inline-start" />}
          {item ? "Save changes" : "Create classification"}
        </Button>
      </div>
    </form>
  )
}
