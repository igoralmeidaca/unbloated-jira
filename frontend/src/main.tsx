import {
  lazy,
  StrictMode,
  Suspense,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react"
import { createRoot } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { ThemeProvider } from "next-themes"
import {
  BrowserRouter,
  Link,
  Route,
  Routes,
  useLocation,
} from "react-router-dom"
import { AppShell } from "@/components/layout/app-shell"
import { LoadingRows, Nothing } from "@/components/common"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { APIError } from "@/lib/api"
import { LoginPage } from "@/pages/login-page"
import "./index.css"

const DashboardPage = lazy(() =>
  import("@/pages/dashboard-page").then((page) => ({
    default: page.DashboardPage,
  }))
)

const IssuesPage = lazy(() =>
  import("@/pages/issues-page").then((page) => ({ default: page.IssuesPage }))
)

const IssueDetailPage = lazy(() =>
  import("@/pages/issue-detail-page").then((page) => ({
    default: page.IssueDetailPage,
  }))
)

const BoardsPage = lazy(() =>
  import("@/pages/boards-page").then((page) => ({ default: page.BoardsPage }))
)

const WorkLogsPage = lazy(() =>
  import("@/pages/work-logs-page").then((page) => ({
    default: page.WorkLogsPage,
  }))
)

const SettingsPage = lazy(() =>
  import("@/pages/settings-page").then((page) => ({
    default: page.SettingsPage,
  }))
)

function RouteLoading() {
  return (
    <div className="flex flex-col gap-5" aria-label="Loading page">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-4 w-56" />
      <LoadingRows />
    </div>
  )
}

function RoutePage({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<RouteLoading />}>
      <PageTransition>{children}</PageTransition>
    </Suspense>
  )
}

function ResetScrollOnPageChange() {
  const { pathname } = useLocation()

  useLayoutEffect(() => {
    const previous = window.history.scrollRestoration
    window.history.scrollRestoration = "manual"
    return () => {
      window.history.scrollRestoration = previous
    }
  }, [])

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" })
  }, [pathname])

  return null
}

function PageTransition({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const pageRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const page = pageRef.current
    if (!page) return

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches
    const animation = page.animate(
      reducedMotion
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, transform: "translateY(12px)" },
            { opacity: 1, transform: "translateY(0)" },
          ],
      {
        duration: reducedMotion ? 300 : 450,
        easing: reducedMotion ? "ease-out" : "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "backwards",
      }
    )
    return () => animation.cancel()
  }, [pathname])

  return (
    <div
      key={pathname}
      ref={pageRef}
      data-slot="route-page"
      className="flex min-w-0 flex-1 flex-col gap-6"
    >
      {children}
    </div>
  )
}

const query = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (attempt, error) =>
        attempt < 1 && (!(error instanceof APIError) || error.status >= 500),
    },
  },
})

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <TooltipProvider>
        <QueryClientProvider client={query}>
          <BrowserRouter>
            <ResetScrollOnPageChange />
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route element={<AppShell />}>
                <Route
                  index
                  element={
                    <RoutePage>
                      <DashboardPage />
                    </RoutePage>
                  }
                />
                <Route
                  path="issues"
                  element={
                    <RoutePage>
                      <IssuesPage />
                    </RoutePage>
                  }
                />
                <Route
                  path="issues/:key"
                  element={
                    <RoutePage>
                      <IssueDetailPage />
                    </RoutePage>
                  }
                />
                <Route
                  path="boards"
                  element={
                    <RoutePage>
                      <BoardsPage />
                    </RoutePage>
                  }
                />
                <Route
                  path="boards/:boardId"
                  element={
                    <RoutePage>
                      <BoardsPage />
                    </RoutePage>
                  }
                />
                <Route
                  path="work-logs"
                  element={
                    <RoutePage>
                      <WorkLogsPage />
                    </RoutePage>
                  }
                />
                <Route
                  path="settings"
                  element={
                    <RoutePage>
                      <SettingsPage />
                    </RoutePage>
                  }
                />
                <Route
                  path="*"
                  element={
                    <RoutePage>
                      <div className="flex flex-col items-center gap-3">
                        <Nothing title="Page not found" />
                        <Button asChild>
                          <Link to="/">Back to dashboard</Link>
                        </Button>
                      </div>
                    </RoutePage>
                  }
                />
              </Route>
            </Routes>
          </BrowserRouter>
          <Toaster />
        </QueryClientProvider>
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>
)
