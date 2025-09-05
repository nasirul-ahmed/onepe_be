import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { PaymentsModule } from 'src/modules/payments/payments.module';
import { DemoPaymentProvider } from 'src/modules/payments/providers/demo.provider';
import request from 'supertest';

describe('PaymentsController (e2e)', () => {
  let app: INestApplication;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  let demoProvider: DemoPaymentProvider;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [PaymentsModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    demoProvider = moduleFixture.get<DemoPaymentProvider>(DemoPaymentProvider);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  describe('/payments (POST)', () => {
    it('should create a demo payment', () => {
      const createPaymentDto = {
        transactionId: 'test-transaction-123',
        userId: 'user-123',
        amount: 1000,
        gateway: PaymentGateway.DEMO,
        currency: 'INR',
        description: 'Test e2e payment',
      };

      return request(app.getHttpServer())
        .post('/payments')
        .send(createPaymentDto)
        .expect(201)
        .expect((res) => {
          expect(res.body.gatewayPaymentId).toBeDefined();
          expect(res.body.amount).toBe(1000);
          expect(res.body.gateway).toBe(PaymentGateway.DEMO);
        });
    });

    it('should handle invalid payment data', () => {
      const invalidPaymentDto = {
        // Missing required fields
        amount: -100, // Invalid amount
        gateway: 'INVALID_GATEWAY',
      };

      return request(app.getHttpServer()).post('/payments').send(invalidPaymentDto).expect(400);
    });
  });

  describe('/payments/:id (GET)', () => {
    it('should get payment by id', async () => {
      // First create a payment
      const createPaymentDto = {
        transactionId: 'test-transaction-get',
        userId: 'user-123',
        amount: 1500,
        gateway: PaymentGateway.DEMO,
        currency: 'INR',
        description: 'Test get payment',
      };

      const createResponse = await request(app.getHttpServer()).post('/payments').send(createPaymentDto).expect(201);

      const paymentId = createResponse.body.id;

      return request(app.getHttpServer())
        .get(`/payments/${paymentId}`)
        .expect(200)
        .expect((res) => {
          expect(res.body.id).toBe(paymentId);
          expect(res.body.amount).toBe(1500);
          expect(res.body.gateway).toBe(PaymentGateway.DEMO);
        });
    });

    it('should return 404 for non-existent payment', () => {
      return request(app.getHttpServer()).get('/payments/non-existent-id').expect(404);
    });
  });

  describe('/payments/:id/verify (POST)', () => {
    it('should verify a demo payment', async () => {
      // First create a payment
      const createPaymentDto = {
        transactionId: 'test-transaction-verify',
        userId: 'user-123',
        amount: 2000,
        gateway: PaymentGateway.DEMO,
        currency: 'INR',
        description: 'Test verify payment',
      };

      const createResponse = await request(app.getHttpServer()).post('/payments').send(createPaymentDto).expect(201);

      const paymentId = createResponse.body.id;

      return request(app.getHttpServer())
        .post(`/payments/${paymentId}/verify`)
        .expect(200)
        .expect((res) => {
          expect(res.body.verified).toBeDefined();
          expect(res.body.gatewayData).toBeDefined();
        });
    });
  });

  describe('/payments/:id/refund (POST)', () => {
    it('should process a refund', async () => {
      // Mock successful payment first
      jest.spyOn(Math, 'random').mockReturnValue(0.1); // Force success

      const createPaymentDto = {
        transactionId: 'test-transaction-refund',
        userId: 'user-123',
        amount: 3000,
        gateway: PaymentGateway.DEMO,
        currency: 'INR',
        description: 'Test refund payment',
      };

      const createResponse = await request(app.getHttpServer()).post('/payments').send(createPaymentDto).expect(201);

      const paymentId = createResponse.body.id;

      const refundDto = {
        amount: 1500,
        reason: 'Test refund',
      };

      return request(app.getHttpServer())
        .post(`/payments/${paymentId}/refund`)
        .send(refundDto)
        .expect(200)
        .expect((res) => {
          expect(res.body.refundId).toBeDefined();
          expect(res.body.amount).toBe(1500);
        });
    });
  });

  describe('Demo Provider Endpoints', () => {
    describe('/payments/demo/stats (GET)', () => {
      it('should get demo statistics', () => {
        return request(app.getHttpServer())
          .get('/payments/demo/stats')
          .expect(200)
          .expect((res) => {
            expect(res.body.total).toBeDefined();
            expect(res.body.successful).toBeDefined();
            expect(res.body.failed).toBeDefined();
            expect(res.body.successRate).toBeDefined();
          });
      });
    });

    describe('/payments/demo/success-rate/:rate (POST)', () => {
      it('should update demo success rate', () => {
        return request(app.getHttpServer())
          .post('/payments/demo/success-rate/0.7')
          .expect(200)
          .expect((res) => {
            expect(res.body.message).toContain('Success rate updated');
            expect(res.body.newRate).toBe(0.7);
          });
      });

      it('should reject invalid success rate', () => {
        return request(app.getHttpServer()).post('/payments/demo/success-rate/1.5').expect(400);
      });
    });

    describe('/payments/demo/database (DELETE)', () => {
      it('should clear demo database', () => {
        return request(app.getHttpServer())
          .delete('/payments/demo/database')
          .expect(200)
          .expect((res) => {
            expect(res.body.message).toContain('Demo database cleared');
          });
      });
    });

    describe('/payments/demo/database (GET)', () => {
      it('should get demo database contents', () => {
        return request(app.getHttpServer())
          .get('/payments/demo/database')
          .expect(200)
          .expect((res) => {
            expect(Array.isArray(res.body.payments)).toBe(true);
            expect(res.body.count).toBeDefined();
          });
      });
    });
  });

  describe('Webhook Processing', () => {
    describe('/payments/webhook/demo (POST)', () => {
      it('should process demo webhook', () => {
        const webhookData = {
          payload: { payment_id: 'demo_pay_123', status: 'success' },
          signature: 'demo_signature',
          rawBody: JSON.stringify({ payment_id: 'demo_pay_123', status: 'success' }),
        };

        return request(app.getHttpServer())
          .post('/payments/webhook/demo')
          .send(webhookData)
          .expect(200)
          .expect((res) => {
            expect(res.body.success).toBe(true);
            expect(res.body.message).toBe('Webhook processed successfully');
          });
      });

      it('should reject webhook with invalid signature', () => {
        const webhookData = {
          payload: { payment_id: 'demo_pay_123', status: 'success' },
          signature: 'invalid_signature',
          rawBody: JSON.stringify({ payment_id: 'demo_pay_123', status: 'success' }),
        };

        return request(app.getHttpServer())
          .post('/payments/webhook/demo')
          .send(webhookData)
          .expect(200)
          .expect((res) => {
            expect(res.body.success).toBe(false);
            expect(res.body.error).toBe('Invalid webhook signature');
          });
      });
    });
  });

  describe('Payment Status Flow', () => {
    it('should handle complete payment flow', async () => {
      // Set high success rate for predictable results
      await request(app.getHttpServer()).post('/payments/demo/success-rate/1.0').expect(200);

      // Create payment
      const createPaymentDto = {
        transactionId: 'test-flow-123',
        userId: 'user-123',
        amount: 5000,
        gateway: PaymentGateway.DEMO,
        currency: 'INR',
        description: 'Test complete flow',
      };

      const createResponse = await request(app.getHttpServer()).post('/payments').send(createPaymentDto).expect(201);

      const paymentId = createResponse.body.id;

      // Verify payment
      await request(app.getHttpServer()).post(`/payments/${paymentId}/verify`).expect(200);

      // Check updated stats
      const statsResponse = await request(app.getHttpServer()).get('/payments/demo/stats').expect(200);

      expect(statsResponse.body.total).toBeGreaterThan(0);
    });
  });
});
