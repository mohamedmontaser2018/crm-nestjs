import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Contact, ContactDocument } from './schemas/contact.schema';
import { CreateContactDto } from './dto/create-contact.dto';
import { UpdateContactDto } from './dto/update-contact.dto';
import { CurrentUserPayload } from '../auth/current-user.decorator';

@Injectable()
export class ContactsService {
  constructor(
    @InjectModel(Contact.name) private readonly contactModel: Model<ContactDocument>,
  ) {}

  create(dto: CreateContactDto, user: CurrentUserPayload) {
    return this.contactModel.create({ ...dto, ownerId: user.userId });
  }

  findAll(user: CurrentUserPayload) {
    const filter = user.role === 'admin' ? {} : { ownerId: user.userId };
    return this.contactModel.find(filter).sort({ createdAt: -1 }).exec();
  }

  async findOneScoped(id: string, user: CurrentUserPayload) {
    const contact = await this.contactModel.findById(id).exec();
    if (!contact) {
      throw new NotFoundException('Contact not found');
    }
    if (user.role !== 'admin' && contact.ownerId.toString() !== user.userId) {
      throw new ForbiddenException('You do not have access to this contact');
    }
    return contact;
  }

  async update(id: string, dto: UpdateContactDto, user: CurrentUserPayload) {
    const contact = await this.findOneScoped(id, user);
    Object.assign(contact, dto);
    await contact.save();
    return contact;
  }

  async remove(id: string, user: CurrentUserPayload) {
    const contact = await this.findOneScoped(id, user);
    await contact.deleteOne();
    return { deleted: true };
  }
}
