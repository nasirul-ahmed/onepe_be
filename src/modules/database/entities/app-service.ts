import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export enum AppServiceType {
  RECHARGE = 'recharge',
  BILL = 'bill',
  FINANCE = 'finance',
  OTHER = 'other',
}

@Entity('app_services')
export class AppService {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  name: string; // "Mobile Recharge"

  @Column()
  slug: string; // "mobile-recharge"

  @Column({
    type: 'enum',
    enum: AppServiceType,
  })
  type: AppServiceType;

  @Column()
  category: string; // "recharge", "bill"

  @Column({ nullable: true })
  icon: string; // react or lucide react or custom

  @Column({ default: false })
  isPopular: boolean;

  @Column({ default: 0 })
  priority: number; // ranking order

  @Column({ nullable: true })
  route: string; // "/recharge/mobile"

  @Column({ type: 'float', nullable: true })
  discountPercentage: number;

  @Column({ nullable: true })
  discountLabel: string; // "Flat ₹50", "5% cashback"

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, any>;

  @Column({ type: 'text', array: true, nullable: true })
  keywords: string[]; // for search

  @Column({ default: true })
  isActive: boolean;

  @Column({ default: 0 })
  displayOrder: number;
}
