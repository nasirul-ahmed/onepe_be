import { Column, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';

export enum AppServiceType {
  RECHARGE = 'recharge',
  BILL = 'bill',
  FINANCE = 'finance',
  OTHER = 'other',
}

/** The screens built into the app. A service opens one of these; a new kind of screen needs an app release. */
export const SERVICE_SCREENS = ['mobile_recharge', 'bill_payment'] as const;
export type ServiceScreen = (typeof SERVICE_SCREENS)[number];

@Entity('app_services')
@Unique('UQ_app_services_slug', ['slug'])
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

  /** A name the app has a picture for (components/ServiceIcon.tsx), e.g. "lightbulb". Unknown names get a general one. */
  @Column({ nullable: true })
  icon: string;

  @Column({ default: false })
  isPopular: boolean;

  @Column({ default: 0 })
  priority: number; // ranking order

  @Column({ type: 'varchar', length: 32, default: 'bill_payment' })
  screen: ServiceScreen;

  /** For the bill_payment screen: which `billers` to list. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  billerCategory: string | null;

  /** Only for apps released before `screen` existed. */
  @Column({ nullable: true })
  route: string;

  @Column({ type: 'float', nullable: true })
  discountPercentage: number;

  @Column({ nullable: true })
  discountLabel: string; // "Flat ₹50", "5% cashback"

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, any>;

  @Column({ type: 'text', array: true, nullable: true })
  keywords: string[]; // for search

  /** Off: hidden in the app, and the server refuses new payments for it. */
  @Column({ default: true })
  isActive: boolean;

  @Column({ default: 0 })
  displayOrder: number;
}
