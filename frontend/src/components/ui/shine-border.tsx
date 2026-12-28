import * as React from "react"

import { cn } from "@/lib/utils"

type ShineBorderVariant = "aurora" | "beam"

type ShineBorderProps = Omit<React.ComponentProps<"div">, "color"> & {
  variant?: ShineBorderVariant
  borderWidth?: number
  duration?: number
  color?: string | string[]
  glow?: boolean
  reverse?: boolean
  paused?: boolean
}

function toList(color: string | string[]) {
  return Array.isArray(color) ? color : [color]
}

function conicGradientFor(variant: ShineBorderVariant, colors: string[]) {
  const stops = colors.join(",")
  if (variant === "beam") {
    return `conic-gradient(transparent 0deg 250deg,${stops},transparent 340deg 360deg)`
  }
  return `conic-gradient(${stops},${colors[0]})`
}

function ShineBorder({
  variant = "aurora",
  borderWidth = 2,
  duration = 6,
  color = "var(--primary)",
  glow = false,
  reverse = false,
  paused = false,
  className,
  style,
  ...props
}: ShineBorderProps) {
  const colors = toList(color)
  const spinnerStyle: React.CSSProperties = {
    backgroundImage: conicGradientFor(variant, colors),
    animation: `shine-rotate ${duration}s linear infinite`,
    animationDirection: reverse ? "reverse" : undefined,
    animationPlayState: paused ? "paused" : undefined,
  }

  return (
    <>
      {glow && (
        <div
          aria-hidden="true"
          data-slot="shine-border-glow"
          className="pointer-events-none absolute -inset-px -z-10 rounded-[inherit] opacity-60 blur-md"
        >
          <div className="relative size-full overflow-hidden rounded-[inherit] [container-type:size]">
            <div
              className="absolute top-1/2 left-1/2 size-[150cqmax] -translate-1/2 will-change-transform motion-reduce:animate-none!"
              style={spinnerStyle}
            />
          </div>
        </div>
      )}
      <div
        aria-hidden="true"
        data-slot="shine-border"
        data-variant={variant}
        className={cn(
          "pointer-events-none absolute inset-0 z-[1] overflow-hidden rounded-[inherit] [container-type:size]",
          className
        )}
        style={{
          padding: borderWidth,
          mask: "linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0)",
          WebkitMask:
            "linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0)",
          WebkitMaskComposite: "xor",
          ...style,
        }}
        {...props}
      >
        <div
          className="absolute top-1/2 left-1/2 size-[150cqmax] -translate-1/2 will-change-transform motion-reduce:animate-none!"
          style={spinnerStyle}
        />
      </div>
    </>
  )
}

export { ShineBorder }
export type { ShineBorderProps, ShineBorderVariant }
