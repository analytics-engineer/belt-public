"""
Completion handler contract:

    def on_chain_finished(context):
        ...

Available context attributes:
    context.chain_id
    context.chain_run_id
    context.status       # "success" or "error"
    context.error_text   # None on success
    context.started_at
    context.finished_at
    context.get_connection(connection_id)

get_connection() returns the same config/secret structure as Python Source.
"""


def on_chain_finished(context):
    if context.status == "error":
        print(
            f"Chain {context.chain_id} run {context.chain_run_id} failed: "
            f"{context.error_text}"
        )
    else:
        print(
            f"Chain {context.chain_id} run {context.chain_run_id} completed"
        )
