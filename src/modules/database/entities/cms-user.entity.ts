import { CMSAuthMethod, CMSRole, CMSStatus } from '@shared/enums/cms-enums';
import { Exclude } from 'class-transformer';
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * A CMS (admin) account, Phase B. Separate from customer `users`: email + password + TOTP, its own sessions
 * (`cms_sessions`) and tokens (`aud: cms`).
 *
 * The password is hashed by CmsUsersService before it reaches this entity. There is deliberately no
 * @BeforeInsert/@BeforeUpdate hashing hook: the old one re-hashed the stored hash on every save, so the
 * first unrelated update (e.g. lastLogin) made the password unusable.
 */
@Entity('cms_users')
export class CMSUser {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  firstName: string;

  @Column()
  lastName: string;

  /** Stored lower-cased (CmsUsersService), so the unique index is effectively case-insensitive. */
  @Index({ unique: true })
  @Column()
  email: string;

  @Exclude()
  @Column()
  password: string;

  @Column({ type: 'enum', enum: CMSRole, default: CMSRole.ADMIN })
  role: CMSRole;

  @Column({ type: 'enum', enum: CMSStatus, default: CMSStatus.ACTIVE })
  status: CMSStatus;

  @Column({ type: 'enum', enum: CMSAuthMethod, default: CMSAuthMethod.EMAIL })
  authMethod: CMSAuthMethod;

  @Column({ default: true })
  emailVerified: boolean;

  @Column({ type: 'timestamp', nullable: true })
  lastLogin: Date;

  /** TOTP secret, AES-256-GCM encrypted with CMS_TOTP_KEY (see secret-box.ts). Set at enrolment start. */
  @Exclude()
  @Column({ type: 'text', nullable: true })
  totpSecretEnc: string | null;

  /** Null until the first code is confirmed; login requires enrolment to finish first. */
  @Column({ type: 'timestamptz', nullable: true })
  totpEnabledAt: Date | null;

  /** Last accepted 30 s time step: a code is accepted once, never replayed within its window. */
  @Exclude()
  @Column({ type: 'bigint', nullable: true })
  totpLastStep: string | null;

  /** Consecutive wrong passwords or codes; reset on a successful login. */
  @Column({ type: 'int', default: 0 })
  failedLoginCount: number;

  @Column({ type: 'timestamptz', nullable: true })
  lockedUntil: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
