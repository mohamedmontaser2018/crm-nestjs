import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Deal, DealDocument, DealStage } from './schemas/deal.schema';
import { CreateDealDto } from './dto/create-deal.dto';
import { UpdateDealDto } from './dto/update-deal.dto';
import { CurrentUserPayload } from '../auth/current-user.decorator';
import { isTransitionAllowed } from './deals.state-machine';
import {
  InvalidStageTransitionError,
  StageTransitionConflictError,
} from './errors/deal-transition.errors';

@Injectable()
export class DealsService {
  constructor(@InjectModel(Deal.name) private readonly dealModel: Model<DealDocument>) {}

  create(dto: CreateDealDto, user: CurrentUserPayload) {
    return this.dealModel.create({
      ...dto,
      ownerId: user.userId,
      stage: 'new',
      stageHistory: [],
    });
  }

  findAll(user: CurrentUserPayload, stage?: DealStage) {
    const filter: Record<string, unknown> = user.role === 'admin' ? {} : { ownerId: user.userId };
    if (stage) {
      filter.stage = stage;
    }
    return this.dealModel.find(filter).sort({ createdAt: -1 }).exec();
  }

  async findOneScoped(id: string, user: CurrentUserPayload) {
    const deal = await this.dealModel.findById(id).exec();
    if (!deal) {
      throw new NotFoundException('Deal not found');
    }
    if (user.role !== 'admin' && deal.ownerId.toString() !== user.userId) {
      throw new ForbiddenException('You do not have access to this deal');
    }
    return deal;
  }

  async update(id: string, dto: UpdateDealDto, user: CurrentUserPayload) {
    const deal = await this.findOneScoped(id, user);
    Object.assign(deal, dto);
    await deal.save();
    return deal;
  }

  async remove(id: string, user: CurrentUserPayload) {
    await this.findOneScoped(id, user);
    await this.dealModel.deleteOne({ _id: id }).exec();
    return { deleted: true };
  }

  /**
   * The centerpiece of this service: moves a deal to a new pipeline stage.
   *
   * Two correctness properties matter here, both load-bearing:
   *
   * 1. LEGALITY: only specific stage transitions are allowed (see
   *    deals.state-machine.ts). An illegal transition (skipping stages,
   *    or moving out of a terminal `won`/`lost` deal) throws
   *    InvalidStageTransitionError (HTTP 409) and leaves the deal
   *    completely untouched - no partial write.
   *
   * 2. CONCURRENCY SAFETY: if two requests race to transition the SAME
   *    deal to two DIFFERENT stages at the same time, only one may win.
   *    We do NOT "read the deal, then separately write the new stage and
   *    push history" - that's a read-then-write race where the second
   *    writer could clobber the first's change or interleave badly.
   *    Instead the stage change and the history append happen in a
   *    SINGLE atomic `findOneAndUpdate` whose filter includes the stage
   *    we expect the deal to still be in (`{ _id, stage: fromStage }`).
   *    MongoDB serializes writes per-document, so only one of the two
   *    concurrent conditional updates can match and apply; the other
   *    finds zero matching documents (the stage has already moved) and
   *    we surface that as StageTransitionConflictError (HTTP 409) rather
   *    than silently overwriting the winner's change. This is the same
   *    "guarded update, check the match count" pattern used by
   *    quickcart-nextjs's checkout() for the last-unit-of-stock race.
   */
  async transitionStage(
    dealId: string,
    newStage: DealStage,
    userId: string,
  ): Promise<DealDocument> {
    if (!Types.ObjectId.isValid(dealId)) {
      throw new NotFoundException('Deal not found');
    }

    const deal = await this.dealModel.findById(dealId).exec();
    if (!deal) {
      throw new NotFoundException('Deal not found');
    }

    const fromStage = deal.stage;
    if (!isTransitionAllowed(fromStage, newStage)) {
      throw new InvalidStageTransitionError(fromStage, newStage);
    }

    const updated = await this.dealModel
      .findOneAndUpdate(
        { _id: dealId, stage: fromStage },
        {
          $set: { stage: newStage },
          $push: {
            stageHistory: {
              fromStage,
              toStage: newStage,
              changedBy: new Types.ObjectId(userId),
              changedAt: new Date(),
            },
          },
        },
        { new: true },
      )
      .exec();

    if (!updated) {
      // Lost the race: another request already moved this deal out of
      // `fromStage` between our read and our conditional write.
      throw new StageTransitionConflictError(dealId, fromStage, newStage);
    }

    return updated;
  }
}
