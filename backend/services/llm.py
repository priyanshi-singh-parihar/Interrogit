import json
import re
import time
from functools import lru_cache
import config


class LLMJSONError(Exception):
    """Raised when Gemini fails to return valid JSON after retrying."""


QUESTION_SYSTEM_PROMPT = (
    "You are a technical interviewer. Below are code snippets from a student's project. "
    "Write 5 interview questions about this specific project. Rules: Each question must refer "
    "to something actually present in the code. Cover different topics (design choices, data "
    "handling, errors, security, scaling). Do not ask generic textbook questions. Do not invent "
    'features not in the snippets. Return ONLY valid JSON: {"questions":[{"topic":"...","question":"..."}]}'
)

EVALUATOR_SYSTEM_PROMPT = (
    "You are a strict senior technical interviewer evaluating a student's answer about their own project. "
    "Use ONLY the code snippets provided as evidence. If the code does not show enough to judge, say "
    "'not enough evidence' instead of guessing. Score 0-10 strictly for: correctness, depth, code_evidence, clarity. "
    "Scoring anchor: 0-2 wrong/empty; 3-4 vague, one-liner, or missing half the question; "
    "5-6 partially correct but misses edge cases, failure handling, or exact code details; "
    "7-8 solid and accurate with real symbol/file references; 9-10 rare, complete mastery covering every part "
    "of the question, edge cases, and trade-offs. NEVER give 9 or 10 to a short, incomplete, or partial answer. "
    "If the answer is incomplete, vague, misses part of the question, or contradicts the code, write ONE sharp "
    "follow_up question targeting what was missed; otherwise set follow_up to null. "
    'Return ONLY valid JSON: {"scores":{"correctness":0,"depth":0,"code_evidence":0,'
    '"clarity":0},"feedback":"...","evidence":{"file":"...","snippet":"..."},"follow_up":null}'
)


@lru_cache(maxsize=1)
def _get_genai_client():
    from google import genai
    from google.genai import types

    if not config.GEMINI_API_KEY:
        raise RuntimeError("GEMINI_API_KEY must be configured in backend/.env")
    return genai.Client(
        api_key=config.GEMINI_API_KEY,
        http_options=types.HttpOptions(timeout=30000),
    )


def _is_rate_limit_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return "429" in msg or "resource_exhausted" in msg or "rate limit" in msg or "quota" in msg


def _is_timeout_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return "504" in msg or "deadline_exceeded" in msg or "timed out" in msg or "timeout" in msg


def _strip_code_fences(text: str) -> str:
    cleaned = text.strip()
    fence_match = re.match(r"^```(?:json)?\s*\n?(.*?)\n?```$", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if fence_match:
        return fence_match.group(1).strip()
    return cleaned


def _format_chunks(chunks: list[dict]) -> str:
    blocks = []
    for idx, chunk in enumerate(chunks, start=1):
        file_path = chunk.get("file_path", "unknown")
        start_line = chunk.get("start_line")
        end_line = chunk.get("end_line")
        line_info = f" (lines {start_line}-{end_line})" if start_line and end_line else ""
        content = chunk.get("content", "")
        blocks.append(f"[Snippet {idx}] File: {file_path}{line_info}\n```\n{content}\n```")
    return "\n\n".join(blocks)


def _call_gemini_json(
    system_prompt: str, user_prompt: str, model_name: str, temperature: float = 0.3
) -> dict:
    from google.genai import types

    client = _get_genai_client()
    max_json_attempts = 2

    for json_attempt in range(max_json_attempts):
        delay = 1.5
        raw_text = ""
        active_model = model_name
        for rate_attempt in range(4):
            try:
                response = client.models.generate_content(
                    model=active_model,
                    contents=user_prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=system_prompt,
                        response_mime_type="application/json",
                        temperature=temperature,
                    ),
                )
                raw_text = getattr(response, "text", "") or ""
                break
            except Exception as exc:
                if _is_rate_limit_error(exc) and rate_attempt < 3:
                    time.sleep(delay)
                    delay *= 2
                    continue
                if _is_timeout_error(exc) and active_model != config.MODEL_LITE:
                    active_model = config.MODEL_LITE
                    continue
                raise

        cleaned = _strip_code_fences(raw_text)
        try:
            parsed = json.loads(cleaned)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            pass

        if json_attempt == max_json_attempts - 1:
            raise LLMJSONError("The AI model returned an invalid JSON response. Please try again.")

    raise LLMJSONError("The AI model returned an invalid JSON response. Please try again.")


def generate_interview_questions(chunks: list[dict]) -> list[dict]:
    """Generate 5 deep, code-grounded interview questions from retrieved chunks."""
    snippets_text = _format_chunks(chunks)
    user_prompt = (
        "Here are the code snippets from the student's repository:\n\n"
        f"{snippets_text}\n\n"
        "Generate exactly 5 deep, project-specific technical interview questions.\n"
        "Quality bar for every question:\n"
        "- Name the exact file path and function, route, query, or class visible in the snippets.\n"
        "- Probe design trade-offs, failure modes, edge cases, security/validation boundaries, "
        "state consistency, or scaling bottlenecks in that exact implementation.\n"
        "- Do NOT ask surface-level 'what does X do' or generic textbook definitions."
    )

    data = _call_gemini_json(QUESTION_SYSTEM_PROMPT, user_prompt, config.MODEL_MAIN)
    questions = data.get("questions")
    if not isinstance(questions, list) or len(questions) < 5:
        data = _call_gemini_json(QUESTION_SYSTEM_PROMPT, user_prompt, config.MODEL_MAIN)
        questions = data.get("questions")

    if not isinstance(questions, list) or len(questions) == 0:
        raise LLMJSONError("The AI model did not return interview questions.")

    normalized: list[dict] = []
    for item in questions[:5]:
        if not isinstance(item, dict):
            continue
        topic = str(item.get("topic") or "Architecture").strip()
        question = str(item.get("question") or "").strip()
        if question:
            normalized.append({"topic": topic, "question": question})

    if len(normalized) < 5:
        raise LLMJSONError("The AI model returned fewer than 5 valid interview questions.")

    return normalized[:5]


def _depth_guidance(question_depth: str) -> str:
    if question_depth == "principal":
        return (
            "Ask principal-level architectural questions: distributed failure modes, concurrency races, "
            "data consistency, abuse vectors, and scaling bottlenecks in the exact code shown."
        )
    if question_depth == "standard":
        return (
            "Ask clear, practical engineering questions grounded in exact functions, routes, and error paths."
        )
    return (
        "Ask deep senior-engineer questions probing design trade-offs, edge cases, validation boundaries, "
        "error recovery, and data flow in the exact implementation."
    )


def generate_opening_question(chunks: list[dict], question_depth: str = "deep") -> dict:
    """Generate the opening project-defence question quickly from top repository chunks."""
    snippets_text = _format_chunks(chunks)
    system_prompt = (
        "You are an expert technical interviewer conducting a multi-turn project defence. "
        "Ask ONE sharp opening question grounded strictly in the provided code snippets. "
        "Reference exact file paths and function/route/class names present in the snippets. "
        'Return ONLY valid JSON: {"topic":"...","question":"..."}'
    )
    user_prompt = (
        f"Depth style: {_depth_guidance(question_depth)}\n\n"
        f"Repository code snippets:\n\n{snippets_text}\n\n"
        "Generate 1 opening question covering the project's core architecture or primary request/execution flow."
    )
    data = _call_gemini_json(system_prompt, user_prompt, config.MODEL_MAIN)
    question = str(data.get("question") or "").strip()
    topic = str(data.get("topic") or "Architecture").strip()
    if not question:
        raise LLMJSONError("The AI model did not return an opening question.")
    return {"topic": topic, "question": question}


def generate_adaptive_next_question(
    chunks: list[dict],
    covered_topics: list[str],
    covered_files: list[str],
    previous_qa: list[dict],
    weak_criteria: list[str],
    question_depth: str = "deep",
) -> dict:
    """Dynamically generate the next adaptive question based on prior turns and uncovered code."""
    snippets_text = _format_chunks(chunks)
    history_lines = []
    for idx, item in enumerate(previous_qa[-4:], start=1):
        history_lines.append(
            f"{idx}. Topic={item.get('topic')} | Q={item.get('question')} | "
            f"Scores={item.get('scores')} | AnswerExcerpt={str(item.get('answer', ''))[:240]}"
        )
    history_text = "\n".join(history_lines) if history_lines else "None yet."

    system_prompt = (
        "You are an adaptive multi-turn technical interviewer conducting a live project defence. "
        "Use ONLY the provided code snippets. Pick an uncovered angle (security, data flow, error handling, "
        "edge cases, concurrency, scaling, or architecture) and target the student's weak rubric dimensions. "
        "Reference exact file paths and symbols from the snippets. Do not repeat earlier questions. "
        'Return ONLY valid JSON: {"topic":"...","question":"..."}'
    )
    user_prompt = (
        f"Depth style: {_depth_guidance(question_depth)}\n"
        f"Topics already covered: {', '.join(covered_topics) or 'None'}\n"
        f"Files already questioned: {', '.join(covered_files) or 'None'}\n"
        f"Weak rubric criteria to probe: {', '.join(weak_criteria) or 'depth, code_evidence'}\n\n"
        f"Recent interview history:\n{history_text}\n\n"
        f"Code snippets:\n\n{snippets_text}\n\n"
        "Generate the next single adaptive interview question."
    )
    data = _call_gemini_json(system_prompt, user_prompt, config.MODEL_MAIN)
    question = str(data.get("question") or "").strip()
    topic = str(data.get("topic") or "Architecture").strip()
    if not question:
        raise LLMJSONError("The AI model did not return the next adaptive question.")
    return {"topic": topic, "question": question}


def evaluate_answer_with_llm(question_text: str, answer_text: str, chunks: list[dict]) -> dict:
    """Evaluate a student's answer strictly against retrieved code chunks using Gemini."""
    snippets_text = _format_chunks(chunks)
    word_count = len(answer_text.split())
    user_prompt = (
        f"Question:\n{question_text}\n\n"
        f"Student Answer ({word_count} words):\n{answer_text}\n\n"
        f"Retrieved Code Snippets:\n{snippets_text}\n\n"
        "Grading instructions:\n"
        "1. Break down every part of the Question. Check which parts the student actually explained.\n"
        "2. If the student left out half the answer, skipped edge cases/failure handling, or did not cite "
        "specific symbols/logic from the snippets, cap depth and code_evidence at 5 or below and explain "
        "explicitly what was missing in feedback.\n"
        "3. Only award 9-10 when the answer is thorough, accurate, and grounded in exact code details."
    )
    return _call_gemini_json(
        EVALUATOR_SYSTEM_PROMPT, user_prompt, config.MODEL_MAIN, temperature=0.1
    )


def format_lite_model_name() -> str:
    """Expose configured lite model identifier from config."""
    return config.MODEL_LITE
