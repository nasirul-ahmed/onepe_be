import { CacheService } from '@modules/cache/cache.service';
import { Injectable } from '@nestjs/common';
import { ISession } from '@shared/interfaces/ISession';

const SESSION_SCAN_COUNT = 1000;

@Injectable()
export class SessionService {
  constructor(private readonly cache: CacheService) {}

  private getSessionKey(userId: string, sessionId: string): string {
    return `session:${userId}:${sessionId}`;
  }

  async create(session: ISession, ttl: number): Promise<void> {
    await this.cache.setCache({
      key: this.getSessionKey(session.userId, session.sessionId),
      data: session,
      expire: ttl,
    });
  }

  async get(userId: string, sessionId: string): Promise<ISession | null> {
    return this.cache.getCache<ISession>(this.getSessionKey(userId, sessionId));
  }

  // SCAN walks the whole keyspace whatever the pattern; COUNT sets keys per round trip. Called on every
  // OTP login, so keep it large. A per-user session SET would make this O(sessions) (docs/todos.md).
  async getAllActiveSessions(userId: string): Promise<ISession[]> {
    return this.cache.getByPattern<ISession>(`session:${userId}:*`, SESSION_SCAN_COUNT);
  }

  async revoke(userId: string, sessionId: string): Promise<void> {
    await this.cache.delCache(this.getSessionKey(userId, sessionId));
  }

  async revokeAll(userId: string): Promise<void> {
    // This requires a pattern delete in Redis: session:userId:*
    const pattern = `session:${userId}:*`;
    await this.cache.deleteByPattern(pattern, SESSION_SCAN_COUNT);
  }
}
