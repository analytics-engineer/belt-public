import os
import psycopg2
from dotenv import load_dotenv
from backend.secret_crypto import decrypt_secret

PARSER_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.abspath(os.path.join(PARSER_DIR, "..", ".."))
ENV_PATH = os.path.join(ROOT_DIR, ".env")

if os.path.exists(ENV_PATH):
    load_dotenv(ENV_PATH)

META_DB = {
    "host": os.getenv("META_DB_HOST"),
    "port": os.getenv("META_DB_PORT"),
    "dbname": os.getenv("META_DB_NAME"),
    "user": os.getenv("META_DB_USER"),
    "password": os.getenv("META_DB_PASSWORD"),
}

def get_meta_conn():
    return psycopg2.connect(**META_DB)

JOURNAL_TABLE = "public.journal_table"
JOURNAL_TABLE = os.getenv("JOURNAL_TABLE", "public.journal_table")

class PreviousRequestFailedError(Exception):
    code = "E-001"

class StopRequestedError(Exception):
    pass

def is_stop_requested(object_type, object_id):
    if object_id is None:
        return False

    with get_meta_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "select exists(select 1 from public.stop_request where object_type = %s and object_id = %s)",
                (object_type, object_id)
            )
            return cur.fetchone()[0]

def raise_if_stop_requested(chain_id, flow_id):
    # A flow inside a chain is stopped with its chain; a standalone flow is stopped by itself.
    if chain_id is not None:
        stop = is_stop_requested("chain", chain_id)
    else:
        stop = is_stop_requested("flow", flow_id)

    if stop:
        raise StopRequestedError("Manual stop")

def clear_stop_request(object_type, object_id):
    with get_meta_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "delete from public.stop_request where object_type = %s and object_id = %s",
                (object_type, object_id)
            )
        conn.commit()

def get_journal_conn():
    return get_meta_conn()

def load_flow(flow_id):
    with get_meta_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT data FROM flows WHERE id = %s",
                (flow_id,)
            )
            row = cur.fetchone()

    if not row:
        raise ValueError(f"Flow id={flow_id} not found")

    return row[0]

def load_connection_config(connection_id):
    with get_meta_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT config, secret, connection_type FROM connections WHERE id = %s",
                (connection_id,)
            )
            row = cur.fetchone()

    if not row:
        raise ValueError(f"Connection id={connection_id} not found")

    config = row[0] or {}
    secret = decrypt_secret(row[1] or {})
    connection_type = row[2]

    return {**config,  **secret, "connection_type": connection_type }

def load_connection_raw(connection_id):
    with get_meta_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, name, connection_type, config, secret
                FROM connections
                WHERE id = %s
                """,
                (connection_id,)
            )
            row = cur.fetchone()

    if not row:
        raise ValueError(f"Connection id={connection_id} not found")

    return {
        "id": row[0],
        "name": row[1],
        "connection_type": row[2],
        "config": row[3] or {},
        "secret": decrypt_secret(row[4] or {}),
    }

def load_chain(chain_id):
    conn = get_meta_conn()
    cur = conn.cursor()

    cur.execute("""
        SELECT data, version
        FROM public.process_chains
        WHERE id = %s
    """, (chain_id,))

    row = cur.fetchone()

    cur.close()
    conn.close()

    if not row:
        raise ValueError(f"Process chain id={chain_id} not found")

    return {
        "data": row[0],
        "version": row[1],
    }

def create_chain_run(chain_id, version, started_by=None):
    with get_meta_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("""
                insert into public.chain_run (
                    chain_id,
                    version,
                    started_by
                )
                values (%s, %s, %s)
                returning id
            """, (chain_id, version, started_by))

            return cur.fetchone()[0]

def finish_chain_run(chain_run_id, status="success", error_text=None, stdout=None, stderr=None):
    with get_meta_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("""
                update public.chain_run
                set finished_at = now(),
                    status = %s,
                    error_text = %s,
                    stdout = %s,
                    stderr = %s,
                    updated_at = now()
                where id = %s
                  and status = 'running'
            """, (status, error_text, stdout, stderr, chain_run_id))
            return cur.rowcount == 1


def load_chain_handler_context(chain_run_id):
    with get_meta_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("""
                select
                    cr.chain_id,
                    cr.id as chain_run_id,
                    cr.status,
                    cr.error_text,
                    cr.started_at,
                    cr.finished_at,
                    history.data ->> 'completion_handler_path'
                from public.chain_run cr
                left join public.process_chain_history history
                  on history.chain_id = cr.chain_id
                 and history.version = cr.version
                where cr.id = %s
            """, (chain_run_id,))
            row = cur.fetchone()

    if not row:
        raise ValueError(f"Chain run id={chain_run_id} not found")

    return {
        "chain_id": row[0],
        "chain_run_id": row[1],
        "status": row[2],
        "error_text": row[3],
        "started_at": row[4],
        "finished_at": row[5],
        "handler_path": row[6],
    }


def start_chain_handler_run(chain_run_id, chain_id, handler_path):
    with get_meta_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("""
                insert into public.chain_handler_run (
                    chain_run_id, chain_id, handler_path, status
                )
                values (%s, %s, %s, 'running')
                on conflict (chain_run_id) do nothing
                returning chain_run_id
            """, (chain_run_id, chain_id, handler_path))
            return cur.fetchone() is not None


def finish_chain_handler_run(chain_run_id, status, error_type=None, error_traceback=None):
    with get_meta_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("""
                update public.chain_handler_run
                set status = %s,
                    finished_at = now(),
                    error_type = %s,
                    error_traceback = %s
                where chain_run_id = %s
            """, (status, error_type, error_traceback, chain_run_id))


def record_chain_handler_failure(run_context, error_type, error_traceback):
    with get_meta_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("""
                insert into public.chain_handler_run (
                    chain_run_id,
                    chain_id,
                    handler_path,
                    status,
                    finished_at,
                    error_type,
                    error_traceback
                )
                values (%s, %s, %s, 'error', now(), %s, %s)
                on conflict (chain_run_id) do update
                set status = 'error',
                    finished_at = now(),
                    error_type = excluded.error_type,
                    error_traceback = excluded.error_traceback
                where public.chain_handler_run.status = 'running'
            """, (
                run_context["chain_run_id"],
                run_context["chain_id"],
                run_context["handler_path"],
                error_type,
                error_traceback,
            ))

def create_flow_run(flow_id, chain_id=None, chain_run_id=None, started_by=None):
    with get_meta_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("""
                insert into public.flow_run (
                    chain_run_id,
                    chain_id,
                    flow_id,
                    status,
                    started_by
                )
                values (%s, %s, %s, 'running', coalesce(%s, (
                            select started_by  from public.chain_run  where id = %s
                            )))
                returning id
            """, (chain_run_id, chain_id, flow_id, started_by, chain_run_id ))

            return cur.fetchone()[0]

def finish_flow_run(flow_run_id, status="success", error_text=None, stdout=None, stderr=None):
    with get_meta_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("""
                update public.flow_run
                set finished_at = now(),
                    status = %s,
                    error_text = %s,
                    stdout = %s,
                    stderr = %s,
                    updated_at = now()
                where id = %s
            """, (status, error_text, stdout, stderr, flow_run_id))

def assert_no_last_failed_batch(target_connection_id, target):
    if target_connection_id in (None, "") or not target:
        return

    with get_journal_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(f"""
                select
                    id,
                    etl_type,
                    status,
                    request_id::text,
                    batch_id
                from {JOURNAL_TABLE}
                where target_connection_id = %s
                  and target = %s
                order by coalesce(end_at, start_at) desc, id desc
                limit 1
            """, (target_connection_id, target))

            row = cur.fetchone()

    if not row:
        return

    status = str(row[2] or "").lower()

    if status not in ("fail", "error"):
        return

    raise PreviousRequestFailedError(
        "E-001 Previous request failed. "
        f"Target: {target}. "
        f"Status: {row[2] or 'N/A'}. "
        f"Request ID: {row[3] or 'N/A'}. "
        f"Batch ID: {row[4] or 'N/A'}. "
    )