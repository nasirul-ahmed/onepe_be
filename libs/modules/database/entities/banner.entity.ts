import { BannerEventType, BannerPosition, BannerType } from '@shared/enums/banner.enum';
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('app_banners')
export class Banner {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column({
    type: 'enum',
    enum: BannerType,
    default: BannerType.MIXED,
  })
  type: BannerType;

  @Column({
    type: 'enum',
    enum: BannerPosition,
    default: BannerPosition.TOP,
  })
  position: BannerPosition;

  @Column({ nullable: true })
  imageUrl: string;

  @Column({ nullable: true })
  videoUrl: string;

  @Column({ nullable: true })
  header: string;

  @Column({ nullable: true })
  body: string;

  @Column({ nullable: true })
  middleText: string;

  @Column({ nullable: true })
  ctaText: string;

  @Column({ nullable: true })
  ctaUrl: string;

  @Column({ nullable: true })
  backgroundColor: string;

  @Column({ nullable: true })
  textColor: string;

  @Column({ nullable: true })
  fontFamily: string;

  @Column({ nullable: true })
  fontSize: string;

  @Column({ nullable: true })
  fontWeight: string;

  @Column({ nullable: true })
  borderRadius: string;

  @Column({ nullable: true })
  borderColor: string;

  @Column({ nullable: true })
  borderWidth: string;

  @Column({ type: 'json', nullable: true })
  styles: any; // For additional CSS styles

  @Column({ type: 'json', nullable: true })
  events: Array<{
    type: BannerEventType;
    action: string; // URL to navigate to, or function name
    metadata?: any;
  }>;

  @Column({ default: true })
  isActive: boolean;

  @Column({ default: 0 })
  priority: number;

  @Column({ nullable: true })
  startDate: Date;

  @Column({ nullable: true })
  endDate: Date;

  @Column({ default: 0 })
  impressions: number;

  @Column({ default: 0 })
  clicks: number;

  @Column({ type: 'decimal', precision: 5, scale: 2, default: 0 })
  ctr: number; // Click-through rate

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @Column({ nullable: true })
  createdBy: string;

  @Column({ nullable: true })
  updatedBy: string;

  // Helper method to check if banner is currently active
  isCurrentlyActive(): boolean {
    if (!this.isActive) return false;

    const now = new Date();
    if (this.startDate && now < this.startDate) return false;
    if (this.endDate && now > this.endDate) return false;

    return true;
  }

  // Method to record an impression
  recordImpression(): void {
    this.impressions += 1;
    this.calculateCTR();
  }

  // Method to record a click
  recordClick(): void {
    this.clicks += 1;
    this.calculateCTR();
  }

  // Calculate CTR
  private calculateCTR(): void {
    if (this.impressions > 0) {
      this.ctr = (this.clicks / this.impressions) * 100;
    }
  }
}
