// organize-imports-ignore: the time zone must be set before anything else loads.
import '@bootstrap/require-utc';
import { PlatformBootstrap } from '@bootstrap/bootstrap';
import { FrameworkEnum } from '@bootstrap/framework.enum';
import fastifyCookie from '@fastify/cookie';
import { createValidationPipe } from '@shared/pipes/validation.pipe';
import { AppModule } from './app.module';

new PlatformBootstrap().run({
  AppModule,
  framework: FrameworkEnum.FASTIFY,
  factoryOptions: {
    // Webhook signature checks (Razorpay, Cashfree) verify against the exact bytes received.
    rawBody: true,
  },
  plugins: [{ plugin: fastifyCookie }],
  pipes: [createValidationPipe()],
  // The exception filter is registered as APP_FILTER in AppModule so it can inject MonitoringService.
});
