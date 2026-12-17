import { Module } from '@nestjs/common';
import { RadarService } from './radar.service';

@Module({ providers: [RadarService], exports: [RadarService] })
export class RadarModule {}
