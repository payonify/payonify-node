import { pathId, type HttpClient, type RequestOptions } from "../core/client.js";
import type {
  Amount,
  Currency,
  DateRangeParams,
  ListResponse,
  PaginationParams,
  ReversalStatus,
} from "../core/types.js";

/**
 * A settled payout or Relay transfer that you've undone, returning the money you sent.
 * It has either `payout` or `transfer`, never both.
 */
export interface Reversal {
  id: string;
  object: "reversal";
  /** For a payout, its full amount; for a Relay transfer, what the recipient received. */
  amount: Amount;
  payout?: string;
  transfer?: string;
  status: ReversalStatus;
  reason: string | null;
  reversal_details: Record<string, unknown> | null;
  livemode: boolean | string;
  created: number;
  /** Not included in the response to `create`; retrieve the reversal to see them. */
  failure_code?: string | null;
  failure_message?: string | null;
}

/** Reverse either a payout or a Relay transfer. */
export type CreateReversalParams =
  | { payout: string; transfer?: never; reason?: string }
  | { transfer: string; payout?: never; reason?: string };

export interface ListReversalsParams extends PaginationParams, DateRangeParams {
  status?: ReversalStatus;
  currency?: Currency;
}

export class Reversals {
  constructor(private readonly client: HttpClient) {}

  async create(
    params: CreateReversalParams,
    options?: RequestOptions,
  ): Promise<Reversal> {
    return this.client.request<Reversal>({
      method: "POST",
      options,
      path: "/reversals",
      body: params,
    });
  }

  async retrieve(id: string): Promise<Reversal> {
    return this.client.request<Reversal>({
      method: "GET",
      path: `/reversals/${pathId(id)}`,
    });
  }

  async list(params?: ListReversalsParams): Promise<ListResponse<Reversal>> {
    return this.client.request<ListResponse<Reversal>>({
      method: "GET",
      path: "/reversals",
      query: params,
    });
  }
}
