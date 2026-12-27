import type { Network } from './index.js';
export type Level = 'act' | 'look' | 'note';
export type Trigger = 'burst' | 'day' | 'total' | 'newplace';
export interface Rules {
  /** Payments within `minutes` that count as a burst. */ burst?: number;
  minutes?: number;
  /** Percent of a day. */ day?: number;
  /** Percent of the total. */ total?: number;
  /** Days before the end. */ ends?: number;
}
export interface Signal {
  code: string;
  level: Level;
  key: string;
  fresh: boolean;
  text: string;
  /** Seconds, for a burst and a new place. */ at?: number;
  /** About the watcher itself. */ trouble?: boolean;
  id?: number;
  tx?: string;
}
export interface Look {
  time: number;
  frozen: boolean;
  signals: Signal[];
  /** Not reported before by this watcher. */ fresh: Signal[];
  froze: { tx?: string; failed?: string; why: string } | null;
}
export interface Message {
  kind: 'signal' | 'froze' | 'trouble' | 'back';
  level?: Level;
  code?: string;
  text: string;
  tx?: string;
}
export class Watch {
  /** `network` is the object from NETWORKS, not its name. `key` is the guard key and is only needed to freeze. */
  static open(o: {
    vault: string;
    network?: Network;
    key?: string;
    freezeOn?: Trigger[];
    rules?: Rules;
  }): Promise<Watch>;
  look(): Promise<Look>;
  freeze(wait?: number): Promise<{ tx: string }>;
  run(o: { every?: number; tell: (m: Message) => unknown; stop?: { now: boolean } }): Promise<void>;
}
/** A signal as plain values, ready to send. */
export function message(x: Signal): Message;
export function sentence(x: Signal): string;
export function frozeText(f: { tx?: string; failed?: string; why: string }): string;
export function post(url: string, m: Message | Record<string, unknown>): Promise<void>;
