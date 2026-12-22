// Jest `setupFiles` entry: runs in every test file before any app module is imported,
// so the config factories (`registerAs`) read the test environment.
import { applyTestEnv, assertSafeTestTarget } from './test-env';

applyTestEnv();
assertSafeTestTarget();
