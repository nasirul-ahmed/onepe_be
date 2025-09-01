import { registerAs } from '@nestjs/config';
import * as env from 'env-var';

export const getSecurityConfigFromEnv = () => {
  return {
    // Main security toggle
    enabled: env.get('SECURITY_ENABLED').default('false').asBool(),

    // Rate Limiting (most important for financial APIs)
    rateLimitTtl: env.get('RATE_LIMIT_TTL').default(300).asInt(), // 5 minutes
    globalRateLimitMax: env.get('GLOBAL_RATE_LIMIT_MAX').default(100).asInt(), // Global default
    authRateLimitMax: env.get('AUTH_RATE_LIMIT_MAX').default(5).asInt(),
    walletRateLimitMax: env.get('WALLET_RATE_LIMIT_MAX').default(30).asInt(),

    // User Agent Filtering (prevent automated tools)
    blockedUserAgents: env.get('BLOCKED_USER_AGENTS').default('curl,wget,python-requests,python-urllib').asArray(','),
  };
};

export default registerAs('security', getSecurityConfigFromEnv);
