import importlib.util
import io
import logging
import traceback
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

from meta_db import (
    finish_chain_handler_run,
    finish_chain_run as persist_chain_run_result,
    load_chain_handler_context,
    load_connection_raw,
    record_chain_handler_failure,
    start_chain_handler_run,
)


LOGGER = logging.getLogger(__name__)
HANDLER_DIR = (Path(__file__).resolve().parents[2] / "user_workspace" / "python_handlers").resolve()


class ChainCompletionContext:
    def __init__(self, run_context):
        self.chain_id = run_context["chain_id"]
        self.chain_run_id = run_context["chain_run_id"]
        self.status = run_context["status"]
        self.error_text = run_context["error_text"]
        self.started_at = run_context["started_at"]
        self.finished_at = run_context["finished_at"]

    def get_connection(self, connection_id):
        return load_connection_raw(connection_id)


def resolve_handler_path(handler_path):
    path = Path(handler_path)

    if path.is_absolute():
        raise ValueError("Completion handler path must be relative")

    full_path = (HANDLER_DIR / path).resolve()

    try:
        full_path.relative_to(HANDLER_DIR)
    except ValueError as exc:
        raise ValueError("Completion handler path is outside python_handlers") from exc

    if full_path.suffix.lower() != ".py" or not full_path.is_file():
        raise ValueError(f"Completion handler file not found: {handler_path}")

    return full_path


def _format_error_traceback(error):
    return "".join(
        f"{frame.filename}:{frame.lineno} in {frame.name}\n"
        for frame in traceback.extract_tb(error.__traceback__)
    )


def execute_chain_handler(chain_run_id):
    try:
        run_context = load_chain_handler_context(chain_run_id)
    except Exception as error:
        LOGGER.error(
            "Could not load completion handler context for chain_run_id=%s (%s)",
            chain_run_id,
            type(error).__name__,
        )
        return {"status": "error"}

    handler_path = run_context["handler_path"]

    if not handler_path:
        return {"status": "not_configured"}

    if run_context["status"] not in ("success", "error"):
        LOGGER.error(
            "Completion handler got non-terminal chain status for chain_run_id=%s",
            chain_run_id,
        )
        return {"status": "not_finished"}

    try:
        claimed = start_chain_handler_run(
            chain_run_id=run_context["chain_run_id"],
            chain_id=run_context["chain_id"],
            handler_path=handler_path,
        )
    except Exception as error:
        error_type = type(error).__name__
        error_traceback = _format_error_traceback(error)
        LOGGER.error(
            "Could not start completion handler for chain_run_id=%s (%s)",
            chain_run_id,
            error_type,
        )
        try:
            record_chain_handler_failure(run_context, error_type, error_traceback)
        except Exception as log_error:
            LOGGER.error(
                "Could not persist completion handler start failure for chain_run_id=%s (%s)",
                chain_run_id,
                type(log_error).__name__,
            )
        return {"status": "error"}

    if not claimed:
        return {"status": "already_started"}

    try:
        script_path = resolve_handler_path(handler_path)
        module_name = f"belt_chain_handler_{run_context['chain_run_id']}"
        spec = importlib.util.spec_from_file_location(module_name, script_path)

        if spec is None or spec.loader is None:
            raise ImportError(f"Cannot load completion handler: {handler_path}")

        module = importlib.util.module_from_spec(spec)
        context = ChainCompletionContext(run_context)

        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            spec.loader.exec_module(module)
            callback = getattr(module, "on_chain_finished", None)

            if not callable(callback):
                raise ValueError("Completion handler must define on_chain_finished(context)")

            callback(context)

    except Exception as error:
        error_type = type(error).__name__
        error_traceback = _format_error_traceback(error)
        LOGGER.error(
            "Completion handler failed for chain_run_id=%s (%s)",
            chain_run_id,
            error_type,
        )

        try:
            finish_chain_handler_run(
                chain_run_id=chain_run_id,
                status="error",
                error_type=error_type,
                error_traceback=error_traceback,
            )
        except Exception as log_error:
            LOGGER.error(
                "Could not persist completion handler failure for chain_run_id=%s (%s)",
                chain_run_id,
                type(log_error).__name__,
            )

        return {"status": "error"}

    try:
        finish_chain_handler_run(chain_run_id=chain_run_id, status="success")
    except Exception as log_error:
        LOGGER.error(
            "Could not persist completion handler success for chain_run_id=%s (%s)",
            chain_run_id,
            type(log_error).__name__,
        )

    return {"status": "success"}


def finalize_chain_run(
    chain_run_id,
    status="success",
    error_text=None,
    stdout=None,
    stderr=None,
    execution_mode="celery",
):
    finalized = persist_chain_run_result(
        chain_run_id=chain_run_id,
        status=status,
        error_text=error_text,
        stdout=stdout,
        stderr=stderr,
    )

    if not finalized:
        return False

    try:
        run_context = load_chain_handler_context(chain_run_id)
    except Exception as error:
        LOGGER.error(
            "Could not load completion handler context for chain_run_id=%s (%s)",
            chain_run_id,
            type(error).__name__,
        )
        return True

    if not run_context["handler_path"]:
        return True

    if execution_mode == "local":
        execute_chain_handler(chain_run_id)
        return True

    if execution_mode != "celery":
        raise ValueError(f"Unknown chain execution mode: {execution_mode}")

    try:
        from worker.celery_app import celery_app

        celery_app.send_task(
            "run_chain_handler_task",
            kwargs={"chain_run_id": chain_run_id},
        )
    except Exception as error:
        error_type = type(error).__name__
        error_traceback = _format_error_traceback(error)
        LOGGER.error(
            "Could not enqueue completion handler for chain_run_id=%s (%s)",
            chain_run_id,
            error_type,
        )

        try:
            record_chain_handler_failure(
                run_context=run_context,
                error_type=error_type,
                error_traceback=error_traceback,
            )
        except Exception as log_error:
            LOGGER.error(
                "Could not persist completion handler enqueue failure for chain_run_id=%s (%s)",
                chain_run_id,
                type(log_error).__name__,
            )

    return True
