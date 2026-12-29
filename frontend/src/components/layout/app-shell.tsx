import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Bookmark,
  ChevronDown,
  Clock,
  Columns3,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Monitor,
  Moon,
  Pin,
  Plug,
  Search,
  Settings2,
  Sun,
} from "lucide-react"
import { useTheme } from "next-themes"
import { useEffect, useLayoutEffect, useState } from "react"
import {
  Link,
  matchPath,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
} from "react-router-dom"
import { toast } from "sonner"
import { Alert, AlertTitle } from "@/components/ui/alert"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyDescription } from "@/components/ui/empty"
import { Separator } from "@/components/ui/separator"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"
import { Brand, Failure, LoadingRows, UserAvatar } from "@/components/common"
import { CommandSearch } from "./command-search"
import { RequestSpansMenu } from "./request-spans"
import { filtersQuery, viewerQuery } from "@/hooks/use-data"
import { api } from "@/lib/api"
import { syncTraceRoute } from "@/lib/trace"
import type { Viewer } from "@/lib/types"

const workLogs = { to: "/work-logs", label: "Work logs", Icon: Clock }
const settings = { to: "/settings", label: "Settings" }
const jiraSetupPath = "/settings?tab=connections&onboarding=1"
const savedFiltersPath = "/settings?tab=filters"
const workspaceNavigation = [
  { to: "/", label: "Dashboard", Icon: LayoutDashboard },
  { to: "/issues", label: "Issues", Icon: ListChecks },
  { to: "/boards", label: "Boards", Icon: Columns3 },
  workLogs,
]
const navigation = [...workspaceNavigation, settings]

function AppSidebar({ viewer }: { viewer: Viewer }) {
  const filters = useQuery({ ...filtersQuery, enabled: viewer.jiraConfigured })
  const client = useQueryClient()
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const { isMobile, open, openMobile, setOpenMobile } = useSidebar()
  const params = new URLSearchParams(search)
  const filterId = matchPath("/issues", pathname) ? params.get("filter") : null
  const inSettings = Boolean(matchPath("/settings", pathname))
  const settingsTab = inSettings ? params.get("tab") : null
  const onConnections =
    inSettings &&
    (!settingsTab || settingsTab === "connections" || settingsTab === "jira")
  const onSetup = !viewer.jiraConfigured && onConnections
  const onSavedFilters = viewer.jiraConfigured && settingsTab === "filters"
  const pinned = filters.data?.filters.filter((filter) => filter.pinned) ?? []
  const activePin = pinned.find((filter) => filter.id === filterId)
  const destinations = viewer.jiraConfigured ? workspaceNavigation : [workLogs]

  function closeMobileSidebar() {
    setOpenMobile(false)
  }

  async function logout() {
    try {
      await api("/auth/logout", "POST")
      await client.cancelQueries()
      client.clear()
      client.setQueryData(viewerQuery.queryKey, null)
      navigate("/login", { replace: true })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn’t sign out")
    }
  }
  return (
    <Sidebar variant="inset">
      <SidebarHeader className="px-3 pt-4 pb-3 max-md:pr-16">
        {viewer.jiraConfigured ? (
          <Link
            to="/"
            aria-label="Unbloated Jira dashboard"
            onClick={closeMobileSidebar}
          >
            <Brand />
          </Link>
        ) : (
          <Brand />
        )}
      </SidebarHeader>
      <SidebarContent role="navigation" aria-label="Workspace">
        <SidebarGroup>
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarMenu>
            {!viewer.jiraConfigured && (
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={onSetup}>
                  <Link
                    to={jiraSetupPath}
                    onClick={closeMobileSidebar}
                    aria-current={onSetup ? "page" : undefined}
                    aria-describedby="sidebar-connection-help"
                  >
                    <Plug />
                    <span>Connect Jira</span>
                  </Link>
                </SidebarMenuButton>
                <p
                  id="sidebar-connection-help"
                  className="px-3 pt-1 pb-2 text-xs text-muted-foreground"
                >
                  Dashboard, Issues, and Boards require a Jira connection.
                </p>
              </SidebarMenuItem>
            )}
            {destinations.map(({ to, Icon, label }) => {
              const isIssues = to === "/issues"
              const isSection = isIssues || to === "/boards"
              const current =
                Boolean(matchPath(to, pathname)) && !(isIssues && filterId)
              const inSection =
                isSection &&
                Boolean(matchPath({ path: to, end: false }, pathname))
              return (
                <SidebarMenuItem key={to}>
                  <SidebarMenuButton
                    asChild
                    isActive={
                      current || (inSection && !(isIssues && activePin))
                    }
                    className={
                      isIssues && activePin ? "font-medium" : undefined
                    }
                  >
                    <Link
                      to={to}
                      aria-current={current ? "page" : undefined}
                      onClick={closeMobileSidebar}
                    >
                      <Icon />
                      <span>{label}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )
            })}
          </SidebarMenu>
        </SidebarGroup>
        {viewer.jiraConfigured && (
          <SidebarGroup>
            <SidebarGroupLabel className="h-auto min-h-8 justify-between gap-2 pr-1">
              <span>Pinned filters</span>
              <Button
                asChild
                variant={onSavedFilters ? "secondary" : "ghost"}
                size="icon-sm"
                className="max-md:size-11"
              >
                <Link
                  to={savedFiltersPath}
                  aria-label="Manage saved filters"
                  aria-current={onSavedFilters ? "page" : undefined}
                  onClick={closeMobileSidebar}
                >
                  <Bookmark />
                </Link>
              </Button>
            </SidebarGroupLabel>
            {filters.isPending && (
              <div role="status" className="flex flex-col gap-2 px-3 py-2">
                <span className="sr-only">Loading pinned filters</span>
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            )}
            {filters.isError && (
              <Alert variant="destructive" className="mb-2 gap-2 px-3">
                <AlertTitle className="line-clamp-none whitespace-normal">
                  Couldn’t load pinned filters
                </AlertTitle>
                <Button
                  variant="outline"
                  size="sm"
                  className="justify-self-start max-md:min-h-11"
                  disabled={filters.isFetching}
                  onClick={() => void filters.refetch()}
                >
                  {filters.isFetching ? "Retrying…" : "Retry"}
                </Button>
              </Alert>
            )}
            {filters.isSuccess && pinned.length === 0 && (
              <Empty className="items-start gap-0 px-3 py-1 text-left">
                <EmptyDescription className="text-xs">
                  No pinned filters
                </EmptyDescription>
              </Empty>
            )}
            {pinned.length > 0 && (
              <SidebarMenu>
                {pinned.map((filter) => (
                  <SidebarMenuItem key={filter.id}>
                    <SidebarMenuButton
                      asChild
                      isActive={activePin === filter}
                      className="h-auto min-h-8 items-start py-1.5 max-md:py-3 [&>span:last-child]:wrap-anywhere [&>span:last-child]:whitespace-normal [&>svg]:mt-0.5"
                    >
                      <Link
                        to={`/issues?filter=${encodeURIComponent(filter.id)}`}
                        aria-current={activePin === filter ? "page" : undefined}
                        onClick={closeMobileSidebar}
                      >
                        <Pin />
                        <span>{filter.name}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            )}
          </SidebarGroup>
        )}
      </SidebarContent>
      <SidebarSeparator />
      <SidebarFooter className="pb-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              isActive={inSettings && !onSetup && !onSavedFilters}
            >
              <Link
                to={settings.to}
                aria-current={onConnections && !onSetup ? "page" : undefined}
                onClick={closeMobileSidebar}
              >
                <Settings2 />
                <span>{settings.label}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {(isMobile || open) && (
            <SidebarMenuItem>
              <DropdownMenu modal={isMobile}>
                <DropdownMenuTrigger asChild>
                  <SidebarMenuButton size="lg">
                    <UserAvatar
                      size="sm"
                      user={{
                        displayName: viewer.name,
                        avatarUrls: viewer.jiraProfile?.avatarUrls,
                      }}
                    />
                    <span className="flex min-w-0 flex-1 flex-col items-start">
                      <strong className="max-w-full truncate text-sm font-medium">
                        {viewer.name}
                      </strong>
                      <span className="max-w-full truncate text-xs text-muted-foreground">
                        {viewer.email}
                      </span>
                    </span>
                    <ChevronDown />
                  </SidebarMenuButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  side="top"
                  onCloseAutoFocus={(event) => {
                    if (isMobile && !openMobile) event.preventDefault()
                  }}
                >
                  <DropdownMenuGroup>
                    <DropdownMenuItem asChild className="max-md:min-h-11">
                      <Link
                        to="/settings?tab=account"
                        aria-current={
                          settingsTab === "account" ? "page" : undefined
                        }
                        onClick={closeMobileSidebar}
                      >
                        <Settings2 />
                        Account
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="max-md:min-h-11"
                      onSelect={() => void logout()}
                    >
                      <LogOut />
                      Sign out
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}

function TopHeader({ viewer }: { viewer: Viewer }) {
  const [open, setOpen] = useState(false)
  const { setTheme } = useTheme()
  const { pathname } = useLocation()
  const [section, current] = pathname.split("/").filter(Boolean)
  const parent = navigation.find(({ to }) => to === `/${section ?? ""}`)
  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "k" &&
        viewer.jiraConfigured
      ) {
        event.preventDefault()
        setOpen((value) => !value)
      }
    }
    window.addEventListener("keydown", keyboard)
    return () => window.removeEventListener("keydown", keyboard)
  }, [viewer.jiraConfigured])
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b px-3 sm:px-5">
      <div className="flex min-w-0 items-center gap-3">
        <SidebarTrigger />
        <Separator orientation="vertical" className="h-5" />
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              {current && parent ? (
                <BreadcrumbLink asChild>
                  <Link to={parent.to}>{parent.label}</Link>
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage>{parent?.label ?? "Workspace"}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
            {current && (
              <>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <BreadcrumbPage>
                    {section === "boards" ? "Board" : current}
                  </BreadcrumbPage>
                </BreadcrumbItem>
              </>
            )}
          </BreadcrumbList>
        </Breadcrumb>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {viewer.jiraConfigured && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setOpen(true)}
            aria-label="Quick search"
            className="w-28 justify-start min-[420px]:w-40 sm:w-56 md:w-72 lg:w-80"
          >
            <Search data-icon="inline-start" />
            <span className="min-w-0 flex-1 truncate text-left text-muted-foreground">
              Quick search
            </span>
            <kbd className="hidden shrink-0 font-mono text-[10px] text-muted-foreground sm:inline">
              ⌘ K
            </kbd>
          </Button>
        )}
        <RequestSpansMenu />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Change theme">
              <Sun />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={() => setTheme("light")}>
                <Sun />
                Light
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setTheme("dark")}>
                <Moon />
                Dark
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setTheme("system")}>
                <Monitor />
                System
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {viewer.jiraConfigured && (
        <CommandSearch open={open} onOpenChange={setOpen} userId={viewer.id} />
      )}
    </header>
  )
}

export function AppShell() {
  const viewer = useQuery(viewerQuery)
  const location = useLocation()
  useLayoutEffect(() => {
    syncTraceRoute(location.pathname)
  }, [location.pathname])
  if (viewer.isPending)
    return (
      <main className="mx-auto max-w-3xl pt-12">
        <LoadingRows />
      </main>
    )
  if (viewer.isError)
    return (
      <main className="mx-auto max-w-3xl p-8">
        <Failure error={viewer.error} />
      </main>
    )
  if (!viewer.data) return <Navigate to="/login" replace />
  if (
    !viewer.data.jiraConfigured &&
    location.pathname !== "/work-logs" &&
    !location.pathname.startsWith("/settings")
  )
    return <Navigate to={jiraSetupPath} replace />
  return (
    <SidebarProvider>
      <AppSidebar viewer={viewer.data} />
      <SidebarInset className="min-w-0 overflow-x-clip">
        <TopHeader viewer={viewer.data} />
        <div className="mx-auto flex w-full max-w-[1620px] flex-1 flex-col p-4 sm:p-6 lg:p-8">
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
