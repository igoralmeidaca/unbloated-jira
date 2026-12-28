export interface Node {
  type: string
  version?: number
  text?: string
  attrs?: Record<string, unknown>
  marks?: Node[]
  content?: Node[]
}
export interface Named {
  id: string
  name: string
  iconUrl?: string
}
export interface JiraUser {
  accountId: string
  displayName: string
  avatarUrls?: Record<string, string>
}
export interface Viewer {
  id: string
  email: string
  name: string
  jiraConfigured: boolean
  tempoConfigured: boolean
  gitlabConfigured: boolean
  gitlabAutoFind: boolean
  jiraSiteUrl?: string
  jiraProfile?: JiraUser
}
export interface GitLabSettings {
  configured: boolean
  baseUrl: string
  groups: string[]
  autoFind: boolean
  insecureSkipVerify: boolean
}
export interface GitLabMergeRequest {
  id: number
  iid: number
  projectId: number
  projectName: string
  title: string
  state: "open" | "merged" | "closed"
  draft: boolean
  webUrl: string
  updatedAt: string
}
export interface GitLabGroupError {
  group: string
  message: string
}
export interface GitLabMergeRequestsResponse {
  issueKey: string
  searchTerm: string
  mergeRequests: GitLabMergeRequest[]
  errors: GitLabGroupError[]
}
export interface Status extends Named {
  statusCategory?: { key: string; name: string }
}
export interface Attachment {
  id: string
  filename: string
  mimeType: string
  size: number
  mediaId?: string
}
export interface IssueLinkType {
  id: string
  name: string
  inward: string
  outward: string
}
export interface IssueFields {
  summary: string
  status?: Status
  issuetype?: Named
  project?: Named & { key: string }
  priority?: Named
  assignee?: JiraUser | null
  reporter?: JiraUser | null
  updated?: string
  description?: Node | null
  attachment?: Attachment[]
  parent?: Issue
  subtasks?: Issue[]
  issuelinks?: {
    id: string
    type: { inward: string; outward: string }
    inwardIssue?: Issue
    outwardIssue?: Issue
  }[]
  [name: string]: unknown
}
export interface Issue {
  id: string
  key: string
  fields: IssueFields
  names?: Record<string, string>
}
export interface IssuePage {
  issues: Issue[]
  nextPageToken?: string
  isLast?: boolean
}
export interface DashboardData extends IssuePage {
  counts: Record<string, number>
  statuses: Record<string, number>
}
export interface Transition {
  id: string
  name: string
  to: Status
  fields?: Record<string, EditField & { hasDefaultValue?: boolean }>
}
export interface FieldDef {
  id: string
  name: string
  schema?: Schema
}
export interface Schema {
  type?: string
  items?: string
  system?: string
  custom?: string
}
export interface EditField {
  name: string
  schema?: Schema
  required?: boolean
  operations?: string[]
  allowedValues?: unknown[]
}
export interface IssueDetail {
  mediaIds?: Record<string, string>
  issue: Issue
  editmeta: { fields?: Record<string, EditField> }
  transitions: { transitions: Transition[] }
  children: Issue[]
  childrenNextPageToken?: string
}
export interface Criteria {
  projects?: string[]
  statuses?: string[]
  issueTypes?: string[]
  priorities?: string[]
  assignee?: string
  text?: string
}
export interface Filter {
  id: string
  name: string
  mode: "basic" | "jql"
  jql: string
  basicCriteria: Criteria
  pinned: boolean
  createdAt?: string
  updatedAt?: string
}
export interface Filters {
  version: number
  type: string
  filters: Filter[]
}
export interface Layout {
  fields: string[]
}
export interface Templates {
  version: number
  type: string
  default?: Layout
  byIssueType: Record<string, Layout>
}
export interface Meta {
  projects: (Named & { key: string })[]
  statuses: Status[]
  issueTypes: Named[]
  priorities: Named[]
}
export interface Board {
  id: number
  name: string
  type: string
  location?: {
    projectKey?: string
    projectName?: string
    displayName?: string
  }
}
export interface Column {
  name: string
  statuses: { id: string }[]
}
export interface BoardWorkspace extends IssuePage {
  configuration: Board & { columnConfig: { columns: Column[] } }
  sprints: (Board & { state: string })[]
}
export interface Comment {
  id: string
  parentId?: string | number | null
  body: Node
  author: JiraUser
  created: string
  updated: string
}
export interface Activity {
  id: string
  created: string
  author: JiraUser
  items: { field: string; fromString?: string; toString?: string }[]
}
