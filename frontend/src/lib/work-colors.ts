export const workColors = {
  violet: "var(--violet)",
  blue: "var(--blue)",
  orange: "var(--orange)",
  green: "var(--green)",
  amber: "var(--amber)",
  red: "var(--red)",
  gray: "var(--tone-gray-foreground)",
} as const

export type WorkColor = keyof typeof workColors

export function formatDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainder = seconds % 60
  return (
    [
      hours && `${hours}h`,
      minutes && `${minutes}m`,
      remainder && `${remainder}s`,
    ]
      .filter(Boolean)
      .join(" ") || "0m"
  )
}

export function parseDuration(input: string) {
  const match = input
    .trim()
    .match(/^(?:(\d+)\s*h\s*)?(?:(\d+)\s*m\s*)?(?:(\d+)\s*s)?$/i)
  if (!match) return null
  const seconds =
    Number(match[1] ?? 0) * 3600 +
    Number(match[2] ?? 0) * 60 +
    Number(match[3] ?? 0)
  return seconds > 0 && seconds <= 2_147_483_647 ? seconds : null
}
