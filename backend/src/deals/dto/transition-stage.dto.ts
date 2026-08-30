import { IsIn } from 'class-validator';
import { DEAL_STAGES, DealStage } from '../schemas/deal.schema';

export class TransitionStageDto {
  @IsIn(DEAL_STAGES)
  stage: DealStage;
}
