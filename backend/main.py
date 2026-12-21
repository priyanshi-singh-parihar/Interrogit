from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import config
from routers.interviews import router as interviews_router
from routers.me import router as me_router
from routers.progress import router as progress_router
from routers.repos import router as repos_router

app = FastAPI(title="Interrogit API", version="0.1.0")

allowed_origins = ["http://localhost:3000"]
if config.FRONTEND_URL and config.FRONTEND_URL not in allowed_origins:
    allowed_origins.append(config.FRONTEND_URL)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=r"^https://interrogit(-[a-z0-9-]+)?\.vercel\.app$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(repos_router)
app.include_router(interviews_router)
app.include_router(progress_router)
app.include_router(me_router)


@app.get("/health")
def health_check():
    return {"status": "ok"}
