import { Test, TestingModule } from '@nestjs/testing';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { DemoPaymentProvider } from '../src/modules/payments/providers/demo.provider';

/**
 * Manual Testing Script for Demo Payment Provider
 * Run this with: yarn test test/demo-payment-test.spec.ts
 */
describe('Demo Payment Provider Manual Testing', () => {
  let provider: DemoPaymentProvider;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [DemoPaymentProvider],
    }).compile();

    provider = module.get<DemoPaymentProvider>(DemoPaymentProvider);
  });

  it('should demonstrate payment creation and verification flow', async () => {
    console.log('🚀 Starting Demo Payment Test Flow...\n');

    // 1. Create a payment
    const createPaymentDto = {
      transactionId: 'demo-test-' + Date.now(),
      userId: 'test-user-123',
      amount: 1000,
      gateway: PaymentGateway.DEMO,
      currency: 'INR',
      description: 'Demo test payment',
    };

    console.log('📝 Creating payment:', createPaymentDto);
    const payment = await provider.createPayment(createPaymentDto);
    console.log('✅ Payment created:', {
      paymentId: payment.paymentId,
      status: payment.status,
      success: payment.success,
    });

    // 2. Verify the payment
    console.log('\n🔍 Verifying payment...');
    const verification = await provider.verifyPayment(payment.paymentId);
    console.log('✅ Verification result:', {
      verified: verification.verified,
      status: verification.status,
    });

    // 3. Get statistics
    console.log('\n📊 Getting statistics...');
    const stats = provider.getPaymentStats();
    console.log('✅ Current stats:', stats);

    expect(payment.paymentId).toBeDefined();
    expect(verification.paymentId).toBe(payment.paymentId);
  });

  it('should demonstrate webhook processing', async () => {
    console.log('\n🌐 Testing webhook processing...\n');

    const webhookData = {
      payload: { payment_id: 'demo_pay_123', status: 'success' },
      signature: 'demo_signature',
      rawBody: JSON.stringify({ payment_id: 'demo_pay_123', status: 'success' }),
    };

    console.log('📝 Processing webhook:', webhookData);
    const result = await provider.processWebhook(webhookData);
    console.log('✅ Webhook result:', result);

    expect(result.success).toBe(true);
  });

  it('should demonstrate refund processing', async () => {
    console.log('\n💰 Testing refund processing...\n');

    // Create a successful payment first
    const payment = await provider.createPayment({
      transactionId: 'refund-test-' + Date.now(),
      userId: 'test-user-123',
      amount: 2000,
      gateway: PaymentGateway.DEMO,
      currency: 'INR',
      description: 'Refund test payment',
    });

    if (payment.success) {
      console.log('💳 Processing refund for payment:', payment.paymentId);
      const refund = await provider.refundPayment(payment.paymentId, 1000);
      console.log('✅ Refund result:', refund);

      expect(refund.paymentId).toBe(payment.paymentId);
    } else {
      console.log('⚠️ Payment failed, skipping refund test');
    }
  });

  it('should demonstrate configuration changes', async () => {
    console.log('\n⚙️ Testing configuration changes...\n');

    // Test success rate changes
    console.log('📝 Setting success rate to 50%');
    provider.setSuccessRate(0.5);

    console.log('📝 Creating payments with 50% success rate...');
    const results = [];

    for (let i = 0; i < 5; i++) {
      const payment = await provider.createPayment({
        transactionId: `config-test-${i}-${Date.now()}`,
        userId: 'test-user-123',
        amount: 500,
        gateway: PaymentGateway.DEMO,
        currency: 'INR',
        description: `Config test payment ${i}`,
      });
      results.push(payment.success);
    }

    console.log('✅ Payment results (should be ~50% success):', results);
    console.log('📊 Final stats:', provider.getPaymentStats());

    // Reset to high success rate
    provider.setSuccessRate(0.9);
  });
});
