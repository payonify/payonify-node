import { describe, expect, test } from "bun:test";
import pkg from "../package.json" with { type: "json" };
import {
  ApiError,
  AuthenticationError,
  ConnectionError,
  IdempotencyError,
  InvalidRequestError,
  NotFoundError,
  Payonify,
  PermissionError,
  RateLimitError,
  TimeoutError,
  VERSION,
  ValidationError,
} from "../src/index.js";

type Call = { url: URL; init: RequestInit };

/** A Payonify client whose fetch answers from `responses` in order and records each call. */
function client(responses: Array<Response | Error>, config: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const fetch = (async (url: URL, init: RequestInit) => {
    calls.push({ url: new URL(url), init });
    const next = responses.shift();
    if (!next) throw new Error("No more responses");
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof globalThis.fetch;

  const payonify = new Payonify({
    publishableKey: "pk_test_123",
    secretKey: "sk_test_456",
    fetch,
    ...config,
  });
  return { payonify, calls };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

const apiError = (status: number, error: Record<string, string>) =>
  json(status, { error }, { "x-request-id": "req_123" });

const header = (call: Call, name: string) => new Headers(call.init.headers).get(name);

describe("requests", () => {
  test("authenticate with the keys and identify the library", async () => {
    const { payonify, calls } = client([json(200, { id: "ch_1" })]);
    await payonify.charges.retrieve("ch_1");

    expect(calls[0].url.toString()).toBe("https://api.payonify.com/v1/charges/ch_1");
    expect(header(calls[0], "authorization")).toBe(`Basic ${btoa("pk_test_123:sk_test_456")}`);
    expect(header(calls[0], "user-agent")).toBe(`payonify-node/${VERSION}`);
    expect(header(calls[0], "content-type")).toBeNull();
  });

  test("send POST bodies as JSON with the idempotency key", async () => {
    const { payonify, calls } = client([json(200, { id: "po_1" })]);
    await payonify.payouts.create(
      { amount: 1000, currency: "usd" } as never,
      { idempotencyKey: "order-42" },
    );

    expect(calls[0].init.method).toBe("POST");
    expect(header(calls[0], "content-type")).toBe("application/json");
    expect(header(calls[0], "idempotency-key")).toBe("order-42");
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ amount: 1000, currency: "usd" });
  });

  test("put list filters in the query, leaving out empty ones", async () => {
    const { payonify, calls } = client([json(200, { object: "list", data: [] })]);
    await payonify.charges.list({ first: 10, after: "cursor_1", status: undefined });

    expect(calls[0].url.search).toBe("?first=10&after=cursor_1");
  });

  test("encode IDs in paths", async () => {
    const { payonify, calls } = client([json(200, {})]);
    await payonify.refunds.retrieve("re_1/../charges");

    expect(calls[0].url.pathname).toBe("/v1/refunds/re_1%2F..%2Fcharges");
  });

  test("reverse a payout or a transfer", async () => {
    const { payonify, calls } = client([json(200, { id: "rev_1", object: "reversal" })]);
    const reversal = await payonify.reversals.create({ transfer: "tr_1", reason: "Sent twice" });

    expect(reversal.id).toBe("rev_1");
    expect(calls[0].url.pathname).toBe("/v1/reversals");
    expect(JSON.parse(calls[0].init.body as string)).toEqual({
      transfer: "tr_1",
      reason: "Sent twice",
    });
  });

  test("use a custom base URL", async () => {
    const { payonify, calls } = client([json(200, {})], { baseUrl: "http://localhost:4000" });
    await payonify.transfers.balance();

    expect(calls[0].url.toString()).toBe("http://localhost:4000/v1/transfers/balance");
  });
});

describe("errors", () => {
  test("carry the API's message, code, param, link and request ID", async () => {
    const { payonify } = client([
      apiError(422, {
        type: "invalid_request_error",
        code: "parameter_invalid",
        message: "must be greater than 0",
        param: "amount",
        doc_url: "https://docs.payonify.com/errors#parameter_invalid",
      }),
    ]);

    const error = await payonify.charges.create({} as never).catch((e) => e);
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toBe("must be greater than 0");
    expect(error.status).toBe(422);
    expect(error.type).toBe("invalid_request_error");
    expect(error.code).toBe("parameter_invalid");
    expect(error.param).toBe("amount");
    expect(error.docUrl).toBe("https://docs.payonify.com/errors#parameter_invalid");
    expect(error.requestId).toBe("req_123");
  });

  test.each([
    [400, InvalidRequestError],
    [401, AuthenticationError],
    [403, PermissionError],
    [404, NotFoundError],
    [409, IdempotencyError],
    [429, RateLimitError],
    [502, ApiError],
  ])("status %i throws %p", async (status, kind) => {
    const { payonify } = client([apiError(status, { message: "Nope" })], {
      maxNetworkRetries: 0,
    });
    const error = await payonify.charges.retrieve("ch_1").catch((e) => e);

    expect(error).toBeInstanceOf(kind);
    expect(error.message).toBe("Nope");
  });

  test("a body that isn't JSON still gives a useful error", async () => {
    const { payonify } = client([new Response("Bad Gateway", { status: 502 })], {
      maxNetworkRetries: 0,
    });
    const error = await payonify.charges.retrieve("ch_1").catch((e) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).toBe("Request failed with status 502");
  });

  test("a network failure is a ConnectionError", async () => {
    const { payonify } = client([new TypeError("fetch failed")], { maxNetworkRetries: 0 });
    const error = await payonify.charges.retrieve("ch_1").catch((e) => e);

    expect(error).toBeInstanceOf(ConnectionError);
    expect(error.cause).toBeInstanceOf(TypeError);
  });

  test("a timeout is a TimeoutError", async () => {
    const timeout = new DOMException("The operation timed out.", "TimeoutError");
    const { payonify } = client([timeout], { maxNetworkRetries: 0 });
    const error = await payonify.charges.retrieve("ch_1").catch((e) => e);

    expect(error).toBeInstanceOf(TimeoutError);
    expect(error).toBeInstanceOf(ConnectionError);
  });
});

describe("retries", () => {
  test("a GET is retried after a server error", async () => {
    const { payonify, calls } = client([apiError(503, { message: "Busy" }), json(200, { id: "ch_1" })]);

    expect((await payonify.charges.retrieve("ch_1")).id).toBe("ch_1");
    expect(calls).toHaveLength(2);
  });

  test("a GET is retried after a dropped connection", async () => {
    const { payonify, calls } = client([new TypeError("fetch failed"), json(200, { id: "ch_1" })]);

    expect((await payonify.charges.retrieve("ch_1")).id).toBe("ch_1");
    expect(calls).toHaveLength(2);
  });

  test("a POST without an idempotency key is never retried", async () => {
    const { payonify, calls } = client([apiError(500, { message: "Oops" }), json(200, {})]);

    await expect(payonify.charges.create({} as never)).rejects.toBeInstanceOf(ApiError);
    expect(calls).toHaveLength(1);
  });

  test("a POST with an idempotency key is retried with the same key", async () => {
    const { payonify, calls } = client([
      new TypeError("fetch failed"),
      json(200, { id: "ch_1" }),
    ]);
    await payonify.charges.create({} as never, { idempotencyKey: "order-42" });

    expect(calls).toHaveLength(2);
    expect(calls.map((call) => header(call, "idempotency-key"))).toEqual(["order-42", "order-42"]);
  });

  test("client errors aren't retried", async () => {
    const { payonify, calls } = client([apiError(404, { message: "Not found" }), json(200, {})]);

    await expect(payonify.charges.retrieve("ch_x")).rejects.toBeInstanceOf(NotFoundError);
    expect(calls).toHaveLength(1);
  });

  test("retries stop at maxNetworkRetries", async () => {
    const { payonify, calls } = client(
      [apiError(503, {}), apiError(503, {}), apiError(503, {})],
      { maxNetworkRetries: 1 },
    );

    await expect(payonify.charges.retrieve("ch_1")).rejects.toBeInstanceOf(ApiError);
    expect(calls).toHaveLength(2);
  });
});

describe("setup", () => {
  test("both keys are required", () => {
    expect(() => new Payonify({ publishableKey: "", secretKey: "sk_test_1" })).toThrow(
      AuthenticationError,
    );
    expect(() => new Payonify({ publishableKey: "pk_test_1", secretKey: "" })).toThrow(
      AuthenticationError,
    );
  });

  test("refuses to run in a browser, where the secret key would be exposed", () => {
    const globals = globalThis as Record<string, unknown>;
    globals.window = {};
    globals.document = {};
    try {
      expect(() => new Payonify({ publishableKey: "pk_test_1", secretKey: "sk_test_1" })).toThrow(
        /server-side/,
      );
    } finally {
      delete globals.window;
      delete globals.document;
    }
  });

  test("the reported version matches package.json", () => {
    expect(VERSION).toBe(pkg.version);
  });
});
