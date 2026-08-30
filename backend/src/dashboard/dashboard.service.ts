import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Deal, DealDocument, DEAL_STAGES } from '../deals/schemas/deal.schema';
import { CurrentUserPayload } from '../auth/current-user.decorator';

@Injectable()
export class DashboardService {
  constructor(@InjectModel(Deal.name) private readonly dealModel: Model<DealDocument>) {}

  async summary(user: CurrentUserPayload) {
    const match: Record<string, unknown> =
      user.role === 'admin' ? {} : { ownerId: new Types.ObjectId(user.userId) };

    const rows = await this.dealModel.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$stage',
          count: { $sum: 1 },
          totalValueCents: { $sum: '$valueCents' },
        },
      },
    ]);

    const byStage: Record<string, { count: number; totalValueCents: number }> = {};
    for (const stage of DEAL_STAGES) {
      byStage[stage] = { count: 0, totalValueCents: 0 };
    }
    for (const row of rows) {
      byStage[row._id] = { count: row.count, totalValueCents: row.totalValueCents };
    }

    const openStages = ['new', 'contacted', 'qualified'] as const;
    const openPipelineValueCents = openStages.reduce(
      (sum, stage) => sum + byStage[stage].totalValueCents,
      0,
    );
    const wonValueCents = byStage.won.totalValueCents;
    const totalDeals = Object.values(byStage).reduce((sum, s) => sum + s.count, 0);

    return {
      byStage,
      totalDeals,
      openPipelineValueCents,
      wonValueCents,
    };
  }
}
