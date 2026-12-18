import logging
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from auth import get_current_user_id
from db import get_supabase_client
from schemas import RepoCreateRequest, RepoInterviewSummary, RepoOut
from services.chunker import chunk_files
from services.embeddings import embed_documents
from services.github import fetch_repo_files, parse_github_url

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/repos", tags=["repos"])


def _failure_message_for_status(repo_status: str) -> str | None:
    if repo_status == "failed":
        return (
            "Repository indexing failed. Ensure the repository is public, non-empty, "
            "contains supported source files, and retry if GitHub or Gemini rate limits occurred."
        )
    return None


def _get_chunk_count(repo_id: str) -> int:
    supabase = get_supabase_client()
    res = (
        supabase.table("code_chunks")
        .select("id", count="exact")
        .eq("repo_id", repo_id)
        .limit(0)
        .execute()
    )
    return int(res.count or 0)


def _index_repo_background(repo_id: str, owner: str, repo_name: str) -> None:
    supabase = get_supabase_client()
    try:
        supabase.table("repos").update({"status": "indexing"}).eq("id", repo_id).execute()

        files = fetch_repo_files(owner, repo_name)
        chunks = chunk_files(files)
        if not chunks:
            raise RuntimeError("No code chunks could be extracted from repository files.")

        texts = [c["content"] for c in chunks]
        vectors = embed_documents(texts)

        # Clean up any stale chunks before inserting
        supabase.table("code_chunks").delete().eq("repo_id", repo_id).execute()

        rows = []
        for chunk, vec in zip(chunks, vectors):
            rows.append(
                {
                    "repo_id": repo_id,
                    "file_path": chunk["file_path"],
                    "start_line": chunk["start_line"],
                    "end_line": chunk["end_line"],
                    "content": chunk["content"],
                    "embedding": vec,
                }
            )

        batch_size = 50
        for i in range(0, len(rows), batch_size):
            supabase.table("code_chunks").insert(rows[i : i + batch_size]).execute()

        supabase.table("repos").update({"status": "ready"}).eq("id", repo_id).execute()
    except Exception:
        logger.exception("Failed to index repository %s (%s/%s)", repo_id, owner, repo_name)
        try:
            supabase.table("repos").update({"status": "failed"}).eq("id", repo_id).execute()
        except Exception:
            logger.exception("Failed to mark repository %s as failed", repo_id)


@router.post("", response_model=RepoOut)
def create_repo(
    payload: RepoCreateRequest,
    background_tasks: BackgroundTasks,
    user_id: str = Depends(get_current_user_id),
):
    try:
        owner, repo_name, canonical_url = parse_github_url(payload.github_url)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    supabase = get_supabase_client()

    existing_res = (
        supabase.table("repos")
        .select("*")
        .eq("user_id", user_id)
        .eq("github_url", canonical_url)
        .limit(1)
        .execute()
    )
    if existing_res.data:
        existing = existing_res.data[0]
        return RepoOut(
            id=existing["id"],
            github_url=existing["github_url"],
            name=existing["name"],
            status=existing["status"],
            created_at=existing.get("created_at"),
            chunk_count=_get_chunk_count(existing["id"]),
            failure_message=_failure_message_for_status(existing["status"]),
        )

    insert_res = (
        supabase.table("repos")
        .insert(
            {
                "user_id": user_id,
                "github_url": canonical_url,
                "name": f"{owner}/{repo_name}",
                "status": "pending",
            }
        )
        .execute()
    )
    if not insert_res.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not create repository record.",
        )

    created = insert_res.data[0]
    background_tasks.add_task(_index_repo_background, created["id"], owner, repo_name)

    return RepoOut(
        id=created["id"],
        github_url=created["github_url"],
        name=created["name"],
        status=created["status"],
        created_at=created.get("created_at"),
        chunk_count=0,
        failure_message=None,
    )


@router.get("", response_model=list[RepoOut])
def list_repos(user_id: str = Depends(get_current_user_id)):
    supabase = get_supabase_client()
    res = (
        supabase.table("repos")
        .select("*")
        .eq("user_id", user_id)
        .order("created_at", desc=True)
        .execute()
    )
    repos = res.data or []
    if not repos:
        return []

    repo_ids = [r["id"] for r in repos]
    chunk_counts: dict[str, int] = {rid: 0 for rid in repo_ids}
    chunks_res = (
        supabase.table("code_chunks")
        .select("repo_id")
        .in_("repo_id", repo_ids)
        .execute()
    )
    for row in chunks_res.data or []:
        rid = row.get("repo_id")
        if rid in chunk_counts:
            chunk_counts[rid] += 1

    interviews_by_repo: dict[str, list[RepoInterviewSummary]] = {rid: [] for rid in repo_ids}
    iv_res = (
        supabase.table("interviews")
        .select("id, repo_id, status, overall_score, created_at")
        .eq("user_id", user_id)
        .in_("repo_id", repo_ids)
        .order("created_at", desc=True)
        .execute()
    )
    for item in iv_res.data or []:
        rid = item.get("repo_id")
        if rid in interviews_by_repo:
            interviews_by_repo[rid].append(
                RepoInterviewSummary(
                    id=item["id"],
                    status=item["status"],
                    overall_score=item.get("overall_score"),
                    created_at=item.get("created_at"),
                )
            )

    return [
        RepoOut(
            id=repo["id"],
            github_url=repo["github_url"],
            name=repo["name"],
            status=repo["status"],
            created_at=repo.get("created_at"),
            chunk_count=chunk_counts.get(repo["id"], 0),
            failure_message=_failure_message_for_status(repo["status"]),
            interviews=interviews_by_repo.get(repo["id"], []),
        )
        for repo in repos
    ]


@router.get("/{repo_id}", response_model=RepoOut)
def get_repo(repo_id: str, user_id: str = Depends(get_current_user_id)):
    supabase = get_supabase_client()
    res = (
        supabase.table("repos")
        .select("*")
        .eq("id", repo_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if not res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Repository not found.")

    repo = res.data[0]
    interviews_res = (
        supabase.table("interviews")
        .select("id, status, overall_score, created_at")
        .eq("repo_id", repo_id)
        .eq("user_id", user_id)
        .order("created_at", desc=True)
        .execute()
    )
    interviews = [
        RepoInterviewSummary(
            id=item["id"],
            status=item["status"],
            overall_score=item.get("overall_score"),
            created_at=item.get("created_at"),
        )
        for item in (interviews_res.data or [])
    ]

    return RepoOut(
        id=repo["id"],
        github_url=repo["github_url"],
        name=repo["name"],
        status=repo["status"],
        created_at=repo.get("created_at"),
        chunk_count=_get_chunk_count(repo["id"]),
        failure_message=_failure_message_for_status(repo["status"]),
        interviews=interviews,
    )


@router.get("/{repo_id}/files")
def get_repo_files(repo_id: str, user_id: str = Depends(get_current_user_id)):
    supabase = get_supabase_client()
    repo_res = (
        supabase.table("repos")
        .select("id")
        .eq("id", repo_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if not repo_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Repository not found.")

    chunks_res = (
        supabase.table("code_chunks")
        .select("file_path, start_line, end_line")
        .eq("repo_id", repo_id)
        .execute()
    )
    by_file: dict[str, dict] = {}
    for row in chunks_res.data or []:
        path = str(row.get("file_path") or "")
        if not path:
            continue
        start_l = row.get("start_line")
        end_l = row.get("end_line")
        entry = by_file.setdefault(
            path,
            {"file_path": path, "chunk_count": 0, "start_line": start_l, "end_line": end_l},
        )
        entry["chunk_count"] += 1
        if start_l is not None and (entry["start_line"] is None or start_l < entry["start_line"]):
            entry["start_line"] = start_l
        if end_l is not None and (entry["end_line"] is None or end_l > entry["end_line"]):
            entry["end_line"] = end_l

    files = sorted(by_file.values(), key=lambda x: x["file_path"].lower())
    return {"files": files}


@router.post("/{repo_id}/reindex", response_model=RepoOut)
def reindex_repo(
    repo_id: str,
    background_tasks: BackgroundTasks,
    user_id: str = Depends(get_current_user_id),
):
    supabase = get_supabase_client()
    res = (
        supabase.table("repos")
        .select("*")
        .eq("id", repo_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if not res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Repository not found.")

    repo = res.data[0]
    try:
        owner, repo_name, _ = parse_github_url(repo["github_url"])
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    supabase.table("repos").update({"status": "pending"}).eq("id", repo_id).eq(
        "user_id", user_id
    ).execute()
    background_tasks.add_task(_index_repo_background, repo_id, owner, repo_name)

    return RepoOut(
        id=repo["id"],
        github_url=repo["github_url"],
        name=repo["name"],
        status="pending",
        created_at=repo.get("created_at"),
        chunk_count=_get_chunk_count(repo_id),
        failure_message=None,
    )


@router.delete("/{repo_id}")
def delete_repo(repo_id: str, user_id: str = Depends(get_current_user_id)):
    supabase = get_supabase_client()
    res = (
        supabase.table("repos")
        .select("id")
        .eq("id", repo_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if not res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Repository not found.")

    # Delete linked interviews first (cascades questions/answers), then repo (cascades code_chunks)
    supabase.table("interviews").delete().eq("repo_id", repo_id).eq("user_id", user_id).execute()
    supabase.table("repos").delete().eq("id", repo_id).eq("user_id", user_id).execute()
    return {"status": "deleted"}
