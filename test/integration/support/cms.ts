import { CmsUsersService } from '@modules/cms/cms-users.service';
import { base32Decode, timeStep, totpCode } from '@modules/cms/totp';
import { CMSUser } from '@modules/database/entities/cms-user.entity';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { CMSRole } from '@shared/enums/cms-enums';
import { dataSourceOf } from './db';

export const CMS_PASSWORD = 'correct-horse-battery-staple';
export const CMS_REFRESH_COOKIE = 'cmsRefreshToken';

let counter = 0;
export const uniqueCmsEmail = (label = 'admin') => `${label}.${Date.now()}.${++counter}@onepe.test`;

export async function createCmsUser(
  app: NestFastifyApplication,
  role: CMSRole = CMSRole.SUPER_ADMIN,
  email: string = uniqueCmsEmail(role),
): Promise<{ id: string; email: string }> {
  const user = await app
    .get(CmsUsersService)
    .create(
      { email, firstName: 'Test', lastName: role, password: CMS_PASSWORD, role },
      { id: null, email: 'test-setup', ip: null, userAgent: null },
    );
  return { id: user.id, email: user.email };
}

/** A code for the next step this account has not used yet (the server refuses a replayed step). */
export async function nextTotpCode(app: NestFastifyApplication, email: string, secret: string): Promise<string> {
  const row = await dataSourceOf(app).getRepository(CMSUser).findOneByOrFail({ email });
  const last = row.totpLastStep === null ? -1 : Number(row.totpLastStep);
  const step = Math.max(timeStep(), last + 1);
  if (step > timeStep() + 1) throw new Error('TOTP test helper: no unused step inside the window; wait 30 s');
  return totpCode(base32Decode(secret), step);
}

export interface CmsSession {
  email: string;
  accessToken: string;
  refreshToken: string;
  secret: string;
}

/** Keeps each account's TOTP secret across logins within one test process. */
const secrets = new Map<string, string>();

/** The real two-step sign-in over HTTP; enrols TOTP on the first sign-in. */
export async function cmsLogin(
  app: NestFastifyApplication,
  email: string,
  password: string = CMS_PASSWORD,
): Promise<CmsSession> {
  const login = await app.inject({ method: 'POST', url: '/cms/auth/login', payload: { email, password } });
  if (login.statusCode !== 200) throw new Error(`cms login failed: ${login.statusCode} ${login.body}`);
  const { step, challengeToken } = login.json();

  if (step === 'enrol') {
    const enrol = await app.inject({ method: 'POST', url: '/cms/auth/totp/enrol', payload: { challengeToken } });
    if (enrol.statusCode !== 200) throw new Error(`cms enrol failed: ${enrol.statusCode} ${enrol.body}`);
    secrets.set(email, enrol.json().secret);
  }
  const secret = secrets.get(email);
  if (!secret) throw new Error(`no TOTP secret known for ${email}`);

  const verify = await app.inject({
    method: 'POST',
    url: '/cms/auth/totp/verify',
    payload: { challengeToken, code: await nextTotpCode(app, email, secret) },
  });
  if (verify.statusCode !== 200) throw new Error(`cms verify failed: ${verify.statusCode} ${verify.body}`);
  const refresh = verify.cookies.find((c) => c.name === CMS_REFRESH_COOKIE);
  return { email, accessToken: verify.json().accessToken, refreshToken: refresh?.value ?? '', secret };
}

export function forgetCmsSecrets(): void {
  secrets.clear();
}

export const cmsAuth = (s: { accessToken: string }) => ({ authorization: `Bearer ${s.accessToken}` });
