import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ChevronDown,
  Clock,
  Columns3,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Monitor,
  Moon,
  Pin,
  Search,
  Settings2,
  Sun,
} from "lucide-react"
import { useTheme } from "next-themes"
import { useEffect, useLayoutEffect, useState } from "react"
import {
  Link,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
} from "react-router-dom"
import { toast } from "sonner"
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
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import { Brand, Failure, LoadingRows, UserAvatar } from "@/components/common"
import { CommandSearch } from "./command-search"
import { RequestSpansMenu } from "./request-spans"
import { filtersQuery, viewerQuery } from "@/hooks/use-data"
import { api } from "@/lib/api"
import { syncTraceRoute } from "@/lib/trace"
import type { Viewer } from "@/lib/types"

const navigation = [
  { to: "/", label: "Dashboard", Icon: LayoutDashboard },
  { to: "/issues", label: "Issues", Icon: ListChecks },
  { to: "/boards", label: "Boards", Icon: Columns3 },
  { to: "/work-logs", label: "Work logs", Icon: Clock },
  { to: "/settings", label: "Settings", Icon: Settings2 },
]

function AppSidebar({ viewer }: { viewer: Viewer }) {
  const filters = useQuery(filtersQuery)
  const client = useQueryClient()
  const location = useLocation()
  const navigate = useNavigate()
  const { setOpenMobile } = useSidebar()
  const pinned = filters.data?.filters.filter((filter) => filter.pinned) ?? []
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
      <SidebarHeader className="px-3 pt-4 pb-3">
        <Link to="/" onClick={() => setOpenMobile(false)}>
          <Brand />
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarMenu>
            {navigation.map(({ to, Icon, label }) => (
              <SidebarMenuItem key={to}>
                <SidebarMenuButton
                  asChild
                  isActive={
                    to === "/"
                      ? location.pathname === to
                      : location.pathname.startsWith(to)
                  }
                >
                  <Link to={to} onClick={() => setOpenMobile(false)}>
                    <Icon />
                    <span>{label}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
        {pinned.length > 0 && (
          <SidebarGroup>
            <SidebarGroupLabel>Pinned filters</SidebarGroupLabel>
            <SidebarMenu>
              {pinned.map((filter) => (
                <SidebarMenuItem key={filter.id}>
                  <SidebarMenuButton asChild>
                    <Link
                      to={`/issues?filter=${encodeURIComponent(filter.id)}`}
                      onClick={() => setOpenMobile(false)}
                    >
                      <Pin />
                      <span>{filter.name}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        )}
      </SidebarContent>
      <SidebarFooter className="pb-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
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
              <DropdownMenuContent align="start" side="top">
                <DropdownMenuGroup>
                  <DropdownMenuItem asChild>
                    <Link to="/settings?tab=account">
                      <Settings2 />
                      Account
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void logout()}>
                    <LogOut />
                    Sign out
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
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
    return <Navigate to="/settings?tab=jira&onboarding=1" replace />
  return (
    <SidebarProvider>
      <AppSidebar viewer={viewer.data} />
      <SidebarInset className="min-w-0 overflow-x-clip">
        <TopHeader viewer={viewer.data} />
        <div
          key={location.pathname}
          className="page-enter mx-auto flex w-full max-w-[1620px] flex-1 flex-col gap-6 p-4 sm:p-6 lg:p-8"
        >
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
