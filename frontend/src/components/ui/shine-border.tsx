import type { CSSProperties } from "react"
import { cn } from "@/lib/utils"

const auroraGradient =
  "conic-gradient(from var(--shine-angle), var(--shine-1), var(--shine-2), var(--shine-3), var(--shine-1))"

export function ShineBorder({
  borderWidth = 2,
  duration = 6,
  glow = true,
  className,
  glowClassName,
}: {
  borderWidth?: number
  duration?: number
  glow?: boolean
  className?: string
  glowClassName?: string
}) {
  const animation = `shine-spin ${duration}s linear infinite`
  const borderStyle: CSSProperties = {
    backgroundImage: auroraGradient,
    animation,
    padding: `${borderWidth}px`,
    mask: "linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)",
    WebkitMask:
      "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
    WebkitMaskComposite: "xor",
  }

  return (
    <>
      {glow && (
        <div
          aria-hidden="true"
          data-slot="shine-border-glow"
          className={cn(
            "pointer-events-none absolute -inset-px -z-10 rounded-[inherit] opacity-60 blur-md will-change-[background] motion-reduce:animate-none!",
            glowClassName
          )}
          style={{ backgroundImage: auroraGradient, animation }}
        />
      )}
      <div
        aria-hidden="true"
        data-slot="shine-border"
        data-variant="aurora"
        className={cn(
          "pointer-events-none absolute inset-0 z-[1] rounded-[inherit] will-change-[background] motion-reduce:animate-none!",
          className
        )}
        style={borderStyle}
      />
    </>
  )
}
