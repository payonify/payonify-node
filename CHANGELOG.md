# Changelog

All notable changes to this library are listed here. It follows
[semantic versioning](https://semver.org); until 1.0, a minor version may include breaking
changes.

## 0.3.0

### Added

- **Reversals**: `payonify.reversals.create`, `retrieve` and `list`, to undo a settled payout
  or Relay transfer.
- **Idempotency keys**: every create, confirm, cancel and expire method takes a second
  argument, `{ idempotencyKey }`, sent as the `Idempotency-Key` header.
- **Automatic retries** with backoff after a dropped connection, a timeout, a rate limit or a
  server error. Reads are always retried; writes only when they have an idempotency key.
  Set `maxNetworkRetries` on the client or per request (default 2).
- Per-request `timeout` and `maxNetworkRetries`.
- New errors: `PermissionError` (403), `IdempotencyError` (409), `ApiError` (5xx),
  `ConnectionError` and `TimeoutError`. `InvalidRequestError` replaces `ValidationError`.
- Errors carry the API's `type`, `code`, `param` and `docUrl`, and the `requestId` to quote
  to support.
- The `User-Agent` header identifies the library and its version, also exported as
  `VERSION`.
- Status types for `requires_confirmation` and `processing` charges, and
  `requires_authorization` checkout sessions.
- A `fetch` option on the client, for custom runtimes and tests.

### Fixed

- Error messages were `[object Object]`: the API's `{ "error": { ... } }` body is now read
  correctly.
- Validation errors (HTTP 422) now throw `InvalidRequestError` instead of a generic error.
- IDs are URL-encoded in request paths.
- GET requests no longer send a `Content-Type` header.

### Changed

- **Breaking:** `ValidationError` no longer has an `errors` map; use `error.param` and
  `error.code`. `ValidationError` remains as an alias of `InvalidRequestError`.
- **Breaking:** the `limit` list parameter is removed. The API never supported it: use
  `first` (and `after`) to page.
- **Breaking:** `RefundStatus` is `processing`, `succeeded` or `failed`, matching the API.
- Requires Node.js 20 or later.
- The library refuses to start in a browser, where the secret key would be exposed.
- Published with npm provenance.

## 0.2.0

### Added

- Relay transfers: `payonify.transfers` with `validateRecipient`, `create`, `retrieve`,
  `list` and `balance`.

## 0.1.x

- First releases: charges, refunds, checkout sessions and payouts, with TypeScript types.
