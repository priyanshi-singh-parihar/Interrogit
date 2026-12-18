from db import get_supabase_client
from services.embeddings import embed_query

INTERVIEW_SEED_QUERIES = [
    "authentication",
    "database queries",
    "input validation",
    "error handling",
    "core business logic",
]


def retrieve_chunks(repo_id: str, query: str, match_count: int = 4) -> list[dict]:
    """Embed a query and retrieve the top matching code chunks for a repository."""
    query_vec = embed_query(query)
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


def retrieve_key_chunks_for_interview(repo_id: str, per_query: int = 4, max_total: int = 15) -> list[dict]:
    """Retrieve and de-duplicate key code chunks across five core engineering topics."""
    seen_ids: set[str] = set()
    collected: list[dict] = []

    for topic_query in INTERVIEW_SEED_QUERIES:
        matches = retrieve_chunks(repo_id, topic_query, match_count=per_query)
        for chunk in matches:
            chunk_id = str(chunk.get("id"))
            if chunk_id not in seen_ids:
                seen_ids.add(chunk_id)
                collected.append(chunk)
                if len(collected) >= max_total:
                    return collected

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
