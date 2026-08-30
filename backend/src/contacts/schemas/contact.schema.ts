import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema, Types } from 'mongoose';

export type ContactDocument = Contact & Document;

@Schema({ timestamps: true })
export class Contact {
  _id: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ trim: true, lowercase: true })
  email?: string;

  @Prop({ trim: true })
  phone?: string;

  @Prop({ trim: true })
  company?: string;

  // NOTE: schema `type:` must be mongoose.Schema.Types.ObjectId (the
  // SchemaType class), NOT mongoose.Types.ObjectId (the value-casting
  // class) - they are different classes despite the confusingly similar
  // names, and using the wrong one silently falls back to a Mixed type
  // (no casting, no ref population, values stored as whatever JS type
  // was passed in).
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  ownerId: Types.ObjectId;
}

export const ContactSchema = SchemaFactory.createForClass(Contact);
