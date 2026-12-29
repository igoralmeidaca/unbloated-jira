import { Bookmark, Bug, Circle, ListTree, SquareCheck, Zap } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import type { Status } from "@/lib/types"

export type Tone = "green" | "amber" | "red" | "blue" | "violet" | "gray"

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

export function statusTone(
  name = "",
  category?: Status["statusCategory"]
): Tone {
  if (/block|\bhold\b|reject/i.test(name)) return "red"
  if (/review|\bqa\b|test/i.test(name)) return "violet"
  if (
    category?.key === "done" ||
    /^(done|closed|resolved|complete[d]?)$/i.test(name)
  )
    return "green"
  if (category?.key === "indeterminate" || /in progress/i.test(name))
    return "amber"
  return "gray"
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
