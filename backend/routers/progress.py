from collections import defaultdict
from fastapi import APIRouter, Depends
from auth import get_current_user_id
from db import get_supabase_client
from schemas import ProgressItem, ProgressResponse, ScoresOut

router = APIRouter(prefix="/progress", tags=["progress"])


def _avg_scores(answers: list[dict]) -> ScoresOut:
    if not answers:
        return ScoresOut(correctness=0, depth=0, code_evidence=0, clarity=0)
    n = len(answers)
    return ScoresOut(
        correctness=round(sum(float(a.get("score_correctness") or 0) for a in answers) / n, 2),
        depth=round(sum(float(a.get("score_depth") or 0) for a in answers) / n, 2),
        code_evidence=round(sum(float(a.get("score_code_evidence") or 0) for a in answers) / n, 2),
        clarity=round(sum(float(a.get("score_clarity") or 0) for a in answers) / n, 2),
    )


@router.get("", response_model=ProgressResponse)
def get_progress(user_id: str = Depends(get_current_user_id)):
    supabase = get_supabase_client()

    interviews_res = (
        supabase.table("interviews")
        .select("*")
        .eq("user_id", user_id)
        .eq("status", "completed")
        .order("created_at", desc=False)
        .execute()
    )
    interviews = interviews_res.data or []
    if not interviews:
        return ProgressResponse(interviews=[], weak_topics_summary=[])

    repos_res = supabase.table("repos").select("id, name").eq("user_id", user_id).execute()
    repo_name_map = {r["id"]: r["name"] for r in (repos_res.data or [])}

    interview_ids = [i["id"] for i in interviews]
    questions_res = (
        supabase.table("questions")
        .select("id, interview_id, topic")
        .in_("interview_id", interview_ids)
        .execute()
    )
    questions = questions_res.data or []
    q_to_interview = {q["id"]: q["interview_id"] for q in questions}
    q_to_topic = {q["id"]: (q.get("topic") or "General").strip() for q in questions}

    q_ids = [q["id"] for q in questions]
    answers: list[dict] = []
    if q_ids:
        ans_res = (
            supabase.table("answers")
            .select("question_id, score_correctness, score_depth, score_code_evidence, score_clarity")
            .in_("question_id", q_ids)
            .execute()
        )
        answers = ans_res.data or []

    answers_by_interview: dict[str, list[dict]] = defaultdict(list)
    global_topic_scores: dict[str, list[float]] = defaultdict(list)
    interview_topic_scores: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))

    for ans in answers:
        qid = ans["question_id"]
        iid = q_to_interview.get(qid)
        topic = q_to_topic.get(qid, "General")
        avg = (
            float(ans.get("score_correctness") or 0)
            + float(ans.get("score_depth") or 0)
            + float(ans.get("score_code_evidence") or 0)
            + float(ans.get("score_clarity") or 0)
        ) / 4.0
        if iid:
            answers_by_interview[iid].append(ans)
            interview_topic_scores[iid][topic].append(avg)
        global_topic_scores[topic].append(avg)

    items: list[ProgressItem] = []
    for item in interviews:
        iid = item["id"]
        iid_answers = answers_by_interview.get(iid, [])
        rubric_avgs = _avg_scores(iid_answers)
        overall = (
            float(item["overall_score"])
            if item.get("overall_score") is not None
            else round(
                (
                    rubric_avgs.correctness
                    + rubric_avgs.depth
                    + rubric_avgs.code_evidence
                    + rubric_avgs.clarity
                )
                / 4.0,
                2,
            )
        )
        weak_in_interview = [
            t
            for t, vals in interview_topic_scores[iid].items()
            if (sum(vals) / len(vals)) < 6.0
        ]
        items.append(
            ProgressItem(
                interview_id=iid,
                created_at=item.get("created_at"),
                repo_id=item["repo_id"],
                repo_name=repo_name_map.get(item["repo_id"], "Unknown Repository"),
                overall_score=round(overall, 2),
                rubric_averages=rubric_avgs,
                weak_topics=weak_in_interview,
            )
        )

    weak_topics_summary = []
    for topic, vals in global_topic_scores.items():
        avg_val = round(sum(vals) / len(vals), 2)
        if avg_val < 6.0:
            weak_topics_summary.append(
                {
                    "topic": topic,
                    "average_score": avg_val,
                    "attempts": len(vals),
                }
            )
    weak_topics_summary.sort(key=lambda x: x["average_score"])

    return ProgressResponse(
        interviews=items,
        weak_topics_summary=weak_topics_summary,
    )
