import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, CurrentUserPayload } from '../auth/current-user.decorator';
import { DealsService } from './deals.service';
import { CreateDealDto } from './dto/create-deal.dto';
import { UpdateDealDto } from './dto/update-deal.dto';
import { TransitionStageDto } from './dto/transition-stage.dto';
import { DealStage } from './schemas/deal.schema';

@UseGuards(JwtAuthGuard)
@Controller('deals')
export class DealsController {
  constructor(private readonly dealsService: DealsService) {}

  @Post()
  create(@Body() dto: CreateDealDto, @CurrentUser() user: CurrentUserPayload) {
    return this.dealsService.create(dto, user);
  }

  @Get()
  findAll(@CurrentUser() user: CurrentUserPayload, @Query('stage') stage?: DealStage) {
    return this.dealsService.findAll(user, stage);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: CurrentUserPayload) {
    return this.dealsService.findOneScoped(id, user);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateDealDto,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    return this.dealsService.update(id, dto, user);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: CurrentUserPayload) {
    return this.dealsService.remove(id, user);
  }

  @Post(':id/transition')
  async transition(
    @Param('id') id: string,
    @Body() dto: TransitionStageDto,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    // Authorize (throws 404/403) before attempting the transition itself.
    await this.dealsService.findOneScoped(id, user);
    return this.dealsService.transitionStage(id, dto.stage, user.userId);
  }
}
