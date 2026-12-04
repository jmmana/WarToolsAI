export class ToolExecutionError extends Error {
  code: string;
  recoverable: boolean;
  /** True for failures worth retrying (network, rate limit, 5xx); only these are retried by runtime.retry. */
  transient: boolean;

  constructor(code: string, message: string, recoverable = true, transient = false) {
    super(message);
    this.code = code;
    this.recoverable = recoverable;
    this.transient = transient;
  }
}
