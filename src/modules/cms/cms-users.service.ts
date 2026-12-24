import { CmsSessionRevokeReason } from '@modules/database/entities/cms-session.entity';
import { CMSUser } from '@modules/database/entities/cms-user.entity';
import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants';
import { CMSRole, CMSStatus } from '@shared/enums/cms-enums';
import * as bcrypt from 'bcrypt';
import { EntityManager, Repository } from 'typeorm';
import { CmsActor, CmsAuditService } from './cms-audit.service';
import { cmsError } from './cms-errors';
import { CmsSessionService } from './cms-session.service';

export const CMS_PASSWORD_MIN_LENGTH = 12;
const BCRYPT_COST = 12;

export interface CmsUserView {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: CMSRole;
  status: CMSStatus;
  totpEnabled: boolean;
  lastLogin: Date | null;
  lockedUntil: Date | null;
  createdAt: Date;
}

export interface CreateCmsUserInput {
  email: string;
  firstName: string;
  lastName: string;
  password: string;
  role: CMSRole;
}

export interface UpdateCmsUserInput {
  firstName?: string;
  lastName?: string;
  role?: CMSRole;
  status?: CMSStatus;
  password?: string;
}

/** The only shape a CMS user leaves the service in: no hash, no TOTP material. */
export function toCmsUserView(u: CMSUser): CmsUserView {
  return {
    id: u.id,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    role: u.role,
    status: u.status,
    totpEnabled: !!u.totpEnabledAt,
    lastLogin: u.lastLogin ?? null,
    lockedUntil: u.lockedUntil ?? null,
    createdAt: u.createdAt,
  };
}

export function hashCmsPassword(password: string): Promise<string> {
  if ((password ?? '').length < CMS_PASSWORD_MIN_LENGTH) {
    throw cmsError(
      ErrorCodes.VALIDATION_ERROR,
      HttpStatus.BAD_REQUEST,
      `Password must be at least ${CMS_PASSWORD_MIN_LENGTH} characters`,
    );
  }
  return bcrypt.hash(password, BCRYPT_COST);
}

@Injectable()
export class CmsUsersService {
  constructor(
    @InjectRepository(CMSUser) private readonly users: Repository<CMSUser>,
    private readonly audit: CmsAuditService,
    private readonly sessions: CmsSessionService,
  ) {}

  async list(): Promise<CmsUserView[]> {
    const rows = await this.users.find({ order: { createdAt: 'ASC' } });
    return rows.map(toCmsUserView);
  }

  /** Used by the super-admin API and by the `cms:create-admin` CLI (actor without an id). */
  async create(input: CreateCmsUserInput, actor: CmsActor): Promise<CmsUserView> {
    const email = input.email.trim().toLowerCase();
    const password = await hashCmsPassword(input.password);
    return this.audit.audited(actor, 'cms_user.create', 'cms_user', async (m) => {
      if (await m.getRepository(CMSUser).exist({ where: { email } })) {
        throw cmsError(ErrorCodes.CMS_USER_EXISTS, HttpStatus.CONFLICT);
      }
      const saved = await m.getRepository(CMSUser).save(
        m.getRepository(CMSUser).create({
          email,
          firstName: input.firstName.trim(),
          lastName: input.lastName.trim(),
          password,
          role: input.role,
          status: CMSStatus.ACTIVE,
        }),
      );
      const view = toCmsUserView(saved);
      return { result: view, entityId: saved.id, after: view };
    });
  }

  /**
   * Role, status, name or password. Changing role, status or password ends the account's sessions. A super admin
   * cannot change their own role or status (no accidental self-lockout), and the last active super admin stays.
   */
  async update(id: string, input: UpdateCmsUserInput, actor: CmsActor): Promise<CmsUserView> {
    const isSelf = actor.id === id;
    if (isSelf && (input.role !== undefined || input.status !== undefined)) {
      throw cmsError(ErrorCodes.CMS_SELF_CHANGE_FORBIDDEN, HttpStatus.FORBIDDEN);
    }
    const password = input.password !== undefined ? await hashCmsPassword(input.password) : undefined;

    let endSessions = false;
    const view = await this.audit.audited(actor, 'cms_user.update', 'cms_user', async (m) => {
      const repo = m.getRepository(CMSUser);
      // Lock order: the active super admins (by id) first, then the target. A role/status change always takes the
      // super-admin locks first, so two concurrent demotions queue instead of deadlocking.
      const superAdmins = input.role !== undefined || input.status !== undefined ? await this.lockSuperAdmins(m) : [];
      const user = await this.lockUser(m, id);
      const before = toCmsUserView(user);

      const losesSuperAdmin =
        user.role === CMSRole.SUPER_ADMIN &&
        user.status === CMSStatus.ACTIVE &&
        ((input.role !== undefined && input.role !== CMSRole.SUPER_ADMIN) ||
          (input.status !== undefined && input.status !== CMSStatus.ACTIVE));
      if (losesSuperAdmin && !superAdmins.some((a) => a.id !== id)) {
        throw cmsError(ErrorCodes.CMS_LAST_SUPER_ADMIN, HttpStatus.CONFLICT);
      }

      endSessions =
        (input.role !== undefined && input.role !== user.role) ||
        (input.status !== undefined && input.status !== user.status) ||
        password !== undefined;

      if (input.firstName !== undefined) user.firstName = input.firstName.trim();
      if (input.lastName !== undefined) user.lastName = input.lastName.trim();
      if (input.role !== undefined) user.role = input.role;
      if (input.status !== undefined) user.status = input.status;
      if (password !== undefined) {
        user.password = password;
        user.failedLoginCount = 0;
        user.lockedUntil = null;
      }
      const saved = await repo.save(user);
      const after = toCmsUserView(saved);
      // The audit shows that a password was set, never the password.
      return { result: after, entityId: id, before, after: password ? { ...after, passwordChanged: true } : after };
    });
    if (endSessions) await this.sessions.revokeAllFor(id, CmsSessionRevokeReason.USER_CHANGED);
    return view;
  }

  /** Clears TOTP so the account enrols again at next login (lost phone). Ends its sessions. */
  async resetTotp(id: string, actor: CmsActor): Promise<CmsUserView> {
    if (actor.id === id) throw cmsError(ErrorCodes.CMS_SELF_CHANGE_FORBIDDEN, HttpStatus.FORBIDDEN);
    const view = await this.audit.audited(actor, 'cms_user.reset_totp', 'cms_user', async (m) => {
      const user = await this.lockUser(m, id);
      const before = toCmsUserView(user);
      user.totpSecretEnc = null;
      user.totpEnabledAt = null;
      user.totpLastStep = null;
      user.failedLoginCount = 0;
      user.lockedUntil = null;
      const after = toCmsUserView(await m.getRepository(CMSUser).save(user));
      return { result: after, entityId: id, before, after };
    });
    await this.sessions.revokeAllFor(id, CmsSessionRevokeReason.USER_CHANGED);
    return view;
  }

  private async lockUser(m: EntityManager, id: string): Promise<CMSUser> {
    const user = await m
      .getRepository(CMSUser)
      .createQueryBuilder('u')
      .setLock('pessimistic_write')
      .where('u.id = :id', { id })
      .getOne();
    if (!user) throw cmsError(ErrorCodes.CMS_USER_NOT_FOUND, HttpStatus.NOT_FOUND);
    return user;
  }

  /** Locks every active super admin row (in id order), so two concurrent demotions cannot both see "another one". */
  private lockSuperAdmins(m: EntityManager): Promise<CMSUser[]> {
    return m
      .getRepository(CMSUser)
      .createQueryBuilder('u')
      .setLock('pessimistic_write')
      .where('u.role = :role AND u.status = :status', { role: CMSRole.SUPER_ADMIN, status: CMSStatus.ACTIVE })
      .orderBy('u.id')
      .getMany();
  }
}
