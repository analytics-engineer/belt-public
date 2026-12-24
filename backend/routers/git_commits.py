import json
import os

from fastapi import APIRouter, Depends, HTTPException, Request
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel

from backend.auth import get_or_create_app_user_id, require_access_level, require_deploy
from backend.git_transfer import GitTransferError, list_commits, read_commit_files
from backend.routers.transfer_packages import (
    MAX_PY_FILE_SIZE,
    PYTHON_FILES_PREFIX,
    apply_objects,
    git_apply_enabled,
    validate_script_path,
    write_python_files,
)
from myetl.parser.meta_db import get_meta_conn

router = APIRouter(prefix="/git-commits", tags=["git-commits"])

# Ключ блокировки в базе: коммиты применяет только один запрос.
APPLY_LOCK_ID = 7203401


class ApplyCommitsRequest(BaseModel):
    commit_sha: str


def require_git_apply():
    if not git_apply_enabled():
        raise HTTPException(
            status_code=403,
            detail="Применение коммитов отключено в настройках системы",
        )


def load_commits(cur) -> list[dict]:
    """Коммиты репозитория вместе с их состоянием в этой среде."""
    try:
        commits = list_commits()
    except GitTransferError as exc:
        raise HTTPException(status_code=502, detail=str(exc))

    cur.execute(
        "select commit_sha, status, applied_at, error_message from public.git_commits order by id"
    )
    states = {row["commit_sha"]: row for row in cur.fetchall()}
    known = {commit["sha"] for commit in commits}

    if any(s["status"] == "applied" and sha not in known for sha, s in states.items()):
        raise HTTPException(
            status_code=409,
            detail="В репозитории нет коммита, применённого в этой среде: история ветки изменена",
        )

    for commit in commits:
        state = states.get(commit["sha"])
        commit["status"] = state["status"] if state else "new"
        commit["applied_at"] = state["applied_at"] if state else None
        commit["error_message"] = state["error_message"] if state else None

    return commits


def parse_commit(files: dict[str, bytes]):
    objects = {"connections": [], "flows": [], "process_chains": []}
    python_files = {}

    for path, content in files.items():
        if path.startswith(PYTHON_FILES_PREFIX):
            if len(content) > MAX_PY_FILE_SIZE:
                raise ValueError(f"Файл слишком большой: {path}")
            python_files[validate_script_path(path[len(PYTHON_FILES_PREFIX):])] = content
            continue

        folder, filename = path.split("/")
        try:
            item = json.loads(content.decode("utf-8"))
        except ValueError:
            raise ValueError(f"Некорректный JSON: {path}") from None
        if not isinstance(item, dict) or f"{item.get('id')}.json" != filename:
            raise ValueError(f"id объекта не совпадает с именем файла: {path}")
        objects[folder].append(item)

    return objects["connections"], objects["flows"], objects["process_chains"], python_files


def save_state(cur, sha: str, status: str, user_id: int, error: str | None = None):
    cur.execute(
        """
        insert into public.git_commits (commit_sha, status, applied_by, applied_at, error_message)
        values (%s, %s, %s, now(), %s)
        on conflict (commit_sha) do update set
            status = excluded.status,
            applied_by = excluded.applied_by,
            applied_at = excluded.applied_at,
            error_message = excluded.error_message
        """,
        (sha, status, user_id, error),
    )


def error_text(exc: Exception) -> str:
    if isinstance(exc, HTTPException):
        return str(exc.detail)
    if isinstance(exc, KeyError):
        return f"В объекте нет поля {exc}"
    return str(exc).strip() or type(exc).__name__


@router.get("", dependencies=[Depends(require_access_level(1))])
def get_commits():
    require_git_apply()

    with get_meta_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            commits = load_commits(cur)

    return {
        "environment": os.getenv("BELT_ENVIRONMENT", "").strip().upper(),
        "items": commits[::-1],
    }


@router.post("/apply", dependencies=[Depends(require_deploy)])
def apply_commits(payload: ApplyCommitsRequest, request: Request):
    """Применяет по порядку все новые коммиты до выбранного включительно."""
    require_git_apply()

    conn = get_meta_conn()
    try:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("select pg_try_advisory_lock(%s) as locked", (APPLY_LOCK_ID,))
            if not cur.fetchone()["locked"]:
                raise HTTPException(status_code=409, detail="Коммиты уже применяются")

            user_id = get_or_create_app_user_id(request, cur)
            commits = load_commits(cur)
            conn.commit()

            position = next(
                (i for i, c in enumerate(commits) if c["sha"] == payload.commit_sha), None
            )
            if position is None:
                raise HTTPException(status_code=404, detail="Коммит не найден в репозитории")

            applied = []
            for commit in commits[:position + 1]:
                if commit["status"] == "applied":
                    continue

                sha = commit["sha"]
                try:
                    connections, flows, chains, python_files = parse_commit(
                        read_commit_files(sha, commit["files"])
                    )
                    apply_objects(cur, connections, flows, chains, user_id)
                    save_state(cur, sha, "applied", user_id)
                    write_python_files(request, python_files)
                    conn.commit()
                except Exception as exc:
                    conn.rollback()
                    error = error_text(exc)
                    save_state(cur, sha, "error", user_id, error)
                    conn.commit()
                    return {"applied": applied, "failed": sha, "error": error}

                applied.append(sha)

            return {"applied": applied, "failed": None, "error": None}
    finally:
        # Вместе с соединением снимается и блокировка.
        conn.close()
