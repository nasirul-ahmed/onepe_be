import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'crypto';
import { TEST_ENV } from './setup/test-env';
import { createTestApp } from './support/app';
import { authHeader, loginAs } from './support/auth';
import { clearRedisState, truncateAllTables } from './support/db';

/**
 * M6: GET /wallet/topup/:topupId and GET /wallet/topup/by-order/:gatewayOrderId — the read the checkout UI polls.
 * Uses the demo gateway so the status can be moved through the real webhook path.
 */
describe('Top-up status', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    process.env.PAYMENTS_DEFAULT_GATEWAY = 'demo';
    app = await createTestApp();
  });

  afterAll(async () => {
    await app?.close();
    process.env.PAYMENTS_DEFAULT_GATEWAY = TEST_ENV.PAYMENTS_DEFAULT_GATEWAY;
  });

  beforeEach(async () => {
    await truncateAllTables(app);
    await clearRedisState();
  });

  async function startTopup() {
    const user = await loginAs(app);
    const res = await app.inject({
      method: 'POST',
      url: '/wallet/topup-initiate',
      headers: authHeader(user.accessToken),
      payload: { amount: 500, clientRequestId: randomUUID() },
    });
    expect(res.statusCode).toBe(201);
    return { ...user, order: res.json() as { topupId: string; gatewayOrderId: string } };
  }

  const getStatus = (accessToken: string | undefined, path: string) =>
    app.inject({ method: 'GET', url: path, headers: accessToken ? authHeader(accessToken) : {} });

  it('reports pending, then the webhook-confirmed outcome, by top-up id and by gateway order id', async () => {
    const { accessToken, order } = await startTopup();

    const pending = await getStatus(accessToken, `/wallet/topup/${order.topupId}`);
    expect(pending.statusCode).toBe(200);
    expect(pending.json()).toMatchObject({
      topupId: order.topupId,
      status: 'pending',
      isTerminal: false,
      amount: 50_000,
      currency: 'INR',
      gateway: 'demo',
      gatewayOrderId: order.gatewayOrderId,
    });

    await app.inject({
      method: 'POST',
      url: `/demo/payments/${order.gatewayOrderId}/complete`,
      headers: authHeader(accessToken),
      payload: { outcome: 'success' },
    });

    const byId = await getStatus(accessToken, `/wallet/topup/${order.topupId}`);
    const byOrder = await getStatus(accessToken, `/wallet/topup/by-order/${order.gatewayOrderId}`);
    expect(byId.json()).toMatchObject({ status: 'success', isTerminal: true });
    expect(byOrder.json()).toMatchObject({ topupId: order.topupId, status: 'success', isTerminal: true });
  });

  it("returns 404 for another user's top-up, by either key", async () => {
    const owner = await startTopup();
    const other = await loginAs(app);

    expect((await getStatus(other.accessToken, `/wallet/topup/${owner.order.topupId}`)).statusCode).toBe(404);
    expect(
      (await getStatus(other.accessToken, `/wallet/topup/by-order/${owner.order.gatewayOrderId}`)).statusCode,
    ).toBe(404);
  });

  it('returns 404 for unknown or malformed ids (no 500 from the uuid column)', async () => {
    const { accessToken } = await loginAs(app);

    expect((await getStatus(accessToken, '/wallet/topup/00000000-0000-4000-8000-000000000000')).statusCode).toBe(404);
    expect((await getStatus(accessToken, '/wallet/topup/not-a-uuid')).statusCode).toBe(404);
    expect((await getStatus(accessToken, '/wallet/topup/by-order/demo_missing')).statusCode).toBe(404);
  });

  it('requires authentication', async () => {
    const { order } = await startTopup();

    expect((await getStatus(undefined, `/wallet/topup/${order.topupId}`)).statusCode).toBe(401);
  });
});
