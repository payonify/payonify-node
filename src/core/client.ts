import { VERSION } from "../version.js";
import {
  AuthenticationError,
  ConnectionError,
  PayonifyError,
  TimeoutError,
  errorFromResponse,
} from "./errors.js";

export interface PayonifyClientConfig {
  /** Your publishable key (`pk_test_...` or `pk_live_...`). */
  publishableKey: string;
  /** Your secret key (`sk_test_...` or `sk_live_...`). Keep it on your server. */
  secretKey: string;
  /** The API's address. Defaults to `https://api.payonify.com`. */
  baseUrl?: string;
  /** How long to wait for each attempt, in milliseconds. Defaults to 30 seconds. */
  timeout?: number;
  /**
   * How many times to retry a request that failed to connect, timed out, was rate
   * limited or hit a server error. Defaults to 2. A POST is only retried when it has an
   * idempotency key, so retrying can never repeat a payment.
   */
  maxNetworkRetries?: number;
  /** A custom `fetch`, for example in tests or runtimes without a global one. */
  fetch?: typeof fetch;
}

/** Options for a single request. */
export interface RequestOptions {
  /**
   * A unique key (such as a UUID) that makes a POST safe to retry: Payonify returns the
   * first response for any repeat with the same key instead of doing the work again.
   */
  idempotencyKey?: string;
  /** Overrides the client's timeout for this request, in milliseconds. */
  timeout?: number;
  /** Overrides the client's retry count for this request. */
  maxNetworkRetries?: number;
}

export interface Request {
  method: "GET" | "POST";
  path: string;
  body?: object;
  query?: object;
  options?: RequestOptions;
}

const DEFAULT_BASE_URL = "https://api.payonify.com";
const DEFAULT_TIMEOUT = 30_000;
const DEFAULT_RETRIES = 2;
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_RETRY_DELAY = 5_000;

export class HttpClient {
  private readonly authorization: string;
  private readonly baseUrl: string;
  private readonly timeout: number;
  private readonly maxNetworkRetries: number;
  private readonly fetch: typeof fetch;

  constructor(config: PayonifyClientConfig) {
    if ("window" in globalThis && "document" in globalThis) {
      throw new PayonifyError(
        "The payonify library is for server-side use: your secret key must never reach a browser.",
      );
    }
    if (!config?.publishableKey) throw new AuthenticationError("A publishable key is required.");
    if (!config.secretKey) throw new AuthenticationError("A secret key is required.");

    this.authorization = `Basic ${btoa(`${config.publishableKey}:${config.secretKey}`)}`;
    this.baseUrl = config.baseUrl ?? DEFAULT_BASE_URL;
    this.timeout = config.timeout ?? DEFAULT_TIMEOUT;
    this.maxNetworkRetries = config.maxNetworkRetries ?? DEFAULT_RETRIES;
    this.fetch = config.fetch ?? globalThis.fetch;
    if (typeof this.fetch !== "function") {
      throw new PayonifyError("No fetch is available. Use Node.js 20 or later, or pass `fetch`.");
    }
  }

  async request<T>({ method, path, body, query, options = {} }: Request): Promise<T> {
    const url = new URL(`/v1${path}`, this.baseUrl);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }

    const headers: Record<string, string> = {
      Authorization: this.authorization,
      Accept: "application/json",
      "User-Agent": `payonify-node/${VERSION}`,
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;

    // Without an idempotency key, a POST that may have reached Payonify must not be sent twice.
    const retries =
      method === "GET" || options.idempotencyKey
        ? (options.maxNetworkRetries ?? this.maxNetworkRetries)
        : 0;
    const timeout = options.timeout ?? this.timeout;
    const payload = body === undefined ? undefined : JSON.stringify(body);

    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await this.fetch(url, {
          method,
          headers,
          body: payload,
          signal: AbortSignal.timeout(timeout),
        });
      } catch (error) {
        const failure = isTimeout(error)
          ? new TimeoutError(`No response from Payonify within ${timeout} ms.`, { cause: error })
          : new ConnectionError("Couldn't connect to Payonify.", { cause: error });
        if (attempt < retries) {
          await sleep(backoff(attempt));
          continue;
        }
        throw failure;
      }

      const requestId = response.headers.get("x-request-id") ?? undefined;
      const data = await readJson(response);

      if (response.ok) return data as T;

      if (attempt < retries && RETRYABLE_STATUSES.has(response.status)) {
        await sleep(retryAfter(response) ?? backoff(attempt));
        continue;
      }
      throw errorFromResponse(response.status, data, requestId);
    }
  }
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

// 0.5 s, 1 s, 2 s ... with jitter, capped at 5 s.
function backoff(attempt: number): number {
  const delay = Math.min(500 * 2 ** attempt, MAX_RETRY_DELAY);
  return delay / 2 + Math.random() * (delay / 2);
}

function retryAfter(response: Response): number | undefined {
  const seconds = Number(response.headers.get("retry-after"));
  return Number.isFinite(seconds) && seconds > 0
    ? Math.min(seconds * 1000, MAX_RETRY_DELAY)
    : undefined;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** `encodeURIComponent` for IDs placed in a path. */
export const pathId = (value: string) => encodeURIComponent(value);
