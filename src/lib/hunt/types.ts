export type NodeId =
  | "start" | "linkedin_guest" | "linkedin_login" | "remote" | "kalibrr" | "jobstreet" | "glints" | "web"
  | "threads" | "threads_login" | "ats" | "boards" | "gigs" | "firecrawl" | "refilter" | "enrich" | "rate"
  | "shortlist" | "expire" | "tailor_notify";

export type RunKind = "hunt" | "pipeline" | "scrape" | "source" | "refilter" | "enrich" | "rate";
export type RunOrigin = "button" | "schedule" | "terminal";
export type RunStatus = "running" | "done" | "failed" | "stopped";
export type NodeStatus =
  | "off" | "idle" | "queued" | "running" | "done" | "warn" | "failed" | "rate_limited" | "login_needed" | "skipped" | "stopped";
/** Why a run stops at a checkpoint: the user pressed Stop, or a newer run closed it as dead. */
export type StopReason = "user" | "taken_over";
export type EventKind = "state" | "progress" | "count" | "job" | "error" | "login_needed" | "rate_limited" | "sub";

export interface HuntEvent {
  id: number;
  run_id: number;
  node: NodeId;
  kind: EventKind;
  data: Record<string, unknown>;
  at: string;
}

export interface NodeCounts {
  seen: number;
  inserted: number;
  known: number;
  duplicates: number;
  filtered: number;
  errors: number;
}

export interface NodeView {
  status: NodeStatus;
  now: string | null;
  counts: NodeCounts;
  reasons: Record<string, number>;
  subs: Record<string, Partial<NodeCounts> & Record<string, number>>;
  jobs: number[];
  lastError: string | null;
  startedAt: string | null;
  endedAt: string | null;
  extra: Record<string, unknown>;
}

export interface HuntRun {
  id: number;
  kind: RunKind;
  origin: RunOrigin;
  task_id: number | null;
  params: Record<string, unknown>;
  status: RunStatus;
  started_at: string;
  finished_at: string | null;
  last_event_at: string;
  stop_requested: boolean;
  totals: Record<string, unknown>;
}
