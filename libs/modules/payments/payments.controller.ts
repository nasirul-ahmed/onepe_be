// import {
//   Body,
//   Controller,
//   Delete,
//   Get,
//   HttpCode,
//   HttpStatus,
//   Param,
//   Post,
//   Put,
//   Query,
//   UseGuards,
// } from '@nestjs/common';
// import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
// import { PaymentGateway } from '@shared/enums/payment.enum';
// import { JwtAuthGuard } from '@shared/guards/auth.guard';
// import { CreatePaymentDto } from './dto/create-payment.dto';
// import { PaymentQueryDto } from './dto/payment-query.dto';
// import { RefundDto } from './dto/refund.dto';
// import { PaymentsService } from './services/payments.service';

// @ApiTags('payments')
// @Controller('payments')
// @UseGuards(JwtAuthGuard)
// export class PaymentsController {
//   constructor(private readonly paymentsService: PaymentsService) {}

//   @Post()
//   @ApiOperation({ summary: 'Create a new payment' })
//   @ApiResponse({ status: 201, description: 'Payment created successfully.' })
//   create(@Body() createPaymentDto: CreatePaymentDto) {
//     return this.paymentsService.create(createPaymentDto);
//   }

//   @Get()
//   @ApiOperation({ summary: 'Get all payments with pagination' })
//   findAll(@Query() query: PaymentQueryDto) {
//     return this.paymentsService.findAll(query);
//   }

//   @Get('providers')
//   @ApiOperation({ summary: 'Get available payment providers' })
//   getProviders() {
//     return { providers: this.paymentsService.getAvailableProviders() };
//   }

//   @Get(':id')
//   @ApiOperation({ summary: 'Get payment by ID' })
//   findOne(@Param('id') id: string) {
//     return this.paymentsService.findOne(id);
//   }

//   @Post('webhook/razorpay')
//   @HttpCode(HttpStatus.OK)
//   @ApiOperation({ summary: 'Handle Razorpay webhook' })
//   async handleRazorpayWebhook(@Body() webhookData: any) {
//     return this.paymentsService.processWebhook(PaymentGateway.RAZORPAY, webhookData);
//   }

//   @Post('webhook/cashfree')
//   @HttpCode(HttpStatus.OK)
//   @ApiOperation({ summary: 'Handle Cashfree webhook' })
//   async handleCashfreeWebhook(@Body() webhookData: any) {
//     return this.paymentsService.processWebhook(PaymentGateway.CASHFREE, webhookData);
//   }

//   @Post('webhook/demo')
//   @HttpCode(HttpStatus.OK)
//   @ApiOperation({ summary: 'Handle Demo webhook (for testing)' })
//   async handleDemoWebhook(@Body() webhookData: any) {
//     return this.paymentsService.processWebhook(PaymentGateway.DEMO, webhookData);
//   }

//   @Post('refund')
//   @ApiOperation({ summary: 'Refund a payment' })
//   async refund(@Body() refundDto: RefundDto) {
//     return this.paymentsService.refund(refundDto);
//   }

//   // Demo-specific endpoints for development
//   @Get('demo/stats')
//   @ApiOperation({ summary: 'Get demo payment statistics (development only)' })
//   @ApiResponse({ status: 200, description: 'Demo statistics retrieved.' })
//   async getDemoStats() {
//     return this.paymentsService.getDemoStats();
//   }

//   @Delete('demo/database')
//   @ApiOperation({ summary: 'Clear demo database (development only)' })
//   @ApiResponse({ status: 200, description: 'Demo database cleared.' })
//   async clearDemoDatabase() {
//     return this.paymentsService.clearDemoDatabase();
//   }

//   @Put('demo/success-rate/:rate')
//   @ApiOperation({ summary: 'Set demo success rate (development only)' })
//   @ApiResponse({ status: 200, description: 'Demo success rate updated.' })
//   async setDemoSuccessRate(@Param('rate') rate: string) {
//     const numericRate = parseFloat(rate);
//     if (isNaN(numericRate) || numericRate < 0 || numericRate > 1) {
//       throw new Error('Rate must be a number between 0 and 1');
//     }
//     return this.paymentsService.setDemoSuccessRate(numericRate);
//   }
// }
