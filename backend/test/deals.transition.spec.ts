import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { DealsService } from '../src/deals/deals.service';
import { Deal, DealDocument, DealSchema } from '../src/deals/schemas/deal.schema';
import {
  InvalidStageTransitionError,
  StageTransitionConflictError,
} from '../src/deals/errors/deal-transition.errors';
import { startTestDb } from './test-db';

describe('DealsService.transitionStage (centerpiece business logic)', () => {
  let testDb: Awaited<ReturnType<typeof startTestDb>>;
  let moduleRef: TestingModule;
  let dealsService: DealsService;
  let dealModel: Model<DealDocument>;

  const userId = new Types.ObjectId().toString();
  const otherUserId = new Types.ObjectId().toString();
  const contactId = new Types.ObjectId().toString();

  beforeAll(async () => {
    testDb = await startTestDb();

    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(testDb.uri),
        MongooseModule.forFeature([{ name: Deal.name, schema: DealSchema }]),
      ],
      providers: [DealsService],
    }).compile();

    dealsService = moduleRef.get(DealsService);
    dealModel = moduleRef.get(getModelToken(Deal.name));
  });

  afterEach(async () => {
    await testDb.clear();
  });

  afterAll(async () => {
    await moduleRef.close();
    await testDb.stop();
  });

  async function createDeal(stage: 'new' | 'contacted' | 'qualified' | 'won' | 'lost' = 'new') {
    const deal = await dealModel.create({
      title: 'Acme Corp Renewal',
      contactId,
      ownerId: userId,
      valueCents: 500000,
      stage,
      stageHistory: [],
    });
    return deal;
  }

  it('applies a valid transition and atomically appends to stageHistory', async () => {
    const deal = await createDeal('new');

    const updated = await dealsService.transitionStage(deal._id.toString(), 'contacted', userId);

    expect(updated.stage).toBe('contacted');
    expect(updated.stageHistory).toHaveLength(1);
    expect(updated.stageHistory[0]).toMatchObject({
      fromStage: 'new',
      toStage: 'contacted',
    });
    expect(updated.stageHistory[0].changedBy.toString()).toBe(userId);
    expect(updated.stageHistory[0].changedAt).toBeInstanceOf(Date);

    // Re-fetch from the DB independently to be sure the write really
    // persisted (not just returned by the in-memory mongoose document).
    const persisted = await dealModel.findById(deal._id).exec();
    expect(persisted!.stage).toBe('contacted');
    expect(persisted!.stageHistory).toHaveLength(1);
  });

  it('walks the full happy path new -> contacted -> qualified -> won, growing history each step', async () => {
    const deal = await createDeal('new');
    const id = deal._id.toString();

    await dealsService.transitionStage(id, 'contacted', userId);
    await dealsService.transitionStage(id, 'qualified', userId);
    const final = await dealsService.transitionStage(id, 'won', userId);

    expect(final.stage).toBe('won');
    expect(final.stageHistory).toHaveLength(3);
    expect(final.stageHistory.map((h) => h.toStage)).toEqual(['contacted', 'qualified', 'won']);
  });

  it('rejects an illegal forward-skipping transition (new -> won) and leaves the deal unchanged', async () => {
    const deal = await createDeal('new');

    await expect(
      dealsService.transitionStage(deal._id.toString(), 'won', userId),
    ).rejects.toThrow(InvalidStageTransitionError);

    const persisted = await dealModel.findById(deal._id).exec();
    expect(persisted!.stage).toBe('new');
    expect(persisted!.stageHistory).toHaveLength(0);
  });

  it('rejects an illegal backward transition (qualified -> contacted) and leaves the deal unchanged', async () => {
    const deal = await createDeal('qualified');

    await expect(
      dealsService.transitionStage(deal._id.toString(), 'contacted', userId),
    ).rejects.toThrow(InvalidStageTransitionError);

    const persisted = await dealModel.findById(deal._id).exec();
    expect(persisted!.stage).toBe('qualified');
    expect(persisted!.stageHistory).toHaveLength(0);
  });

  it('rejects any transition out of the terminal "won" stage', async () => {
    const deal = await createDeal('won');

    await expect(
      dealsService.transitionStage(deal._id.toString(), 'lost', userId),
    ).rejects.toThrow(InvalidStageTransitionError);
    await expect(
      dealsService.transitionStage(deal._id.toString(), 'contacted', userId),
    ).rejects.toThrow(InvalidStageTransitionError);

    const persisted = await dealModel.findById(deal._id).exec();
    expect(persisted!.stage).toBe('won');
    expect(persisted!.stageHistory).toHaveLength(0);
  });

  it('rejects any transition out of the terminal "lost" stage', async () => {
    const deal = await createDeal('lost');

    await expect(
      dealsService.transitionStage(deal._id.toString(), 'new', userId),
    ).rejects.toThrow(InvalidStageTransitionError);

    const persisted = await dealModel.findById(deal._id).exec();
    expect(persisted!.stage).toBe('lost');
  });

  it('throws NotFoundException for a transition on a deal that does not exist', async () => {
    const fakeId = new Types.ObjectId().toString();
    await expect(dealsService.transitionStage(fakeId, 'contacted', userId)).rejects.toThrow();
  });

  it('CONCURRENCY: two simultaneous transitions to different target stages - exactly one wins, deal ends in a single consistent state', async () => {
    const deal = await createDeal('contacted');
    const id = deal._id.toString();

    // Fire both concurrently - neither awaits the other before starting.
    const results = await Promise.allSettled([
      dealsService.transitionStage(id, 'qualified', userId),
      dealsService.transitionStage(id, 'lost', otherUserId),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    // Exactly one of the two racing requests must win.
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    // The loser must fail with our typed conflict error, not something
    // generic/silent.
    const rejection = rejected[0] as PromiseRejectedResult;
    expect(rejection.reason).toBeInstanceOf(StageTransitionConflictError);

    // The deal must land in exactly the winner's target stage - not a
    // corrupted mix, not the loser's stage.
    const winnerStage = (fulfilled[0] as PromiseFulfilledResult<DealDocument>).value.stage;
    expect(['qualified', 'lost']).toContain(winnerStage);

    const persisted = await dealModel.findById(id).exec();
    expect(persisted!.stage).toBe(winnerStage);

    // Only ONE history entry was appended - the loser's write never
    // touched the document at all (no partial/duplicate append).
    expect(persisted!.stageHistory).toHaveLength(1);
    expect(persisted!.stageHistory[0].toStage).toBe(winnerStage);
  });

  it('CONCURRENCY: repeated race trials never produce more than one winner or a corrupted history length', async () => {
    // Run the race a handful of times with fresh deals to gain confidence
    // this isn't a coincidental pass.
    for (let i = 0; i < 5; i++) {
      const deal = await createDeal('new');
      const id = deal._id.toString();

      const results = await Promise.allSettled([
        dealsService.transitionStage(id, 'contacted', userId),
        dealsService.transitionStage(id, 'contacted', otherUserId),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      expect(fulfilled).toHaveLength(1);

      const persisted = await dealModel.findById(id).exec();
      expect(persisted!.stage).toBe('contacted');
      expect(persisted!.stageHistory).toHaveLength(1);
    }
  });
});
