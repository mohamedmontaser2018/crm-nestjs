import { DealStage } from './schemas/deal.schema';

/**
 * The pipeline state machine. Keys are the "from" stage, values are the
 * set of legal "to" stages. An empty array means the stage is terminal -
 * no further transitions are allowed out of it.
 *
 * new -> contacted -> qualified -> won
 *                              \-> lost
 * (a deal can also be marked lost directly from `new` or `contacted` -
 * that's a normal real-world outcome - but it can never skip stages
 * forward, e.g. new -> qualified or new -> won.)
 */
export const ALLOWED_TRANSITIONS: Record<DealStage, DealStage[]> = {
  new: ['contacted', 'lost'],
  contacted: ['qualified', 'lost'],
  qualified: ['won', 'lost'],
  won: [],
  lost: [],
};

export function isTransitionAllowed(from: DealStage, to: DealStage): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isTerminalStage(stage: DealStage): boolean {
  return ALLOWED_TRANSITIONS[stage].length === 0;
}
