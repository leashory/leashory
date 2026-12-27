export interface Network {
  chainId: number;
  name: string;
  rpc: string[];
  explorer: string | null;
  factory: string | null;
  block: number | null;
}
export const NETWORKS: Record<'mainnet', Network>;
export type Reason =
  | 'NoSuchLeash'
  | 'NotAgent'
  | 'IsFrozen'
  | 'IsRevoked'
  | 'Ended'
  | 'NotAllowed'
  | 'ZeroAmount'
  | 'OverPayment'
  | 'OverDaily'
  | 'OverTotal'
  | 'NotEnough'
  | 'TransferFailed';
export const REASONS: Record<Reason, string>;
export class LeashError extends Error {
  code: Reason | 'BadInput' | 'Setup' | 'NoGas' | 'FeeTooHigh' | 'Busy' | 'Pending' | 'Network' | 'Failed';
  refused?: boolean;
  tx?: string;
}
export interface Options {
  vault: string;
  key?: string;
  /** Read only, without a key. */ agent?: string;
  leash?: number | string;
  network?: 'mainnet' | Network;
  rpc?: string | string[];
  /** Highest network fee for one payment, in ETH. */ maxFee?: string;
}
export interface Limits {
  vault: string;
  leash: number;
  agent: string;
  asset: 'ETH' | 'USDG';
  canPay: boolean;
  reason: Reason | null;
  why: string | null;
  mostInOnePayment: string;
  perPayment: string;
  leftToday: string;
  perDay: string;
  leftInTotal: string;
  total: string;
  vaultHolds: string;
  recipients: string[];
  ends: string;
  dayRestarts: string;
  agentGas: string;
}
export interface Payment {
  paid: true;
  alreadyPaid?: true;
  tx: string;
  to: string;
  amount: string;
  asset: 'ETH' | 'USDG';
  ref: string | null;
  link: string | null;
}
export class Leash {
  static open(o: Options): Promise<Leash>;
  readonly vault: string;
  readonly id: number;
  readonly agent: string;
  readonly asset: 'ETH' | 'USDG';
  limits(): Promise<Limits>;
  check(p: {
    to: string;
    amount: string;
  }): Promise<{ ok: boolean; reason: Reason | null; why: string | null }>;
  pay(p: { to: string; amount: string; ref?: string; wait?: number }): Promise<Payment>;
  status(
    tx: string
  ): Promise<{
    tx: string;
    state: 'paid' | 'failed' | 'waiting' | 'unknown';
    to?: string;
    amount?: string;
    asset?: string;
    ref?: string | null;
  }>;
  history(o?: {
    limit?: number;
  }): Promise<{ time: string; to: string; amount: string; asset: string; ref: string | null; tx: string }[]>;
}
export function units(text: string, decimals: number, symbol?: string): bigint;
export function text(value: bigint, decimals: number): string;
