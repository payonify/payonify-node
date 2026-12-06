# Payonify Node.js Library

[![npm version](https://img.shields.io/npm/v/payonify.svg)](https://www.npmjs.com/package/payonify)
[![CI](https://github.com/payonify/payonify-node/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/payonify/payonify-node/actions/workflows/ci.yml)
[![Downloads](https://img.shields.io/npm/dm/payonify.svg)](https://www.npmjs.com/package/payonify)

The official [Payonify](https://payonify.co.zw) library for Node.js and TypeScript. It gives your server typed access to the Payonify API: charges, refunds, checkout sessions, payouts, Relay transfers and reversals.

- Fully typed requests and responses
- Errors with the API's code, message and request ID
- Safe automatic retries, with idempotency keys for payments
- No runtime dependencies

## Documentation

See the [Payonify docs](https://docs.payonify.com) for guides, and the [API reference](https://docs.payonify.com/api) for every endpoint and field.

## Requirements

Node.js 20 or later. The library also runs on Bun, Deno and other server runtimes with a standard `fetch`.

It is for server-side use only: it needs your secret key, which must never reach a browser or app. To take payments in the browser, use [Payonify.js](https://docs.payonify.com/checkouts/embedded) with your publishable key.

## Installation

```sh
npm install payonify
# or
pnpm add payonify
yarn add payonify
bun add payonify
```

## Usage

Create a client with your keys from the [dashboard](https://dashboard.payonify.co.zw), under **Developers > API keys**. Read them from environment variables rather than writing them in your code.

```typescript
import { Payonify } from "payonify";

const payonify = new Payonify({
  publishableKey: process.env.PAYONIFY_PUBLISHABLE_KEY!,
  secretKey: process.env.PAYONIFY_SECRET_KEY!,
});

const session = await payonify.checkoutSessions.create({
  currency: "usd",
  line_items: [{ name: "Birthday cake", unit_amount: 2500, quantity: 1 }],
  success_url: "https://example.com/thanks",
  cancel_url: "https://example.com/cart",
});

// Send your customer to session.url to pay
```

Test keys (`pk_test_...`, `sk_test_...`) never move real money; use the [test numbers](https://docs.payonify.com/get-started#ecocash-test-numbers) to simulate payments. Switch to live keys when you go live.

### Configuration

```typescript
const payonify = new Payonify({
  publishableKey: "pk_test_...",
  secretKey: "sk_test_...",
  timeout: 30_000, // per attempt, in milliseconds (default 30 seconds)
  maxNetworkRetries: 2, // see "Retries" below (default 2)
});
```

## Charges

### Create a charge

```typescript
const charge = await payonify.charges.create(
  {
    amount: 1000, // in cents: $10.00
    currency: "usd",
    source: "web",
    description: "Order #1234",
    payment_method: {
      mobile_money: {
        ecocash: { mobile_number: "771111111" },
      },
    },
    confirm: true,
  },
  { idempotencyKey: "order-1234" },
);
```

### Retrieve, confirm and cancel

```typescript
const charge = await payonify.charges.retrieve("ch_...");

// Complete a charge created without payment details
await payonify.charges.confirm("ch_...", {
  payment_method: {
    mobile_money: {
      ecocash: { mobile_number: "771111111" },
    },
  },
});

await payonify.charges.cancel("ch_...", {
  cancellation_reason: "requested_by_customer", // or duplicate, fraudulent, abandoned
});
```

### List charges

```typescript
const page = await payonify.charges.list({
  first: 20,
  status: "succeeded",
  currency: "usd",
  start_date: "2026-01-01",
  end_date: "2026-01-31",
});

for (const charge of page.data) {
  console.log(charge.id, charge.status);
}
```

## Refunds

A refund returns everything the customer paid for a charge.

```typescript
const refund = await payonify.refunds.create(
  { charge: "ch_...", reason: "Customer returned the item" },
  { idempotencyKey: "refund-order-1234" },
);

const refunds = await payonify.refunds.list({ first: 20, status: "succeeded" });
const one = await payonify.refunds.retrieve("re_...");
```

## Checkout Sessions

A checkout session is a payment page hosted by Payonify.

```typescript
const session = await payonify.checkoutSessions.create({
  line_items: [
    { name: "Product A", description: "A great product", unit_amount: 5000, quantity: 2 },
  ],
  currency: "usd",
  success_url: "https://example.com/success",
  cancel_url: "https://example.com/cancel",
  customer_email: "customer@example.com",
  metadata: { order_id: "12345" },
  payment_method_types: ["ecocash", "card"],
});

const retrieved = await payonify.checkoutSessions.retrieve("cs_...");
const expired = await payonify.checkoutSessions.expire("cs_..."); // stops it being paid
const sessions = await payonify.checkoutSessions.list({ first: 20, status: "open" });
```

## Payouts

Payouts disburse money from your own mobile money account to your recipients' wallets. Your account must be set up for payouts first: see [Payouts](https://docs.payonify.com/payouts).

```typescript
// Check the recipient's wallet first. An unknown number throws an
// InvalidRequestError with code "recipient_not_found".
const { recipient } = await payonify.payouts.validateRecipient({
  destination: { mobile_money: { ecocash: { mobile_number: "771111111" } } },
});

const payout = await payonify.payouts.create(
  {
    amount: 5000,
    currency: "usd",
    destination: { mobile_money: { ecocash: { mobile_number: "771111111" } } },
    description: "Monthly salary",
    metadata: { employee_id: "12345" },
  },
  { idempotencyKey: "salary-2026-01-12345" },
);

const payouts = await payonify.payouts.list({ first: 20, status: "paid" });
```

## Transfers (Relay)

[Relay](https://docs.payonify.com/relay) lets marketplaces and platforms collect from customers and pay out sellers or service providers with transfers, keeping a commission on each one. Relay must be turned on for your project.

```typescript
// Note: transfer validation takes mobile_money directly, with no destination wrapper.
await payonify.transfers.validateRecipient({
  mobile_money: { ecocash: { mobile_number: "772111111" } },
});

const transfer = await payonify.transfers.create(
  {
    amount: 5000,
    currency: "usd",
    application_fee_amount: 500, // your commission
    destination: { mobile_money: { ecocash: { mobile_number: "772111111" } } },
    description: "Driver payout, trip 8841",
  },
  { idempotencyKey: "trip-8841" },
);

console.log(transfer.net_amount); // what the recipient receives

const { balances } = await payonify.transfers.balance();
const transfers = await payonify.transfers.list({ first: 20, status: "succeeded" });
```

## Reversals

A reversal undoes a settled payout or Relay transfer and returns the money you sent.

```typescript
const reversal = await payonify.reversals.create(
  { transfer: "tr_...", reason: "Paid the wrong seller" }, // or { payout: "po_..." }
  { idempotencyKey: "reverse-trip-8841" },
);

const retrieved = await payonify.reversals.retrieve(reversal.id);
const reversals = await payonify.reversals.list({ first: 20 });
```

## Pagination

Lists are paged with cursors. Pass `first` (the page size) and, for the next page, `after` set to the previous page's `end_cursor`:

```typescript
let after: string | undefined;

do {
  const page = await payonify.charges.list({ first: 100, after });
  for (const charge of page.data) {
    console.log(charge.id);
  }
  after = page.paging.has_next_page ? (page.paging.end_cursor ?? undefined) : undefined;
} while (after);
```

To page backwards, use `last` and `before` with `start_cursor`.

## Errors

Every error is a `PayonifyError`. Errors from the API carry its details:

```typescript
import { InvalidRequestError, PayonifyError } from "payonify";

try {
  await payonify.charges.create({ amount: 0, currency: "usd" /* ... */ });
} catch (error) {
  if (error instanceof InvalidRequestError) {
    console.log(error.message); // "must be greater than 0"
    console.log(error.code); // "parameter_invalid"
    console.log(error.param); // "amount"
    console.log(error.docUrl); // a link to the error in the docs
  } else if (error instanceof PayonifyError) {
    console.log(error.status, error.message, error.requestId);
  }
}
```

| Error | When |
| --- | --- |
| `InvalidRequestError` | 400 or 422: a missing or invalid parameter, or the object can't do that now |
| `AuthenticationError` | 401: the keys are missing, wrong or revoked |
| `PermissionError` | 403: the keys can't do this, for example the project is suspended |
| `NotFoundError` | 404: the object doesn't exist, or belongs to another project |
| `IdempotencyError` | 409: the idempotency key was used with different parameters |
| `RateLimitError` | 429: too many requests (thrown once retries run out) |
| `ApiError` | 5xx: a problem on Payonify's side or with the payment provider |
| `ConnectionError` | Payonify couldn't be reached |
| `TimeoutError` | No response within the timeout (a kind of `ConnectionError`) |

Include `error.requestId` when you contact support.

## Idempotency and Retries

Network problems can leave you unsure whether a request reached Payonify. An **idempotency key** makes a request safe to repeat: send the same key again and Payonify returns the first response instead of charging or paying out twice. Use a key that identifies the operation in your system, such as an order ID:

```typescript
await payonify.payouts.create(params, { idempotencyKey: "salary-2026-01-12345" });
```

The library retries failed requests up to `maxNetworkRetries` times (default 2), waiting a little longer each time: after a dropped connection, a timeout, a rate limit (429) or a server error (500, 502, 503, 504). It always retries reads. It only retries a create, confirm or cancel when you've given it an idempotency key, so a retry can never repeat a payment.

Per-request options:

```typescript
await payonify.charges.retrieve("ch_...");
await payonify.charges.create(params, {
  idempotencyKey: "order-1234",
  timeout: 10_000,
  maxNetworkRetries: 0,
});
```

## TypeScript

The library is written in TypeScript and ships its types. Request and response types are exported by name:

```typescript
import type { Charge, CreateChargeParams, Payout, Transfer } from "payonify";
```

## Versioning

This library follows [semantic versioning](https://semver.org). Until version 1.0, a minor release may include breaking changes, so pin the version you've tested. See the [changelog](CHANGELOG.md).

## Support

- Questions about the API: [team@payonify.com](mailto:team@payonify.com)
- Bugs in this library: [open an issue](https://github.com/payonify/payonify-node/issues)
- Security issues: see [SECURITY.md](SECURITY.md)

## License

[MIT](LICENSE)
