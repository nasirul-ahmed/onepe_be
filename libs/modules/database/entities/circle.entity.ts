import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Plan } from './plan.entity';

@Entity('circles')
export class Circle {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  name: string; // Mumbai, Karnataka, etc.

  @Column({ nullable: true })
  code: string; // Short code for API references

  @Column({ default: true })
  isActive: boolean;

  @OneToMany(() => Plan, (plan) => plan.circle)
  plans: Plan[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
