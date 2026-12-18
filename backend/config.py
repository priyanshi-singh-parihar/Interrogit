import os
from dotenv import load_dotenv

load_dotenv()

SUPABASE_URL: str = os.getenv("SUPABASE_URL", "").strip()
SUPABASE_SERVICE_ROLE_KEY: str = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()
GITHUB_TOKEN: str = os.getenv("GITHUB_TOKEN", "").strip()
FRONTEND_URL: str = os.getenv("FRONTEND_URL", "").strip()

MODEL_MAIN: str = os.getenv("MODEL_MAIN", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
MODEL_LITE: str = os.getenv("MODEL_LITE", "gemini-2.5-flash-lite").strip() or "gemini-2.5-flash-lite"
MODEL_EMBED: str = os.getenv("MODEL_EMBED", "gemini-embedding-001").strip() or "gemini-embedding-001"

EMBED_DIM: int = 768
MAX_FILES: int = 40
MAX_CHUNKS: int = 300
MAX_FILE_BYTES: int = 100000
