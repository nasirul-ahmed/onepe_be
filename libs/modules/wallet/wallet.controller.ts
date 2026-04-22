// import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
// import { AuthGuard } from '@shared/guards/auth.guard';
// import { WalletService } from './wallet.service';

// @Controller('wallet')
// @UseGuards(AuthGuard)
// export class WalletController {
//   constructor(private readonly walletService: WalletService) {}

//   /**
//    * Reserve balance for a pending transaction (e.g., recharge in progress)
//    * Moves amount from available to held balance
//    */
//   @Post('reserve')
//   async reserveBalance(@Body() body: {
//     userId: string;
//     amount: number;
//     transactionId: string;
//     description?: string;
//   }) {
//     return this.walletService.reserveBalance(
//       body.userId,
//       body.amount,
//       body.transactionId,
//       body.description,
//     );
//   }

//   /**
//    * Confirm hold as actual debit (on successful recharge)
//    * Deducts held amount from total balance
//    */
//   @Post('confirm/:transactionId')
//   async confirmHold(
//     @Param('transactionId') transactionId: string,
//     @Body() body: { providerReferenceId?: string },
//   ) {
//     return this.walletService.confirmHold(transactionId, body.providerReferenceId);
//   }

//   /**
//    * Release hold back to available balance (on failed recharge)
//    * Returns held amount to available balance
//    */
//   @Post('release/:transactionId')
//   async releaseHold(
//     @Param('transactionId') transactionId: string,
//     @Body() body: { failureReason?: string },
//   ) {
//     return this.walletService.releaseHold(transactionId, body.failureReason);
//   }

//   /**
//    * Credit wallet (for refunds or deposits)
//    */
//   @Post('credit')
//   async creditWallet(@Body() body: {
//     userId: string;
//     amount: number;
//     description: string;
//     reference?: string;
//     metadata?: any;
//   }) {
//     return this.walletService.creditWallet(
//       body.userId,
//       body.amount,
//       body.description,
//       body.reference,
//       body.metadata,
//     );
//   }

//   /**
//    * Get wallet balance breakdown
//    */
//   @Post('balance')
//   async getWalletBalance(@Body() body: { userId: string }) {
//     return this.walletService.getWalletBalance(body.userId);
//   }
// }
