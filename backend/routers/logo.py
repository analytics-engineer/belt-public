import base64

import psycopg2
from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile

from backend.auth import (
    ACCESS_DEVELOPER,
    authorize_request,
    get_or_create_app_user_id,
    require_developer,
    require_reader,
)
from myetl.parser.meta_db import get_meta_conn

router = APIRouter(prefix="/logo", tags=["logo"])

MAX_LOGO_SIZE = 200 * 1024


def detect_image_type(content: bytes) -> str | None:
    """Тип картинки по её содержимому. SVG не принимаем: в нём может быть скрипт."""
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if content.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if content.startswith(b"RIFF") and content[8:12] == b"WEBP":
        return "image/webp"
    return None


def can_edit_logo(request: Request) -> bool:
    try:
        authorize_request(request, ACCESS_DEVELOPER)
        return True
    except HTTPException:
        return False


@router.get("", dependencies=[Depends(require_reader)])
def get_logo(request: Request):
    try:
        with get_meta_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("select mime_type, file_data from public.app_logo where id = 1")
                row = cur.fetchone()
    except psycopg2.errors.UndefinedTable:
        raise HTTPException(status_code=503, detail="В базе нет таблицы public.app_logo")

    logo = f"data:{row[0]};base64,{base64.b64encode(row[1]).decode()}" if row else None
    return {"logo": logo, "can_edit": can_edit_logo(request)}


@router.post("", dependencies=[Depends(require_developer)])
def save_logo(request: Request, file: UploadFile = File(...)):
    content = file.file.read(MAX_LOGO_SIZE + 1)
    if len(content) > MAX_LOGO_SIZE:
        raise HTTPException(status_code=413, detail="Логотип больше 200 КБ")

    mime_type = detect_image_type(content)
    if not mime_type:
        raise HTTPException(status_code=400, detail="Нужен файл PNG, JPG или WebP")

    with get_meta_conn() as conn:
        with conn.cursor() as cur:
            user_id = get_or_create_app_user_id(request, cur)
            cur.execute(
                """
                insert into public.app_logo (id, mime_type, file_data, updated_by, updated_at)
                values (1, %s, %s, %s, now())
                on conflict (id) do update set
                    mime_type = excluded.mime_type,
                    file_data = excluded.file_data,
                    updated_by = excluded.updated_by,
                    updated_at = excluded.updated_at
                """,
                (mime_type, psycopg2.Binary(content), user_id),
            )

    return {"status": "ok"}


@router.delete("", dependencies=[Depends(require_developer)])
def delete_logo():
    with get_meta_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("delete from public.app_logo where id = 1")

    return {"status": "ok"}
