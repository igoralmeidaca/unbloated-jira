import { usePageTitle } from "@/hooks/use-page-title"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Link2,
  Upload,
} from "lucide-react"
import { useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { toast } from "sonner"
import { Failure, Heading, LoadingRows } from "@/components/common"
import { FilterList } from "@/components/filter-manager"
import { TemplateEditor } from "@/components/issues/templates"
import { GitLabGroupsInput } from "@/components/settings/gitlab-groups-input"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  filtersQuery,
  gitlabSettingsQuery,
  metaQuery,
  templatesQuery,
  viewerQuery,
} from "@/hooks/use-data"
import { usePreferences } from "@/hooks/use-preferences"
import { api } from "@/lib/api"
import { useRequestSpans } from "@/lib/trace"
import type { FieldDef, GitLabSettings, JiraUser, Viewer } from "@/lib/types"

const tabs = [
  ["connections", "Connections"],
  ["templates", "Field templates"],
  ["filters", "Saved filters"],
  ["appearance", "Appearance"],
  ["developer", "Developer"],
  ["account", "Account"],
] as const

export function SettingsPage() {
  usePageTitle("Settings")
  const [params, setParams] = useSearchParams()
  const rawTab = params.get("tab")
  const selected = rawTab === "jira" ? "connections" : rawTab
  const tab = tabs.find(([key]) => key === selected)?.[0] ?? "connections"
  const onboarding = params.get("onboarding") === "1"
  const viewer = useQuery(viewerQuery)
  if (!viewer.data) return <LoadingRows />
  return (
    <>
      <Heading
        title="Settings"
        description="Manage your connections and workspace preferences."
      />
      <Tabs
        value={tab}
        onValueChange={(value) => setParams({ tab: value })}
        className="gap-5"
      >
        <TabsList className="h-auto w-fit max-w-full flex-wrap justify-start">
          {tabs.map(([key, title]) => (
            <TabsTrigger key={key} value={key}>
              {title}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="connections" className="flex flex-col gap-5">
          {onboarding && (
            <Alert>
              <Link2 />
              <AlertTitle>Connect Jira to get started</AlertTitle>
              <AlertDescription>
                Enter your Jira Cloud site, Atlassian email, and an API token to
                open your workspace.
              </AlertDescription>
            </Alert>
          )}
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <div className="flex flex-col gap-5">
              <Connection onboarding={onboarding} />
              <TempoIntegration viewer={viewer.data} />
            </div>
            <GitLabIntegration />
          </div>
        </TabsContent>
        <TabsContent value="templates">
          {tab === "templates" && (
            <TemplateSettings configured={viewer.data.jiraConfigured} />
          )}
        </TabsContent>
        <TabsContent value="filters">
          {tab === "filters" && (
            <Card className="max-w-xl">
              <CardHeader>
                <CardTitle>Saved filters</CardTitle>
                <CardDescription>
                  Edit or pin searches, or transfer them as JSON.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <Transfer type="filters" />
                <Separator />
                <FilterList />
              </CardContent>
            </Card>
          )}
        </TabsContent>
        <TabsContent value="appearance">
          {tab === "appearance" && <AppearanceSettings />}
        </TabsContent>
        <TabsContent value="developer">
          <DeveloperSettings />
        </TabsContent>
        <TabsContent value="account">
          <Account viewer={viewer.data} />
        </TabsContent>
      </Tabs>
    </>
  )
}

interface ConnectionState {
  configured: boolean
  tempoConfigured: boolean
  siteUrl: string
  email: string
}
const connectionKey = ["connection"]
function Connection({ onboarding }: { onboarding: boolean }) {
  const query = useQuery({
    queryKey: connectionKey,
    queryFn: ({ signal }) =>
      api<ConnectionState>("/settings/jira", "GET", undefined, signal),
  })
  if (query.isPending)
    return (
      <Card>
        <CardHeader>
          <CardTitle>Jira connection</CardTitle>
        </CardHeader>
        <CardContent>
          <LoadingRows count={4} />
        </CardContent>
      </Card>
    )
  if (query.isError) return <Failure error={query.error} />
  return (
    <ConnectionForm
      key={`${query.data.configured}:${query.data.siteUrl}:${query.data.email}`}
      config={query.data}
      onboarding={onboarding}
    />
  )
}
function ConnectionForm({
  config,
  onboarding,
}: {
  config: ConnectionState
  onboarding: boolean
}) {
  const [siteUrl, setSiteUrl] = useState(config.siteUrl)
  const [email, setEmail] = useState(config.email)
  const [token, setToken] = useState("")
  const [confirm, setConfirm] = useState(false)
  const client = useQueryClient()
  const navigate = useNavigate()
  const connect = useMutation({
    mutationFn: ({ save }: { save: boolean }) =>
      api<ConnectionState & { profile: JiraUser }>(
        save ? "/settings/jira" : "/settings/jira/test",
        save ? "PUT" : "POST",
        { siteUrl, email, token }
      ),
    onSuccess: async (value, { save }) => {
      if (!save) {
        toast.success(`Connected as ${value.profile.displayName}`)
        return
      }
      setToken("")
      await client.cancelQueries({ queryKey: ["jira"] })
      client.removeQueries({ queryKey: ["jira"] })
      client.setQueryData(connectionKey, {
        configured: true,
        tempoConfigured: value.tempoConfigured,
        siteUrl: value.siteUrl,
        email: value.email,
      })
      client.setQueryData<Viewer>(
        viewerQuery.queryKey,
        (old) =>
          old && {
            ...old,
            jiraConfigured: true,
            tempoConfigured: value.tempoConfigured,
            jiraSiteUrl: value.siteUrl,
            jiraProfile: value.profile,
          }
      )
      toast.success("Jira connected")
      if (onboarding) navigate("/", { replace: true })
    },
  })
  const disconnect = useMutation({
    mutationFn: () => api<void>("/settings/jira", "DELETE"),
    onSuccess: async () => {
      await client.cancelQueries({ queryKey: ["jira"] })
      client.removeQueries({ queryKey: ["jira"] })
      client.setQueryData(connectionKey, {
        configured: false,
        tempoConfigured: config.tempoConfigured,
        siteUrl: "",
        email: "",
      })
      client.setQueryData<Viewer>(
        viewerQuery.queryKey,
        (old) =>
          old && {
            ...old,
            jiraConfigured: false,
            jiraSiteUrl: undefined,
            jiraProfile: undefined,
          }
      )
      toast.success("Jira disconnected")
    },
  })
  const busy = connect.isPending || disconnect.isPending
  const error = connect.error ?? disconnect.error
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Jira Cloud connection</CardTitle>
          <CardDescription>
            Your connection is stored encrypted and used for Jira requests from
            this account.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {error && <Failure error={error} title="Connection request failed" />}
          {config.configured && (
            <Alert>
              <CheckCircle2 />
              <AlertTitle>Connected</AlertTitle>
              <AlertDescription>
                {config.siteUrl} · {config.email}
              </AlertDescription>
            </Alert>
          )}
          <form
            id="jira-form"
            onSubmit={(event) => {
              event.preventDefault()
              connect.mutate({ save: true })
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="jira-site">Jira site URL</FieldLabel>
                <Input
                  id="jira-site"
                  type="url"
                  required
                  placeholder="https://your-team.atlassian.net"
                  value={siteUrl}
                  onChange={(e) => setSiteUrl(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="jira-email">Atlassian email</FieldLabel>
                <Input
                  id="jira-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="jira-token">API token</FieldLabel>
                <Input
                  id="jira-token"
                  type="password"
                  autoComplete="off"
                  required={
                    !config.configured ||
                    siteUrl !== config.siteUrl ||
                    email !== config.email
                  }
                  placeholder={
                    config.configured
                      ? "Leave blank to keep your saved token"
                      : undefined
                  }
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                />
                <FieldDescription>
                  <a
                    className="inline-flex items-center gap-1 text-brand underline underline-offset-2"
                    href="https://id.atlassian.com/manage-profile/security/api-tokens"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Create an Atlassian API token
                    <ExternalLink className="size-3" />
                  </a>
                </FieldDescription>
              </Field>
            </FieldGroup>
          </form>
        </CardContent>
        <CardFooter className="flex-wrap gap-2">
          <Button type="submit" form="jira-form" disabled={busy}>
            {connect.isPending && connect.variables?.save && (
              <Spinner data-icon="inline-start" />
            )}
            Test and connect
          </Button>
          <Button
            variant="outline"
            disabled={
              busy || !siteUrl || !email || (!config.configured && !token)
            }
            onClick={() => connect.mutate({ save: false })}
          >
            {connect.isPending && !connect.variables?.save && (
              <Spinner data-icon="inline-start" />
            )}
            Test connection
          </Button>
          {config.configured && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setConfirm(true)}
            >
              Disconnect
            </Button>
          )}
        </CardFooter>
      </Card>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect Jira?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the saved Jira connection for your local account.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => disconnect.mutate()}>
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function TempoIntegration({ viewer }: { viewer: Viewer }) {
  const [token, setToken] = useState("")
  const client = useQueryClient()
  const request = useMutation({
    mutationFn: (action: "test" | "save" | "disconnect") => {
      switch (action) {
        case "test":
          return api<void>("/settings/tempo/test", "POST", { token })
        case "save":
          return api<void>("/settings/tempo", "PUT", { token })
        case "disconnect":
          return api<void>("/settings/tempo", "DELETE")
      }
    },
    onSuccess: (_, action) => {
      if (action === "test") {
        toast.success("Tempo connection verified")
        return
      }
      const tempoConfigured = action === "save"
      client.setQueryData<Viewer>(
        viewerQuery.queryKey,
        (old) => old && { ...old, tempoConfigured }
      )
      client.setQueryData<ConnectionState>(
        connectionKey,
        (old) => old && { ...old, tempoConfigured }
      )
      setToken("")
      toast.success(
        tempoConfigured ? "Tempo token saved" : "Tempo disconnected"
      )
    },
  })
  const busy = request.isPending
  return (
    <Card>
      <CardHeader>
        <CardTitle>Tempo integration</CardTitle>
        <CardDescription>
          Your connection is stored encrypted and used for Tempo work log sync
          from this account.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {request.isError && (
          <Failure error={request.error} title="Connection request failed" />
        )}
        {viewer.tempoConfigured && (
          <Alert>
            <CheckCircle2 />
            <AlertTitle>Connected</AlertTitle>
            <AlertDescription>
              Tempo API token is configured for this account.
            </AlertDescription>
          </Alert>
        )}
        <form
          id="tempo-settings"
          onSubmit={(event) => {
            event.preventDefault()
            if (token.trim() && !busy) request.mutate("save")
          }}
        >
          <FieldGroup>
            <Field data-disabled={busy || undefined}>
              <FieldLabel htmlFor="tempo-token">Tempo API token</FieldLabel>
              <Input
                id="tempo-token"
                type="password"
                autoComplete="new-password"
                value={token}
                maxLength={8192}
                disabled={busy}
                placeholder={
                  viewer.tempoConfigured
                    ? "Leave blank to keep your saved token"
                    : "Enter a Tempo API token"
                }
                onChange={(event) => setToken(event.target.value)}
              />
            </Field>
          </FieldGroup>
        </form>
        {!viewer.jiraConfigured && (
          <Alert>
            <AlertDescription>
              Connect Jira to test the Tempo connection.
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
      <CardFooter className="flex-wrap gap-2">
        <Button
          type="submit"
          form="tempo-settings"
          disabled={busy || !token.trim()}
        >
          {busy && request.variables === "save" && (
            <Spinner data-icon="inline-start" />
          )}{" "}
          Save token
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={
            busy ||
            !viewer.jiraConfigured ||
            (!token.trim() && !viewer.tempoConfigured)
          }
          onClick={() => request.mutate("test")}
        >
          {busy && request.variables === "test" && (
            <Spinner data-icon="inline-start" />
          )}{" "}
          Test connection
        </Button>
        {viewer.tempoConfigured && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="outline" disabled={busy}>
                {busy && request.variables === "disconnect" && (
                  <Spinner data-icon="inline-start" />
                )}
                Disconnect
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Disconnect Tempo?</AlertDialogTitle>
                <AlertDialogDescription>
                  This removes the saved Tempo token for your local account.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => request.mutate("disconnect")}>
                  Disconnect
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </CardFooter>
    </Card>
  )
}

function GitLabIntegration() {
  const query = useQuery(gitlabSettingsQuery)
  if (query.isPending)
    return (
      <Card>
        <CardHeader>
          <CardTitle>GitLab integration</CardTitle>
        </CardHeader>
        <CardContent>
          <LoadingRows count={4} />
        </CardContent>
      </Card>
    )
  if (query.isError) return <Failure error={query.error} />
  return (
    <GitLabForm
      key={`${query.data.configured}:${query.data.baseUrl}:${query.data.groups.join(",")}:${query.data.autoFind}:${query.data.insecureSkipVerify}`}
      config={query.data}
    />
  )
}

function GitLabForm({ config }: { config: GitLabSettings }) {
  const [baseUrl, setBaseUrl] = useState(config.baseUrl)
  const [token, setToken] = useState("")
  const [groups, setGroups] = useState<string[]>(config.groups)
  const [autoFind, setAutoFind] = useState(config.autoFind)
  const [insecureSkipVerify, setInsecureSkipVerify] = useState(
    config.insecureSkipVerify
  )
  const client = useQueryClient()

  const request = useMutation({
    mutationFn: async (
      action: "save" | "test" | "disconnect"
    ): Promise<
      | { action: "save"; data: GitLabSettings }
      | { action: "test"; data: { user: { username: string; name: string } } }
      | { action: "disconnect" }
    > => {
      switch (action) {
        case "save":
          return {
            action,
            data: await api<GitLabSettings>("/settings/gitlab", "PUT", {
              baseUrl,
              token,
              groups,
              autoFind,
              insecureSkipVerify,
            }),
          }
        case "test":
          return {
            action,
            data: await api<{ user: { username: string; name: string } }>(
              "/settings/gitlab/test",
              "POST",
              { baseUrl, token, groups, autoFind, insecureSkipVerify }
            ),
          }
        case "disconnect":
          await api<void>("/settings/gitlab", "DELETE")
          return { action }
      }
    },
    onSuccess: async (result) => {
      if (result.action === "test") {
        const label = result.data.user.name || result.data.user.username
        toast.success(`Connected as ${label}`)
        return
      }
      await client.cancelQueries({ queryKey: ["gitlab", "merge-requests"] })
      client.removeQueries({ queryKey: ["gitlab", "merge-requests"] })
      if (result.action === "save") {
        const saved = result.data
        setToken("")
        client.setQueryData(gitlabSettingsQuery.queryKey, saved)
        client.setQueryData<Viewer>(
          viewerQuery.queryKey,
          (old) =>
            old && {
              ...old,
              gitlabConfigured: saved.configured,
              gitlabAutoFind: saved.autoFind,
            }
        )
        toast.success("GitLab settings saved")
        return
      }
      client.setQueryData<GitLabSettings>(gitlabSettingsQuery.queryKey, {
        configured: false,
        baseUrl: "",
        groups: [],
        autoFind: false,
        insecureSkipVerify: false,
      })
      client.setQueryData<Viewer>(
        viewerQuery.queryKey,
        (old) =>
          old && {
            ...old,
            gitlabConfigured: false,
            gitlabAutoFind: false,
          }
      )
      setToken("")
      toast.success("GitLab disconnected")
    },
  })

  const busy = request.isPending
  const normalizedBaseUrl = baseUrl.trim().replace(/\/+$/, "")
  const tokenRequired =
    !config.configured || normalizedBaseUrl !== config.baseUrl

  return (
    <Card>
      <CardHeader>
        <CardTitle>GitLab integration</CardTitle>
        <CardDescription>
          Your connection is stored encrypted and used to find merge requests
          for Jira issues from this account.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {request.isError && (
          <Failure error={request.error} title="Connection request failed" />
        )}
        {config.configured && (
          <Alert>
            <CheckCircle2 />
            <AlertTitle>Connected</AlertTitle>
            <AlertDescription>
              {config.baseUrl}
              {config.groups.length > 0
                ? ` · ${config.groups.length} ${config.groups.length === 1 ? "group" : "groups"}`
                : " · No groups configured"}
            </AlertDescription>
          </Alert>
        )}
        <form
          id="gitlab-form"
          onSubmit={(event) => {
            event.preventDefault()
            if (!busy) request.mutate("save")
          }}
        >
          <FieldGroup>
            <Field data-disabled={busy || undefined}>
              <FieldLabel htmlFor="gitlab-base-url">GitLab base URL</FieldLabel>
              <Input
                id="gitlab-base-url"
                type="url"
                required
                disabled={busy}
                placeholder="https://gitlab.com"
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
              />
            </Field>
            <Field data-disabled={busy || undefined}>
              <FieldLabel htmlFor="gitlab-token">GitLab API token</FieldLabel>
              <Input
                id="gitlab-token"
                type="password"
                autoComplete="new-password"
                required={tokenRequired}
                disabled={busy}
                maxLength={8192}
                placeholder={
                  config.configured
                    ? "Leave blank to keep your saved token"
                    : "Enter a GitLab personal access token"
                }
                value={token}
                onChange={(event) => setToken(event.target.value)}
              />
              <FieldDescription>
                Create a personal access token with the{" "}
                <code className="font-mono text-xs">read_api</code> scope.
              </FieldDescription>
            </Field>
            <Field data-disabled={busy || undefined}>
              <FieldLabel htmlFor="gitlab-groups">Groups to search</FieldLabel>
              <GitLabGroupsInput
                id="gitlab-groups"
                groups={groups}
                onChange={setGroups}
                disabled={busy}
              />
              <FieldDescription>
                Add top-level or nested GitLab group paths (subgroups are
                included automatically). Press Enter or paste a comma-separated
                list.
              </FieldDescription>
            </Field>
            <Field orientation="horizontal" data-disabled={busy || undefined}>
              <FieldContent>
                <FieldLabel htmlFor="gitlab-auto-find">
                  Automatically find merge requests
                </FieldLabel>
                <FieldDescription>
                  Load merge requests automatically when you open an issue.
                  Leave off to search on demand when you expand the card.
                </FieldDescription>
              </FieldContent>
              <Switch
                id="gitlab-auto-find"
                checked={autoFind}
                disabled={busy}
                onCheckedChange={setAutoFind}
              />
            </Field>
            <Field orientation="horizontal" data-disabled={busy || undefined}>
              <FieldContent>
                <FieldLabel htmlFor="gitlab-insecure-skip-verify">
                  Allow untrusted certificates
                </FieldLabel>
                <FieldDescription>
                  Skip TLS certificate verification for self-hosted GitLab
                  instances using self-signed or private certificates.
                </FieldDescription>
              </FieldContent>
              <Switch
                id="gitlab-insecure-skip-verify"
                checked={insecureSkipVerify}
                disabled={busy}
                onCheckedChange={setInsecureSkipVerify}
              />
            </Field>
          </FieldGroup>
        </form>
      </CardContent>
      <CardFooter className="flex-wrap gap-2">
        <Button
          type="submit"
          form="gitlab-form"
          disabled={busy || !normalizedBaseUrl || (tokenRequired && !token.trim())}
        >
          {busy && request.variables === "save" && (
            <Spinner data-icon="inline-start" />
          )}
          Save settings
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={
            busy || !normalizedBaseUrl || (tokenRequired && !token.trim())
          }
          onClick={() => request.mutate("test")}
        >
          {busy && request.variables === "test" && (
            <Spinner data-icon="inline-start" />
          )}
          Test connection
        </Button>
        {config.configured && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="outline" disabled={busy}>
                {busy && request.variables === "disconnect" && (
                  <Spinner data-icon="inline-start" />
                )}
                Disconnect
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Disconnect GitLab?</AlertDialogTitle>
                <AlertDialogDescription>
                  This removes your saved GitLab token and group settings for
                  this local account.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => request.mutate("disconnect")}>
                  Disconnect
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </CardFooter>
    </Card>
  )
}

function Transfer({ type }: { type: "templates" | "filters" }) {
  const client = useQueryClient()
  const file = useRef<HTMLInputElement>(null)
  const [document, setDocument] = useState<unknown>()
  const [open, setOpen] = useState(false)
  const importing = useMutation({
    mutationFn: (replace: boolean) =>
      api<void>(`/${type}/import?replace=${replace}`, "POST", document),
    onSuccess: async () => {
      setDocument(undefined)
      await client.invalidateQueries({
        queryKey:
          type === "templates"
            ? templatesQuery.queryKey
            : filtersQuery.queryKey,
      })
      toast.success("Import complete")
    },
    onError: (error) => toast.error(error.message),
  })
  const exporting = useMutation({
    mutationFn: () => api<unknown>(`/${type}/export`),
    onSuccess: (data) => {
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2) + "\n"], {
          type: "application/json",
        })
      )
      const link = window.document.createElement("a")
      link.href = url
      link.download = `unbloated-jira-${type}.json`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    },
    onError: (error) => toast.error(error.message),
  })
  return (
    <>
      <FieldGroup className="gap-2">
        <Field className="hidden">
          <FieldLabel htmlFor={`import-${type}`}>Choose JSON file</FieldLabel>
          <Input
            id={`import-${type}`}
            ref={file}
            type="file"
            accept=".json,application/json"
            onChange={async (event) => {
              const selected = event.currentTarget.files?.[0]
              event.currentTarget.value = ""
              if (!selected) return
              if (selected.size > 2 * 1024 * 1024) {
                toast.error("Choose a JSON file smaller than 2 MB")
                return
              }
              try {
                const data = JSON.parse(await selected.text()) as {
                  version?: number
                  type?: string
                } | null
                if (
                  data?.version !== 1 ||
                  data.type !== `unbloated-jira-${type}`
                ) {
                  toast.error("Choose a matching version 1 export")
                  return
                }
                setDocument(data)
                setOpen(true)
              } catch {
                toast.error("The selected file is not valid JSON")
              }
            }}
          />
        </Field>
        <Field orientation="horizontal" className="flex-wrap">
          <Button
            variant="outline"
            disabled={exporting.isPending}
            onClick={() => exporting.mutate()}
          >
            {exporting.isPending ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Download data-icon="inline-start" />
            )}
            Export JSON
          </Button>
          <Button
            variant="outline"
            disabled={importing.isPending}
            onClick={() => file.current?.click()}
          >
            {importing.isPending ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Upload data-icon="inline-start" />
            )}
            Import JSON
          </Button>
        </Field>
      </FieldGroup>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Import{" "}
              {type === "templates" ? "field templates" : "saved filters"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Merge updates matching records and retains the rest. Replace
              removes the existing records before importing.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="outline"
              onClick={() => importing.mutate(true)}
            >
              Replace
            </AlertDialogAction>
            <AlertDialogAction onClick={() => importing.mutate(false)}>
              Merge
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function TemplateSettings({ configured }: { configured: boolean }) {
  const templates = useQuery(templatesQuery)
  const meta = useQuery({ ...metaQuery, enabled: configured })
  const fields = useQuery({
    queryKey: ["jira", "fields"],
    queryFn: ({ signal }) =>
      api<FieldDef[]>("/jira/fields", "GET", undefined, signal),
    enabled: configured,
  })
  const error = templates.error ?? fields.error ?? meta.error
  const stored = [
    ...new Set([
      ...(templates.data?.default?.fields ?? []),
      ...Object.values(templates.data?.byIssueType ?? {}).flatMap(
        (entry) => entry.fields
      ),
    ]),
  ]
  return (
    <Card>
      <CardHeader>
        <CardTitle>Field templates</CardTitle>
        <CardDescription>
          Choose which issue properties appear and set their order.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Transfer type="templates" />
        <Separator />
        {error && <Failure error={error} />}
        {(templates.isPending ||
          (configured && (fields.isPending || meta.isPending))) && (
          <LoadingRows count={4} />
        )}
        {templates.data && (!configured || fields.data) && (
          <TemplateEditor
            layout="split"
            templates={templates.data}
            fields={fields.data ?? stored.map((id) => ({ id, name: id }))}
            issueTypes={meta.data?.issueTypes.map((type) => type.name) ?? []}
          />
        )}
      </CardContent>
    </Card>
  )
}
function DeveloperSettings() {
  const { enabled, setEnabled } = useRequestSpans()
  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>Request spans</CardTitle>
        <CardDescription>
          Inspect API, Jira Cloud, cache, and browser timings for the current
          page.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="request-spans-toggle">
                Enable request tracing
              </FieldLabel>
              <FieldDescription>
                Shows a timing button in the top bar for this browser and clears
                spans automatically when you move to another page.
              </FieldDescription>
            </FieldContent>
            <Switch
              id="request-spans-toggle"
              checked={enabled}
              onCheckedChange={setEnabled}
            />
          </Field>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}
function AppearanceSettings() {
  const { preferences, save } = usePreferences()
  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>Appearance</CardTitle>
      </CardHeader>
      <CardContent>
        {preferences.isPending ? (
          <LoadingRows count={1} />
        ) : preferences.isError ? (
          <Failure error={preferences.error} />
        ) : (
          <FieldGroup>
            <Field orientation="horizontal">
              <FieldLabel htmlFor="beam-animations">Beam animations</FieldLabel>
              <Switch
                id="beam-animations"
                checked={preferences.data.beamAnimations !== false}
                disabled={save.isPending}
                onCheckedChange={(beamAnimations) =>
                  save.mutate({ beamAnimations })
                }
              />
            </Field>
            <Field orientation="horizontal">
              <FieldLabel htmlFor="comment-editor-rainbow">
                Comment editor rainbow effect
              </FieldLabel>
              <Switch
                id="comment-editor-rainbow"
                checked={preferences.data.commentEditorRainbow !== false}
                disabled={save.isPending}
                onCheckedChange={(commentEditorRainbow) =>
                  save.mutate({ commentEditorRainbow })
                }
              />
            </Field>
          </FieldGroup>
        )}
      </CardContent>
    </Card>
  )
}

function Account({ viewer }: { viewer: Viewer }) {
  const [currentPassword, setCurrent] = useState("")
  const [newPassword, setNew] = useState("")
  const update = useMutation({
    mutationFn: () =>
      api<void>("/auth/password", "PUT", { currentPassword, newPassword }),
    onSuccess: () => {
      setCurrent("")
      setNew("")
      toast.success("Password changed")
    },
  })
  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>Local account</CardTitle>
        <CardDescription>
          {viewer.name} · {viewer.email}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {update.isError && (
          <Failure error={update.error} title="Couldn’t change your password" />
        )}
        <form
          id="password-form"
          onSubmit={(event) => {
            event.preventDefault()
            update.mutate()
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="current-password">
                Current password
              </FieldLabel>
              <Input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                required
                onChange={(e) => setCurrent(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-password">New password</FieldLabel>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                minLength={8}
                required
                onChange={(e) => setNew(e.target.value)}
              />
            </Field>
          </FieldGroup>
        </form>
      </CardContent>
      <CardFooter>
        <Button type="submit" form="password-form" disabled={update.isPending}>
          {update.isPending && <Spinner data-icon="inline-start" />}Change
          password
        </Button>
      </CardFooter>
    </Card>
  )
}
