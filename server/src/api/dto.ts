import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsDefined, IsIn, IsInt, IsOptional, Matches, Max, Min, ValidateNested,
} from 'class-validator';
import type { Shift } from '../core/metrics.js';
import { PERIODS, type Period } from '../stats.service.js';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export class PeriodQuery {
  @IsOptional() @IsIn(PERIODS) period: Period = 'w';
}

export class ShiftDto {
  @Matches(TIME, { message: 'Время начала: ЧЧ:ММ' }) start: string;
  @Matches(TIME, { message: 'Время конца: ЧЧ:ММ' }) end: string;
  @IsArray() @ArrayMinSize(1, { message: 'Выберите хотя бы один день' }) @ArrayMaxSize(7) @ArrayUnique()
  @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true })
  days: number[];
}

export const toShift = (dto: ShiftDto): Shift => ({
  start: minutes(dto.start), end: minutes(dto.end), days: dto.days.toSorted((a, b) => a - b),
});

export class AddEmployeeDto {
  @IsInt({ message: 'Нужен числовой Telegram ID' }) @Min(1) @Max(Number.MAX_SAFE_INTEGER) id: number;
  @IsDefined() @ValidateNested() @Type(() => ShiftDto) shift: ShiftDto;
}

export class EditEmployeeDto {
  @IsOptional() @ValidateNested() @Type(() => ShiftDto) shift?: ShiftDto;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class EditClientDto {
  @IsBoolean() ignored: boolean;
}
