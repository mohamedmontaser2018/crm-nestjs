import { IsInt, IsMongoId, IsOptional, IsString, Min, MinLength } from 'class-validator';

export class UpdateDealDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  title?: string;

  @IsOptional()
  @IsMongoId()
  contactId?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  valueCents?: number;
}
