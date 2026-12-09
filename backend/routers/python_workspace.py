from pathlib import Path, PurePosixPath

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse

router = APIRouter(prefix="/workspace", tags=["workspace"])

MAX_PY_FILE_SIZE = 2 * 1024 * 1024


def get_python_workspace_dir(request: Request, workspace_name: str) -> Path:
    project_root = Path(request.app.state.PROJECT_ROOT).resolve()
    base_dir = (project_root / "user_workspace" / workspace_name).resolve()
    base_dir.mkdir(parents=True, exist_ok=True)
    return base_dir


def get_python_scripts_dir(request: Request) -> Path:
    return get_python_workspace_dir(request, "python_scripts")


def get_python_handlers_dir(request: Request) -> Path:
    return get_python_workspace_dir(request, "python_handlers")


def validate_python_relative_path(raw_path: str) -> str:
    if not raw_path:
        raise HTTPException(status_code=400, detail="File path not specified")

    normalized = raw_path.strip().replace("\\", "/")

    if not normalized:
        raise HTTPException(status_code=400, detail="File path not specified")

    if ":" in normalized:
        raise HTTPException(status_code=400, detail="Invalid character ':' in path")

    path = PurePosixPath(normalized)

    if path.is_absolute():
        raise HTTPException(status_code=400, detail="Path must be relative")

    if any(part in ("", ".", "..") for part in path.parts):
        raise HTTPException(status_code=400, detail="Invalid file path")

    return path.as_posix()


def resolve_target_path(
    base_dir: Path,
    relative_path: str,
    workspace_name: str = "python_scripts",
) -> Path:
    target_path = (base_dir / relative_path).resolve()

    try:
        target_path.relative_to(base_dir)
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Path is outside {workspace_name}")

    return target_path


def list_files(base_dir: Path, python_only: bool = False):
    files = []
    for file_path in sorted(base_dir.rglob("*")):
        if not file_path.is_file():
            continue
        if python_only and file_path.suffix.lower() != ".py":
            continue

        relative_path = file_path.relative_to(base_dir).as_posix()
        files.append({
            "name": file_path.name,
            "path": relative_path
        })

    return files


def delete_file(request: Request, path: str, workspace_name: str):
    base_dir = get_python_workspace_dir(request, workspace_name)
    safe_relative_path = validate_python_relative_path(path)
    file_path = resolve_target_path(base_dir, safe_relative_path, workspace_name)

    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(status_code=404, detail="File not found")

    file_path.unlink()
    parent = file_path.parent

    while parent != base_dir and parent.exists():
        try:
            parent.rmdir()
        except OSError:
            break
        parent = parent.parent

    return {
        "status": "deleted",
        "path": safe_relative_path
    }


async def upload_file(
    request: Request,
    file: UploadFile,
    relative_path: str | None,
    overwrite: bool,
    workspace_name: str,
):
    base_dir = get_python_workspace_dir(request, workspace_name)

    raw_path = relative_path or file.filename
    safe_relative_path = validate_python_relative_path(raw_path)

    if workspace_name == "python_handlers" and Path(safe_relative_path).suffix.lower() != ".py":
        raise HTTPException(status_code=400, detail="Completion handler must be a .py file")

    target_path = resolve_target_path(base_dir, safe_relative_path, workspace_name)

    if target_path.exists() and not overwrite:
        raise HTTPException(status_code=409, detail="File already exists")

    target_path.parent.mkdir(parents=True, exist_ok=True)

    written = 0

    with target_path.open("wb") as out:
        while True:
            chunk = await file.read(1024 * 1024)

            if not chunk:
                break

            written += len(chunk)

            if written > MAX_PY_FILE_SIZE:
                target_path.unlink(missing_ok=True)
                raise HTTPException(status_code=400, detail="File is too large")

            out.write(chunk)

    return {
        "status": "uploaded",
        "name": target_path.name,
        "path": safe_relative_path
    }


@router.get("/python-files")
def list_python_files(request: Request):
    return list_files(get_python_scripts_dir(request))


@router.get("/python-handler-files")
def list_python_handler_files(request: Request):
    return list_files(get_python_handlers_dir(request), python_only=True)


def download_file(request: Request, path: str, workspace_name: str):
    base_dir = get_python_workspace_dir(request, workspace_name)
    safe_relative_path = validate_python_relative_path(path)
    file_path = resolve_target_path(base_dir, safe_relative_path, workspace_name)

    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(status_code=404, detail="File not found")

    return FileResponse(
        path=file_path,
        filename=file_path.name,
        media_type="text/x-python"
    )


@router.post("/upload-python")
async def upload_python_file(
    request: Request,
    file: UploadFile = File(...),
    relative_path: str | None = Form(None),
    overwrite: bool = Form(False),
):
    return await upload_file(
        request, file, relative_path, overwrite, "python_scripts"
    )


@router.post("/upload-python-handler")
async def upload_python_handler_file(
    request: Request,
    file: UploadFile = File(...),
    relative_path: str | None = Form(None),
    overwrite: bool = Form(False),
):
    return await upload_file(
        request, file, relative_path, overwrite, "python_handlers"
    )


@router.delete("/delete-python-handler")
def delete_python_handler_file(request: Request, path: str):
    return delete_file(request, path, "python_handlers")


@router.get("/download-python")
def download_python_file(request: Request, path: str):
    return download_file(request, path, "python_scripts")


@router.get("/download-python-handler")
def download_python_handler_file(request: Request, path: str):
    return download_file(request, path, "python_handlers")

@router.delete("/delete-python")
def delete_python_file(request: Request, path: str):
    return delete_file(request, path, "python_scripts")