# Simple Microservices Architecture for OnePe Backend

## 🎯 Current Problem
Your monolith works fine, but you want to prepare for microservices without overcomplicating things.

## 🏗️ Simple Microservices Architecture

### Phase 1: Split into 5 Core Services

```
┌─────────────────┐    ┌─────────────────┐
│   USER SERVICE  │    │ PAYMENT SERVICE │
│                 │    │                 │
│ • Users         │    │ • Payments      │
│ • Auth          │    │ • Razorpay      │
│ • Invitations   │    │ • Cashfree      │
│ • Referrals     │    │ • Webhooks      │
└─────────────────┘    └─────────────────┘
         │                       │
         └───────┐       ┌───────┘
                 │       │
         ┌───────▼───────▼───────┐
         │    EVENT BUS          │
         │   (Redis Pub/Sub)     │
         └─┬─────┬───────┬───────┘
           │     │       │
   ┌───────▼─────▼───────▼───────┐
   │                             │
┌─────────────┐  ┌─────────────┐ │
│WALLET SVC   │  │RECHARGE SVC │ │
│             │  │             │ │
│• Wallets    │  │• MyTele     │ │
│• Transactions│  │• RechargeIt │ │
│• Balance    │  │• MobileAPI  │ │
│             │  │• Demo       │ │
└─────────────┘  └─────────────┘ │
                                 │
         ┌───────────────────────▼┐
         │   NOTIFICATION SVC     │
         │                       │
         │ • Email               │
         │ • SMS                 │
         │ • Push                │
         │ • In-App              │
         └───────────────────────┘
```

## 🔧 Simple Communication Pattern

### Instead of Direct Database Calls:
```typescript
// BAD: Direct coupling
async processRecharge(userId: string, amount: number) {
  const user = await this.userService.findById(userId);        // ❌ Tight coupling
  const wallet = await this.walletService.getWallet(userId);   // ❌ Tight coupling
  const payment = await this.paymentService.process(amount);   // ❌ Tight coupling
}
```

### Use Events:
```typescript
// GOOD: Event-driven
async processRecharge(userId: string, amount: number) {
  // 1. Publish event
  await this.eventBus.publish('recharge.initiated', {
    userId,
    amount,
    timestamp: new Date()
  });
}

// Each service listens to events it cares about
@EventListener('recharge.initiated')
async handleRechargeInitiated(event) {
  // Wallet service handles balance check
  if (await this.hasEnoughBalance(event.userId, event.amount)) {
    await this.eventBus.publish('balance.reserved', event);
  } else {
    await this.eventBus.publish('recharge.failed', { ...event, reason: 'insufficient_balance' });
  }
}
```

## 📨 Event Communication Examples

### Simple Event Flow: User Recharge
```
1. User clicks "Recharge ₹100"
   ↓
2. Recharge Service → publishes "recharge.requested" 
   ↓
3. Wallet Service → listens → checks balance → publishes "balance.checked"
   ↓
4. Payment Service → listens → processes payment → publishes "payment.completed"
   ↓
5. Wallet Service → listens → updates balance → publishes "balance.updated"
   ↓
6. Notification Service → listens → sends SMS → publishes "notification.sent"
```

### Event Types You'll Need:
```typescript
// User Events
'user.created'
'user.updated'
'user.referred'

// Wallet Events  
'balance.checked'
'balance.updated'
'balance.insufficient'

// Payment Events
'payment.initiated'
'payment.completed'
'payment.failed'

// Recharge Events
'recharge.requested'
'recharge.completed'
'recharge.failed'

// Notification Events
'notification.send'
'notification.sent'
'notification.failed'
```

## 🚀 Why Redis Instead of Kafka?

### Redis Pub/Sub (Simple & Fast)
```typescript
// Publisher
await redis.publish('user.created', JSON.stringify({
  userId: '123',
  email: 'user@example.com'
}));

// Subscriber
redis.subscribe('user.created');
redis.on('message', (channel, message) => {
  const event = JSON.parse(message);
  console.log('New user created:', event.userId);
});
```

**Why Redis?**
- ✅ You already use Redis
- ✅ Simple setup (1 line in docker-compose)
- ✅ Fast (in-memory)
- ✅ Good for 1M+ messages/day
- ✅ No complex configuration

**Kafka is overkill unless you have:**
- 10M+ messages/day
- Need message persistence for days
- Complex routing requirements

## 🛠️ Implementation Steps

### Step 1: Add Event Bus (1 day)
```typescript
// src/shared/events/event-bus.service.ts
@Injectable()
export class EventBus {
  constructor(private redis: Redis) {}

  async publish(event: string, data: any): Promise<void> {
    await this.redis.publish(event, JSON.stringify({
      event,
      data,
      timestamp: new Date(),
      id: uuidv4()
    }));
  }

  subscribe(event: string, handler: Function): void {
    this.redis.subscribe(event);
    this.redis.on('message', (channel, message) => {
      if (channel === event) {
        const payload = JSON.parse(message);
        handler(payload);
      }
    });
  }
}
```

### Step 2: Add Event Listeners (2 days)
```typescript
// Each service gets event listeners
@Injectable()
export class WalletService {
  
  @EventListener('user.created')
  async createWalletForNewUser(event: any) {
    await this.walletRepository.create({
      userId: event.data.userId,
      balance: 0,
      currency: 'INR'
    });
    
    await this.eventBus.publish('wallet.created', {
      userId: event.data.userId,
      walletId: wallet.id
    });
  }
}
```

### Step 3: Split into Docker Services (3 days)
```yaml
# docker-compose.yml
version: '3.8'
services:
  redis:
    image: redis:alpine
    ports: ["6379:6379"]
  
  postgres:
    image: postgres:15
    environment:
      POSTGRES_DB: onepe
    ports: ["5432:5432"]
  
  user-service:
    build: ./services/user-service
    ports: ["3001:3000"]
    depends_on: [redis, postgres]
  
  wallet-service:
    build: ./services/wallet-service  
    ports: ["3002:3000"]
    depends_on: [redis, postgres]
  
  payment-service:
    build: ./services/payment-service
    ports: ["3003:3000"] 
    depends_on: [redis, postgres]
  
  notification-service:
    build: ./services/notification-service
    ports: ["3004:3000"]
    depends_on: [redis]
```

## 🎯 Service Responsibilities

### User Service (Port 3001)
```
• User registration/login
• Profile management  
• Referral codes
• JWT token generation
```

### Wallet Service (Port 3002)  
```
• Wallet balance management
• Transaction history
• Balance checks
```

### Recharge Service (Port 3005)  
```
• Multiple recharge provider management
• Smart provider selection & failover  
• Provider health monitoring
• Cost optimization routing
```

### Payment Service (Port 3003)
```
• Razorpay/Cashfree integration
• Webhook handling
• Payment status tracking
```

### Notification Service (Port 3004)
```
• SMS via external API
• Email sending
• Push notifications  
• In-app notifications
```

## 🔄 Fault Tolerance

### What Happens When Services Go Down?

```
❌ User Service Down:
  ✅ Existing users can still recharge
  ✅ Payments still process
  ✅ Notifications still work
  ❌ New registrations fail
  
❌ Payment Service Down:
  ✅ Users can check balance
  ✅ View transaction history
  ❌ New payments fail
  
❌ Notification Service Down:
  ✅ All other features work
  ❌ Users don't get SMS/email alerts
```

### Event Replay System
```typescript
// When a service comes back online
@Injectable() 
export class EventReplay {
  async replayMissedEvents(serviceName: string, lastEventId: string) {
    const missedEvents = await this.redis.lrange(`events:${serviceName}`, lastEventId, -1);
    
    for (const event of missedEvents) {
      await this.processEvent(JSON.parse(event));
    }
  }
}
```

## 📊 Simple Monitoring

### Health Checks
```typescript
// Each service exposes /health endpoint
@Controller('health')
export class HealthController {
  @Get()
  async check() {
    return {
      status: 'healthy',
      service: 'user-service',
      timestamp: new Date(),
      dependencies: {
        database: await this.checkDatabase(),
        redis: await this.checkRedis()
      }
    };
  }
}
```

### Event Monitoring Dashboard
```typescript
// Simple event dashboard
GET /admin/events → Shows recent events
GET /admin/events/failed → Shows failed events
GET /admin/services/status → Shows all service health
```

## 🚀 Migration Timeline

### Week 1: Prepare Current Code
- Add EventBus to existing monolith
- Replace direct service calls with events
- Test everything still works

### Week 2-3: Extract First Service  
- Move notification module to separate service
- Deploy both monolith + notification service
- Route some traffic to new service

### Week 4-6: Extract Remaining Services
- One service per week
- Always keep monolith as fallback
- Gradually shift traffic

### Week 7: Clean Up
- Remove unused code from monolith
- Full microservices architecture

## 💡 Key Benefits

1. **Simple**: Just Redis + Events, no complex tools
2. **Robust**: Services can fail independently  
3. **Scalable**: Scale individual services as needed
4. **Testable**: Each service can be tested in isolation
5. **Deployable**: Deploy services independently
6. **Observable**: Clear event flow for debugging

## ❓ What About @SagaOrchestrator?

**Ignore it for now!** Sagas are for complex workflows. Start with simple events first.

When you need Sagas (maybe in 6 months):
```typescript
// Only if you have complex multi-step processes
// Like: Reserve money → Process payment → Update balance → Send notification
// Where each step can fail and needs rollback
```

For your use case, simple events are enough! 

**Start simple, add complexity only when needed.** 🎯
