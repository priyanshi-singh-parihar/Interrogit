import json
import re
import time
from functools import lru_cache
from google import genai
from google.genai import types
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
    "You are evaluating a student's answer about their own project. Use ONLY the code snippets "
    "provided as evidence. If the code does not show enough to judge, say 'not enough evidence' "
    "instead of guessing. Score 0-10 for: correctness, depth, code_evidence, clarity. If the "
    "answer is vague or contradicts the code, write ONE follow-up question; otherwise set follow_up "
    'to null. Return ONLY valid JSON: {"scores":{"correctness":0,"depth":0,"code_evidence":0,'
    '"clarity":0},"feedback":"...","evidence":{"file":"...","snippet":"..."},"follow_up":null}'
)


@lru_cache(maxsize=1)
def _get_genai_client() -> genai.Client:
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


def _call_gemini_json(system_prompt: str, user_prompt: str, model_name: str) -> dict:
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
                        temperature=0.3,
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
        # Retry once explicitly if fewer than 5 questions returned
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


def evaluate_answer_with_llm(question_text: str, answer_text: str, chunks: list[dict]) -> dict:
    """Evaluate a student's answer against retrieved code chunks using Gemini."""
    snippets_text = _format_chunks(chunks)
    user_prompt = (
        f"Question:\n{question_text}\n\n"
        f"Student Answer:\n{answer_text}\n\n"
        f"Retrieved Code Snippets:\n{snippets_text}"
    )
    return _call_gemini_json(EVALUATOR_SYSTEM_PROMPT, user_prompt, config.MODEL_MAIN)


def format_lite_model_name() -> str:
    """Expose configured lite model identifier from config."""
    return config.MODEL_LITE
