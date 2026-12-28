import { Plus, X } from "lucide-react"
import { useState } from "react"
import { Badge } from "@/components/ui/badge"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"

const maxGroups = 20

function normalizeGroupToken(raw: string): string {
  return raw.trim().replace(/^\/+|\/+$/g, "")
}

function appendGroups(current: string[], raw: string): string[] {
  const parts = raw
    .split(/[\n\r,]+/)
    .map(normalizeGroupToken)
    .filter(Boolean)
  if (parts.length === 0) return current
  const seen = new Set(current)
  const next = [...current]
  for (const part of parts) {
    if (seen.has(part)) continue
    if (next.length >= maxGroups) break
    seen.add(part)
    next.push(part)
  }
  return next
}

export function GitLabGroupsInput({
  id,
  groups,
  onChange,
  disabled,
}: {
  id?: string
  groups: string[]
  onChange: (groups: string[]) => void
  disabled?: boolean
}) {
  const [draft, setDraft] = useState("")
  const atLimit = groups.length >= maxGroups

  function add(raw: string) {
    const next = appendGroups(groups, raw)
    if (next !== groups) onChange(next)
    setDraft("")
  }

  return (
    <div className="flex flex-col gap-2">
      {groups.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {groups.map((group) => (
            <Badge key={group} variant="secondary" className="max-w-full gap-1 pr-1 font-mono">
              <span className="truncate">{group}</span>
              <button
                type="button"
                disabled={disabled}
                aria-label={`Remove ${group}`}
                className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted-foreground/15 hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                onClick={() =>
                  onChange(groups.filter((item) => item !== group))
                }
              >
                <X className="size-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}
      <InputGroup data-disabled={disabled || undefined}>
        <InputGroupInput
          id={id}
          value={draft}
          disabled={disabled || atLimit}
          placeholder={
            atLimit
              ? `Maximum ${maxGroups} groups reached`
              : "e.g. my-org/platform"
          }
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => {
            if (draft.trim()) add(draft)
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && draft.trim()) {
              event.preventDefault()
              add(draft)
            }
          }}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData("text")
            if (/[\n\r,]/.test(pasted)) {
              event.preventDefault()
              add(`${draft},${pasted}`)
            }
          }}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            variant="secondary"
            disabled={disabled || atLimit || !draft.trim()}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => add(draft)}
          >
            <Plus data-icon="inline-start" />
            Add
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
}
