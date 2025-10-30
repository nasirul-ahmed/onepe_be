import { CMSAuthMethod, CMSRole, CMSStatus } from '@shared/enums/cms-enums';
import * as bcrypt from 'bcrypt';
import { Exclude } from 'class-transformer';
import {
  BeforeInsert,
  BeforeUpdate,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('cms_users')
export class CMSUser {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  firstName: string;

  @Column()
  lastName: string;

  @Index({ unique: true })
  @Column()
  email: string;

  @Exclude()
  @Column()
  password: string;

  @Column({
    type: 'enum',
    enum: CMSRole,
    default: CMSRole.ADMIN,
  })
  role: CMSRole;

  @Column({
    type: 'enum',
    enum: CMSStatus,
    default: CMSStatus.ACTIVE,
  })
  status: CMSStatus;

  @Column({
    type: 'enum',
    enum: CMSAuthMethod,
    default: CMSAuthMethod.EMAIL,
  })
  authMethod: CMSAuthMethod;

  @Column({ default: true })
  emailVerified: boolean;

  @Column({ type: 'timestamp', nullable: true })
  lastLogin: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  // Hash password before saving
  @BeforeInsert()
  @BeforeUpdate()
  async hashPassword() {
    if (this.password) {
      this.password = await bcrypt.hash(this.password, 10);
    }
  }

  // Helper method to get full name
  get fullName(): string {
    return `${this.firstName} ${this.lastName}`.trim();
  }
}
