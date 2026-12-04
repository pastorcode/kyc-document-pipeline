import { Controller, Get, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'path';
import { ENTITIES } from './cases/entities';
import { CasesService } from './cases/cases.service';
import { CasesController } from './cases/cases.controller';
import { EXTRACTOR } from './extraction/schemas';
import { createExtractor } from './extraction/extractor.factory';

@Controller('health')
class HealthController {
  @Get() health() { return { status: 'ok', extractor: process.env.EXTRACTOR ?? 'mock' }; }
}

const db = () =>
  process.env.DB_TYPE === 'postgres'
    ? { type: 'postgres' as const, url: process.env.DATABASE_URL }
    : { type: 'sqljs' as const, ...(process.env.DB_PATH && process.env.DB_PATH !== ':memory:' ? { location: process.env.DB_PATH, autoSave: true } : {}) };

@Module({
  imports: [
    TypeOrmModule.forRoot({ ...db(), entities: ENTITIES, synchronize: true }),
    TypeOrmModule.forFeature(ENTITIES),
    ServeStaticModule.forRoot({ rootPath: join(process.cwd(), 'public'), serveRoot: '/console' }),
  ],
  controllers: [CasesController, HealthController],
  providers: [CasesService, { provide: EXTRACTOR, useFactory: createExtractor }],
})
export class AppModule {}
