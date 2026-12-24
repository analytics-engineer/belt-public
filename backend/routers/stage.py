"""Стейдж для файловых источников (csv, excel).

Загрузка папки создаёт user_workspace/stage/<stage_id>/ с сохранением подпапок.
stage_id записывается в ноду-источник, поток забирает файлы из этой папки.
"""
import io
import shutil
import uuid
from pathlib import Path, PurePosixPath

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from backend.auth import require_developer, require_reader
from myetl.parser.storage import files as file_source

router = APIRouter(prefix="/stage", tags=["stage"])

MAX_FILE_SIZE = 500 * 1024 * 1024


def safe_relative_path(raw: str) -> str:
    normalized = str(raw or "").strip().replace("\\", "/").strip("/")
    path = PurePosixPath(normalized)

    if not normalized or ":" in normalized or any(p in ("", ".", "..") for p in path.parts):
        raise HTTPException(status_code=400, detail=f"Invalid file path: {raw}")

    return path.as_posix()


def stage_dir(stage_id: str) -> Path:
    try:
        return file_source.stage_path(stage_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/upload", dependencies=[Depends(require_developer)])
async def upload_to_stage(
    files: list[UploadFile] = File(...),
    paths: list[str] = Form(...),
):
    if len(files) != len(paths):
        raise HTTPException(status_code=400, detail="files and paths must have the same length")

    stage_id = str(uuid.uuid4())
    root = file_source.STAGE_DIR / stage_id
    root.mkdir(parents=True)

    try:
        for upload, raw_path in zip(files, paths):
            rel = safe_relative_path(raw_path)

            if Path(rel).suffix.lower() not in file_source.ALL_EXTENSIONS:
                raise HTTPException(status_code=400, detail=f"Only .csv, .xlsx, .xlsm files are allowed: {rel}")

            target = root / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            size = 0

            with target.open("wb") as out:
                while True:
                    chunk = await upload.read(1024 * 1024)
                    if not chunk:
                        break
                    size += len(chunk)
                    if size > MAX_FILE_SIZE:
                        raise HTTPException(status_code=400, detail=f"File {rel} is too large (max 500 MB)")
                    out.write(chunk)
    except BaseException:
        shutil.rmtree(root, ignore_errors=True)
        raise

    return {"stage_id": stage_id, "files": len(files)}


@router.get("/{stage_id}/files", dependencies=[Depends(require_reader)])
def list_stage_files(stage_id: str):
    stage_dir(stage_id)

    try:
        return [rel for _path, rel in file_source.list_stage_files(stage_id)]
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


class PreviewParams(BaseModel):
    file_format: str
    sheet: str | None = None
    range: str | None = None
    delimiter: str | None = None
    encoding: str | None = None


def run_preview(source, name, params: dict):
    try:
        return file_source.preview(source, name, params["file_format"], params)
    except (ValueError, KeyError, UnicodeDecodeError) as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Cannot read {name}: {e}")


@router.post("/preview", dependencies=[Depends(require_reader)])
async def preview_file(
    file: UploadFile = File(...),
    name: str = Form(...),
    file_format: str = Form(...),
    sheet: str | None = Form(None),
    range: str | None = Form(None),
    delimiter: str | None = Form(None),
    encoding: str | None = Form(None),
    truncated: bool = Form(False),
):
    """Превью выбранного файла в памяти, на диск ничего не пишется.
    truncated=true: прислано только начало CSV, неполная последняя строка отбрасывается."""
    data = await file.read()

    if len(data) > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail="File is too large (max 500 MB)")

    if truncated and b"\n" in data:
        data = data[: data.rindex(b"\n") + 1]

    params = {
        "file_format": file_format,
        "sheet": sheet,
        "range": range,
        "delimiter": delimiter,
        "encoding": encoding,
    }

    return run_preview(io.BytesIO(data), name, params)


@router.post("/{stage_id}/preview", dependencies=[Depends(require_reader)])
def preview_stage(stage_id: str, payload: PreviewParams):
    """Превью первого файла уже загруженного стейджа."""
    stage_dir(stage_id)

    try:
        found = file_source.list_stage_files(stage_id, payload.file_format)
    except (ValueError, KeyError) as e:
        raise HTTPException(status_code=400, detail=str(e))

    if not found:
        raise HTTPException(status_code=400, detail="No files in stage")

    path, rel = found[0]
    return run_preview(path, rel, payload.model_dump())


@router.post("/sheets", dependencies=[Depends(require_reader)])
async def list_file_sheets(file: UploadFile = File(...), name: str = Form(...)):
    """Листы выбранного Excel-файла, читается в памяти."""
    data = await file.read()

    if len(data) > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail="File is too large (max 500 MB)")

    try:
        return file_source.list_sheets(io.BytesIO(data), name)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Cannot read {name}: {e}")


@router.get("/{stage_id}/sheets", dependencies=[Depends(require_reader)])
def list_stage_sheets(stage_id: str):
    """Листы первого Excel-файла стейджа."""
    stage_dir(stage_id)

    try:
        found = file_source.list_stage_files(stage_id, "excel")
        if not found:
            return []
        path, rel = found[0]
        return file_source.list_sheets(path, rel)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))
