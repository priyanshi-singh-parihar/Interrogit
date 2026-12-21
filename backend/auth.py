import logging
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from db import get_supabase_client

logger = logging.getLogger(__name__)
security = HTTPBearer(auto_error=False)


def get_current_auth_context(
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
) -> tuple[object, str]:
    """Verify the Supabase JWT and return (user_object, raw_token)."""
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid authorization token.",
        )

    token = credentials.credentials.strip()
    try:
        supabase = get_supabase_client()
    except Exception as exc:
        logger.exception("Supabase client initialization failed during auth")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Backend Supabase configuration error: {exc}",
        ) from exc

    try:
        user_response = supabase.auth.get_user(token)
        user = getattr(user_response, "user", None)
        if user is None or not getattr(user, "id", None):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired authorization token.",
            )
        return user, token
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("JWT verification failed (%s): %s", type(exc).__name__, exc)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Could not verify authorization token ({exc}).",
        ) from exc


def get_current_user_id(
    auth_ctx: tuple[object, str] = Depends(get_current_auth_context),
) -> str:
    """Return the verified user id from the Supabase JWT."""
    user, _ = auth_ctx
    return str(getattr(user, "id"))
