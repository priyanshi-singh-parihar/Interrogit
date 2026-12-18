from collections import defaultdict
from fastapi import APIRouter, Depends, HTTPException, status
from auth import get_current_user_id
from db import get_supabase_client
from routers.me import load_user_preferences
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
from services.llm import (
    LLMJSONError,
    generate_adaptive_next_question,
    generate_opening_question,
)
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
            "Try interviewing on another repository or raise Question Depth to Principal in Settings.",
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


def _resolve_evidence(
    evidence_file: str | None,
    evidence_snippet: str | None,
    repo_chunks: list[dict],
) -> EvidenceOut:
    """Resolve stored answer evidence against real code_chunks rows with graceful fallback."""
    ev_file = (evidence_file or "").strip()
    ev_snippet = (evidence_snippet or "").strip()

    if repo_chunks:
        # 1. Exact file + snippet containment match
        if ev_file and ev_snippet:
            for chunk in repo_chunks:
                c_file = str(chunk.get("file_path") or "")
                c_content = str(chunk.get("content") or "")
                if c_file == ev_file and ev_snippet in c_content:
                    return EvidenceOut(
                        file=c_file,
                        snippet=ev_snippet,
                        start_line=chunk.get("start_line"),
                        end_line=chunk.get("end_line"),
                        full_content=c_content,
                        fallback_used=False,
                    )

        # 2. Match by file path if snippet was slightly reformatted
        if ev_file:
            for chunk in repo_chunks:
                c_file = str(chunk.get("file_path") or "")
                c_content = str(chunk.get("content") or "")
                if c_file == ev_file:
                    return EvidenceOut(
                        file=c_file,
                        snippet=ev_snippet or c_content,
                        start_line=chunk.get("start_line"),
                        end_line=chunk.get("end_line"),
                        full_content=c_content,
                        fallback_used=not bool(ev_snippet),
                    )

        # 3. Graceful fallback to first available chunk
        top = repo_chunks[0]
        top_content = str(top.get("content") or "")
        return EvidenceOut(
            file=ev_file or str(top.get("file_path") or "Repository chunk"),
            snippet=ev_snippet or top_content,
            start_line=top.get("start_line"),
            end_line=top.get("end_line"),
            full_content=top_content,
            fallback_used=True,
        )

    return EvidenceOut(
        file=ev_file or "Unavailable",
        snippet=ev_snippet or "// No indexed code chunks found for this repository.",
        start_line=None,
        end_line=None,
        full_content=None,
        fallback_used=True,
    )


def _load_repo_chunks(repo_id: str, limit: int = 300) -> list[dict]:
    supabase = get_supabase_client()
    res = (
        supabase.table("code_chunks")
        .select("id, file_path, start_line, end_line, content")
        .eq("repo_id", repo_id)
        .limit(limit)
        .execute()
    )
    return res.data or []


def _load_repo_chunks_for_answers(repo_id: str, answers: list[dict]) -> list[dict]:
    """Fetch only chunks matching cited evidence files (with tiny fallback) instead of all 300 chunks."""
    if not answers:
        return []
    files = list({str(a.get("evidence_file") or "").strip() for a in answers if a.get("evidence_file")})
    supabase = get_supabase_client()
    if files:
        res = (
            supabase.table("code_chunks")
            .select("id, file_path, start_line, end_line, content")
            .eq("repo_id", repo_id)
            .in_("file_path", files)
            .execute()
        )
        if res.data:
            return res.data
    return _load_repo_chunks(repo_id, limit=5)


def _select_uncovered_chunks(
    repo_id: str, covered_files: list[str], covered_topics: list[str], max_chunks: int = 10
) -> list[dict]:
    """Pick fresh chunks prioritizing uncovered files/modules and uncovered engineering angles."""
    all_chunks = _load_repo_chunks(repo_id, limit=200)
    covered_set = set(covered_files)
    uncovered_file_chunks = [c for c in all_chunks if c.get("file_path") not in covered_set]

    query_hint = (
        "security validation edge cases error handling concurrency scaling data flow"
        if len(covered_topics) > 1
        else "database queries input validation error handling"
    )
    semantic_matches = retrieve_chunks(repo_id, query_hint, match_count=8)

    seen_ids: set[str] = set()
    chosen: list[dict] = []

    for chunk in uncovered_file_chunks:
        cid = str(chunk.get("id"))
        if cid not in seen_ids:
            seen_ids.add(cid)
            chosen.append(chunk)
            if len(chosen) >= 6:
                break

    for chunk in semantic_matches:
        cid = str(chunk.get("id"))
        if cid not in seen_ids:
            seen_ids.add(cid)
            chosen.append(chunk)
            if len(chosen) >= max_chunks:
                break

    if len(chosen) < max_chunks:
        for chunk in all_chunks:
            cid = str(chunk.get("id"))
            if cid not in seen_ids:
                seen_ids.add(cid)
                chosen.append(chunk)
                if len(chosen) >= max_chunks:
                    break

    return chosen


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

    prefs = load_user_preferences(user_id)
    target_questions = payload.target_questions or prefs.target_question_count
    adaptive_cap = max(target_questions, prefs.adaptive_cap)
    question_depth = payload.question_depth or prefs.question_depth

    chunks = retrieve_key_chunks_for_interview(payload.repo_id, per_query=3, max_total=10)
    if not chunks:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No indexed code chunks found for this repository.",
        )

    try:
        opening_q = generate_opening_question(chunks, question_depth=question_depth)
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
    q_res = (
        supabase.table("questions")
        .insert(
            {
                "interview_id": interview["id"],
                "order_no": 1,
                "parent_question_id": None,
                "topic": opening_q["topic"],
                "question_text": opening_q["question"],
            }
        )
        .execute()
    )
    if not q_res.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to store opening interview question.",
        )

    first_q = q_res.data[0]
    return InterviewCreateResponse(
        interview_id=interview["id"],
        total=target_questions,
        adaptive_cap=adaptive_cap,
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
        chunks = _load_repo_chunks(interview["repo_id"], limit=4)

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

    prefs = load_user_preferences(user_id)
    target_questions = prefs.target_question_count
    adaptive_cap = max(target_questions, prefs.adaptive_cap)

    all_q_res = (
        supabase.table("questions")
        .select("*")
        .eq("interview_id", interview_id)
        .execute()
    )
    all_questions = _sort_questions(all_q_res.data or [])
    q_ids = [q["id"] for q in all_questions]
    all_ans_res = (
        supabase.table("answers")
        .select("*")
        .in_("question_id", q_ids)
        .execute()
    )
    all_answers = all_ans_res.data or []
    answers_by_qid = {a["question_id"]: a for a in all_answers}

    is_follow_up = question.get("parent_question_id") is not None
    has_follow_up = any(
        q.get("parent_question_id") == question["id"] for q in all_questions
    )
    main_questions = [q for q in all_questions if q.get("parent_question_id") is None]
    main_count = len(main_questions)
    total_q_count = len(all_questions)

    should_follow_up = (
        prefs.auto_follow_up
        and not is_follow_up
        and not has_follow_up
        and total_q_count < adaptive_cap
        and (
            bool(evaluation.get("follow_up"))
            or scores["code_evidence"] < 5.5
            or scores["depth"] < 5.5
        )
    )

    if should_follow_up:
        follow_up_text = evaluation.get("follow_up") or (
            f"Point to the exact function or control flow in {evidence['file']} that supports your answer above, "
            "and explain what happens if that step fails."
        )
        follow_up_insert = (
            supabase.table("questions")
            .insert(
                {
                    "interview_id": interview_id,
                    "order_no": question["order_no"],
                    "parent_question_id": question["id"],
                    "topic": question.get("topic"),
                    "question_text": follow_up_text,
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
        # Check if an unanswered pre-existing main question exists
        next_existing = next(
            (
                q
                for q in main_questions
                if int(q["order_no"]) > int(question["order_no"])
                and q["id"] not in answers_by_qid
            ),
            None,
        )

        if next_existing:
            next_step = NextStepInfo(
                type="next_question",
                question_id=next_existing["id"],
                question_text=next_existing["question_text"],
                order_no=next_existing["order_no"],
                topic=next_existing.get("topic"),
            )
        elif main_count < target_questions and total_q_count < adaptive_cap:
            covered_topics = [str(q.get("topic") or "General") for q in main_questions]
            covered_files = [
                str(a.get("evidence_file") or "")
                for a in all_answers
                if a.get("evidence_file")
            ]
            avgs = _compute_rubric_averages(all_answers)
            weak_criteria = [
                name
                for name, val in [
                    ("correctness", avgs.correctness),
                    ("depth", avgs.depth),
                    ("code_evidence", avgs.code_evidence),
                    ("clarity", avgs.clarity),
                ]
                if val < 6.5
            ]
            previous_qa = [
                {
                    "topic": q.get("topic"),
                    "question": q["question_text"],
                    "answer": answers_by_qid[q["id"]]["answer_text"],
                    "scores": {
                        "correctness": answers_by_qid[q["id"]].get("score_correctness"),
                        "depth": answers_by_qid[q["id"]].get("score_depth"),
                        "code_evidence": answers_by_qid[q["id"]].get("score_code_evidence"),
                        "clarity": answers_by_qid[q["id"]].get("score_clarity"),
                    },
                }
                for q in all_questions
                if q["id"] in answers_by_qid
            ]

            next_chunks = _select_uncovered_chunks(
                interview["repo_id"], covered_files, covered_topics, max_chunks=10
            )
            try:
                next_q_data = generate_adaptive_next_question(
                    chunks=next_chunks,
                    covered_topics=covered_topics,
                    covered_files=covered_files,
                    previous_qa=previous_qa,
                    weak_criteria=weak_criteria,
                    question_depth=prefs.question_depth,
                )
            except LLMJSONError as exc:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)
                ) from exc

            next_order = max((int(q["order_no"]) for q in main_questions), default=0) + 1
            inserted = (
                supabase.table("questions")
                .insert(
                    {
                        "interview_id": interview_id,
                        "order_no": next_order,
                        "parent_question_id": None,
                        "topic": next_q_data["topic"],
                        "question_text": next_q_data["question"],
                    }
                )
                .execute()
            )
            next_q = inserted.data[0]
            next_step = NextStepInfo(
                type="next_question",
                question_id=next_q["id"],
                question_text=next_q["question_text"],
                order_no=next_q["order_no"],
                topic=next_q.get("topic"),
            )
        else:
            overall = (
                round(sum(_compute_answer_average(a) for a in all_answers) / len(all_answers), 2)
                if all_answers
                else 0.0
            )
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


@router.post("/{interview_id}/finish")
def finish_interview_early(interview_id: str, user_id: str = Depends(get_current_user_id)):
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
    if interview["status"] == "completed":
        return {"status": "completed", "overall_score": interview.get("overall_score") or 0.0}

    q_res = (
        supabase.table("questions")
        .select("id")
        .eq("interview_id", interview_id)
        .execute()
    )
    q_ids = [q["id"] for q in (q_res.data or [])]
    all_answers: list[dict] = []
    if q_ids:
        ans_res = (
            supabase.table("answers")
            .select("score_correctness, score_depth, score_code_evidence, score_clarity")
            .in_("question_id", q_ids)
            .execute()
        )
        all_answers = ans_res.data or []

    if not all_answers:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Answer at least one question before finishing the interview.",
        )

    overall = round(
        sum(_compute_answer_average(a) for a in all_answers) / len(all_answers),
        2,
    )
    supabase.table("interviews").update(
        {"status": "completed", "overall_score": overall}
    ).eq("id", interview_id).eq("user_id", user_id).execute()

    return {"status": "completed", "overall_score": overall}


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

    repo_chunks = _load_repo_chunks_for_answers(
        interview["repo_id"], list(answers_by_qid.values())
    )
    prefs = load_user_preferences(user_id)

    question_items: list[QuestionWithAnswerOut] = []
    current_question: QuestionOut | None = None

    for q in questions:
        ans = answers_by_qid.get(q["id"])
        ans_out = None
        if ans:
            resolved_ev = _resolve_evidence(
                ans.get("evidence_file"),
                ans.get("evidence_snippet"),
                repo_chunks,
            )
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
                evidence=resolved_ev,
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
    target_questions = max(main_count, prefs.target_question_count)
    adaptive_cap = max(target_questions, prefs.adaptive_cap)

    return InterviewDetailResponse(
        id=interview["id"],
        repo_id=interview["repo_id"],
        repo_name=repo_name,
        status=interview["status"],
        overall_score=interview.get("overall_score"),
        created_at=interview.get("created_at"),
        total_main_questions=main_count,
        target_questions=target_questions,
        adaptive_cap=adaptive_cap,
        answered_count=len(answers_by_qid),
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

    repo_chunks = _load_repo_chunks_for_answers(interview["repo_id"], all_answers)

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

        resolved_ev = _resolve_evidence(
            ans.get("evidence_file"),
            ans.get("evidence_snippet"),
            repo_chunks,
        )
        if resolved_ev.file and resolved_ev.file not in topic_files[topic]:
            topic_files[topic].append(resolved_ev.file)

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
                evidence=resolved_ev,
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
