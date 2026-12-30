from datetime import datetime, timezone
from meta_db import assert_no_last_failed_batch, raise_if_stop_requested
from flow_tests import run_target_tests

def close_if_possible(obj):
    if obj and hasattr(obj, "close"):
        obj.close()

def check_previous_failed_batch(parsed_flow):
    target_connection_id = parsed_flow.get("target_connection_id")
    target = parsed_flow.get("target_name")

    if not target_connection_id or not target:
        return

    assert_no_last_failed_batch(
        target_connection_id=target_connection_id,
        target=target
    )

def run_parsed_flow(parsed_flow):
    flow_type = parsed_flow["flow_type"]
    check_previous_failed_batch(parsed_flow)

    if flow_type == "integration":
        return run_integration_flow(parsed_flow)

    if flow_type == "transformation":
        return run_transformation_flow(parsed_flow)

    raise ValueError(f"Unknown flow_type: {flow_type}")

def run_integration_flow(parsed_flow):
    source_type = parsed_flow["source_type"]
    target_type = parsed_flow["target_type"]

    if source_type == "postgres":
        from storage import postgres as source_storage
    elif source_type == "python":
        from storage import python as source_storage
    elif source_type == "file":
        from storage import files as source_storage
    else:
        raise NotImplementedError(f"Source {source_type} is not implemented yet")

    if target_type == "postgres":
        from storage import postgres as target_storage
    elif target_type == "clickhouse":
        from storage import clickhouse as target_storage
    else:
        raise NotImplementedError(f"Target {target_type} is not implemented yet")

    source_data = parsed_flow["source_data"]
    target_data = parsed_flow["target_data"]

    #timezone = source_data.get("timezone") or "UTC"
    #tz = pytz.timezone(timezone)
    #now = lambda: datetime.now(tz)
    now = lambda: datetime.now(timezone.utc)

    request_id = now()
    request_id = request_id.replace(microsecond=(request_id.microsecond // 1000) * 1000)

    #meta_info = {
    #    "message": target_data.get("add_info")
    #}
    meta_info = {
    "chain_id": parsed_flow.get("chain_id"),
    "chain_run_id": parsed_flow.get("chain_run_id"),
    "flow_id": parsed_flow.get("flow_id"),
    "flow_run_id": parsed_flow.get("flow_run_id"),
    "flow_type": "integration",
    "target_connection_id": parsed_flow.get("target_connection_id"),
    "target_connection_type": parsed_flow.get("target_connection_type"),
    }

    user_message = target_data.get("add_info")
    if user_message is not None and str(user_message).strip() != "":
        meta_info["message"] = user_message

    local_journal_table = (
        target_storage.get_local_journal_table(target_data)
        if target_type == "postgres" else None
    )

    # Поле "Create table if not exists" в target есть только для файлового источника
    create_target = (
        source_type == "file"
        and target_storage.parse_bool(target_data.get("create_table", "false"))
    )

    source_resource = None
    target_resource = None
    buf = None

    try:
        source_resource = source_storage.open_source(parsed_flow)
        target_resource = target_storage.open_target(parsed_flow)

        batches = source_storage.build_batches(
            parsed_flow=parsed_flow,
            request_id=request_id,
            now=now,
        )

        for batch in batches:
            t_start = now()

            buf = source_storage.extract_batch(
                parsed_flow=parsed_flow,
                batch=batch,
                source_resource=source_resource,
                target_resource=target_resource,
                request_id=request_id,
                t_start=t_start,
                meta_info=meta_info,
                now=now,
            )

            if buf:
                try:
                    # После чтения файла: если он не прочитался, пустая таблица не остаётся
                    if create_target:
                        target_storage.create_target_table(parsed_flow, target_resource)
                        create_target = False

                    target_storage.load_batch(
                        parsed_flow=parsed_flow,
                        batch=batch,
                        target_resource=target_resource,
                        buf=buf,
                        request_id=request_id,
                        t_start=t_start,
                        meta_info=meta_info,
                        now=now,
                    )
                finally:
                    close_if_possible(buf)
                    buf = None

                run_target_tests(
                    parsed_flow=parsed_flow,
                    target_type=target_type,
                    target_resource=target_resource,
                    request_id=request_id,
                    batch_id=batch["batch_id"],
                    meta_info=meta_info,
                    source_table=parsed_flow["source_name"],
                    target_table=parsed_flow["target_name"],
                    now=now,
                    local_journal_table=local_journal_table,
                )

            raise_if_stop_requested(parsed_flow.get("chain_id"), parsed_flow.get("flow_id"))

    finally:
        close_if_possible(buf)
        close_if_possible(source_resource)
        close_if_possible(target_resource)

def run_transformation_flow(parsed_flow):
    target_type = parsed_flow["target_type"]

    if target_type == "postgres":
        from storage import postgres
        return postgres.run_transformation(parsed_flow)

    if target_type == "clickhouse":
        from storage import clickhouse
        return clickhouse.run_transformation(parsed_flow)

    raise NotImplementedError(
        f"Transformation for target_type={target_type} is not implemented yet"
    )