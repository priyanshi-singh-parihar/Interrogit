from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


class RepoCreateRequest(BaseModel):
    github_url: str = Field(..., min_length=1)


class RepoInterviewSummary(BaseModel):
    id: str
    status: str
    overall_score: Optional[float] = None
    created_at: Optional[str] = None


class RepoOut(BaseModel):
    id: str
    github_url: str
    name: str
    status: str
    created_at: Optional[str] = None
    chunk_count: int = 0
    failure_message: Optional[str] = None
    interviews: Optional[list[RepoInterviewSummary]] = None


class InterviewCreateRequest(BaseModel):
    repo_id: str = Field(..., min_length=1)
    target_questions: Optional[int] = Field(default=None, ge=3, le=20)
    question_depth: Optional[Literal["standard", "deep", "principal"]] = None


class QuestionOut(BaseModel):
    id: str
    order_no: int
    topic: Optional[str] = None
    question_text: str
    parent_question_id: Optional[str] = None


class InterviewCreateResponse(BaseModel):
    interview_id: str
    total: int
    adaptive_cap: int = 12
    question: QuestionOut


class AnswerCreateRequest(BaseModel):
    question_id: str = Field(..., min_length=1)
    answer_text: str


class ScoresOut(BaseModel):
    correctness: float
    depth: float
    code_evidence: float
    clarity: float


class EvidenceOut(BaseModel):
    file: str
    snippet: str
    start_line: Optional[int] = None
    end_line: Optional[int] = None
    similarity: Optional[float] = None
    full_content: Optional[str] = None
    fallback_used: bool = False


class NextStepInfo(BaseModel):
    type: Literal["follow_up", "next_question", "finished"]
    question_id: Optional[str] = None
    question_text: Optional[str] = None
    order_no: Optional[int] = None
    topic: Optional[str] = None


class AnswerSubmitResponse(BaseModel):
    scores: ScoresOut
    feedback: str
    evidence: EvidenceOut
    next: NextStepInfo


class AnswerDetailOut(BaseModel):
    id: str
    question_id: str
    answer_text: str
    scores: ScoresOut
    feedback: str
    evidence: EvidenceOut
    created_at: Optional[str] = None


class QuestionWithAnswerOut(BaseModel):
    id: str
    order_no: int
    parent_question_id: Optional[str] = None
    topic: Optional[str] = None
    question_text: str
    answer: Optional[AnswerDetailOut] = None


class InterviewDetailResponse(BaseModel):
    id: str
    repo_id: str = ""
    repo_name: str
    status: str
    overall_score: Optional[float] = None
    created_at: Optional[str] = None
    total_main_questions: int
    target_questions: int = 8
    adaptive_cap: int = 12
    answered_count: int = 0
    questions: list[QuestionWithAnswerOut]
    current_question: Optional[QuestionOut] = None


class ReportAnswerItem(BaseModel):
    question_id: str
    order_no: int
    is_follow_up: bool
    topic: Optional[str] = None
    question_text: str
    answer_text: str
    scores: ScoresOut
    feedback: str
    evidence: EvidenceOut


class InterviewReportResponse(BaseModel):
    interview_id: str
    repo_id: str
    repo_name: str
    status: str
    created_at: Optional[str] = None
    overall_score: float
    rubric_averages: ScoresOut
    weak_topics: list[str]
    answers: list[ReportAnswerItem]
    next_steps: list[str]


class ProgressItem(BaseModel):
    interview_id: str
    created_at: Optional[str] = None
    repo_id: str
    repo_name: str
    overall_score: float
    rubric_averages: ScoresOut
    weak_topics: list[str] = []


class ProgressResponse(BaseModel):
    interviews: list[ProgressItem]
    weak_topics_summary: list[dict]


class UserProfileOut(BaseModel):
    handle: str = ""
    bio: str = ""
    role_headline: str = ""
    org_tag: str = ""
    timezone: str = "UTC"
    avatar_url: Optional[str] = None


class UserProfilePatch(BaseModel):
    handle: Optional[str] = Field(default=None, max_length=60)
    bio: Optional[str] = Field(default=None, max_length=400)
    role_headline: Optional[str] = Field(default=None, max_length=120)
    org_tag: Optional[str] = Field(default=None, max_length=120)
    timezone: Optional[str] = Field(default=None, max_length=80)
    avatar_url: Optional[str] = Field(default=None, max_length=500)


class UserPreferencesOut(BaseModel):
    question_depth: Literal["standard", "deep", "principal"] = "deep"
    rubric_view: Literal["detailed", "compact"] = "detailed"
    code_evidence_detail: Literal["snippet", "full_chunk"] = "snippet"
    target_question_count: int = 8
    adaptive_cap: int = 12
    auto_follow_up: bool = True
    notify_report_ready: bool = True
    notify_weekly_digest: bool = False
    notify_weak_topic_alerts: bool = True
    last_exported_at: Optional[str] = None
    last_cache_cleared_at: Optional[str] = None


class UserPreferencesPatch(BaseModel):
    question_depth: Optional[Literal["standard", "deep", "principal"]] = None
    rubric_view: Optional[Literal["detailed", "compact"]] = None
    code_evidence_detail: Optional[Literal["snippet", "full_chunk"]] = None
    target_question_count: Optional[int] = Field(default=None, ge=3, le=20)
    adaptive_cap: Optional[int] = Field(default=None, ge=5, le=30)
    auto_follow_up: Optional[bool] = None
    notify_report_ready: Optional[bool] = None
    notify_weekly_digest: Optional[bool] = None
    notify_weak_topic_alerts: Optional[bool] = None


class UserUsageOut(BaseModel):
    repos_count: int = 0
    ready_repos_count: int = 0
    interviews_count: int = 0
    completed_interviews_count: int = 0
    code_chunks_count: int = 0
    embedding_vectors_count: int = 0
    estimated_vector_kb: float = 0.0


class SessionInfoOut(BaseModel):
    id: str
    label: str
    provider: str
    last_active_at: Optional[str] = None
    is_current: bool = True


class AuditEventOut(BaseModel):
    id: str
    action: str
    metadata: dict[str, Any] = {}
    created_at: Optional[str] = None


class MeResponse(BaseModel):
    id: str
    email: str = ""
    joined_at: Optional[str] = None
    providers: list[str] = []
    profile: UserProfileOut
    preferences: UserPreferencesOut
    usage: UserUsageOut
    sessions: list[SessionInfoOut] = []
    audit_events: list[AuditEventOut] = []
    migration_ready: bool = True


class DeleteAccountRequest(BaseModel):
    confirmation: str
