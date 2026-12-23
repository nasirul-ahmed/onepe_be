/**
 * NODE_ENV values under which dev-only shortcuts (demo payment gateway, fixed dev OTP) may be switched on.
 * An allowlist on purpose: a deployment spelling production as prod, staging or live must not qualify, and
 * NODE_ENV itself defaults to production when unset (config/app/configuration.ts).
 */
export const DEV_ONLY_ENVS: readonly string[] = ['development', 'test'];

export const isDevOnlyEnv = (env: string | undefined): boolean => DEV_ONLY_ENVS.includes(env ?? '');
