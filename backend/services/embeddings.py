import time
from functools import lru_cache
import config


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


def _embed_with_retry(contents: str | list[str], task_type: str) -> list[list[float]]:
    from google.genai import types

    client = _get_genai_client()
    max_attempts = 4
    delay = 1.5

    for attempt in range(max_attempts):
        try:
            response = client.models.embed_content(
                model=config.MODEL_EMBED,
                contents=contents,
                config=types.EmbedContentConfig(
                    output_dimensionality=config.EMBED_DIM,
                    task_type=task_type,
                ),
            )
            embeddings = getattr(response, "embeddings", None) or []
            vectors = [list(item.values) for item in embeddings]
            if not vectors:
                raise RuntimeError("Embedding API returned no vectors.")
            for vec in vectors:
                if len(vec) != config.EMBED_DIM:
                    raise RuntimeError(
                        f"Expected embedding dimension {config.EMBED_DIM}, got {len(vec)}."
                    )
            return vectors
        except Exception as exc:
            if _is_rate_limit_error(exc) and attempt < max_attempts - 1:
                time.sleep(delay)
                delay *= 2
                continue
            raise


def embed_documents(texts: list[str], batch_size: int = 20) -> list[list[float]]:
    """Embed document chunks in batches with short pauses and 429 exponential backoff."""
    all_vectors: list[list[float]] = []
    for i in range(0, len(texts), batch_size):
        batch = texts[i : i + batch_size]
        vectors = _embed_with_retry(batch, task_type="RETRIEVAL_DOCUMENT")
        all_vectors.extend(vectors)
        if i + batch_size < len(texts):
            time.sleep(0.3)
    return all_vectors


def embed_query(text: str) -> list[float]:
    """Embed a single retrieval query using the same model and 768 output dimension."""
    vectors = _embed_with_retry(text, task_type="RETRIEVAL_QUERY")
    return vectors[0]


def embed_queries(texts: list[str]) -> list[list[float]]:
    """Embed multiple retrieval queries in one batched API call."""
    if not texts:
        return []
    return _embed_with_retry(texts, task_type="RETRIEVAL_QUERY")
