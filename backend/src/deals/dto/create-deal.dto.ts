import { IsInt, IsMongoId, IsString, Min, MinLength } from 'class-validator';

export class CreateDealDto {
  @IsString()
  @MinLength(1)
  title: string;

  @IsMongoId()
  contactId: string;

  @IsInt()
  @Min(0)
  valueCents: number;
}
