import { Badge } from "@/components/ui/badge"
import type { Status } from "@/lib/types"

export type Tone = "green" | "amber" | "red" | "blue" | "violet" | "gray"

export const toneText: Record<Tone, string> = {
  green: "text-green",
  amber: "text-amber",
  red: "text-red",
  blue: "text-blue",
  violet: "text-violet",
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

export function IssueTypeBadge({ name }: { name: string }) {
  const key = name.toLowerCase().replace(/[- ]/g, "")
  const tones: Record<string, Tone> = {
    bug: "red",
    story: "green",
    epic: "violet",
    task: "blue",
    subtask: "blue",
  }
  return <Badge variant={tones[key] ?? "gray"}>{name}</Badge>
}
