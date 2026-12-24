import type { CMSUser } from '@modules/database/entities/cms-user.entity';
import type { FastifyRequest } from 'fastify';
import { CmsActor } from './cms-audit.service';

/** What CmsAuthGuard attaches. Kept off `request.user`, which belongs to customer auth. */
export interface CmsRequest extends FastifyRequest {
  cmsUser?: CMSUser;
  cmsSessionId?: string;
}

export function clientIp(req: FastifyRequest): string | null {
  // request.ip honours Fastify's trustProxy setting; forwarding headers are not read directly.
  return req.ip ?? null;
}

export function userAgent(req: FastifyRequest): string | null {
  const ua = req.headers['user-agent'];
  return typeof ua === 'string' ? ua : null;
}

export function actorFrom(req: CmsRequest): CmsActor {
  return {
    id: req.cmsUser?.id ?? null,
    email: req.cmsUser?.email ?? null,
    role: req.cmsUser?.role,
    ip: clientIp(req),
    userAgent: userAgent(req),
  };
}
