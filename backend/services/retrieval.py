from concurrent.futures import ThreadPoolExecutor
from db import get_supabase_client
from services.embeddings import embed_queries, embed_query

INTERVIEW_SEED_QUERIES = [
    "authentication",
    "database queries",
    "input validation",
    "error handling",
    "core business logic",
]


def _query_rpc(repo_id: str, query_vec: list[float], match_count: int) -> list[dict]:
    supabase = get_supabase_client()
    result = supabase.rpc(
        "match_code_chunks",
        {
            "query_embedding": query_vec,
            "match_repo_id": repo_id,
            "match_count": match_count,
        },
    ).execute()
    return result.data or []


def retrieve_chunks(repo_id: str, query: str, match_count: int = 4) -> list[dict]:
    """Embed a query and retrieve the top matching code chunks for a repository."""
    query_vec = embed_query(query)
    return _query_rpc(repo_id, query_vec, match_count)


def retrieve_key_chunks_for_interview(
    repo_id: str, per_query: int = 4, max_total: int = 15
) -> list[dict]:
    """Retrieve diverse, de-duplicated key code chunks across core engineering topics."""
    query_vecs = embed_queries(INTERVIEW_SEED_QUERIES)

    with ThreadPoolExecutor(max_workers=len(query_vecs)) as pool:
        per_topic_matches = list(
            pool.map(lambda vec: _query_rpc(repo_id, vec, per_query), query_vecs)
        )

    seen_ids: set[str] = set()
    file_counts: dict[str, int] = {}
    collected: list[dict] = []
    overflow: list[dict] = []

    # First pass: cap chunks per file to keep context diverse across modules
    for matches in per_topic_matches:
        for chunk in matches:
            chunk_id = str(chunk.get("id"))
            if chunk_id in seen_ids:
                continue
            seen_ids.add(chunk_id)
            file_path = str(chunk.get("file_path") or "")
            if file_counts.get(file_path, 0) < 3:
                file_counts[file_path] = file_counts.get(file_path, 0) + 1
                collected.append(chunk)
                if len(collected) >= max_total:
                    return collected
            else:
                overflow.append(chunk)

    for chunk in overflow:
        if len(collected) >= max_total:
            break
        collected.append(chunk)

    if not collected:
        supabase = get_supabase_client()
        fallback = (
            supabase.table("code_chunks")
            .select("id, file_path, start_line, end_line, content")
            .eq("repo_id", repo_id)
            .limit(10)
            .execute()
        )
        return fallback.data or []

    return collected
