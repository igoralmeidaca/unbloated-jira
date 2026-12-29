import {
  Bookmark,
  Bug,
  CheckCircle2,
  Circle,
  CircleDashed,
  CircleDot,
  ListTree,
  SquareCheck,
  Zap,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import type { Status, Transition } from "@/lib/types"
import { cn } from "@/lib/utils"

export type Tone = "green" | "amber" | "red" | "blue" | "violet" | "gray"
export type StatusTone = Exclude<Tone, "blue">

export const toneText: Record<Tone, string> = {
  green: "text-tone-green-foreground",
  amber: "text-tone-amber-foreground",
  red: "text-tone-red-foreground",
  blue: "text-tone-blue-foreground",
  violet: "text-tone-violet-foreground",
  gray: "text-tone-gray-foreground",
}
export const toneDot: Record<Tone, string> = {
  green: "bg-green",
  amber: "bg-amber",
  red: "bg-red",
  blue: "bg-blue",
  violet: "bg-violet",
  gray: "bg-subtle-foreground",
}

export function statusCategoryTone(key?: string): StatusTone | undefined {
  if (key === "new") return "gray"
  if (key === "indeterminate") return "amber"
  if (key === "done") return "green"
}

export function statusTone(status?: Status): StatusTone | undefined {
  if (!status) return
  if (status.statusCategory?.key)
    return statusCategoryTone(status.statusCategory.key)

  const { name } = status
  if (/block|\bhold\b|reject/i.test(name)) return "red"
  if (/review|\bqa\b|test/i.test(name)) return "violet"
  if (/^(done|closed|resolved|complete[d]?)$/i.test(name)) return "green"
  if (/in progress/i.test(name)) return "amber"
  if (/^(open|to do|todo|new)$/i.test(name)) return "gray"
}

const statusIcons = {
  gray: Circle,
  green: CheckCircle2,
  amber: CircleDot,
  violet: CircleDot,
  red: CircleDot,
} satisfies Record<StatusTone, typeof Circle>

export function StatusIcon({
  tone,
  className,
}: {
  tone?: StatusTone
  className?: string
}) {
  const Icon = tone ? statusIcons[tone] : CircleDashed
  return (
    <Icon
      aria-hidden="true"
      data-icon="inline-start"
      className={cn("shrink-0", toneText[tone ?? "gray"], className)}
    />
  )
}

export function transitionLabel({ name, to }: Transition) {
  return name === to.name ? name : `${name} · ${to.name}`
}

export function priorityRank(name = "") {
  if (/^(highest|urgent|critical|blocker)$/i.test(name)) return 0
  if (/^high$/i.test(name)) return 1
  if (/^(medium|normal)$/i.test(name)) return 2
  if (/^(low|lowest)$/i.test(name)) return 3
  return 4
}

const issueTypeIcons = new Map([
  ["bug", <Bug aria-hidden="true" />],
  ["story", <Bookmark aria-hidden="true" />],
  ["epic", <Zap aria-hidden="true" />],
  ["task", <SquareCheck aria-hidden="true" />],
  ["subtask", <ListTree aria-hidden="true" />],
])

export function IssueTypeLabel({ name }: { name: string }) {
  const key = name.toLowerCase().replace(/[- ]/g, "")
  return (
    <Badge variant="plain">
      {issueTypeIcons.get(key) ?? <Circle aria-hidden="true" />}
      <span className="truncate" title={name}>
        {name}
      </span>
    </Badge>
  )
}
