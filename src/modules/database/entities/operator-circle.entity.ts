import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('operator_circles')
@Index(['operatorId', 'circleId'], { unique: true })
export class OperatorCircle {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // Your internal codes
  @Column()
  operatorId: string; // JIO | AIRTEL | VI | BSNL

  @Column()
  operatorName: string; // Reliance Jio | Bharti Airtel

  @Column()
  circleId: string; // MAHARASHTRA | DELHI

  @Column()
  circleName: string; // Maharashtra | Delhi

  /* 3rd party provider codes (can differ per provider)
    {
      "PLANS_API":    { "operatorId": 304, "circleId": 7 },
      "RECHARGE_API": { "operatorId": 11,  "circleId": 3 }
    }

    When you add a new 3rd party — just add a new key here.
    No schema change, no code deploy.
  */
  @Column({ type: 'jsonb', default: {} })
  providerIds: Record<string, { operatorId: number; circleId: number }>;

  @Column({ default: true })
  isActive: boolean; // disable a combo without deleting

  @Column({ default: true })
  syncEnabled: boolean; // exclude from monthly plan sync if needed

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
