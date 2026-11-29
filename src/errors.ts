/** Errors with stable codes and an actionable hint for the user or agent. */

export type MimicErrorCode =
  | 'INVALID_ARGUMENT'
  | 'INVALID_URL'
  | 'URL_BLOCKED'
  | 'DNS_FAILED'
  | 'PLAYWRIGHT_MISSING'
  | 'BROWSER_MISSING'
  | 'NAVIGATION_FAILED'
  | 'NAVIGATION_TIMEOUT'
  | 'HTTP_ERROR'
  | 'DOWNLOAD_BLOCKED'
  | 'BUDGET_EXCEEDED'
  | 'OUTPUT_EXISTS'
  | 'OUTPUT_UNSAFE'
  | 'ARTIFACT_INVALID'
  | 'ARTIFACT_MISSING';

export class MimicError extends Error {
  readonly code: MimicErrorCode;
  readonly hint: string | undefined;

  constructor(code: MimicErrorCode, message: string, hint?: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'MimicError';
    this.code = code;
    this.hint = hint;
  }
}

export function isMimicError(error: unknown): error is MimicError {
  return error instanceof MimicError;
}
