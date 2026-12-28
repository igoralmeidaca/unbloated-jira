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
