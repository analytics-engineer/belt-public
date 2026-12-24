"""Чистка стейджа: удаляет папки stage/<uuid>, на которые не ссылается
ни один сохранённый поток и которые старше STAGE_TTL_SECONDS."""
import shutil
import time
import uuid

import psycopg2

from myetl.parser.storage.files import STAGE_DIR

STAGE_TTL_SECONDS = 24 * 60 * 60


def referenced_stage_ids(dsn):
    with psycopg2.connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT DISTINCT node -> 'data' ->> 'stage_id'
                FROM public.flows f,
                     jsonb_array_elements(COALESCE(f.data -> 'nodes', '[]'::jsonb)) AS node
                WHERE node -> 'data' ->> 'stage_id' IS NOT NULL
            """)
            return {row[0] for row in cur.fetchall()}


def cleanup_stage(dsn):
    if not STAGE_DIR.is_dir():
        return []

    referenced = referenced_stage_ids(dsn)
    now = time.time()
    removed = []

    for path in STAGE_DIR.iterdir():
        if not path.is_dir():
            continue

        try:
            uuid.UUID(path.name)
        except ValueError:
            continue

        if path.name in referenced or now - path.stat().st_mtime < STAGE_TTL_SECONDS:
            continue

        shutil.rmtree(path, ignore_errors=True)
        removed.append(path.name)

    return removed
