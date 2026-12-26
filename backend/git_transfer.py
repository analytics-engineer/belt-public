import os
import re
import subprocess
import threading
from pathlib import Path

REPO_DIR = Path(__file__).resolve().parent.parent / "git_repo"
PUSH_ATTEMPTS = 3

# Логин и токен git получает из окружения процесса: их нет ни в адресе,
# ни в аргументах команд, ни в .git/config.
CREDENTIAL_HELPER = (
    '!f() { echo "username=$BELT_GIT_USERNAME"; echo "password=$BELT_GIT_TOKEN"; }; f'
)

# Рабочая копия одна на все отправки.
_repo_lock = threading.Lock()


class GitTransferError(Exception):
    pass


def _setting(name: str, default: str = "") -> str:
    return os.getenv(name, "").strip() or default


def _error_message(stderr: str) -> str:
    text = stderr.lower()

    if "authentication failed" in text or "error: 401" in text:
        return "Git не принял логин или токен"
    if "error: 403" in text or "permission to" in text:
        return "У токена нет прав на этот репозиторий"
    if "not found" in text:
        return "Репозиторий не найден или у токена нет к нему доступа"
    if "couldn't find remote ref" in text:
        return "В репозитории нет ветки, указанной в BELT_GIT_BRANCH"
    if "could not resolve host" in text or "failed to connect" in text:
        return "Нет связи с Git-сервером"
    if "[remote rejected]" in text:
        return "Git-сервер отклонил push, проверьте защиту ветки"

    message = " ".join(stderr.split())[-500:] or "неизвестная ошибка"
    token = _setting("BELT_GIT_TOKEN")
    return "Ошибка Git: " + (message.replace(token, "***") if token else message)


def _git(*args: str, stdin: str | None = None, timeout: int = 60, binary: bool = False):
    command = [
        "git",
        "-c", "credential.helper=",
        "-c", f"credential.helper={CREDENTIAL_HELPER}",
        "-c", "core.symlinks=false",
        "-c", "core.quotepath=false",
        *args,
    ]
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "LC_ALL": "C.UTF-8", "LANGUAGE": "C"}

    try:
        return subprocess.run(
            command,
            cwd=REPO_DIR,
            env=env,
            input=stdin,
            stdin=subprocess.DEVNULL if stdin is None else None,
            capture_output=True,
            encoding=None if binary else "utf-8",
            errors=None if binary else "replace",
            timeout=timeout,
        )
    except subprocess.TimeoutExpired:
        raise GitTransferError("Git-сервер не ответил вовремя") from None
    except OSError as exc:
        raise GitTransferError(f"Не удалось запустить git: {exc}") from exc


def _run(*args: str, **kwargs) -> str:
    result = _git(*args, **kwargs)
    if result.returncode != 0:
        raise GitTransferError(_error_message(result.stderr))
    return result.stdout.strip()


def _ensure_repo() -> None:
    url = _setting("BELT_GIT_REPO_URL")
    if not url:
        raise GitTransferError("Не задан BELT_GIT_REPO_URL")

    REPO_DIR.mkdir(parents=True, exist_ok=True)

    if not (REPO_DIR / ".git").is_dir():
        _run("clone", "--no-checkout", url, ".", timeout=180)

    # Адрес в .env мог измениться после клонирования.
    _run("remote", "set-url", "origin", url)


def _sync(branch: str) -> None:
    """Приводит копию к состоянию репозитория, локальные остатки удаляются."""
    # Остаётся, если контейнер остановили во время работы git.
    (REPO_DIR / ".git" / "index.lock").unlink(missing_ok=True)
    _run("fetch", "origin", f"+refs/heads/{branch}:refs/remotes/origin/{branch}")
    _run("checkout", "--force", "-B", branch, f"refs/remotes/origin/{branch}")
    _run("clean", "-ffdx")


def _write_files(files: dict[str, bytes]) -> None:
    root = REPO_DIR.resolve()
    for relative_path, content in files.items():
        target = (root / relative_path).resolve()
        if not target.is_relative_to(root):
            raise GitTransferError(f"Недопустимый путь файла: {relative_path}")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)


def _author(username: str) -> str:
    name = re.sub(r"[<>\x00-\x1f]", "", username).strip() or "belt"
    login = re.sub(r"[^\w.+-]", "_", name)
    return f"{name} <{login}@belt.local>"


def prepare_repo() -> None:
    """Клонирует репозиторий при старте backend, если копии ещё нет."""
    with _repo_lock:
        _ensure_repo()


def push_files(
    files: dict[str, bytes],
    description: str,
    username: str,
    package_uuid: str,
) -> str:
    """Отправляет файлы одним коммитом и возвращает его SHA."""
    branch = _setting("BELT_GIT_BRANCH", "main")
    marker = f"Belt-Package: {package_uuid}"

    with _repo_lock:
        _ensure_repo()

        for _ in range(PUSH_ATTEMPTS):
            _sync(branch)

            # Push мог пройти, а ответ потеряться: второй коммит не нужен.
            pushed_sha = _run(
                "log", "-1", "--format=%H", "--fixed-strings", f"--grep={marker}"
            )
            if pushed_sha:
                return pushed_sha

            _write_files(files)
            _run("add", "--force", "--", *files)

            if not _run("diff", "--cached", "--name-only"):
                raise GitTransferError(
                    "В репозитории уже есть эти версии объектов, отправлять нечего"
                )

            _run(
                "-c", "user.name=Belt",
                "-c", "user.email=belt@belt.local",
                "commit", f"--author={_author(username)}", "--file=-",
                stdin=f"{description}\n\n{marker}\n",
            )
            sha = _run("rev-parse", "HEAD")

            result = _git("push", "origin", f"HEAD:refs/heads/{branch}")
            if result.returncode == 0:
                return sha
            # "[rejected]" — ветка ушла вперёд: обновляемся и повторяем.
            if "[rejected]" not in result.stderr:
                raise GitTransferError(_error_message(result.stderr))

    raise GitTransferError("Ветка всё время меняется, повторите отправку")


OBJECT_PATTERN = re.compile(r"(connections|flows|process_chains)/\d+\.json|python_(scripts|handlers)/.+")


def _fetch(branch: str) -> str:
    _ensure_repo()
    ref = f"refs/remotes/origin/{branch}"
    _run("fetch", "origin", f"+refs/heads/{branch}:{ref}")
    return ref


def list_commits() -> list[dict]:
    """Коммиты ветки с объектами Belt, от старых к новым."""
    with _repo_lock:
        ref = _fetch(_setting("BELT_GIT_BRANCH", "main"))
        output = _run(
            "log", "--first-parent", "-m", "--reverse", "--root",
            "--no-renames", "--diff-filter=AM", "--name-only",
            "--format=%x1e%H%x1f%an%x1f%aI%x1f%B%x1d", ref,
        )

    commits = []
    for record in output.split("\x1e")[1:]:
        header, _, names = record.partition("\x1d")
        sha, author, created_at, message = header.split("\x1f", 3)
        files = [name for name in names.splitlines() if OBJECT_PATTERN.fullmatch(name)]
        if files:
            commits.append({
                "sha": sha,
                "author": author,
                "created_at": created_at,
                "description": message.split("Belt-Package:")[0].strip(),
                "files": files,
            })
    return commits


def read_commit_files(sha: str, paths: list[str]) -> dict[str, bytes]:
    """Содержимое файлов ровно в том виде, в каком они были в коммите."""
    files = {}
    with _repo_lock:
        for path in paths:
            result = _git("cat-file", "blob", f"{sha}:{path}", binary=True)
            if result.returncode != 0:
                raise GitTransferError(f"Не удалось прочитать {path} из коммита")
            files[path] = result.stdout
    return files
