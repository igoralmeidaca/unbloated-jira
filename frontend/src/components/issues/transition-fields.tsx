import { useState } from "react"
import { Failure, Picker } from "@/components/common"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { useTransition } from "@/hooks/use-data"
import type { Transition } from "@/lib/types"
import { labelOf } from "@/lib/utils"
import { optionValue } from "./property-editor"

export function hasTransitionFields(transition: Transition) {
  return Object.values(transition.fields ?? {}).some(
    (field) => field.required && !field.hasDefaultValue
  )
}

export function TransitionFields({
  issueKey,
  transition,
  close,
}: {
  issueKey: string
  transition: Transition
  close: () => void
}) {
  const change = useTransition()
  const [values, setValues] = useState<Record<string, string>>({})
  const [error, setError] = useState<string>()
  const fields = Object.entries(transition.fields ?? {}).filter(
    ([id, field]) =>
      id !== "comment" &&
      (!field.operations?.length || field.operations.includes("set"))
  )
  const numberType = (type?: string) => type === "number" || type === "integer"
  const jsonType = (type?: string) =>
    !["string", "date", "url", "number", "integer"].includes(type ?? "")
  function save() {
    const payload: Record<string, unknown> = {}
    setError(undefined)
    for (const [id, field] of fields) {
      const current = values[id]?.trim()
      if (!current) {
        if (field.required && !field.hasDefaultValue) {
          setError(`Enter a value for ${field.name}.`)
          return
        }
        continue
      }
      const type = field.schema?.type
      try {
        payload[id] =
          field.allowedValues?.length && type !== "array"
            ? optionValue(field.allowedValues[Number(current)])
            : numberType(type)
              ? Number(current)
              : jsonType(type)
                ? JSON.parse(current)
                : values[id]
      } catch {
        setError(`Enter valid Jira JSON for ${field.name}.`)
        return
      }
    }
    change.mutate(
      { key: issueKey, transition, fields: payload },
      { onSuccess: close }
    )
  }
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{transition.name}</DialogTitle>
          <DialogDescription>
            Complete the Jira transition fields for {issueKey}.
          </DialogDescription>
        </DialogHeader>
        {(error || change.error) && (
          <Failure
            error={error ?? change.error}
            title="Couldn’t change status"
          />
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <FieldGroup className="gap-3">
            {fields.map(([id, field]) => {
              const type = field.schema?.type
              const label =
                field.required && !field.hasDefaultValue
                  ? `${field.name} (required)`
                  : field.name
              const fieldID = `transition-${id}`
              const setValue = (value: string) =>
                setValues((old) => ({ ...old, [id]: value }))
              if (field.allowedValues?.length && type !== "array")
                return (
                  <Picker
                    key={id}
                    id={fieldID}
                    label={label}
                    value={values[id] ?? ""}
                    options={field.allowedValues.map((value, index) => ({
                      value: String(index),
                      label: labelOf(value),
                    }))}
                    onChange={setValue}
                  />
                )
              return (
                <Field key={id}>
                  <FieldLabel htmlFor={fieldID}>{label}</FieldLabel>
                  {jsonType(type) ? (
                    <>
                      <Textarea
                        id={fieldID}
                        className="font-mono"
                        value={values[id] ?? ""}
                        onChange={(event) => setValue(event.target.value)}
                      />
                      <FieldDescription>
                        Use the Jira JSON value for this field.
                      </FieldDescription>
                    </>
                  ) : (
                    <Input
                      id={fieldID}
                      value={values[id] ?? ""}
                      onChange={(event) => setValue(event.target.value)}
                      type={
                        numberType(type)
                          ? "number"
                          : type === "date" || type === "url"
                            ? type
                            : "text"
                      }
                      step={type === "number" ? "any" : undefined}
                    />
                  )}
                </Field>
              )
            })}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button disabled={change.isPending} type="submit">
                {change.isPending && <Spinner data-icon="inline-start" />}Change
                status
              </Button>
            </DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  )
}
