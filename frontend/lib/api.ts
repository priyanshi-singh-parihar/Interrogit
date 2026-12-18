import { getSupabaseClient, isSupabaseConfigured } from "./supabase";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");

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

async function getAuthToken(): Promise<string> {
  if (!isSupabaseConfigured()) {
    throw new ApiError("Supabase is not configured in frontend/.env.local.", 401);
  }
  const supabase = getSupabaseClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new ApiError("You must be signed in to perform this action.", 401);
  }
  return token;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await getAuthToken();
  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new ApiError("Cannot reach the backend API. Make sure FastAPI is running on port 8000.", 0);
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

export function getRepo(id: string): Promise<Repo> {
  return request<Repo>(`/repos/${encodeURIComponent(id)}`);
}

export function createInterview(repoId: string): Promise<InterviewCreateResponse> {
  return request<InterviewCreateResponse>("/interviews", {
    method: "POST",
    body: JSON.stringify({ repo_id: repoId }),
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

export function getInterviewReport(id: string): Promise<InterviewReport> {
  return request<InterviewReport>(`/interviews/${encodeURIComponent(id)}/report`);
}

export function getProgress(): Promise<ProgressResponse> {
  return request<ProgressResponse>("/progress");
}
