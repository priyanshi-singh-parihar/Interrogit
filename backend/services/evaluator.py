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
) -> tuple[str, str, int | None, int | None]:
    """Ensure evidence file and snippet come from retrieved chunks, falling back to top chunk."""
    top_chunk = chunks[0]
    fallback_file = str(top_chunk.get("file_path") or "")
    fallback_snippet = str(top_chunk.get("content") or "")
    fallback_start = top_chunk.get("start_line")
    fallback_end = top_chunk.get("end_line")

    candidate_file = model_file.strip()
    candidate_snippet = model_snippet.strip()

    if not candidate_file or not candidate_snippet:
        return fallback_file, fallback_snippet, fallback_start, fallback_end

    for chunk in chunks:
        chunk_file = str(chunk.get("file_path") or "")
        chunk_content = str(chunk.get("content") or "")
        if chunk_file == candidate_file and candidate_snippet in chunk_content:
            return (
                chunk_file,
                candidate_snippet,
                chunk.get("start_line"),
                chunk.get("end_line"),
            )

    # Also allow file match if the model quoted lines from that chunk with minor whitespace normalization
    norm_candidate = " ".join(candidate_snippet.split())
    if norm_candidate:
        for chunk in chunks:
            chunk_file = str(chunk.get("file_path") or "")
            chunk_content = str(chunk.get("content") or "")
            if chunk_file == candidate_file and norm_candidate in " ".join(chunk_content.split()):
                return (
                    chunk_file,
                    chunk_content,
                    chunk.get("start_line"),
                    chunk.get("end_line"),
                )

    return fallback_file, fallback_snippet, fallback_start, fallback_end


def evaluate_student_answer(question_text: str, answer_text: str, chunks: list[dict]) -> dict:
    """Evaluate answer via LLM, clamp scores to 0-10, and verify grounded code evidence."""
    if not chunks:
        raise ValueError("Cannot evaluate answer without retrieved code chunks.")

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
    ev_file, ev_snippet, start_line, end_line = _match_evidence_to_chunks(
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
        },
        "follow_up": follow_up,
    }
