# Complete Migration Plan: Monolith → 4-Service Architecture

## 🎯 Overview: Your Migration Journey

```
CURRENT STATE              →              TARGET STATE
┌─────────────────┐                    ┌─────────────────┐
│   MONOLITH      │                    │  API GATEWAY    │
│                 │                    └─────────┬───────┘
│ • 17 modules    │                              │
│ • Single DB     │       ┌─────────────────────┼─────────────────────┐
│ • Single deploy │       │                     │                     │
└─────────────────┘   ┌───▼────┐ ┌────▼────┐ ┌─▼──────┐ ┌────▼────┐
                      │ USER   │ │FINANCIAL│ │TELECOM │ │ COMMS   │
                      │SERVICE │ │ SERVICE │ │SERVICE │ │ SERVICE │
                      └────────┘ └─────────┘ └────────┘ └─────────┘
```

---

## 📋 **Phase-by-Phase Implementation**

### **Phase 1: Prepare Monolith (Week 1-2)**
### **Phase 2: Add Event Bus (Week 3)**  
### **Phase 3: Extract User Service (Week 4-5)**
### **Phase 4: Extract Communication Service (Week 6-7)**
### **Phase 5: Extract Financial Service (Week 8-9)**
### **Phase 6: Extract Telecom Service (Week 10-11)**
### **Phase 7: Production Deployment (Week 12)**

---

## 🔧 **Phase 1: Prepare Your Monolith**

### 1.1 Restructure Your Source Code

**Current Structure:**
```
src/
├── modules/
│   ├── auth/
│   ├── users/
│   ├── wallet/
│   ├── payments/
│   ├── notifications/
│   └── ...
```

**New Structure:**
```typescript
src/
├── domains/
│   ├── identity/
│   │   ├── auth/
│   │   ├── users/
│   │   ├── cms/
│   │   └── invitations/
│   ├── financial/
│   │   ├── wallet/
│   │   ├── payments/
│   │   └── transactions/
│   ├── telecom/
│   │   ├── recharge/
│   │   ├── plans/
│   │   └── operators/
│   └── communication/
│       └── notifications/
├── shared/
│   ├── events/          # NEW: Event bus
│   ├── database/
│   ├── cache/
│   └── guards/
└── infrastructure/
    ├── config/
    └── health/
```

### 1.2 Create Domain Modules

**Create Identity Domain Module:**
```typescript
// src/domains/identity/identity.module.ts
import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { CMSModule } from './cms/cms.module';
import { InvitationsModule } from './invitations/invitations.module';

@Module({
  imports: [
    AuthModule,
    UsersModule,
    CMSModule,
    InvitationsModule,
  ],
  exports: [
    AuthModule,
    UsersModule,
    CMSModule,
    InvitationsModule,
  ],
})
export class IdentityDomainModule {}
```

**Create Financial Domain Module:**
```typescript
// src/domains/financial/financial.module.ts
import { Module } from '@nestjs/common';
import { WalletModule } from './wallet/wallet.module';
import { PaymentsModule } from './payments/payments.module';
import { TransactionsModule } from './transactions/transactions.module';

@Module({
  imports: [
    WalletModule,
    PaymentsModule,
    TransactionsModule,
  ],
  exports: [
    WalletModule,
    PaymentsModule,
    TransactionsModule,
  ],
})
export class FinancialDomainModule {}
```

**Create Telecom Domain Module:**
```typescript
// src/domains/telecom/telecom.module.ts
import { Module } from '@nestjs/common';
import { RechargeModule } from './recharge/recharge.module';
import { PlansModule } from './plans/plans.module';

@Module({
  imports: [
    RechargeModule,
    PlansModule,
  ],
  exports: [
    RechargeModule,
    PlansModule,
  ],
})
export class TelecomDomainModule {}
```

**Create Communication Domain Module:**
```typescript
// src/domains/communication/communication.module.ts
import { Module } from '@nestjs/common';
import { NotificationModule } from './notifications/notification.module';

@Module({
  imports: [NotificationModule],
  exports: [NotificationModule],
})
export class CommunicationDomainModule {}
```

### 1.3 Update Main App Module

```typescript
// src/app.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseConfigModule } from './configuration/database';
import { CacheModule } from './shared/cache/cache.module';
import { EventBusModule } from './shared/events/event-bus.module'; // NEW
import { HealthModule } from './infrastructure/health/health.module';

// Domain imports
import { IdentityDomainModule } from './domains/identity/identity.module';
import { FinancialDomainModule } from './domains/financial/financial.module';
import { TelecomDomainModule } from './domains/telecom/telecom.module';
import { CommunicationDomainModule } from './domains/communication/communication.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseConfigModule,
    CacheModule,
    EventBusModule,        // NEW: Event system
    HealthModule,
    
    // Business domains
    IdentityDomainModule,
    FinancialDomainModule,
    TelecomDomainModule,
    CommunicationDomainModule,
  ],
})
export class AppModule {}
```

---

## 🚀 **Phase 2: Add Event Bus System**

### 2.1 Create Event Bus Service

```typescript
// src/shared/events/event-bus.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { Redis } from 'ioredis';
import { InjectRedis } from '@nestjs-modules/ioredis';
import { v4 as uuidv4 } from 'uuid';

export interface EventPayload {
  id: string;
  event: string;
  data: any;
  timestamp: Date;
  service: string;
}

@Injectable()
export class EventBusService {
  private readonly logger = new Logger(EventBusService.name);

  constructor(@InjectRedis() private readonly redis: Redis) {}

  async publish(event: string, data: any, service: string = 'monolith'): Promise<void> {
    const payload: EventPayload = {
      id: uuidv4(),
      event,
      data,
      timestamp: new Date(),
      service,
    };

    try {
      await this.redis.publish(event, JSON.stringify(payload));
      this.logger.log(`Published event: ${event}`, { payload });
    } catch (error) {
      this.logger.error(`Failed to publish event: ${event}`, error);
      throw error;
    }
  }

  async subscribe(event: string, handler: (payload: EventPayload) => Promise<void>): Promise<void> {
    await this.redis.subscribe(event);
    
    this.redis.on('message', async (channel, message) => {
      if (channel === event) {
        try {
          const payload: EventPayload = JSON.parse(message);
          await handler(payload);
        } catch (error) {
          this.logger.error(`Failed to handle event: ${event}`, error);
        }
      }
    });
  }
}
```

### 2.2 Create Event Bus Module

```typescript
// src/shared/events/event-bus.module.ts
import { Module, Global } from '@nestjs/common';
import { EventBusService } from './event-bus.service';

@Global()
@Module({
  providers: [EventBusService],
  exports: [EventBusService],
})
export class EventBusModule {}
```

### 2.3 Define Event Types

```typescript
// src/shared/events/event-types.ts
export const EventTypes = {
  // User Events
  USER_CREATED: 'user.created',
  USER_UPDATED: 'user.updated',
  USER_DELETED: 'user.deleted',
  USER_REFERRED: 'user.referred',
  
  // Wallet Events
  WALLET_CREATED: 'wallet.created',
  WALLET_CREDITED: 'wallet.credited',
  WALLET_DEBITED: 'wallet.debited',
  BALANCE_INSUFFICIENT: 'balance.insufficient',
  
  // Payment Events
  PAYMENT_INITIATED: 'payment.initiated',
  PAYMENT_COMPLETED: 'payment.completed',
  PAYMENT_FAILED: 'payment.failed',
  PAYMENT_REFUNDED: 'payment.refunded',
  
  // Recharge Events
  RECHARGE_REQUESTED: 'recharge.requested',
  RECHARGE_PROCESSING: 'recharge.processing',
  RECHARGE_COMPLETED: 'recharge.completed',
  RECHARGE_FAILED: 'recharge.failed',
  
  // Notification Events
  NOTIFICATION_SEND: 'notification.send',
  NOTIFICATION_SENT: 'notification.sent',
  NOTIFICATION_FAILED: 'notification.failed',
} as const;
```

### 2.4 Update Services to Use Events

**Example: Update User Service**
```typescript
// src/domains/identity/users/users.service.ts
import { Injectable } from '@nestjs/common';
import { EventBusService } from '@shared/events/event-bus.service';
import { EventTypes } from '@shared/events/event-types';

@Injectable()
export class UsersService {
  constructor(
    private readonly eventBus: EventBusService,
    // ... other dependencies
  ) {}

  async createUser(userData: any): Promise<User> {
    const user = await this.userRepository.save(userData);
    
    // Publish event instead of direct calls
    await this.eventBus.publish(EventTypes.USER_CREATED, {
      userId: user.id,
      email: user.email,
      phone: user.phone,
    });
    
    return user;
  }
}
```

**Example: Update Wallet Service to Listen**
```typescript
// src/domains/financial/wallet/wallet.service.ts
import { Injectable, OnModuleInit } from '@nestjs/common';
import { EventBusService, EventPayload } from '@shared/events/event-bus.service';
import { EventTypes } from '@shared/events/event-types';

@Injectable()
export class WalletService implements OnModuleInit {
  constructor(private readonly eventBus: EventBusService) {}
  
  async onModuleInit() {
    // Listen for user creation events
    await this.eventBus.subscribe(EventTypes.USER_CREATED, this.handleUserCreated.bind(this));
  }
  
  private async handleUserCreated(payload: EventPayload): Promise<void> {
    const { userId } = payload.data;
    
    // Create wallet for new user
    await this.walletRepository.save({
      userId,
      balance: 0,
      currency: 'INR',
      status: 'active',
    });
    
    // Publish wallet created event
    await this.eventBus.publish(EventTypes.WALLET_CREATED, { userId });
  }
}
```

---

## 🔄 **Phase 3: Extract User Service**

### 3.1 Create User Service Structure

```
services/
├── user-service/
│   ├── Dockerfile
│   ├── package.json
│   ├── src/
│   │   ├── main.ts
│   │   ├── app.module.ts
│   │   ├── domains/
│   │   │   ├── auth/
│   │   │   ├── users/
│   │   │   ├── cms/
│   │   │   └── invitations/
│   │   └── shared/
│   │       ├── database/
│   │       ├── events/
│   │       └── config/
│   └── tsconfig.json
```

### 3.2 User Service Main File

```typescript
// services/user-service/src/main.ts
import { NestFactory } from '@nestjs/core';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';
import { AppModule } from './app.module';

async function bootstrap() {
  // Create HTTP server
  const app = await NestFactory.create(AppModule);
  
  // Add microservice for inter-service communication
  app.connectMicroservice<MicroserviceOptions>({
    transport: Transport.REDIS,
    options: {
      host: process.env.REDIS_HOST || 'localhost',
      port: process.env.REDIS_PORT || 6379,
    },
  });
  
  await app.startAllMicroservices();
  await app.listen(process.env.PORT || 3001);
  
  console.log('User Service running on port:', process.env.PORT || 3001);
}

bootstrap();
```

### 3.3 User Service App Module

```typescript
// services/user-service/src/app.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

// Import your existing modules
import { AuthModule } from './domains/auth/auth.module';
import { UsersModule } from './domains/users/users.module';
import { CMSModule } from './domains/cms/cms.module';
import { InvitationsModule } from './domains/invitations/invitations.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env.user-service', // Service-specific env
    }),
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: process.env.DB_HOST,
      port: +process.env.DB_PORT,
      username: process.env.DB_USERNAME,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
      autoLoadEntities: true,
      synchronize: false,
    }),
    
    // Business modules
    AuthModule,
    UsersModule,
    CMSModule,
    InvitationsModule,
  ],
})
export class AppModule {}
```

### 3.4 User Service Package.json

```json
{
  "name": "onepe-user-service",
  "version": "1.0.0",
  "main": "dist/main.js",
  "scripts": {
    "build": "nest build",
    "start": "node dist/main",
    "start:dev": "nest start --watch",
    "start:debug": "nest start --debug --watch"
  },
  "dependencies": {
    "@nestjs/common": "^10.0.0",
    "@nestjs/core": "^10.0.0",
    "@nestjs/microservices": "^10.0.0",
    "@nestjs/typeorm": "^10.0.0",
    "typeorm": "^0.3.0",
    "pg": "^8.8.0",
    "redis": "^4.6.0"
  }
}
```

### 3.5 User Service Dockerfile

```dockerfile
# services/user-service/Dockerfile
FROM node:18-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --only=production

COPY dist/ ./dist/

EXPOSE 3001

CMD ["node", "dist/main"]
```

---

## 🔄 **Phase 4: Extract Communication Service**

### 4.1 Communication Service Structure

```typescript
// services/communication-service/src/app.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NotificationModule } from './domains/notifications/notification.module';
import { EventBusModule } from './shared/events/event-bus.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env.communication-service',
    }),
    EventBusModule,
    NotificationModule,
  ],
})
export class AppModule {}
```

### 4.2 Enhanced Notification Service

```typescript
// services/communication-service/src/domains/notifications/notification.service.ts
import { Injectable, OnModuleInit } from '@nestjs/common';
import { EventBusService } from '../../shared/events/event-bus.service';
import { EventTypes } from '../../shared/events/event-types';

@Injectable()
export class NotificationService implements OnModuleInit {
  constructor(private readonly eventBus: EventBusService) {}
  
  async onModuleInit() {
    // Listen for events that trigger notifications
    await this.eventBus.subscribe(EventTypes.USER_CREATED, this.sendWelcomeMessage.bind(this));
    await this.eventBus.subscribe(EventTypes.WALLET_CREDITED, this.sendCreditNotification.bind(this));
    await this.eventBus.subscribe(EventTypes.RECHARGE_COMPLETED, this.sendRechargeConfirmation.bind(this));
  }
  
  private async sendWelcomeMessage(payload: any): Promise<void> {
    const { userId, phone } = payload.data;
    
    await this.sendSMS(phone, 'Welcome to OnePe! Your account has been created successfully.');
    
    await this.eventBus.publish(EventTypes.NOTIFICATION_SENT, {
      userId,
      type: 'welcome',
      channel: 'sms',
    });
  }
  
  private async sendCreditNotification(payload: any): Promise<void> {
    // Implementation for wallet credit notification
  }
  
  private async sendRechargeConfirmation(payload: any): Promise<void> {
    // Implementation for recharge confirmation
  }
}
```

---

## 🔄 **Phase 5: Extract Financial Service**

### 5.1 Financial Service App Module

```typescript
// services/financial-service/src/app.module.ts
import { Module } from '@nestjs/common';
import { WalletModule } from './domains/wallet/wallet.module';
import { PaymentsModule } from './domains/payments/payments.module';
import { TransactionsModule } from './domains/transactions/transactions.module';

@Module({
  imports: [
    WalletModule,
    PaymentsModule,
    TransactionsModule,
  ],
})
export class AppModule {}
```

---

## 🔄 **Phase 6: Extract Telecom Service**

### 6.1 Telecom Service App Module

```typescript
// services/telecom-service/src/app.module.ts
import { Module } from '@nestjs/common';
import { RechargeModule } from './domains/recharge/recharge.module';
import { PlansModule } from './domains/plans/plans.module';

@Module({
  imports: [
    RechargeModule,
    PlansModule,
  ],
})
export class AppModule {}
```

---

## 🐳 **Phase 7: Docker Compose Setup**

### 7.1 Complete Docker Compose

```yaml
# docker-compose.yml
version: '3.8'

services:
  # Infrastructure
  postgres:
    image: postgres:15
    environment:
      POSTGRES_DB: onepe
      POSTGRES_USER: onepe
      POSTGRES_PASSWORD: password
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data
  
  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"
    volumes:
      - redis_data:/data
  
  # API Gateway
  nginx:
    image: nginx:alpine
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./nginx.conf:/etc/nginx/nginx.conf
    depends_on:
      - user-service
      - financial-service
      - telecom-service
      - communication-service
  
  # Microservices
  user-service:
    build: ./services/user-service
    ports:
      - "3001:3001"
    environment:
      - DB_HOST=postgres
      - DB_PORT=5432
      - DB_USERNAME=onepe
      - DB_PASSWORD=password
      - DB_NAME=onepe
      - REDIS_HOST=redis
      - REDIS_PORT=6379
      - PORT=3001
    depends_on:
      - postgres
      - redis
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:3001/health"]
      interval: 30s
      timeout: 10s
      retries: 3
  
  financial-service:
    build: ./services/financial-service
    ports:
      - "3002:3002"
    environment:
      - DB_HOST=postgres
      - REDIS_HOST=redis
      - PORT=3002
    depends_on:
      - postgres
      - redis
  
  telecom-service:
    build: ./services/telecom-service
    ports:
      - "3003:3003"
    environment:
      - DB_HOST=postgres
      - REDIS_HOST=redis
      - PORT=3003
    depends_on:
      - postgres
      - redis
  
  communication-service:
    build: ./services/communication-service
    ports:
      - "3004:3004"
    environment:
      - REDIS_HOST=redis
      - PORT=3004
      - SMS_API_KEY=your_sms_api_key
      - EMAIL_API_KEY=your_email_api_key
    depends_on:
      - redis

volumes:
  postgres_data:
  redis_data:
```

### 7.2 Nginx Configuration

```nginx
# nginx.conf
events {
    worker_connections 1024;
}

http {
    upstream user_service {
        server user-service:3001;
    }
    
    upstream financial_service {
        server financial-service:3002;
    }
    
    upstream telecom_service {
        server telecom-service:3003;
    }
    
    upstream communication_service {
        server communication-service:3004;
    }
    
    server {
        listen 80;
        
        # User Service routes
        location /auth {
            proxy_pass http://user_service;
        }
        
        location /users {
            proxy_pass http://user_service;
        }
        
        location /cms {
            proxy_pass http://user_service;
        }
        
        # Financial Service routes
        location /wallet {
            proxy_pass http://financial_service;
        }
        
        location /payments {
            proxy_pass http://financial_service;
        }
        
        location /transactions {
            proxy_pass http://financial_service;
        }
        
        # Telecom Service routes
        location /recharge {
            proxy_pass http://telecom_service;
        }
        
        location /plans {
            proxy_pass http://telecom_service;
        }
        
        # Communication Service routes
        location /notifications {
            proxy_pass http://communication_service;
        }
        
        # Health checks
        location /health {
            return 200 'OK';
            add_header Content-Type text/plain;
        }
    }
}
```

---

## 🚀 **Deployment Commands**

### Start All Services:
```bash
# Build and start all services
docker-compose up --build

# Start in detached mode
docker-compose up -d

# Scale specific service
docker-compose up --scale user-service=3
```

### Development Commands:
```bash
# Start individual service for development
cd services/user-service
npm run start:dev

# Run database migrations
npm run migration:run

# Check service health
curl http://localhost:3001/health
```

---

## 📊 **Monitoring & Observability**

### Health Check Endpoints:
```typescript
// Each service gets a health controller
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
        redis: await this.checkRedis(),
      }
    };
  }
}
```

### Event Monitoring Dashboard:
```bash
# View event logs
docker logs -f onepe-user-service
docker logs -f onepe-financial-service

# Redis event monitoring
redis-cli monitor
```

---

## 🎯 **Migration Checklist**

### Phase 1: ✅ Preparation
- [ ] Restructure code into domains
- [ ] Create domain modules  
- [ ] Update main app module
- [ ] Test monolith still works

### Phase 2: ✅ Event Bus
- [ ] Create EventBusService
- [ ] Define event types
- [ ] Update services to publish events
- [ ] Update services to listen to events
- [ ] Test event flow

### Phase 3: ✅ User Service
- [ ] Create user service structure
- [ ] Move auth, users, cms, invitations modules
- [ ] Create Dockerfile
- [ ] Test user service independently
- [ ] Update nginx routing

### Phase 4: ✅ Communication Service
- [ ] Extract notification module
- [ ] Set up event listeners
- [ ] Test SMS/email sending
- [ ] Monitor notification events

### Phase 5: ✅ Financial Service
- [ ] Extract wallet, payments, transactions
- [ ] Set up payment webhooks
- [ ] Test payment flows
- [ ] Monitor financial events

### Phase 6: ✅ Telecom Service
- [ ] Extract recharge and plans modules
- [ ] Test recharge providers
- [ ] Test plan management
- [ ] Monitor recharge events

### Phase 7: ✅ Production Ready
- [ ] Set up monitoring
- [ ] Configure logging
- [ ] Set up CI/CD pipeline
- [ ] Load testing
- [ ] Security audit

---

## 💡 **Key Success Factors**

1. **Database Strategy**: Keep shared database initially, split later
2. **Event-First**: Always publish events, even if no listeners yet
3. **Backward Compatibility**: Keep old API endpoints during migration
4. **Gradual Traffic**: Route 10% → 50% → 100% traffic to new services
5. **Rollback Plan**: Always keep monolith deployable as fallback

**This is your complete roadmap! Each phase builds on the previous one, ensuring zero downtime migration.** 🚀

Would you like me to start implementing any specific phase?