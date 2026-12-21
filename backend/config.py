import os
from dotenv import load_dotenv

load_dotenv()


def _clean_env(name: str, default: str = "") -> str:
    val = os.getenv(name, default).strip()
    if len(val) >= 2 and ((val[0] == '"' and val[-1] == '"') or (val[0] == "'" and val[-1] == "'")):
        val = val[1:-1].strip()
    return val


SUPABASE_URL: str = _clean_env("SUPABASE_URL").rstrip("/")
SUPABASE_SERVICE_ROLE_KEY: str = _clean_env("SUPABASE_SERVICE_ROLE_KEY")
GEMINI_API_KEY: str = _clean_env("GEMINI_API_KEY")
GITHUB_TOKEN: str = _clean_env("GITHUB_TOKEN")
FRONTEND_URL: str = _clean_env("FRONTEND_URL").rstrip("/")

MODEL_MAIN: str = _clean_env("MODEL_MAIN", "gemini-3.5-flash-lite") or "gemini-3.5-flash-lite"
MODEL_LITE: str = _clean_env("MODEL_LITE", "gemini-3.5-flash-lite") or "gemini-3.5-flash-lite"
MODEL_EMBED: str = _clean_env("MODEL_EMBED", "gemini-embedding-2") or "gemini-embedding-2"

EMBED_DIM: int = 768
MAX_FILES: int = 40
MAX_CHUNKS: int = 300
MAX_FILE_BYTES: int = 100000
