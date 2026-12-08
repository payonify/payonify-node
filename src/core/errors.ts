/**
 * The error object in a Payonify API response:
 * `{ "error": { "type", "code", "message", "param", "doc_url" } }`.
 */
export interface ApiErrorBody {
  type?: string;
  code?: string;
  message?: string;
  param?: string;
  doc_url?: string;
}

export interface PayonifyErrorOptions {
  status?: number;
  type?: string;
  code?: string;
  param?: string;
  docUrl?: string;
  requestId?: string;
  raw?: unknown;
  cause?: unknown;
}

/**
 * Base class for every error this library throws. API errors carry the HTTP status and
 * the API's `type`, `code`, `param` and `doc_url`; `requestId` identifies the request
 * when you contact support.
 */
export class PayonifyError extends Error {
  readonly status?: number;
  readonly type?: string;
  readonly code?: string;
  readonly param?: string;
  readonly docUrl?: string;
  readonly requestId?: string;
  readonly raw?: unknown;

  constructor(message: string, options: PayonifyErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = new.target.name;
    this.status = options.status;
    this.type = options.type;
    this.code = options.code;
    this.param = options.param;
    this.docUrl = options.docUrl;
    this.requestId = options.requestId;
    this.raw = options.raw;
  }
}

/** 400 or 422: the request was invalid, for example a missing or wrong parameter. */
export class InvalidRequestError extends PayonifyError {}

/** @deprecated Use `InvalidRequestError`. Kept for code written against 0.2. */
export const ValidationError = InvalidRequestError;

/** 401: the keys are missing, wrong or revoked. */
export class AuthenticationError extends PayonifyError {}

/** 403: the keys can't do this, for example the project is suspended or not approved. */
export class PermissionError extends PayonifyError {}

/** 404: the object doesn't exist, or belongs to another project. */
export class NotFoundError extends PayonifyError {}

/** 409: the Idempotency-Key was already used with different parameters. */
export class IdempotencyError extends PayonifyError {}

/** 429: too many requests. Retried automatically; thrown when retries run out. */
export class RateLimitError extends PayonifyError {}

/** 5xx: something went wrong on Payonify's side or with the payment provider. */
export class ApiError extends PayonifyError {}

/** The request couldn't reach Payonify, or the connection dropped. */
export class ConnectionError extends PayonifyError {}

/** No response within the timeout. */
export class TimeoutError extends ConnectionError {}

/** The error for an API response with `status`, from its parsed body. */
export function errorFromResponse(
  status: number,
  body: unknown,
  requestId?: string,
): PayonifyError {
  const apiError =
    body && typeof body === "object" && "error" in body && typeof body.error === "object"
      ? (body.error as ApiErrorBody)
      : undefined;

  const options: PayonifyErrorOptions = {
    status,
    type: apiError?.type,
    code: apiError?.code,
    param: apiError?.param,
    docUrl: apiError?.doc_url,
    requestId,
    raw: body,
  };
  const message = apiError?.message ?? `Request failed with status ${status}`;

  switch (status) {
    case 400:
    case 422:
      return new InvalidRequestError(message, options);
    case 401:
      return new AuthenticationError(message, options);
    case 403:
      return new PermissionError(message, options);
    case 404:
      return new NotFoundError(message, options);
    case 409:
      return new IdempotencyError(message, options);
    case 429:
      return new RateLimitError(message, options);
    default:
      return status >= 500 ? new ApiError(message, options) : new PayonifyError(message, options);
  }
}
