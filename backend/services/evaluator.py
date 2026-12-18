from services.llm import evaluate_answer_with_llm


def _clamp_score(value: object) -> float:
    try:
        num = float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return 0.0
    if num < 0.0:
        return 0.0
    if num > 10.0:
        return 10.0
    return round(num, 2)


def _match_evidence_to_chunks(
    model_file: str, model_snippet: str, chunks: list[dict]
) -> tuple[str, str, int | None, int | None, float | None, str | None, bool]:
    """Resolve evidence file, snippet, line range, similarity, and full chunk content."""
    top_chunk = chunks[0]
    fallback_file = str(top_chunk.get("file_path") or "")
    fallback_content = str(top_chunk.get("content") or "")
    fallback_start = top_chunk.get("start_line")
    fallback_end = top_chunk.get("end_line")
    fallback_sim = (
        round(float(top_chunk["similarity"]), 4)
        if top_chunk.get("similarity") is not None
        else None
    )

    candidate_file = model_file.strip()
    candidate_snippet = model_snippet.strip()

    if not candidate_file or not candidate_snippet:
        return (
            fallback_file,
            fallback_content,
            fallback_start,
            fallback_end,
            fallback_sim,
            fallback_content,
            True,
        )

    for chunk in chunks:
        chunk_file = str(chunk.get("file_path") or "")
        chunk_content = str(chunk.get("content") or "")
        if chunk_file == candidate_file and candidate_snippet in chunk_content:
            sim = (
                round(float(chunk["similarity"]), 4)
                if chunk.get("similarity") is not None
                else None
            )
            return (
                chunk_file,
                candidate_snippet,
                chunk.get("start_line"),
                chunk.get("end_line"),
                sim,
                chunk_content,
                False,
            )

    norm_candidate = " ".join(candidate_snippet.split())
    if norm_candidate:
        for chunk in chunks:
            chunk_file = str(chunk.get("file_path") or "")
            chunk_content = str(chunk.get("content") or "")
            if chunk_file == candidate_file and norm_candidate in " ".join(chunk_content.split()):
                sim = (
                    round(float(chunk["similarity"]), 4)
                    if chunk.get("similarity") is not None
                    else None
                )
                return (
                    chunk_file,
                    chunk_content,
                    chunk.get("start_line"),
                    chunk.get("end_line"),
                    sim,
                    chunk_content,
                    False,
                )

    return (
        fallback_file,
        fallback_content,
        fallback_start,
        fallback_end,
        fallback_sim,
        fallback_content,
        True,
    )


def evaluate_student_answer(question_text: str, answer_text: str, chunks: list[dict]) -> dict:
    """Evaluate answer via LLM, clamp scores to 0-10, and verify grounded code evidence."""
    if not chunks:
        return {
            "scores": {"correctness": 0.0, "depth": 0.0, "code_evidence": 0.0, "clarity": 0.0},
            "feedback": "No indexed code chunks were available to verify this answer.",
            "evidence": {
                "file": "Unavailable",
                "snippet": "// No indexed code chunks found for this repository.",
                "start_line": None,
                "end_line": None,
                "similarity": None,
                "full_content": None,
                "fallback_used": True,
            },
            "follow_up": None,
        }

    raw = evaluate_answer_with_llm(question_text, answer_text, chunks)
    raw_scores = raw.get("scores") if isinstance(raw.get("scores"), dict) else {}

    scores = {
        "correctness": _clamp_score(raw_scores.get("correctness", 0)),
        "depth": _clamp_score(raw_scores.get("depth", 0)),
        "code_evidence": _clamp_score(raw_scores.get("code_evidence", 0)),
        "clarity": _clamp_score(raw_scores.get("clarity", 0)),
    }

    feedback = str(raw.get("feedback") or "No feedback provided.").strip()

    raw_evidence = raw.get("evidence") if isinstance(raw.get("evidence"), dict) else {}
    (
        ev_file,
        ev_snippet,
        start_line,
        end_line,
        similarity,
        full_content,
        fallback_used,
    ) = _match_evidence_to_chunks(
        str(raw_evidence.get("file") or ""),
        str(raw_evidence.get("snippet") or ""),
        chunks,
    )

    follow_up_raw = raw.get("follow_up")
    follow_up = (
        str(follow_up_raw).strip()
        if isinstance(follow_up_raw, str) and follow_up_raw.strip()
        else None
    )

    return {
        "scores": scores,
        "feedback": feedback,
        "evidence": {
            "file": ev_file,
            "snippet": ev_snippet,
            "start_line": start_line,
            "end_line": end_line,
            "similarity": similarity,
            "full_content": full_content,
            "fallback_used": fallback_used,
        },
        "follow_up": follow_up,
    }
