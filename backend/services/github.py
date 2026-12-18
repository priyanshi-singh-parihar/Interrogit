import base64
import re
from urllib.parse import urlparse
import httpx
import config


class GitHubFetchError(Exception):
    """Raised when a public GitHub repository cannot be fetched."""


ALLOWED_EXTENSIONS = {".py", ".js", ".ts", ".tsx", ".java", ".cpp", ".sql", ".html", ".css"}
SKIP_DIRS = {"node_modules", ".git", "dist", "build"}
LOCK_FILES = {
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "poetry.lock",
    "cargo.lock",
    "gemfile.lock",
    "composer.lock",
    "go.sum",
    "uv.lock",
    "pipfile.lock",
    "shrinkwrap.yaml",
}
IMAGE_OR_BINARY_EXTENSIONS = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".ico", ".bmp", ".tiff",
    ".pdf", ".zip", ".tar", ".gz", ".7z", ".rar", ".exe", ".dll", ".so", ".dylib",
    ".woff", ".woff2", ".ttf", ".eot", ".otf", ".mp3", ".mp4", ".wav", ".avi",
    ".mov", ".pyc", ".class", ".o", ".a", ".bin", ".wasm", ".jar",
}
VALID_NAME_RE = re.compile(r"^[A-Za-z0-9_.-]+$")


def parse_github_url(raw_url: str) -> tuple[str, str, str]:
    """Parse a public GitHub repository URL into (owner, repo, canonical_url)."""
    cleaned = raw_url.strip()
    if not cleaned:
        raise ValueError("GitHub URL is required.")

    parsed = urlparse(cleaned)
    if parsed.scheme not in {"http", "https"}:
        raise ValueError("GitHub URL must start with http:// or https://.")

    host = parsed.netloc.lower()
    if host.startswith("www."):
        host = host[4:]
    if host != "github.com":
        raise ValueError("Only public github.com repository URLs are supported.")

    parts = [p for p in parsed.path.split("/") if p]
    if len(parts) < 2:
        raise ValueError("GitHub URL must include both owner and repository name (e.g., https://github.com/owner/repo).")

    owner = parts[0]
    repo = parts[1]
    if repo.endswith(".git"):
        repo = repo[:-4]

    if not owner or not repo or not VALID_NAME_RE.match(owner) or not VALID_NAME_RE.match(repo):
        raise ValueError("Invalid GitHub owner or repository name.")

    canonical_url = f"https://github.com/{owner}/{repo}"
    return owner, repo, canonical_url


def _is_readme(filename: str) -> bool:
    lower = filename.lower()
    return lower in {"readme", "readme.md", "readme.txt", "readme.rst", "readme.markdown"}


def _is_test_file(path: str) -> bool:
    lower = path.lower()
    parts = lower.split("/")
    filename = parts[-1]
    if any(part in {"test", "tests", "__tests__", "spec", "specs"} for part in parts[:-1]):
        return True
    return (
        filename.startswith("test_")
        or ".test." in filename
        or ".spec." in filename
        or "_test." in filename
        or filename.endswith("test.java")
        or filename.endswith("tests.py")
    )


def _should_keep_path(path: str, size: int | None) -> bool:
    if size is not None and size > config.MAX_FILE_BYTES:
        return False

    parts = path.split("/")
    if any(part in SKIP_DIRS for part in parts[:-1]):
        return False

    filename = parts[-1]
    lower_name = filename.lower()

    if lower_name in LOCK_FILES:
        return False

    if lower_name.endswith(".min.js") or lower_name.endswith(".min.css") or lower_name.endswith(".bundle.js"):
        return False

    dot_idx = lower_name.rfind(".")
    ext = lower_name[dot_idx:] if dot_idx != -1 else ""
    if ext in IMAGE_OR_BINARY_EXTENSIONS:
        return False

    if _is_readme(filename):
        return True

    return ext in ALLOWED_EXTENSIONS


def _priority_key(item: dict) -> tuple[int, int, str]:
    path = item["path"]
    filename = path.split("/")[-1]
    if _is_test_file(path):
        tier = 2
    elif _is_readme(filename):
        tier = 1
    else:
        tier = 0
    return (tier, path.count("/"), path.lower())


def _github_headers() -> dict[str, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "Interrogit-Repo-Indexer",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    if config.GITHUB_TOKEN:
        headers["Authorization"] = f"Bearer {config.GITHUB_TOKEN}"
    return headers


def _raise_for_github_status(resp: httpx.Response, context: str) -> None:
    if resp.status_code == 404:
        raise GitHubFetchError("Repository not found or it is private.")
    if resp.status_code in {403, 429}:
        remaining = resp.headers.get("X-RateLimit-Remaining")
        if remaining == "0" or resp.status_code == 429 or "rate limit" in resp.text.lower():
            raise GitHubFetchError(
                "GitHub API rate limit exceeded. Configure GITHUB_TOKEN in backend/.env or retry later."
            )
        raise GitHubFetchError(f"GitHub access denied while {context}.")
    if resp.status_code == 409:
        raise GitHubFetchError("Repository is empty.")
    if resp.status_code >= 400:
        raise GitHubFetchError(f"GitHub API error ({resp.status_code}) while {context}.")


def fetch_repo_files(owner: str, repo: str) -> list[dict]:
    """Fetch up to MAX_FILES supported text files from a public GitHub repository."""
    headers = _github_headers()

    with httpx.Client(timeout=20.0, headers=headers) as client:
        repo_resp = client.get(f"https://api.github.com/repos/{owner}/{repo}")
        _raise_for_github_status(repo_resp, "reading repository metadata")
        repo_data = repo_resp.json()

        if repo_data.get("private"):
            raise GitHubFetchError("Private repositories are not supported.")

        default_branch = repo_data.get("default_branch") or "main"

        tree_resp = client.get(
            f"https://api.github.com/repos/{owner}/{repo}/git/trees/{default_branch}",
            params={"recursive": "1"},
        )
        _raise_for_github_status(tree_resp, "listing repository tree")
        tree_data = tree_resp.json()
        tree_items = tree_data.get("tree", [])

        if not tree_items:
            raise GitHubFetchError("Repository is empty.")

        candidates = [
            item
            for item in tree_items
            if item.get("type") == "blob"
            and item.get("path")
            and item.get("sha")
            and _should_keep_path(item["path"], item.get("size"))
        ]

        if not candidates:
            raise GitHubFetchError("No supported source files found in this repository.")

        candidates.sort(key=_priority_key)
        selected = candidates[: config.MAX_FILES]

        files: list[dict] = []
        for item in selected:
            blob_resp = client.get(
                f"https://api.github.com/repos/{owner}/{repo}/git/blobs/{item['sha']}"
            )
            _raise_for_github_status(blob_resp, f"fetching {item['path']}")
            blob_data = blob_resp.json()
            encoded = blob_data.get("content", "")
            encoding = blob_data.get("encoding", "")

            if encoding != "base64" or not encoded:
                continue

            raw_bytes = base64.b64decode(encoded)
            if len(raw_bytes) > config.MAX_FILE_BYTES:
                continue
            if b"\x00" in raw_bytes:
                continue

            text = raw_bytes.decode("utf-8", errors="replace").strip()
            if not text:
                continue

            files.append({"path": item["path"], "content": text})

        if not files:
            raise GitHubFetchError("No readable text source files could be extracted.")

        return files
