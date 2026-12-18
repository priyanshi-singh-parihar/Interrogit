from typing import Literal, Optional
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


class QuestionOut(BaseModel):
    id: str
    order_no: int
    topic: Optional[str] = None
    question_text: str
    parent_question_id: Optional[str] = None


class InterviewCreateResponse(BaseModel):
    interview_id: str
    total: int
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
    repo_id: str
    repo_name: str
    status: str
    overall_score: Optional[float] = None
    created_at: Optional[str] = None
    total_main_questions: int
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
