import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsArray, IsIn, IsObject, IsOptional, IsString, IsUUID, Matches, MaxLength, ValidateNested } from 'class-validator';
import { OperatorGuard } from '../common/auth';
import { CasesService } from './cases.service';

class ApplicantDto {
  @IsIn(['individual', 'business']) type: 'individual' | 'business';
  @IsString() @MaxLength(150) fullName: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) dateOfBirth?: string;
  @IsString() @MaxLength(300) address: string;
  @IsOptional() @IsString() @MaxLength(200) businessName?: string;
}
class DocumentDto {
  @IsIn(['national_id', 'utility_bill', 'cac_certificate']) docType: any;
  @IsIn(['text/plain', 'image/png', 'image/jpeg', 'application/pdf']) mimeType: any;
  @IsString() content: string;
}
class CorrectionDto {
  @IsUUID() documentId: string;
  @IsObject() fields: Record<string, string>;
}
class ReviewDto {
  @IsIn(['approve', 'decline']) decision: 'approve' | 'decline';
  @IsString() @MaxLength(1000) note: string;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => CorrectionDto) corrections?: CorrectionDto[];
}

@Controller()
@UseGuards(OperatorGuard)
export class CasesController {
  constructor(private readonly svc: CasesService) {}

  @Post('cases') create(@Body() dto: ApplicantDto) { return this.svc.create(dto); }
  @Get('cases/:id') get(@Param('id', ParseUUIDPipe) id: string) { return this.svc.get(id); }
  @Post('cases/:id/documents') add(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DocumentDto) { return this.svc.addDocument(id, dto); }
  @Get('review-queue') queue() { return this.svc.queue(); }
  @Post('cases/:id/review') review(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewDto, @Req() req: any) {
    return this.svc.review(id, req.operator, dto.decision, dto.note, dto.corrections);
  }
  @Get('metrics') metrics() { return this.svc.metrics(); }
}
