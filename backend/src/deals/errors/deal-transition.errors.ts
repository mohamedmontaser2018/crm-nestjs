import { HttpException, HttpStatus } from '@nestjs/common';
import { DealStage } from '../schemas/deal.schema';

/**
 * Thrown when a requested stage transition is not a legal move in the
 * pipeline state machine (e.g. `new` -> `won` directly, or any move out of
 * a terminal stage like `won`/`lost`). This is a client error - the deal
 * itself is left completely unchanged.
 */
export class InvalidStageTransitionError extends HttpException {
  constructor(public readonly fromStage: DealStage, public readonly toStage: DealStage) {
    super(
      {
        statusCode: HttpStatus.CONFLICT,
        error: 'InvalidStageTransition',
        message: `Cannot transition deal from "${fromStage}" to "${toStage}"`,
      },
      HttpStatus.CONFLICT,
    );
  }
}

/**
 * Thrown when the state-machine check passed (the target stage was legal
 * for the stage we read), but by the time our atomic conditional update
 * reached MongoDB, another request had already moved the deal to a
 * different stage first. This is the "loser" of a concurrent transition
 * race - the write did not happen, the deal is untouched by this request.
 */
export class StageTransitionConflictError extends HttpException {
  constructor(public readonly dealId: string, public readonly expectedStage: DealStage, public readonly toStage: DealStage) {
    super(
      {
        statusCode: HttpStatus.CONFLICT,
        error: 'StageTransitionConflict',
        message: `Deal ${dealId} was not in stage "${expectedStage}" anymore when the transition to "${toStage}" was applied - it was changed concurrently by another request. Reload and try again.`,
      },
      HttpStatus.CONFLICT,
    );
  }
}
