import { lazy, StrictMode, Suspense } from "react"
import { createRoot } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { ThemeProvider } from "next-themes"
import { BrowserRouter, Link, Route, Routes } from "react-router-dom"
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
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route element={<AppShell />}>
                <Route
                  index
                  element={
                    <Suspense fallback={<RouteLoading />}>
                      <DashboardPage />
                    </Suspense>
                  }
                />
                <Route
                  path="issues"
                  element={
                    <Suspense fallback={<RouteLoading />}>
                      <IssuesPage />
                    </Suspense>
                  }
                />
                <Route
                  path="issues/:key"
                  element={
                    <Suspense fallback={<RouteLoading />}>
                      <IssueDetailPage />
                    </Suspense>
                  }
                />
                <Route
                  path="boards"
                  element={
                    <Suspense fallback={<RouteLoading />}>
                      <BoardsPage />
                    </Suspense>
                  }
                />
                <Route
                  path="boards/:boardId"
                  element={
                    <Suspense fallback={<RouteLoading />}>
                      <BoardsPage />
                    </Suspense>
                  }
                />
                <Route
                  path="work-logs"
                  element={
                    <Suspense fallback={<RouteLoading />}>
                      <WorkLogsPage />
                    </Suspense>
                  }
                />
                <Route
                  path="settings"
                  element={
                    <Suspense fallback={<RouteLoading />}>
                      <SettingsPage />
                    </Suspense>
                  }
                />
                <Route
                  path="*"
                  element={
                    <div className="flex flex-col items-center gap-3">
                      <Nothing title="Page not found" />
                      <Button asChild>
                        <Link to="/">Back to dashboard</Link>
                      </Button>
                    </div>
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
