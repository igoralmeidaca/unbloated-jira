import { useId, useState } from "react"
import { Failure } from "@/components/common"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field"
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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  useSaveClassification,
  type Classification,
} from "@/hooks/use-work-logs"
import {
  isWorkColorHex,
  resolveWorkColor,
  workColorHex,
  workColorPresets,
  type WorkColor,
} from "@/lib/work-colors"

export function ColorDot({ color }: { color: WorkColor }) {
  return (
    <span
      aria-hidden="true"
      className="size-2.5 shrink-0 rounded-full"
      style={{ backgroundColor: resolveWorkColor(color) }}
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
  const hexId = useId()
  const [name, setName] = useState(item?.name ?? "")
  const [color, setColor] = useState<WorkColor>(item?.color ?? "violet")
  const [hex, setHex] = useState<string>(() => workColorHex(color))
  const validColor = isWorkColorHex(hex.trim().toLowerCase())
  const save = useSaveClassification(item?.id)

  function selectColor(value: WorkColor) {
    setColor(value)
    setHex(workColorHex(value))
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (name.trim() && validColor && !save.isPending)
          save.mutate({ name, color }, { onSuccess: onSaved })
      }}
    >
      <FieldGroup className="gap-4">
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
        <FieldSet className="gap-3">
          <FieldLegend variant="label">Color</FieldLegend>
          <FieldGroup className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
            <Field data-disabled={save.isPending || undefined}>
              <FieldLabel htmlFor={colorId}>Swatch</FieldLabel>
              <Input
                id={colorId}
                type="color"
                className="w-16 cursor-pointer px-1.5"
                value={workColorHex(color)}
                disabled={save.isPending}
                onChange={(event) => {
                  const value = event.target.value.toLowerCase()
                  if (isWorkColorHex(value)) selectColor(value)
                }}
              />
            </Field>
            <Field
              data-invalid={!validColor || undefined}
              data-disabled={save.isPending || undefined}
            >
              <FieldLabel htmlFor={hexId}>Hex color</FieldLabel>
              <Input
                id={hexId}
                className="font-mono"
                value={hex}
                placeholder="#rrggbb"
                aria-invalid={!validColor}
                aria-describedby={!validColor ? `${hexId}-error` : undefined}
                disabled={save.isPending}
                onChange={(event) => {
                  const value = event.target.value
                  setHex(value)
                  const normalized = value.trim().toLowerCase()
                  if (isWorkColorHex(normalized)) setColor(normalized)
                }}
              />
              {!validColor && (
                <FieldError id={`${hexId}-error`}>
                  Enter a 6-digit hex color, such as #336699.
                </FieldError>
              )}
            </Field>
          </FieldGroup>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-label="Color presets"
            className="flex flex-wrap gap-1"
            value={validColor ? color : ""}
            disabled={save.isPending}
            onValueChange={(value) => {
              if (value) selectColor(value as WorkColor)
            }}
          >
            {workColorPresets.map((preset) => (
              <ToggleGroupItem
                key={preset}
                value={preset}
                aria-label={preset}
                title={preset}
              >
                <ColorDot color={preset} />
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </FieldSet>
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
        <Button
          type="submit"
          disabled={!name.trim() || !validColor || save.isPending}
        >
          {save.isPending && <Spinner data-icon="inline-start" />}
          {item ? "Save changes" : "Create classification"}
        </Button>
      </div>
    </form>
  )
}
