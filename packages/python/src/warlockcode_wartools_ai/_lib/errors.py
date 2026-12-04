from __future__ import annotations


class ToolExecutionError(Exception):
    def __init__(self, code: str, message: str, recoverable: bool = True, transient: bool = False) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.recoverable = recoverable
        # True for failures worth retrying (network, rate limit, 5xx); only these are retried by runtime.retry.
        self.transient = transient
