import re

from meta_db import get_journal_conn, JOURNAL_TABLE
from myetl.pg.core import add_journal_dual


TEST_MARKER_RE = re.compile(r"^[ \t]*--[ \t]*@test[ \t]*$", re.MULTILINE)
WHERE_COND_TARGET = "{where_cond_target}"


class TargetTestFailedError(Exception):
    code = "E-004"


def split_tests(tests_sql):
    if not tests_sql or not str(tests_sql).strip():
        return []

    tests = []

    for part in TEST_MARKER_RE.split(str(tests_sql)):
        sql = part.strip().rstrip(";").strip()

        if sql:
            tests.append(sql)

    return tests


def _sql_string(value):
    return "'" + str(value).replace("\\", "\\\\").replace("'", "''") + "'"


def _ch_string(value):
    return "'" + str(value).replace("\\", "\\\\").replace("'", "\\'") + "'"


def build_where_cond_target(target_type, request_id, batch_id):
    if target_type == "postgres":
        return (
            f"tech_request_id = {_sql_string(request_id)}::timestamptz "
            f"AND tech_batch_id = {int(batch_id)}"
        )

    if target_type == "clickhouse":
        return (
            f"tech_request_id = parseDateTime64BestEffort({_ch_string(request_id)}, 3, 'UTC') "
            f"AND tech_batch_id = {int(batch_id)}"
        )

    raise NotImplementedError(f"Target tests for {target_type} are not implemented yet")


def _count_postgres(conn, sql):
    try:
        with conn.cursor() as cur:
            cur.execute(f"SELECT count(*) FROM (\n{sql}\n) AS belt_test")
            return cur.fetchone()[0]
    finally:
        conn.rollback()


def _count_clickhouse(client, sql):
    result = client.query(f"SELECT count() FROM (\n{sql}\n) AS belt_test")
    return result.result_rows[0][0]


def _journal_add_info(meta_info, test_sql, rows):
    add_info = {
        key: value
        for key, value in (meta_info or {}).items()
        if key not in ("watermarks", "message")
    }
    add_info["test_sql"] = test_sql
    add_info["failed_rows"] = rows

    return add_info


def run_target_tests(parsed_flow, target_type, target_resource, request_id, batch_id,
                     meta_info, source_table, target_table, now,
                     local_journal_table=None):
    tests = split_tests(parsed_flow["target_data"].get("tests"))

    if not tests:
        return

    where_cond_target = build_where_cond_target(target_type, request_id, batch_id)
    count_rows = _count_postgres if target_type == "postgres" else _count_clickhouse

    for number, test_sql in enumerate(tests, start=1):
        start_at = now()
        rows = 0

        try:
            rows = count_rows(
                target_resource,
                test_sql.replace(WHERE_COND_TARGET, where_cond_target),
            )
            error_text = None if rows == 0 else (
                f"E-004 Test {number} failed. Target: {target_table}. Rows: {rows}."
            )
        except Exception as e:
            error_text = f"E-004 Test {number} error. Target: {target_table}. {e}"

        if error_text is None:
            continue

        local_conn = target_resource if local_journal_table else None

        with get_journal_conn() as journal_conn:
            add_journal_dual(
                local_conn, local_journal_table,
                journal_conn, JOURNAL_TABLE,
                "test", _journal_add_info(meta_info, test_sql, rows),
                source_table, target_table,
                start_at, now(),
                "fail", None,
                request_id, batch_id,
                rows, error_text,
            )

        raise TargetTestFailedError(error_text)
