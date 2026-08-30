import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema, Types } from 'mongoose';

export type DealStage = 'new' | 'contacted' | 'qualified' | 'won' | 'lost';

export const DEAL_STAGES: DealStage[] = ['new', 'contacted', 'qualified', 'won', 'lost'];

export type DealDocument = Deal & Document;

@Schema({ _id: false })
export class StageHistoryEntry {
  @Prop({ required: true, enum: DEAL_STAGES })
  fromStage: DealStage;

  @Prop({ required: true, enum: DEAL_STAGES })
  toStage: DealStage;

  // See the NOTE in contacts/schemas/contact.schema.ts - schema `type:`
  // must be mongoose.Schema.Types.ObjectId, not mongoose.Types.ObjectId.
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  changedBy: Types.ObjectId;

  @Prop({ required: true })
  changedAt: Date;
}

export const StageHistoryEntrySchema = SchemaFactory.createForClass(StageHistoryEntry);

@Schema({ timestamps: true })
export class Deal {
  _id: Types.ObjectId;

  @Prop({ required: true, trim: true })
  title: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Contact', required: true })
  contactId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  ownerId: Types.ObjectId;

  @Prop({ required: true, min: 0, default: 0 })
  valueCents: number;

  @Prop({ required: true, enum: DEAL_STAGES, default: 'new' })
  stage: DealStage;

  @Prop({ type: [StageHistoryEntrySchema], default: [] })
  stageHistory: StageHistoryEntry[];
}

export const DealSchema = SchemaFactory.createForClass(Deal);
