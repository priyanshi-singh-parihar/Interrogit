from collections import defaultdict
from fastapi import APIRouter, Depends, HTTPException, status
from auth import get_current_user_id
from db import get_supabase_client
from schemas import (
    AnswerCreateRequest,
    AnswerDetailOut,
    AnswerSubmitResponse,
    EvidenceOut,
    InterviewCreateRequest,
    InterviewCreateResponse,
    InterviewDetailResponse,
    InterviewReportResponse,
    NextStepInfo,
    QuestionOut,
    QuestionWithAnswerOut,
    ReportAnswerItem,
    ScoresOut,
)
from services.evaluator import evaluate_student_answer
from services.llm import LLMJSONError, generate_interview_questions
from services.retrieval import retrieve_chunks, retrieve_key_chunks_for_interview

router = APIRouter(prefix="/interviews", tags=["interviews"])


def _compute_answer_average(ans: dict) -> float:
    vals = [
        float(ans.get("score_correctness") or 0),
        float(ans.get("score_depth") or 0),
        float(ans.get("score_code_evidence") or 0),
        float(ans.get("score_clarity") or 0),
    ]
    return sum(vals) / 4.0


def _compute_rubric_averages(answers: list[dict]) -> ScoresOut:
    if not answers:
        return ScoresOut(correctness=0, depth=0, code_evidence=0, clarity=0)
    n = len(answers)
    return ScoresOut(
        correctness=round(sum(float(a.get("score_correctness") or 0) for a in answers) / n, 2),
        depth=round(sum(float(a.get("score_depth") or 0) for a in answers) / n, 2),
        code_evidence=round(sum(float(a.get("score_code_evidence") or 0) for a in answers) / n, 2),
        clarity=round(sum(float(a.get("score_clarity") or 0) for a in answers) / n, 2),
    )


def _sort_questions(questions: list[dict]) -> list[dict]:
    return sorted(
        questions,
        key=lambda q: (int(q.get("order_no") or 0), 1 if q.get("parent_question_id") else 0),
    )


def _build_next_steps(weak_topics: list[str], topic_files: dict[str, list[str]]) -> list[str]:
    if not weak_topics:
        return [
            "Strong performance across all topics. Practice explaining end-to-end trade-offs and scaling limits for each module.",
            "Try interviewing on another repository or revisit edge cases and error recovery paths in this codebase.",
        ]

    steps: list[str] = []
    for topic in weak_topics:
        files = topic_files.get(topic, [])
        if files:
            steps.append(
                f"Revise {topic}: re-read {files[0]} and practice explaining how it works step by step aloud."
            )
        else:
            steps.append(
                f"Revise {topic}: review the relevant implementation files and practice citing concrete functions and error paths."
            )
    return steps


@router.post("", response_model=InterviewCreateResponse)
def create_interview(
    payload: InterviewCreateRequest,
    user_id: str = Depends(get_current_user_id),
):
    supabase = get_supabase_client()

    repo_res = (
        supabase.table("repos")
        .select("*")
        .eq("id", payload.repo_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if not repo_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Repository not found.")

    repo = repo_res.data[0]
    if repo["status"] != "ready":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Repository must be indexed and ready before starting an interview.",
        )

    chunks = retrieve_key_chunks_for_interview(payload.repo_id)
    if not chunks:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No indexed code chunks found for this repository.",
        )

    try:
        generated_questions = generate_interview_questions(chunks)
    except LLMJSONError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    interview_res = (
        supabase.table("interviews")
        .insert(
            {
                "user_id": user_id,
                "repo_id": payload.repo_id,
                "status": "in_progress",
            }
        )
        .execute()
    )
    if not interview_res.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create interview.",
        )

    interview = interview_res.data[0]
    question_rows = [
        {
            "interview_id": interview["id"],
            "order_no": idx,
            "parent_question_id": None,
            "topic": q["topic"],
            "question_text": q["question"],
        }
        for idx, q in enumerate(generated_questions, start=1)
    ]

    q_res = supabase.table("questions").insert(question_rows).execute()
    inserted_questions = _sort_questions(q_res.data or [])
    if not inserted_questions:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to store interview questions.",
        )

    first_q = inserted_questions[0]
    return InterviewCreateResponse(
        interview_id=interview["id"],
        total=5,
        question=QuestionOut(
            id=first_q["id"],
            order_no=first_q["order_no"],
            topic=first_q.get("topic"),
            question_text=first_q["question_text"],
            parent_question_id=first_q.get("parent_question_id"),
        ),
    )


@router.post("/{interview_id}/answer", response_model=AnswerSubmitResponse)
def submit_answer(
    interview_id: str,
    payload: AnswerCreateRequest,
    user_id: str = Depends(get_current_user_id),
):
    answer_text = (payload.answer_text or "").strip()
    if not answer_text:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Answer cannot be empty.",
        )
    if len(answer_text) > 4000:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Answer must be 4000 characters or fewer.",
        )

    supabase = get_supabase_client()

    interview_res = (
        supabase.table("interviews")
        .select("*")
        .eq("id", interview_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if not interview_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Interview not found.")

    interview = interview_res.data[0]
    if interview["status"] != "in_progress":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This interview is already completed.",
        )

    q_res = (
        supabase.table("questions")
        .select("*")
        .eq("id", payload.question_id)
        .eq("interview_id", interview_id)
        .limit(1)
        .execute()
    )
    if not q_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found.")

    question = q_res.data[0]

    existing_answer_res = (
        supabase.table("answers")
        .select("id")
        .eq("question_id", question["id"])
        .limit(1)
        .execute()
    )
    if existing_answer_res.data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This question has already been answered.",
        )

    combined_query = f"{question['question_text']}\n\n{answer_text}"
    chunks = retrieve_chunks(interview["repo_id"], combined_query, match_count=4)
    if not chunks:
        fallback_res = (
            supabase.table("code_chunks")
            .select("id, file_path, start_line, end_line, content")
            .eq("repo_id", interview["repo_id"])
            .limit(4)
            .execute()
        )
        chunks = fallback_res.data or []

    if not chunks:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No code chunks available to evaluate this answer.",
        )

    try:
        evaluation = evaluate_student_answer(question["question_text"], answer_text, chunks)
    except LLMJSONError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    scores = evaluation["scores"]
    evidence = evaluation["evidence"]

    supabase.table("answers").insert(
        {
            "question_id": question["id"],
            "answer_text": answer_text,
            "score_correctness": scores["correctness"],
            "score_depth": scores["depth"],
            "score_code_evidence": scores["code_evidence"],
            "score_clarity": scores["clarity"],
            "feedback": evaluation["feedback"],
            "evidence_file": evidence["file"],
            "evidence_snippet": evidence["snippet"],
        }
    ).execute()

    # Check if a follow-up should be created (max 1 follow-up per parent, never for a follow-up)
    is_follow_up = question.get("parent_question_id") is not None
    existing_follow_up_res = (
        supabase.table("questions")
        .select("id")
        .eq("parent_question_id", question["id"])
        .limit(1)
        .execute()
    )
    has_follow_up = bool(existing_follow_up_res.data)

    if evaluation.get("follow_up") and not is_follow_up and not has_follow_up:
        follow_up_insert = (
            supabase.table("questions")
            .insert(
                {
                    "interview_id": interview_id,
                    "order_no": question["order_no"],
                    "parent_question_id": question["id"],
                    "topic": question.get("topic"),
                    "question_text": evaluation["follow_up"],
                }
            )
            .execute()
        )
        follow_up_q = follow_up_insert.data[0]
        next_step = NextStepInfo(
            type="follow_up",
            question_id=follow_up_q["id"],
            question_text=follow_up_q["question_text"],
            order_no=follow_up_q["order_no"],
            topic=follow_up_q.get("topic"),
        )
    else:
        next_main_res = (
            supabase.table("questions")
            .select("*")
            .eq("interview_id", interview_id)
            .is_("parent_question_id", "null")
            .eq("order_no", int(question["order_no"]) + 1)
            .limit(1)
            .execute()
        )
        if next_main_res.data:
            next_q = next_main_res.data[0]
            next_step = NextStepInfo(
                type="next_question",
                question_id=next_q["id"],
                question_text=next_q["question_text"],
                order_no=next_q["order_no"],
                topic=next_q.get("topic"),
            )
        else:
            all_q_res = (
                supabase.table("questions")
                .select("id")
                .eq("interview_id", interview_id)
                .execute()
            )
            q_ids = [item["id"] for item in (all_q_res.data or [])]
            all_ans_res = (
                supabase.table("answers")
                .select("score_correctness, score_depth, score_code_evidence, score_clarity")
                .in_("question_id", q_ids)
                .execute()
            )
            all_answers = all_ans_res.data or []
            if all_answers:
                overall = round(
                    sum(_compute_answer_average(a) for a in all_answers) / len(all_answers),
                    2,
                )
            else:
                overall = 0.0

            supabase.table("interviews").update(
                {"status": "completed", "overall_score": overall}
            ).eq("id", interview_id).eq("user_id", user_id).execute()

            next_step = NextStepInfo(type="finished")

    return AnswerSubmitResponse(
        scores=ScoresOut(**scores),
        feedback=evaluation["feedback"],
        evidence=EvidenceOut(**evidence),
        next=next_step,
    )


@router.get("/{interview_id}", response_model=InterviewDetailResponse)
def get_interview(interview_id: str, user_id: str = Depends(get_current_user_id)):
    supabase = get_supabase_client()

    interview_res = (
        supabase.table("interviews")
        .select("*")
        .eq("id", interview_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if not interview_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Interview not found.")

    interview = interview_res.data[0]
    repo_res = (
        supabase.table("repos")
        .select("name")
        .eq("id", interview["repo_id"])
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    repo_name = repo_res.data[0]["name"] if repo_res.data else "Unknown Repository"

    questions_res = (
        supabase.table("questions")
        .select("*")
        .eq("interview_id", interview_id)
        .execute()
    )
    questions = _sort_questions(questions_res.data or [])
    q_ids = [q["id"] for q in questions]

    answers_by_qid: dict[str, dict] = {}
    if q_ids:
        ans_res = supabase.table("answers").select("*").in_("question_id", q_ids).execute()
        for ans in ans_res.data or []:
            answers_by_qid[ans["question_id"]] = ans

    question_items: list[QuestionWithAnswerOut] = []
    current_question: QuestionOut | None = None

    for q in questions:
        ans = answers_by_qid.get(q["id"])
        ans_out = None
        if ans:
            ans_out = AnswerDetailOut(
                id=ans["id"],
                question_id=ans["question_id"],
                answer_text=ans["answer_text"],
                scores=ScoresOut(
                    correctness=float(ans.get("score_correctness") or 0),
                    depth=float(ans.get("score_depth") or 0),
                    code_evidence=float(ans.get("score_code_evidence") or 0),
                    clarity=float(ans.get("score_clarity") or 0),
                ),
                feedback=ans.get("feedback") or "",
                evidence=EvidenceOut(
                    file=ans.get("evidence_file") or "",
                    snippet=ans.get("evidence_snippet") or "",
                ),
                created_at=ans.get("created_at"),
            )
        elif current_question is None and interview["status"] == "in_progress":
            current_question = QuestionOut(
                id=q["id"],
                order_no=q["order_no"],
                topic=q.get("topic"),
                question_text=q["question_text"],
                parent_question_id=q.get("parent_question_id"),
            )

        question_items.append(
            QuestionWithAnswerOut(
                id=q["id"],
                order_no=q["order_no"],
                parent_question_id=q.get("parent_question_id"),
                topic=q.get("topic"),
                question_text=q["question_text"],
                answer=ans_out,
            )
        )

    main_count = sum(1 for q in questions if q.get("parent_question_id") is None)

    return InterviewDetailResponse(
        id=interview["id"],
        repo_id=interview["repo_id"],
        repo_name=repo_name,
        status=interview["status"],
        overall_score=interview.get("overall_score"),
        created_at=interview.get("created_at"),
        total_main_questions=main_count,
        questions=question_items,
        current_question=current_question,
    )


@router.get("/{interview_id}/report", response_model=InterviewReportResponse)
def get_interview_report(interview_id: str, user_id: str = Depends(get_current_user_id)):
    supabase = get_supabase_client()

    interview_res = (
        supabase.table("interviews")
        .select("*")
        .eq("id", interview_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if not interview_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Interview not found.")

    interview = interview_res.data[0]
    repo_res = (
        supabase.table("repos")
        .select("name")
        .eq("id", interview["repo_id"])
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    repo_name = repo_res.data[0]["name"] if repo_res.data else "Unknown Repository"

    questions_res = (
        supabase.table("questions")
        .select("*")
        .eq("interview_id", interview_id)
        .execute()
    )
    questions = _sort_questions(questions_res.data or [])
    q_ids = [q["id"] for q in questions]

    answers_by_qid: dict[str, dict] = {}
    all_answers: list[dict] = []
    if q_ids:
        ans_res = supabase.table("answers").select("*").in_("question_id", q_ids).execute()
        all_answers = ans_res.data or []
        for ans in all_answers:
            answers_by_qid[ans["question_id"]] = ans

    rubric_averages = _compute_rubric_averages(all_answers)
    overall_score = (
        round(sum(_compute_answer_average(a) for a in all_answers) / len(all_answers), 2)
        if all_answers
        else float(interview.get("overall_score") or 0)
    )

    topic_scores: dict[str, list[float]] = defaultdict(list)
    topic_files: dict[str, list[str]] = defaultdict(list)
    report_items: list[ReportAnswerItem] = []

    for q in questions:
        ans = answers_by_qid.get(q["id"])
        if not ans:
            continue

        topic = (q.get("topic") or "General").strip()
        avg = _compute_answer_average(ans)
        topic_scores[topic].append(avg)

        ev_file = ans.get("evidence_file") or ""
        if ev_file and ev_file not in topic_files[topic]:
            topic_files[topic].append(ev_file)

        report_items.append(
            ReportAnswerItem(
                question_id=q["id"],
                order_no=q["order_no"],
                is_follow_up=q.get("parent_question_id") is not None,
                topic=topic,
                question_text=q["question_text"],
                answer_text=ans["answer_text"],
                scores=ScoresOut(
                    correctness=float(ans.get("score_correctness") or 0),
                    depth=float(ans.get("score_depth") or 0),
                    code_evidence=float(ans.get("score_code_evidence") or 0),
                    clarity=float(ans.get("score_clarity") or 0),
                ),
                feedback=ans.get("feedback") or "",
                evidence=EvidenceOut(
                    file=ev_file,
                    snippet=ans.get("evidence_snippet") or "",
                ),
            )
        )

    weak_topics = [
        topic
        for topic, scores_list in topic_scores.items()
        if (sum(scores_list) / len(scores_list)) < 6.0
    ]

    next_steps = _build_next_steps(weak_topics, topic_files)

    return InterviewReportResponse(
        interview_id=interview["id"],
        repo_id=interview["repo_id"],
        repo_name=repo_name,
        status=interview["status"],
        created_at=interview.get("created_at"),
        overall_score=overall_score,
        rubric_averages=rubric_averages,
        weak_topics=weak_topics,
        answers=report_items,
        next_steps=next_steps,
    )
