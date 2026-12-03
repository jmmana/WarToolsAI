export class ToolExecutionError extends Error {
  code: string;
  recoverable: boolean;

  constructor(code: string, message: string, recoverable = true) {
    super(message);
    this.code = code;
    this.recoverable = recoverable;
  }
}
