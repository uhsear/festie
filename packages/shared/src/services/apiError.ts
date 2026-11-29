import type { ApiError } from '../types/api';

export class ApiClientError extends Error implements ApiError {
  status: number;
  code?: string;
  message: string;
  retryAfter?: number | string | null;
  isNetworkError?: boolean;
  /** The whole `error` object from the response body (e.g. `removal`, `preview`). */
  details?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code?: string,
    retryAfter?: number | string | null,
    isNetworkError?: boolean,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.message = message;
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
    this.isNetworkError = isNetworkError;
    this.details = details;
  }
}
