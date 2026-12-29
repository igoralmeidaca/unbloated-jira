import * as React from "react"

import { loadHighlighter } from "@/lib/highlighter"

const maxHighlightLength = 20_000

export function useHighlightedCode(value: string, language: string) {
  const code = value.replace(/\r\n?/g, "\n").replace(/\n$/, "")
  const shouldHighlight = value.length <= maxHighlightLength
  const [loaded, setLoaded] = React.useState<{
    language: string
    highlighter: Awaited<ReturnType<typeof loadHighlighter>>
  } | null>(null)
  const highlighter =
    shouldHighlight && loaded?.language === language ? loaded.highlighter : null

  React.useEffect(() => {
    if (!shouldHighlight) return

    let cancelled = false

    loadHighlighter(language)
      .then((next) => {
        if (!cancelled) {
          setLoaded({ language, highlighter: next })
        }
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
  }, [language, shouldHighlight])

  return React.useMemo(
    () => (highlighter ? highlighter.highlight(code).lines : null),
    [highlighter, code]
  )
}
