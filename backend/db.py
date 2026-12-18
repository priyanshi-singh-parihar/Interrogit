from functools import lru_cache
from supabase import Client, create_client
import config


@lru_cache(maxsize=1)
def get_supabase_client() -> Client:
    """Return a cached Supabase client initialized with the service role key."""
    if not config.SUPABASE_URL or not config.SUPABASE_SERVICE_ROLE_KEY:
        raise RuntimeError(
            "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured in backend/.env"
        )
    return create_client(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY)
