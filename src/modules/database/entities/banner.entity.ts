import { BannerPosition } from '@shared/enums/banner.enum';
import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
export interface BannerStats {
  impressions: number;
  clicks: number;
  ctr: number;
}

@Index(['position', 'isActive', 'priority'])
@Entity('app_banners')
export class Banner {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // Controlled identifier (will replace with enum later at FE side)
  @Column()
  component: string;

  // versioning
  @Column({ default: 1 })
  version: number;

  @Column({ type: 'enum', enum: BannerPosition, default: BannerPosition.TOP })
  position: BannerPosition;

  @Column({ default: true })
  isActive: boolean;

  @Column({ default: 0 })
  priority: number;

  @Column({ type: 'jsonb', default: { impressions: 0, clicks: 0, ctr: 0 } })
  stats: BannerStats;

  // Controlled JSON contract
  @Column({ type: 'jsonb', default: {} })
  data: {
    props: Record<string, unknown>; // strictly validated later
    styles?: Record<string, string>; // bounded
    events?: Array<{
      type: string;
      action: string;
      metadata?: Record<string, unknown>;
    }>;
  };

  recordImpression(): void {
    this.stats.impressions += 1;
    this.calculateCTR();
  }

  recordClick(): void {
    this.stats.clicks += 1;
    this.calculateCTR();
  }

  private calculateCTR(): void {
    if (this.stats.impressions > 0) {
      // Keep it to 2 decimal places
      this.stats.ctr = Number(((this.stats.clicks / this.stats.impressions) * 100).toFixed(2));
    } else {
      this.stats.ctr = 0;
    }
  }
}
