import config

CHUNK_LINES = 60
OVERLAP_LINES = 8


def chunk_files(files: list[dict]) -> list[dict]:
    """Split repository files into overlapping ~60-line chunks up to MAX_CHUNKS."""
    chunks: list[dict] = []
    step = max(1, CHUNK_LINES - OVERLAP_LINES)

    for file_item in files:
        if len(chunks) >= config.MAX_CHUNKS:
            break

        file_path = file_item["path"]
        lines = file_item["content"].splitlines()
        if not lines:
            continue

        idx = 0
        total_lines = len(lines)
        while idx < total_lines and len(chunks) < config.MAX_CHUNKS:
            end_idx = min(idx + CHUNK_LINES, total_lines)
            chunk_text = "\n".join(lines[idx:end_idx]).strip()

            if chunk_text:
                chunks.append(
                    {
                        "file_path": file_path,
                        "start_line": idx + 1,
                        "end_line": end_idx,
                        "content": chunk_text,
                    }
                )

            if end_idx >= total_lines:
                break
            idx += step

    return chunks
