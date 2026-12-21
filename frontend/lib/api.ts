import { getSupabaseClient, isSupabaseConfigured } from "./supabase";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");

export function getApiBaseUrl(): string {
  return API_BASE;
}

function isRemoteBackend(): boolean {
  return !API_BASE.includes("localhost") && !API_BASE.includes("127.0.0.1");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let sharedWakePromise: Promise<boolean> | null = null;

export async function waitForBackendAwake(): Promise<boolean> {
  if (sharedWakePromise) return sharedWakePromise;

  sharedWakePromise = (async () => {
    const maxAttempts = isRemoteBackend() ? 22 : 2; // Up to ~66s for Render free tier cold starts
    const intervalMs = isRemoteBackend() ? 3000 : 800;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const res = await fetch(`${API_BASE}/health`, { cache: "no-store" });
        if (res.ok) return true;
      } catch {
        // proxy still returning 502/503 or waking up
      }
      if (attempt < maxAttempts - 1) {
        await sleep(intervalMs);
      }
    }
    return false;
  })().finally(() => {
    sharedWakePromise = null;
  });

  return sharedWakePromise;
}

export async function checkApiHealth(): Promise<boolean> {
  return waitForBackendAwake();
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface RepoInterviewSummary {
  id: string;
  status: "in_progress" | "completed" | string;
  overall_score: number | null;
  created_at: string | null;
}

export interface Repo {
  id: string;
  github_url: string;
  name: string;
  status: "pending" | "indexing" | "ready" | "failed" | string;
  created_at: string | null;
  chunk_count: number;
  failure_message: string | null;
  interviews?: RepoInterviewSummary[] | null;
}

export interface Question {
  id: string;
  order_no: number;
  topic: string | null;
  question_text: string;
  parent_question_id: string | null;
}

export interface InterviewCreateResponse {
  interview_id: string;
  total: number;
  adaptive_cap: number;
  question: Question;
}

export interface Scores {
  correctness: number;
  depth: number;
  code_evidence: number;
  clarity: number;
}

export interface Evidence {
  file: string;
  snippet: string;
  start_line?: number | null;
  end_line?: number | null;
  similarity?: number | null;
  full_content?: string | null;
  fallback_used?: boolean;
}

export interface NextStepInfo {
  type: "follow_up" | "next_question" | "finished";
  question_id?: string | null;
  question_text?: string | null;
  order_no?: number | null;
  topic?: string | null;
}

export interface AnswerSubmitResponse {
  scores: Scores;
  feedback: string;
  evidence: Evidence;
  next: NextStepInfo;
}

export interface AnswerDetail {
  id: string;
  question_id: string;
  answer_text: string;
  scores: Scores;
  feedback: string;
  evidence: Evidence;
  created_at: string | null;
}

export interface QuestionWithAnswer extends Question {
  answer: AnswerDetail | null;
}

export interface InterviewDetail {
  id: string;
  repo_id: string;
  repo_name: string;
  status: "in_progress" | "completed" | string;
  overall_score: number | null;
  created_at: string | null;
  total_main_questions: number;
  target_questions: number;
  adaptive_cap: number;
  answered_count: number;
  questions: QuestionWithAnswer[];
  current_question: Question | null;
}

export interface ReportAnswerItem {
  question_id: string;
  order_no: number;
  is_follow_up: boolean;
  topic: string | null;
  question_text: string;
  answer_text: string;
  scores: Scores;
  feedback: string;
  evidence: Evidence;
}

export interface InterviewReport {
  interview_id: string;
  repo_id: string;
  repo_name: string;
  status: string;
  created_at: string | null;
  overall_score: number;
  rubric_averages: Scores;
  weak_topics: string[];
  answers: ReportAnswerItem[];
  next_steps: string[];
}

export interface ProgressItem {
  interview_id: string;
  created_at: string | null;
  repo_id: string;
  repo_name: string;
  overall_score: number;
  rubric_averages: Scores;
  weak_topics: string[];
}

export interface WeakTopicSummary {
  topic: string;
  average_score: number;
  attempts: number;
}

export interface ProgressResponse {
  interviews: ProgressItem[];
  weak_topics_summary: WeakTopicSummary[];
}

export interface UserProfile {
  handle: string;
  bio: string;
  role_headline: string;
  org_tag: string;
  timezone: string;
  avatar_url: string | null;
}

export interface UserPreferences {
  question_depth: "standard" | "deep" | "principal";
  rubric_view: "detailed" | "compact";
  code_evidence_detail: "snippet" | "full_chunk";
  target_question_count: number;
  adaptive_cap: number;
  auto_follow_up: boolean;
  notify_report_ready: boolean;
  notify_weekly_digest: boolean;
  notify_weak_topic_alerts: boolean;
  last_exported_at: string | null;
  last_cache_cleared_at: string | null;
}

export interface UserUsage {
  repos_count: number;
  ready_repos_count: number;
  interviews_count: number;
  completed_interviews_count: number;
  code_chunks_count: number;
  embedding_vectors_count: number;
  estimated_vector_kb: number;
}

export interface SessionInfo {
  id: string;
  label: string;
  provider: string;
  last_active_at: string | null;
  is_current: boolean;
}

export interface AuditEvent {
  id: string;
  action: string;
  metadata: Record<string, unknown>;
  created_at: string | null;
}

export interface MeResponse {
  id: string;
  email: string;
  joined_at: string | null;
  providers: string[];
  profile: UserProfile;
  preferences: UserPreferences;
  usage: UserUsage;
  sessions: SessionInfo[];
  audit_events: AuditEvent[];
  migration_ready: boolean;
}

async function getAuthToken(forceRefresh = false): Promise<string> {
  if (!isSupabaseConfigured()) {
    throw new ApiError("Supabase is not configured in frontend/.env.local.", 401);
  }
  const supabase = getSupabaseClient();
  if (forceRefresh) {
    const { data: refreshed } = await supabase.auth.refreshSession();
    if (refreshed.session?.access_token) {
      return refreshed.session.access_token;
    }
  }
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (session?.expires_at && session.expires_at * 1000 - Date.now() < 60_000) {
    const { data: refreshed } = await supabase.auth.refreshSession();
    if (refreshed.session?.access_token) {
      return refreshed.session.access_token;
    }
  }
  const token = session?.access_token;
  if (!token) {
    throw new ApiError("Your session has expired. Please sign in again.", 401);
  }
  return token;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  retriedAuth = false,
  retriedWake = false
): Promise<T> {
  const token = await getAuthToken(retriedAuth);
  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  if (options.body && !isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });
  } catch {
    if (!retriedWake) {
      const awake = await waitForBackendAwake();
      if (awake) {
        return request<T>(path, options, retriedAuth, true);
      }
    }
    const isLocal = !isRemoteBackend();
    throw new ApiError(
      isLocal
        ? `Cannot reach FastAPI backend at ${API_BASE}. Check that uvicorn is running on port 8000.`
        : `Backend at ${API_BASE} is taking longer than expected to wake up. Click Retry or refresh in a few seconds.`,
      0
    );
  }

  if ((res.status === 502 || res.status === 503) && !retriedWake) {
    const awake = await waitForBackendAwake();
    if (awake) {
      return request<T>(path, options, retriedAuth, true);
    }
  }

  if (res.status === 401 && !retriedAuth) {
    return request<T>(path, options, true, retriedWake);
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (typeof errBody?.detail === "string") {
        message = errBody.detail;
      }
    } catch {
      // ignore non-JSON body
    }
    if (res.status === 401 && !message.toLowerCase().includes("session")) {
      message = `Authentication failed (${message}). Please sign out and sign back in.`;
    }
    throw new ApiError(message, res.status);
  }

  return (await res.json()) as T;
}

export function createRepo(githubUrl: string): Promise<Repo> {
  return request<Repo>("/repos", {
    method: "POST",
    body: JSON.stringify({ github_url: githubUrl }),
  });
}

export function getRepos(): Promise<Repo[]> {
  return request<Repo[]>("/repos");
}

export interface RepoFileSummary {
  file_path: string;
  chunk_count: number;
  start_line: number | null;
  end_line: number | null;
}

export function getRepo(id: string): Promise<Repo> {
  return request<Repo>(`/repos/${encodeURIComponent(id)}`);
}

export function getRepoFiles(id: string): Promise<{ files: RepoFileSummary[] }> {
  return request<{ files: RepoFileSummary[] }>(`/repos/${encodeURIComponent(id)}/files`);
}

export function reindexRepo(id: string): Promise<Repo> {
  return request<Repo>(`/repos/${encodeURIComponent(id)}/reindex`, {
    method: "POST",
  });
}

export function deleteRepo(id: string): Promise<{ status: string }> {
  return request<{ status: string }>(`/repos/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function createInterview(
  repoId: string,
  options?: { target_questions?: number; question_depth?: "standard" | "deep" | "principal" }
): Promise<InterviewCreateResponse> {
  return request<InterviewCreateResponse>("/interviews", {
    method: "POST",
    body: JSON.stringify({ repo_id: repoId, ...options }),
  });
}

export function submitAnswer(
  interviewId: string,
  questionId: string,
  answerText: string
): Promise<AnswerSubmitResponse> {
  return request<AnswerSubmitResponse>(`/interviews/${encodeURIComponent(interviewId)}/answer`, {
    method: "POST",
    body: JSON.stringify({
      question_id: questionId,
      answer_text: answerText,
    }),
  });
}

export function getInterview(id: string): Promise<InterviewDetail> {
  return request<InterviewDetail>(`/interviews/${encodeURIComponent(id)}`);
}

export function finishInterviewEarly(id: string): Promise<{ status: string; overall_score: number }> {
  return request<{ status: string; overall_score: number }>(
    `/interviews/${encodeURIComponent(id)}/finish`,
    { method: "POST" }
  );
}

export function getInterviewReport(id: string): Promise<InterviewReport> {
  return request<InterviewReport>(`/interviews/${encodeURIComponent(id)}/report`);
}

export function getProgress(): Promise<ProgressResponse> {
  return request<ProgressResponse>("/progress");
}

export function getMe(): Promise<MeResponse> {
  return request<MeResponse>("/api/me");
}

export function updateProfile(patch: Partial<UserProfile>): Promise<UserProfile> {
  return request<UserProfile>("/api/me/profile", {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function updatePreferences(patch: Partial<UserPreferences>): Promise<UserPreferences> {
  return request<UserPreferences>("/api/me/preferences", {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function uploadAvatar(file: File): Promise<{ avatar_url: string }> {
  const formData = new FormData();
  formData.append("file", file);
  return request<{ avatar_url: string }>("/api/me/avatar", {
    method: "POST",
    body: formData,
  });
}

export function revokeSessions(): Promise<{ status: string }> {
  return request<{ status: string }>("/api/me/sessions/revoke", {
    method: "POST",
  });
}

export function clearUserCache(): Promise<{ status: string; cleared_at: string }> {
  return request<{ status: string; cleared_at: string }>("/api/me/cache-clear", {
    method: "POST",
  });
}

export function exportUserData(): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>("/api/me/export");
}

export function deleteAccount(confirmation: string): Promise<{ status: string }> {
  return request<{ status: string }>("/api/me", {
    method: "DELETE",
    body: JSON.stringify({ confirmation }),
  });
}
