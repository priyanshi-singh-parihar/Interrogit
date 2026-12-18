from datetime import datetime, timezone
import logging
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from auth import get_current_auth_context
from db import get_supabase_client
from schemas import (
    AuditEventOut,
    DeleteAccountRequest,
    MeResponse,
    SessionInfoOut,
    UserPreferencesOut,
    UserPreferencesPatch,
    UserProfileOut,
    UserProfilePatch,
    UserUsageOut,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/me", tags=["me"])

MAX_AVATAR_BYTES = 2 * 1024 * 1024
ALLOWED_AVATAR_TYPES = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _is_missing_table(exc: Exception) -> bool:
    msg = str(exc).lower()
    return "42p01" in msg or "pgrst205" in msg or "does not exist" in msg or "could not find the table" in msg


def _record_audit(user_id: str, action: str, metadata: dict | None = None) -> None:
    try:
        supabase = get_supabase_client()
        supabase.table("user_audit_events").insert(
            {
                "user_id": user_id,
                "action": action,
                "metadata": metadata or {},
            }
        ).execute()
    except Exception:
        logger.debug("Skipping audit log for %s", action)


def load_user_preferences(user_id: str) -> UserPreferencesOut:
    """Load user_preferences row or return safe defaults if not yet created."""
    try:
        supabase = get_supabase_client()
        res = (
            supabase.table("user_preferences")
            .select("*")
            .eq("user_id", user_id)
            .limit(1)
            .execute()
        )
        if res.data:
            row = res.data[0]
            return UserPreferencesOut(
                question_depth=row.get("question_depth") or "deep",
                rubric_view=row.get("rubric_view") or "detailed",
                code_evidence_detail=row.get("code_evidence_detail") or "snippet",
                target_question_count=int(row.get("target_question_count") or 8),
                adaptive_cap=max(
                    int(row.get("target_question_count") or 8),
                    int(row.get("adaptive_cap") or 12),
                ),
                auto_follow_up=bool(
                    True if row.get("auto_follow_up") is None else row.get("auto_follow_up")
                ),
                notify_report_ready=bool(
                    True
                    if row.get("notify_report_ready") is None
                    else row.get("notify_report_ready")
                ),
                notify_weekly_digest=bool(row.get("notify_weekly_digest") or False),
                notify_weak_topic_alerts=bool(
                    True
                    if row.get("notify_weak_topic_alerts") is None
                    else row.get("notify_weak_topic_alerts")
                ),
                last_exported_at=row.get("last_exported_at"),
                last_cache_cleared_at=row.get("last_cache_cleared_at"),
            )
    except Exception as exc:
        if not _is_missing_table(exc):
            logger.warning("Failed to load preferences for %s: %s", user_id, exc)
    return UserPreferencesOut()


def _load_usage(user_id: str) -> UserUsageOut:
    supabase = get_supabase_client()
    repos_res = (
        supabase.table("repos").select("id, status").eq("user_id", user_id).execute()
    )
    repos = repos_res.data or []
    repo_ids = [r["id"] for r in repos]
    ready_repos = sum(1 for r in repos if r.get("status") == "ready")

    interviews_res = (
        supabase.table("interviews")
        .select("id, status")
        .eq("user_id", user_id)
        .execute()
    )
    interviews = interviews_res.data or []
    completed_interviews = sum(1 for i in interviews if i.get("status") == "completed")

    chunks_count = 0
    if repo_ids:
        chunks_res = (
            supabase.table("code_chunks")
            .select("id", count="exact")
            .in_("repo_id", repo_ids)
            .limit(0)
            .execute()
        )
        chunks_count = int(chunks_res.count or 0)

    # Each 768-dim float32 vector is ~3 KB (768 * 4 bytes)
    estimated_kb = round((chunks_count * 768 * 4) / 1024.0, 1)
    return UserUsageOut(
        repos_count=len(repos),
        ready_repos_count=ready_repos,
        interviews_count=len(interviews),
        completed_interviews_count=completed_interviews,
        code_chunks_count=chunks_count,
        embedding_vectors_count=chunks_count,
        estimated_vector_kb=estimated_kb,
    )


@router.get("", response_model=MeResponse)
def get_me(auth_ctx: tuple[object, str] = Depends(get_current_auth_context)):
    user, _ = auth_ctx
    user_id = str(getattr(user, "id"))
    email = str(getattr(user, "email", "") or "")
    joined_at = getattr(user, "created_at", None)
    if joined_at is not None:
        joined_at = str(joined_at)

    app_meta = getattr(user, "app_metadata", None) or {}
    providers = [str(p) for p in (app_meta.get("providers") or [])]
    if not providers and app_meta.get("provider"):
        providers = [str(app_meta["provider"])]

    supabase = get_supabase_client()
    migration_ready = True
    profile = UserProfileOut(
        handle=email.split("@")[0] if "@" in email else "",
    )
    try:
        prof_res = (
            supabase.table("user_profiles")
            .select("*")
            .eq("user_id", user_id)
            .limit(1)
            .execute()
        )
        if prof_res.data:
            row = prof_res.data[0]
            profile = UserProfileOut(
                handle=row.get("handle") or profile.handle,
                bio=row.get("bio") or "",
                role_headline=row.get("role_headline") or "",
                org_tag=row.get("org_tag") or "",
                timezone=row.get("timezone") or "UTC",
                avatar_url=row.get("avatar_url"),
            )
    except Exception as exc:
        if _is_missing_table(exc):
            migration_ready = False
        else:
            raise

    preferences = load_user_preferences(user_id)
    usage = _load_usage(user_id)

    audit_events: list[AuditEventOut] = []
    if migration_ready:
        try:
            audit_res = (
                supabase.table("user_audit_events")
                .select("id, action, metadata, created_at")
                .eq("user_id", user_id)
                .order("created_at", desc=True)
                .limit(10)
                .execute()
            )
            audit_events = [
                AuditEventOut(
                    id=item["id"],
                    action=item["action"],
                    metadata=item.get("metadata") or {},
                    created_at=item.get("created_at"),
                )
                for item in (audit_res.data or [])
            ]
        except Exception as exc:
            if _is_missing_table(exc):
                migration_ready = False

    last_sign_in = getattr(user, "last_sign_in_at", None)
    sessions = [
        SessionInfoOut(
            id="current-session",
            label="Current Web Session",
            provider=", ".join(providers) if providers else "email",
            last_active_at=str(last_sign_in) if last_sign_in else joined_at,
            is_current=True,
        )
    ]

    return MeResponse(
        id=user_id,
        email=email,
        joined_at=joined_at,
        providers=providers,
        profile=profile,
        preferences=preferences,
        usage=usage,
        sessions=sessions,
        audit_events=audit_events,
        migration_ready=migration_ready,
    )


@router.patch("/profile", response_model=UserProfileOut)
def update_profile(
    payload: UserProfilePatch,
    auth_ctx: tuple[object, str] = Depends(get_current_auth_context),
):
    user, _ = auth_ctx
    user_id = str(getattr(user, "id"))
    supabase = get_supabase_client()

    data = payload.model_dump(exclude_unset=True)
    record = {"user_id": user_id, "updated_at": _now_iso(), **data}

    try:
        res = (
            supabase.table("user_profiles")
            .upsert(record, on_conflict="user_id")
            .execute()
        )
    except Exception as exc:
        if _is_missing_table(exc):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Settings tables are not installed yet. Run docs/migrations_002_settings.sql in Supabase SQL Editor.",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to save profile.",
        ) from exc

    row = (res.data or [record])[0]
    _record_audit(user_id, "profile_updated", {"fields": list(data.keys())})
    return UserProfileOut(
        handle=row.get("handle") or "",
        bio=row.get("bio") or "",
        role_headline=row.get("role_headline") or "",
        org_tag=row.get("org_tag") or "",
        timezone=row.get("timezone") or "UTC",
        avatar_url=row.get("avatar_url"),
    )


@router.patch("/preferences", response_model=UserPreferencesOut)
def update_preferences(
    payload: UserPreferencesPatch,
    auth_ctx: tuple[object, str] = Depends(get_current_auth_context),
):
    user, _ = auth_ctx
    user_id = str(getattr(user, "id"))
    supabase = get_supabase_client()

    current = load_user_preferences(user_id).model_dump()
    patch_data = payload.model_dump(exclude_unset=True)
    merged = {**current, **patch_data}
    if merged["adaptive_cap"] < merged["target_question_count"]:
        merged["adaptive_cap"] = merged["target_question_count"]

    record = {
        "user_id": user_id,
        "question_depth": merged["question_depth"],
        "rubric_view": merged["rubric_view"],
        "code_evidence_detail": merged["code_evidence_detail"],
        "target_question_count": merged["target_question_count"],
        "adaptive_cap": merged["adaptive_cap"],
        "auto_follow_up": merged["auto_follow_up"],
        "notify_report_ready": merged["notify_report_ready"],
        "notify_weekly_digest": merged["notify_weekly_digest"],
        "notify_weak_topic_alerts": merged["notify_weak_topic_alerts"],
        "updated_at": _now_iso(),
    }

    try:
        supabase.table("user_preferences").upsert(record, on_conflict="user_id").execute()
    except Exception as exc:
        if _is_missing_table(exc):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Settings tables are not installed yet. Run docs/migrations_002_settings.sql in Supabase SQL Editor.",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to save preferences.",
        ) from exc

    _record_audit(user_id, "preferences_updated", {"fields": list(patch_data.keys())})
    return load_user_preferences(user_id)


@router.post("/avatar")
async def upload_avatar(
    file: UploadFile = File(...),
    auth_ctx: tuple[object, str] = Depends(get_current_auth_context),
):
    user, _ = auth_ctx
    user_id = str(getattr(user, "id"))

    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_AVATAR_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Avatar must be a PNG, JPG, WEBP, or GIF image.",
        )

    raw_bytes = await file.read()
    if not raw_bytes or len(raw_bytes) > MAX_AVATAR_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Avatar image must be smaller than 2 MB.",
        )

    ext = ALLOWED_AVATAR_TYPES[content_type]
    storage_path = f"{user_id}/avatar.{ext}"
    supabase = get_supabase_client()

    try:
        try:
            supabase.storage.create_bucket("avatars", options={"public": True})
        except Exception:
            pass

        supabase.storage.from_("avatars").upload(
            path=storage_path,
            file=raw_bytes,
            file_options={"content-type": content_type, "upsert": "true"},
        )
        public_url = supabase.storage.from_("avatars").get_public_url(storage_path)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to upload avatar to Supabase Storage: {exc}",
        ) from exc

    try:
        supabase.table("user_profiles").upsert(
            {"user_id": user_id, "avatar_url": public_url, "updated_at": _now_iso()},
            on_conflict="user_id",
        ).execute()
    except Exception as exc:
        if not _is_missing_table(exc):
            raise

    _record_audit(user_id, "avatar_uploaded", {"path": storage_path})
    return {"avatar_url": public_url}


@router.post("/sessions/revoke")
def revoke_sessions(auth_ctx: tuple[object, str] = Depends(get_current_auth_context)):
    user, token = auth_ctx
    user_id = str(getattr(user, "id"))
    supabase = get_supabase_client()
    try:
        supabase.auth.admin.sign_out(token, scope="global")
    except Exception as exc:
        logger.warning("Global session revoke warning for %s: %s", user_id, exc)
    _record_audit(user_id, "sessions_revoked", {"scope": "global"})
    return {"status": "revoked"}


@router.post("/cache-clear")
def clear_user_cache(auth_ctx: tuple[object, str] = Depends(get_current_auth_context)):
    user, _ = auth_ctx
    user_id = str(getattr(user, "id"))
    now_ts = _now_iso()
    try:
        supabase = get_supabase_client()
        supabase.table("user_preferences").upsert(
            {"user_id": user_id, "last_cache_cleared_at": now_ts, "updated_at": now_ts},
            on_conflict="user_id",
        ).execute()
    except Exception:
        pass
    _record_audit(user_id, "cache_cleared", {"at": now_ts})
    return {"status": "cleared", "cleared_at": now_ts}


@router.get("/export")
def export_user_data(auth_ctx: tuple[object, str] = Depends(get_current_auth_context)):
    user, _ = auth_ctx
    user_id = str(getattr(user, "id"))
    supabase = get_supabase_client()

    repos_res = supabase.table("repos").select("*").eq("user_id", user_id).execute()
    interviews_res = supabase.table("interviews").select("*").eq("user_id", user_id).execute()
    interviews = interviews_res.data or []
    interview_ids = [i["id"] for i in interviews]

    questions = []
    answers = []
    if interview_ids:
        q_res = supabase.table("questions").select("*").in_("interview_id", interview_ids).execute()
        questions = q_res.data or []
        q_ids = [q["id"] for q in questions]
        if q_ids:
            a_res = supabase.table("answers").select("*").in_("question_id", q_ids).execute()
            answers = a_res.data or []

    now_ts = _now_iso()
    try:
        supabase.table("user_preferences").upsert(
            {"user_id": user_id, "last_exported_at": now_ts, "updated_at": now_ts},
            on_conflict="user_id",
        ).execute()
    except Exception:
        pass
    _record_audit(user_id, "data_exported", {"interviews": len(interviews)})

    return {
        "exported_at": now_ts,
        "user": {"id": user_id, "email": getattr(user, "email", "")},
        "preferences": load_user_preferences(user_id).model_dump(),
        "repos": repos_res.data or [],
        "interviews": interviews,
        "questions": questions,
        "answers": answers,
    }


@router.delete("")
def delete_account(
    payload: DeleteAccountRequest,
    auth_ctx: tuple[object, str] = Depends(get_current_auth_context),
):
    if payload.confirmation.strip() != "DELETE":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Type DELETE exactly to confirm permanent account deletion.",
        )

    user, _ = auth_ctx
    user_id = str(getattr(user, "id"))
    supabase = get_supabase_client()

    # Delete domain data first (cascades code_chunks, questions, answers)
    supabase.table("interviews").delete().eq("user_id", user_id).execute()
    supabase.table("repos").delete().eq("user_id", user_id).execute()

    for table in ("user_audit_events", "user_preferences", "user_profiles"):
        try:
            supabase.table(table).delete().eq("user_id", user_id).execute()
        except Exception as exc:
            if not _is_missing_table(exc):
                raise

    try:
        supabase.auth.admin.delete_user(user_id)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Deleted workspace data, but could not remove auth user: {exc}",
        ) from exc

    return {"status": "deleted"}
