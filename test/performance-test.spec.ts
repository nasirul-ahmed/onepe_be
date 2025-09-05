import { Test, TestingModule } from '@nestjs/testing';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { DemoPaymentProvider } from '../src/modules/payments/providers/demo.provider';

/**
 * Performance Testing Script for Demo Payment Provider
 * Run this with: yarn test test/performance-test.spec.ts
 */
describe('Payment System Performance Tests', () => {
  let provider: DemoPaymentProvider;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [DemoPaymentProvider],
    }).compile();

    provider = module.get<DemoPaymentProvider>(DemoPaymentProvider);
    // Clear any existing data
    provider.clearDemoDatabase();
  });

  it('should handle concurrent payment creation', async () => {
    console.log('🏃‍♂️ Testing concurrent payment creation...\n');

    const concurrentPayments = 50;
    const startTime = Date.now();

    const promises = Array.from({ length: concurrentPayments }, (_, i) =>
      provider.createPayment({
        transactionId: `concurrent-${i}-${Date.now()}`,
        userId: `user-${i}`,
        amount: Math.floor(Math.random() * 5000) + 100,
        gateway: PaymentGateway.DEMO,
        currency: 'INR',
        description: `Concurrent test payment ${i}`,
      }),
    );

    const results = await Promise.all(promises);
    const endTime = Date.now();
    const duration = endTime - startTime;

    console.log(`✅ Created ${concurrentPayments} payments in ${duration}ms`);
    console.log(`📊 Average time per payment: ${duration / concurrentPayments}ms`);
    console.log(`🔢 Success rate: ${results.filter((r) => r.success).length}/${concurrentPayments}`);

    const stats = provider.getPaymentStats();
    console.log('📈 Final statistics:', stats);

    expect(results).toHaveLength(concurrentPayments);
    expect(duration).toBeLessThan(10000); // Should complete within 10 seconds
  });

  it('should handle high volume payment processing', async () => {
    console.log('\n🔥 Testing high volume payment processing...\n');

    const batchSize = 100;
    const numberOfBatches = 5;
    const totalPayments = batchSize * numberOfBatches;

    console.log(`📝 Processing ${totalPayments} payments in ${numberOfBatches} batches...`);

    const startTime = Date.now();
    let totalProcessed = 0;

    for (let batch = 0; batch < numberOfBatches; batch++) {
      const batchStart = Date.now();

      const batchPromises = Array.from({ length: batchSize }, (_, i) =>
        provider.createPayment({
          transactionId: `batch-${batch}-${i}-${Date.now()}`,
          userId: `user-${batch}-${i}`,
          amount: Math.floor(Math.random() * 2000) + 100,
          gateway: PaymentGateway.DEMO,
          currency: 'INR',
          description: `Batch ${batch} payment ${i}`,
        }),
      );

      await Promise.all(batchPromises);
      totalProcessed += batchSize;

      const batchDuration = Date.now() - batchStart;
      console.log(
        `✅ Batch ${batch + 1}/${numberOfBatches} completed in ${batchDuration}ms (${totalProcessed}/${totalPayments} total)`,
      );
    }

    const totalDuration = Date.now() - startTime;
    console.log(`\n🏁 All ${totalPayments} payments processed in ${totalDuration}ms`);
    console.log(`📊 Throughput: ${((totalPayments / totalDuration) * 1000).toFixed(2)} payments/second`);

    const finalStats = provider.getPaymentStats();
    console.log('📈 Final statistics:', finalStats);

    expect(finalStats.total).toBe(totalPayments);
    expect(totalDuration).toBeLessThan(30000); // Should complete within 30 seconds
  });

  it('should handle verification stress test', async () => {
    console.log('\n🔍 Testing payment verification performance...\n');

    // First create 20 payments
    const paymentCount = 20;
    console.log(`📝 Creating ${paymentCount} payments for verification test...`);

    const payments = await Promise.all(
      Array.from({ length: paymentCount }, (_, i) =>
        provider.createPayment({
          transactionId: `verify-test-${i}-${Date.now()}`,
          userId: `user-${i}`,
          amount: 1000 + i * 100,
          gateway: PaymentGateway.DEMO,
          currency: 'INR',
          description: `Verification test payment ${i}`,
        }),
      ),
    );

    // Now verify all payments concurrently
    console.log('🔍 Verifying all payments concurrently...');
    const verifyStart = Date.now();

    const verifications = await Promise.all(payments.map((payment) => provider.verifyPayment(payment.paymentId)));

    const verifyDuration = Date.now() - verifyStart;
    console.log(`✅ Verified ${paymentCount} payments in ${verifyDuration}ms`);
    console.log(`📊 Average verification time: ${verifyDuration / paymentCount}ms`);

    const successfulVerifications = verifications.filter((v) => v.success).length;
    console.log(`🎯 Successful verifications: ${successfulVerifications}/${paymentCount}`);

    expect(verifications).toHaveLength(paymentCount);
    expect(verifyDuration).toBeLessThan(5000); // Should complete within 5 seconds
  });

  it('should demonstrate memory usage with large datasets', async () => {
    console.log('\n💾 Testing memory usage with large dataset...\n');

    const largeDatasetSize = 1000;
    console.log(`📝 Creating ${largeDatasetSize} payments to test memory usage...`);

    const startMemory = process.memoryUsage();
    const startTime = Date.now();

    // Create payments in smaller chunks to avoid overwhelming the system
    const chunkSize = 100;
    for (let i = 0; i < largeDatasetSize; i += chunkSize) {
      const chunk = Math.min(chunkSize, largeDatasetSize - i);
      const chunkPromises = Array.from({ length: chunk }, (_, j) =>
        provider.createPayment({
          transactionId: `memory-test-${i + j}-${Date.now()}`,
          userId: `user-${i + j}`,
          amount: Math.floor(Math.random() * 1000) + 100,
          gateway: PaymentGateway.DEMO,
          currency: 'INR',
          description: `Memory test payment ${i + j}`,
        }),
      );

      await Promise.all(chunkPromises);

      if ((i + chunk) % 500 === 0) {
        console.log(`📊 Progress: ${i + chunk}/${largeDatasetSize} payments created`);
      }
    }

    const endTime = Date.now();
    const endMemory = process.memoryUsage();

    console.log(`⏱️ Time taken: ${endTime - startTime}ms`);
    console.log(`💾 Memory usage:`);
    console.log(`   - RSS: ${((endMemory.rss - startMemory.rss) / 1024 / 1024).toFixed(2)}MB increase`);
    console.log(`   - Heap Used: ${((endMemory.heapUsed - startMemory.heapUsed) / 1024 / 1024).toFixed(2)}MB increase`);
    console.log(`   - External: ${((endMemory.external - startMemory.external) / 1024 / 1024).toFixed(2)}MB increase`);

    const finalStats = provider.getPaymentStats();
    console.log('📈 Final statistics:', finalStats);

    // Clean up
    provider.clearDemoDatabase();
    console.log('🧹 Database cleared');

    expect(finalStats.total).toBe(largeDatasetSize);
  });
});
