export const workColors = {
  violet: "var(--violet)",
  blue: "var(--blue)",
  orange: "var(--orange)",
  green: "var(--green)",
  amber: "var(--amber)",
  red: "var(--red)",
  gray: "var(--tone-gray-foreground)",
} as const

type WorkColorToken = keyof typeof workColors
export type WorkColor = WorkColorToken | `#${string}`
export const workColorPresets = Object.keys(workColors) as WorkColorToken[]

export function isWorkColorHex(color: string): color is `#${string}` {
  return /^#[0-9a-f]{6}$/.test(color)
}

export function resolveWorkColor(color: WorkColor) {
  return isWorkColorHex(color)
    ? color
    : (workColors[color as WorkColorToken] ?? workColors.gray)
}

export function workColorHex(color: WorkColor): `#${string}` {
  if (isWorkColorHex(color)) return color
  const token = resolveWorkColor(color).slice(4, -1)
  const hex = getComputedStyle(document.documentElement)
    .getPropertyValue(token)
    .trim()
    .toLowerCase()
  return isWorkColorHex(hex) ? hex : "#000000"
}

export function needsDarkWorkColorLabel(color: WorkColor) {
  if (!isWorkColorHex(color)) return false
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(color.slice(start, start + 2), 16) / 255
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4
  })
  // At this luminance the contrast ratios with black and white are equal.
  return red * 0.2126 + green * 0.7152 + blue * 0.0722 > 0.179
}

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
