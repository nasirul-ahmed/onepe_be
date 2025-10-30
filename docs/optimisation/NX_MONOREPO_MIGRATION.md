# Revised Migration Plan: NX-Style Monorepo Architecture

## 🎯 Overview: Your Better Architecture

```
CURRENT STATE                →              TARGET STATE
┌─────────────────┐                      ┌─────────────────┐
│   /src BASED    │                      │  /apps + /libs  │
│   MONOLITH      │                      │  MONOREPO       │
│                 │                      └─────────┬───────┘
│ • 17 modules    │                                │
│ • Single deploy │       ┌─────────────────────────┼─────────────────────┐
└─────────────────┘       │                       │                     │
                      ┌───▼────┐ ┌────▼────┐ ┌─────▼────┐ ┌────▼────────┐
                      │IDENTITY│ │FINANCIAL│ │ TELECOM  │ │COMMUNICATION│
                      │SERVICE │ │ SERVICE │ │ SERVICE  │ │   SERVICE   │
                      │ :3001  │ │  :3002  │ │  :3003   │ │    :3004    │
                      └────────┘ └─────────┘ └──────────┘ └─────────────┘
```

---

## 📁 **New Project Structure**

### **Root Level Organization:**
```typescript
onepe_be/
├── apps/                    # 🎯 MICROSERVICES (Each service with its own domain)
│   ├── identity-service/    
│   │   ├── src/
│   │   │   ├── domains/     # Auth, Users, CMS, Invitations logic
│   │   │   ├── controllers/ # HTTP endpoints
│   │   │   └── app/         # Service configuration
│   ├── financial-service/   
│   │   ├── src/
│   │   │   ├── domains/     # Wallet, Payments, Transactions logic
│   │   │   ├── controllers/ # HTTP endpoints  
│   │   │   └── app/         # Service configuration
│   ├── telecom-service/     
│   │   ├── src/
│   │   │   ├── domains/     # Recharge, Plans, Operators logic
│   │   │   ├── controllers/ # HTTP endpoints
│   │   │   └── app/         # Service configuration
│   └── communication-service/
│       ├── src/
│       │   ├── domains/     # Notifications logic
│       │   ├── controllers/ # HTTP endpoints
│       │   └── app/         # Service configuration
├── libs/                    # 📚 SHARED INFRASTRUCTURE ONLY
│   ├── shared/              # Common utilities, DTOs, interfaces
│   ├── database/            # Database config, entities
│   ├── cache/               # Redis, caching logic
│   ├── events/              # Event bus system
│   └── configurations/      # All config modules
├── tools/                   # 🛠️ Build tools, scripts
├── docker-compose.yml       # 🐳 All services
└── nx.json                  # 📦 Workspace configuration
```

---

## 🏗️ **Detailed Structure**

### **1. Apps Structure (Self-Contained Services)**

```typescript
apps/
├── identity-service/                    # 🔐 IDENTITY SERVICE
│   ├── project.json                     # NX project config
│   ├── tsconfig.app.json               # TypeScript config for this service
│   ├── .env.identity                   # Service-specific environment vars
│   ├── src/
│   │   ├── main.ts                     # Service entry point (port 3001)
│   │   ├── app/
│   │   │   ├── app.module.ts           # Main app module
│   │   │   └── app.controller.ts       # Health check endpoint
│   │   ├── controllers/                # HTTP endpoints
│   │   │   ├── auth.controller.ts      # /auth/* routes
│   │   │   ├── users.controller.ts     # /users/* routes
│   │   │   ├── cms.controller.ts       # /cms/* routes
│   │   │   └── invitations.controller.ts # /invitations/* routes
│   │   ├── domains/                    # 🎯 BUSINESS LOGIC (in service)
│   │   │   ├── auth/
│   │   │   │   ├── auth.module.ts
│   │   │   │   ├── auth.service.ts
│   │   │   │   ├── auth.controller.ts
│   │   │   │   ├── dto/
│   │   │   │   └── strategies/
│   │   │   ├── users/
│   │   │   │   ├── users.module.ts
│   │   │   │   ├── users.service.ts
│   │   │   │   ├── entities/
│   │   │   │   └── repositories/
│   │   │   ├── cms/
│   │   │   │   ├── cms.module.ts
│   │   │   │   ├── cms.service.ts
│   │   │   │   └── dto/
│   │   │   └── invitations/
│   │   │       ├── invitations.module.ts
│   │   │       ├── invitations.service.ts
│   │   │       └── entities/
│   │   └── environments/
│   │       ├── environment.ts          # Development config
│   │       └── environment.prod.ts     # Production config
│   └── Dockerfile                      # Docker build config
├── financial-service/                  # 💰 FINANCIAL SERVICE
│   ├── project.json
│   ├── src/
│   │   ├── main.ts
│   │   ├── app/
│   │   ├── controllers/
│   │   │   ├── wallet.controller.ts
│   │   │   ├── payments.controller.ts
│   │   │   └── transactions.controller.ts
│   │   ├── domains/                    # 🎯 FINANCIAL BUSINESS LOGIC
│   │   │   ├── wallet/
│   │   │   │   ├── wallet.module.ts
│   │   │   │   ├── wallet.service.ts
│   │   │   │   └── entities/
│   │   │   ├── payments/
│   │   │   │   ├── payments.module.ts
│   │   │   │   ├── payments.service.ts
│   │   │   │   ├── providers/
│   │   │   │   └── dto/
│   │   │   └── transactions/
│   │   │       ├── transactions.module.ts
│   │   │       ├── transactions.service.ts
│   │   │       └── entities/
│   │   └── environments/
│   └── Dockerfile
├── telecom-service/                     # 📱 TELECOM SERVICE
│   ├── project.json
│   ├── src/
│   │   ├── main.ts
│   │   ├── app/
│   │   ├── controllers/
│   │   │   ├── recharge.controller.ts
│   │   │   ├── plans.controller.ts
│   │   │   └── operators.controller.ts
│   │   ├── domains/                    # 🎯 TELECOM BUSINESS LOGIC
│   │   │   ├── recharge/
│   │   │   │   ├── recharge.module.ts
│   │   │   │   ├── recharge.service.ts
│   │   │   │   └── providers/
│   │   │   ├── plans/
│   │   │   │   ├── plans.module.ts
│   │   │   │   ├── plans.service.ts
│   │   │   │   └── entities/
│   │   │   └── operators/
│   │   │       ├── operators.module.ts
│   │   │       ├── operators.service.ts
│   │   │       └── dto/
│   │   └── environments/
│   └── Dockerfile
└── communication-service/               # 📧 COMMUNICATION SERVICE
    ├── project.json
    ├── src/
    │   ├── main.ts
    │   ├── app/
    │   ├── controllers/
    │   │   └── notifications.controller.ts
    │   ├── domains/                    # 🎯 COMMUNICATION BUSINESS LOGIC
    │   │   └── notifications/
    │   │       ├── notifications.module.ts
    │   │       ├── notifications.service.ts
    │   │       ├── channels/
    │   │       │   ├── sms.service.ts
    │   │       │   ├── email.service.ts
    │   │       │   └── push.service.ts
    │   │       └── templates/
    │   └── environments/
    └── Dockerfile
```

### **2. Libs Structure (Infrastructure Only)**

```typescript
libs/
├── shared/
│   ├── project.json
│   ├── src/
│   │   ├── index.ts
│   │   └── lib/
│   │       ├── constants/         # Global constants
│   │       ├── decorators/        # Shared decorators
│   │       ├── dtos/             # Common DTOs (base classes)
│   │       ├── enums/            # Shared enums
│   │       ├── errors/           # Custom error classes
│   │       ├── filters/          # Exception filters
│   │       ├── guards/           # AuthGuard, RateLimitGuard, CMSAuthGuard
│   │       ├── helpers/          # Utility functions
│   │       ├── interceptors/     # Logging, transform interceptors
│   │       ├── interfaces/       # Common interfaces
│   │       └── middlewares/      # Request middlewares
├── database/
│   ├── project.json
│   ├── src/
│   │   ├── index.ts
│   │   └── lib/
│   │       ├── database.module.ts    # TypeORM configuration
│   │       ├── migrations/           # Database migrations
│   │       └── base/                # Base entity classes
│   │           ├── base.entity.ts
│   │           └── base.repository.ts
├── cache/
│   ├── project.json
│   ├── src/
│   │   ├── index.ts
│   │   └── lib/
│   │       ├── cache.module.ts       # Redis configuration
│   │       └── cache.service.ts      # Cache operations
├── events/
│   ├── project.json
│   ├── src/
│   │   ├── index.ts
│   │   └── lib/
│   │       ├── event-bus.module.ts   # Event system
│   │       ├── event-bus.service.ts  # Pub/Sub service
│   │       └── event-types.ts        # Event constants
└── configurations/
    ├── project.json
    ├── src/
    │   ├── index.ts
    │   └── lib/
    │       ├── app/                  # App-level configs
    │       ├── database/             # DB configs
    │       ├── redis/               # Redis configs
    │       ├── jwt/                 # JWT configs
    │       └── payments/            # Payment provider configs
```

---

## 🔧 **Implementation Plan**

### **Phase 1: Setup NX Workspace (Week 1)**

#### 1.1 Initialize NX Monorepo
```bash
# Install NX globally
npm install -g nx

# Initialize workspace (in your existing project)
npx nx init

# Or create fresh workspace
npx create-nx-workspace@latest onepe --preset=nest
```

#### 1.2 Create nx.json Configuration
```json
{
  "version": 2,
  "projects": {
    "identity-service": "apps/identity-service",
    "financial-service": "apps/financial-service", 
    "telecom-service": "apps/telecom-service",
    "communication-service": "apps/communication-service",
    "shared": "libs/shared",
    "database": "libs/database",
    "cache": "libs/cache",
    "events": "libs/events",
    "configurations": "libs/configurations"
  },
  "defaultProject": "identity-service"
}
```

### **Phase 2: Create Shared Libraries (Week 2)**

#### 2.1 Generate Shared Libraries
```bash
# Generate shared libraries (infrastructure only)
nx g @nx/nest:lib shared
nx g @nx/nest:lib database  
nx g @nx/nest:lib cache
nx g @nx/nest:lib events
nx g @nx/nest:lib configurations
```

#### 2.2 Setup Events Library
```typescript
// libs/events/src/lib/event-bus.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { Redis } from 'ioredis';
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

  constructor(private readonly redis: Redis) {}

  async publish(event: string, data: any, service: string): Promise<void> {
    const payload: EventPayload = {
      id: uuidv4(),
      event,
      data,
      timestamp: new Date(),
      service,
    };

    await this.redis.publish(event, JSON.stringify(payload));
    this.logger.log(`Published event: ${event} from ${service}`);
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

```typescript
// libs/events/src/lib/events.module.ts
import { Global, Module } from '@nestjs/common';
import { EventBusService } from './event-bus.service';

@Global()
@Module({
  providers: [EventBusService],
  exports: [EventBusService],
})
export class EventsModule {}
```

#### 2.3 Setup Database Library
```typescript
// libs/database/src/lib/database.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.get('DB_HOST'),
        port: configService.get('DB_PORT'),
        username: configService.get('DB_USERNAME'), 
        password: configService.get('DB_PASSWORD'),
        database: configService.get('DB_NAME'),
        autoLoadEntities: true,
        synchronize: false,
        logging: ['query', 'error'],
      }),
      inject: [ConfigService],
    }),
  ],
})
export class DatabaseModule {}
```

### **Phase 3: Migrate Domain Logic to Services (Week 3-4)**

#### 3.1 Move Your Current Modules Directly to Service Domains

**Move Identity Domain to Identity Service:**
```bash
# Create domains folder in identity service
mkdir -p apps/identity-service/src/domains

# Move existing modules to service domains
mv src/modules/auth apps/identity-service/src/domains/auth
mv src/modules/users apps/identity-service/src/domains/users  
mv src/modules/cms apps/identity-service/src/domains/cms
mv src/modules/invitations apps/identity-service/src/domains/invitations
```

**Move Financial Domain to Financial Service:**
```bash
# Create domains folder in financial service
mkdir -p apps/financial-service/src/domains

# Move existing modules to service domains
mv src/modules/wallet apps/financial-service/src/domains/wallet
mv src/modules/payments apps/financial-service/src/domains/payments
mv src/modules/transactions apps/financial-service/src/domains/transactions
```

**Move Telecom Domain to Telecom Service:**
```bash
# Create domains folder in telecom service  
mkdir -p apps/telecom-service/src/domains

# Move existing modules to service domains
mv src/modules/recharge apps/telecom-service/src/domains/recharge
mv src/modules/plans apps/telecom-service/src/domains/plans
```

**Move Communication Domain to Communication Service:**
```bash
# Create domains folder in communication service
mkdir -p apps/communication-service/src/domains

# Move existing modules to service domains
mv src/modules/notifications apps/communication-service/src/domains/notifications
```

#### 3.2 Update Service App Modules to Import Local Domains

**Identity Service App Module:**
```typescript
// apps/identity-service/src/app/app.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '@onepe/database';
import { EventsModule } from '@onepe/events';
import { CacheModule } from '@onepe/cache';

// Import LOCAL domain modules
import { AuthModule } from '../domains/auth/auth.module';
import { UsersModule } from '../domains/users/users.module';
import { CmsModule } from '../domains/cms/cms.module';
import { InvitationsModule } from '../domains/invitations/invitations.module';

// Import controllers
import { AuthController } from '../controllers/auth.controller';
import { UsersController } from '../controllers/users.controller';
import { CmsController } from '../controllers/cms.controller';
import { InvitationsController } from '../controllers/invitations.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: `.env.identity`,
    }),
    DatabaseModule,     // Shared infrastructure
    EventsModule,       // Shared infrastructure
    CacheModule,        // Shared infrastructure
    
    // LOCAL business domains
    AuthModule,
    UsersModule,
    CmsModule,
    InvitationsModule,
  ],
  controllers: [
    AuthController,
    UsersController,
    CmsController,
    InvitationsController,
  ],
})
export class AppModule {}
```

**Financial Service App Module:**
```typescript
// apps/financial-service/src/app/app.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '@onepe/database';
import { EventsModule } from '@onepe/events';

// Import LOCAL domain modules
import { WalletModule } from '../domains/wallet/wallet.module';
import { PaymentsModule } from '../domains/payments/payments.module';
import { TransactionsModule } from '../domains/transactions/transactions.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: `.env.financial`,
    }),
    DatabaseModule,
    EventsModule,
    
    // LOCAL business domains
    WalletModule,
    PaymentsModule,
    TransactionsModule,
  ],
})
export class AppModule {}
```

### **Phase 4: Create Microservices in Apps (Week 5-6)**

#### 4.1 Generate Services
```bash
# Generate microservices
nx g @nx/nest:app identity-service
nx g @nx/nest:app financial-service  
nx g @nx/nest:app telecom-service
nx g @nx/nest:app communication-service
```

#### 4.2 Identity Service Setup
```typescript
// apps/identity-service/src/app/app.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '@onepe/database';
import { EventsModule } from '@onepe/events';
import { CacheModule } from '@onepe/cache';

// Import LOCAL domain modules (not from libs)
import { AuthModule } from '../domains/auth/auth.module';
import { UsersModule } from '../domains/users/users.module';
import { CmsModule } from '../domains/cms/cms.module';
import { InvitationsModule } from '../domains/invitations/invitations.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: `.env.identity`,
    }),
    DatabaseModule,    // Shared infrastructure
    EventsModule,      // Shared infrastructure
    CacheModule,       // Shared infrastructure
    
    // LOCAL domain modules
    AuthModule,
    UsersModule,
    CmsModule,
    InvitationsModule,
  ],
})
export class AppModule {}
```

```typescript
// apps/identity-service/src/app/app.controller.ts
import { Controller, Get } from '@nestjs/common';

@Controller()
export class AppController {
  @Get('health')
  getHealth() {
    return {
      service: 'identity-service',
      status: 'healthy',
      port: process.env.PORT || 3001,
      timestamp: new Date(),
    };
  }
}
```

```typescript
// apps/identity-service/src/controllers/auth.controller.ts
import { Controller, Post, Body, Get, UseGuards } from '@nestjs/common';
import { AuthService } from '../domains/auth/auth.service';  // LOCAL import
import { LoginDto, RegisterDto } from '@onepe/shared';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  async login(@Body() loginDto: LoginDto) {
    return this.authService.login(loginDto);
  }

  @Post('register')
  async register(@Body() registerDto: RegisterDto) {
    return this.authService.register(registerDto);
  }

  @Post('logout')
  @UseGuards(AuthGuard)
  async logout() {
    return this.authService.logout();
  }

  @Get('me')
  @UseGuards(AuthGuard)
  async getProfile() {
    return this.authService.getProfile();
  }
}
```

```typescript
// apps/identity-service/src/controllers/users.controller.ts
import { Controller, Get, Post, Put, Delete, Param, Body, UseGuards } from '@nestjs/common';
import { UsersService } from '../domains/users/users.service';  // LOCAL import
import { AuthGuard, CMSAuthGuard } from '@onepe/shared';

@Controller('users')
@UseGuards(AuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @UseGuards(CMSAuthGuard)  // Only CMS can list all users
  async findAll() {
    return this.usersService.findAll();
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.usersService.findOne(id);
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() updateDto: any) {
    return this.usersService.update(id, updateDto);
  }

  @Delete(':id')
  @UseGuards(CMSAuthGuard)
  async remove(@Param('id') id: string) {
    return this.usersService.remove(id);
  }
}
```

```typescript
// apps/identity-service/src/controllers/cms.controller.ts
import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import { CmsService } from '../domains/cms/cms.service';  // LOCAL import
import { CMSAuthGuard } from '@onepe/shared';

@Controller('cms')
@UseGuards(CMSAuthGuard)  // All CMS endpoints require admin access
export class CMSController {
  constructor(private readonly cmsService: CmsService) {}

  @Get('dashboard')
  async getDashboard() {
    return this.cmsService.getDashboardStats();
  }

  @Get('users')
  async getUsers() {
    return this.cmsService.getAllUsers();
  }

  @Post('users/:id/ban')
  async banUser(@Param('id') id: string) {
    return this.cmsService.banUser(id);
  }
}
```

```typescript
// apps/identity-service/src/controllers/invitations.controller.ts
import { Controller, Get, Post, Body, UseGuards } from '@nestjs/common';
import { InvitationsService } from '../domains/invitations/invitations.service';  // LOCAL import
import { AuthGuard } from '@onepe/shared';

@Controller('invitations')
@UseGuards(AuthGuard)
export class InvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Post('send')
  async sendInvitation(@Body() inviteDto: any) {
    return this.invitationsService.sendInvitation(inviteDto);
  }

  @Get('my-invitations')
  async getMyInvitations() {
    return this.invitationsService.getMyInvitations();
  }

  @Post('accept/:code')
  async acceptInvitation(@Param('code') code: string) {
    return this.invitationsService.acceptInvitation(code);
  }
}
```

#### 4.3 Financial Service Setup  
```typescript
// apps/financial-service/src/app/app.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '@onepe/database';
import { EventsModule } from '@onepe/events';

// Import LOCAL domain modules
import { WalletModule } from '../domains/wallet/wallet.module';
import { PaymentsModule } from '../domains/payments/payments.module';
import { TransactionsModule } from '../domains/transactions/transactions.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: `.env.financial`,
    }),
    DatabaseModule,
    EventsModule,
    
    // LOCAL domain modules
    WalletModule,
    PaymentsModule,
    TransactionsModule,
  ],
})
export class AppModule {}
```

#### 4.4 Service Main Files
```typescript
// apps/identity-service/src/main.ts
import { NestFactory } from '@nestjs/core';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app/app.module';
import { environment } from './environments/environment';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  
  // Global validation pipe
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }));

  // CORS for frontend
  app.enableCors({
    origin: environment.allowedOrigins,
    credentials: true,
  });
  
  // Add Redis microservice transport for inter-service communication
  app.connectMicroservice<MicroserviceOptions>({
    transport: Transport.REDIS,
    options: {
      host: process.env.REDIS_HOST || 'localhost',
      port: +(process.env.REDIS_PORT || 6379),
    },
  });
  
  await app.startAllMicroservices();
  await app.listen(process.env.PORT || 3001);
  
  console.log(`🔐 Identity Service running on port: ${process.env.PORT || 3001}`);
  console.log(`🌍 Environment: ${environment.production ? 'Production' : 'Development'}`);
}

bootstrap();
```

```typescript
// apps/identity-service/src/environments/environment.ts
export const environment = {
  production: false,
  port: 3001,
  serviceName: 'identity-service',
  allowedOrigins: ['http://localhost:3000', 'http://localhost:4200'],
  database: {
    type: 'postgres',
    host: process.env.DB_HOST || 'localhost',
    port: +(process.env.DB_PORT || 5432),
    username: process.env.DB_USERNAME || 'onepe',
    password: process.env.DB_PASSWORD || 'password',
    database: process.env.DB_NAME || 'onepe',
  },
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: +(process.env.REDIS_PORT || 6379),
  },
  jwt: {
    secret: process.env.JWT_SECRET || 'dev-secret-key',
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  },
};
```

```typescript
// apps/identity-service/src/environments/environment.prod.ts
export const environment = {
  production: true,
  port: +(process.env.PORT || 3001),
  serviceName: 'identity-service',
  allowedOrigins: [
    'https://app.onepe.com',
    'https://admin.onepe.com',
  ],
  database: {
    type: 'postgres',
    host: process.env.DB_HOST,
    port: +(process.env.DB_PORT || 5432),
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  },
  redis: {
    host: process.env.REDIS_HOST,
    port: +(process.env.REDIS_PORT || 6379),
    password: process.env.REDIS_PASSWORD,
  },
  jwt: {
    secret: process.env.JWT_SECRET,
    expiresIn: process.env.JWT_EXPIRES_IN || '24h',
  },
};
```

```dockerfile
# apps/identity-service/Dockerfile
FROM node:18-alpine

WORKDIR /app

# Copy package files
COPY package*.json ./
COPY nx.json ./
COPY tsconfig*.json ./

# Install dependencies
RUN npm ci --only=production

# Copy built application
COPY dist/apps/identity-service ./dist
COPY libs ./libs

# Expose port
EXPOSE 3001

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD curl -f http://localhost:3001/health || exit 1

# Start the service
CMD ["node", "dist/main.js"]
```

```json
// apps/identity-service/.env.identity
DB_HOST=postgres
DB_PORT=5432
DB_USERNAME=onepe
DB_PASSWORD=password
DB_NAME=onepe

REDIS_HOST=redis
REDIS_PORT=6379

JWT_SECRET=your-super-secret-jwt-key
JWT_EXPIRES_IN=7d

PORT=3001

# Service-specific settings
SERVICE_NAME=identity-service
LOG_LEVEL=info

# External API keys (if needed)
SMS_API_KEY=your-sms-api-key
EMAIL_API_KEY=your-email-api-key
```

### **Phase 5: Update Build Configuration**

#### 5.1 Update tsconfig paths
```json
// tsconfig.base.json
{
  "compilerOptions": {
    "paths": {
      "@onepe/shared": ["libs/shared/src/index.ts"],
      "@onepe/database": ["libs/database/src/index.ts"],
      "@onepe/cache": ["libs/cache/src/index.ts"], 
      "@onepe/events": ["libs/events/src/index.ts"],
      "@onepe/configurations": ["libs/configurations/src/index.ts"]
    }
  }
}
```

#### 5.2 Service-specific project.json
```json
// apps/identity-service/project.json
{
  "name": "identity-service",
  "sourceRoot": "apps/identity-service/src",
  "projectType": "application",
  "targets": {
    "build": {
      "executor": "@nx/webpack:webpack",
      "options": {
        "target": "node",
        "compiler": "tsc",
        "outputPath": "dist/apps/identity-service",
        "main": "apps/identity-service/src/main.ts",
        "tsConfig": "apps/identity-service/tsconfig.app.json",
        "generatePackageJson": true,
        "externalDependencies": "none",
        "additionalEntryPoints": []
      },
      "configurations": {
        "production": {
          "optimization": true,
          "extractLicenses": true,
          "inspect": false,
          "fileReplacements": [
            {
              "replace": "apps/identity-service/src/environments/environment.ts",
              "with": "apps/identity-service/src/environments/environment.prod.ts"
            }
          ]
        }
      }
    },
    "serve": {
      "executor": "@nx/js:node",
      "defaultConfiguration": "development",
      "options": {
        "buildTarget": "identity-service:build"
      },
      "configurations": {
        "development": {
          "buildTarget": "identity-service:build:development"
        },
        "production": {
          "buildTarget": "identity-service:build:production"
        }
      }
    },
    "lint": {
      "executor": "@nx/linter:eslint",
      "outputs": ["{options.outputFile}"],
      "options": {
        "lintFilePatterns": ["apps/identity-service/**/*.ts"]
      }
    },
    "test": {
      "executor": "@nx/jest:jest",
      "outputs": ["{workspaceRoot}/coverage/{projectRoot}"],
      "options": {
        "jestConfig": "apps/identity-service/jest.config.ts"
      }
    },
    "docker-build": {
      "executor": "@nx/run-commands:run-commands",
      "options": {
        "command": "docker build -f apps/identity-service/Dockerfile -t onepe/identity-service ."
      }
    }
  },
  "tags": ["app", "identity", "microservice"]
}
```

```json
// apps/identity-service/tsconfig.app.json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "../../dist/out-tsc",
    "module": "commonjs",
    "types": ["node"],
    "emitDecoratorMetadata": true,
    "target": "es2021"
  },
  "exclude": ["jest.config.ts", "src/**/*.spec.ts", "src/**/*.test.ts"],
  "include": ["src/**/*.ts"]
}
```

---

## 🐳 **Docker Compose with NX Structure**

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
  
  # Microservices built from apps/
  identity-service:
    build: 
      context: .
      dockerfile: apps/identity-service/Dockerfile
    ports:
      - "3001:3001"
    environment:
      - DB_HOST=postgres
      - REDIS_HOST=redis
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
    build:
      context: .
      dockerfile: apps/financial-service/Dockerfile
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
    build:
      context: .
      dockerfile: apps/telecom-service/Dockerfile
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
    build:
      context: .
      dockerfile: apps/communication-service/Dockerfile
    ports:
      - "3004:3004"
    environment:
      - REDIS_HOST=redis
      - PORT=3004
    depends_on:
      - redis

volumes:
  postgres_data:
  redis_data:
```

---

## 🚀 **Development Commands**

### **NX Commands:**
```bash
# Build specific service
nx build identity-service

# Run service in development  
nx serve identity-service

# Run all services
nx run-many --target=serve --all

# Build all services
nx run-many --target=build --all

# Test specific domain
nx test domains-identity

# Generate new library
nx g @nx/nest:lib new-feature

# Generate new app
nx g @nx/nest:app new-service
```

### **Docker Commands:**
```bash
# Build and run all services
docker-compose up --build

# Run specific service
docker-compose up identity-service

# Scale services
docker-compose up --scale identity-service=3
```

---

## 📊 **Key Benefits of This Architecture**

### **✅ Better Organization:**
- `/apps` = Deployable microservices
- `/libs` = Reusable business logic
- Clear separation of concerns

### **✅ Shared Code Management:**
- Domain logic in `libs/domains/`
- Infrastructure in `libs/configurations/`, `libs/database/`
- Common utilities in `libs/shared/`

### **✅ Build Optimization:**
- NX dependency graph for smart rebuilds
- Only affected services rebuild when libs change
- Incremental builds for faster development

### **✅ Development Experience:**
- Import any lib with `@onepe/domain-name`
- Type-safe imports across services
- Hot reload with dependency tracking

---

## 🎯 **CMS/Admin API Architecture Options**

### **Option 1: Dedicated Admin Gateway Service (RECOMMENDED)**

```typescript
onepe_be/
├── apps/
│   ├── admin-gateway/                   # 🎯 NEW: Admin/CMS Gateway
│   │   ├── src/
│   │   │   ├── controllers/
│   │   │   │   ├── admin-users.controller.ts      # User management
│   │   │   │   ├── admin-financial.controller.ts  # Financial reports
│   │   │   │   ├── admin-telecom.controller.ts    # Recharge monitoring
│   │   │   │   ├── admin-dashboard.controller.ts  # Overall dashboard
│   │   │   │   └── admin-analytics.controller.ts  # Cross-service analytics
│   │   │   ├── services/
│   │   │   │   ├── identity.client.ts        # Calls identity-service
│   │   │   │   ├── financial.client.ts       # Calls financial-service
│   │   │   │   ├── telecom.client.ts         # Calls telecom-service
│   │   │   │   └── communication.client.ts   # Calls communication-service
│   │   │   └── aggregators/
│   │   │       ├── dashboard.aggregator.ts   # Combines data from all services
│   │   │       └── reports.aggregator.ts     # Cross-service reporting
│   ├── identity-service/                # User authentication (no CMS)
│   ├── financial-service/               # Financial operations (no CMS)
│   ├── telecom-service/                 # Telecom operations (no CMS)
│   └── communication-service/           # Notifications (no CMS)
```

**Benefits:**
- ✅ Single entry point for all admin operations
- ✅ Can aggregate data from all services
- ✅ Services remain focused on their core business logic
- ✅ Easy to implement admin-specific features (analytics, reporting)
- ✅ Can handle complex cross-service operations

### **Option 2: CMS in Each Service + Admin Gateway**

```typescript
onepe_be/
├── apps/
│   ├── admin-gateway/                   # Aggregation & Dashboard
│   │   ├── src/controllers/
│   │   │   ├── dashboard.controller.ts  # Cross-service dashboard
│   │   │   └── reports.controller.ts    # Combined reports
│   ├── identity-service/                
│   │   ├── src/domains/cms/             # User-specific admin operations
│   ├── financial-service/               
│   │   ├── src/domains/cms/             # Financial admin operations
│   ├── telecom-service/                 
│   │   ├── src/domains/cms/             # Telecom admin operations
│   └── communication-service/           
│       ├── src/domains/cms/             # Communication admin operations
```

**Benefits:**
- ✅ Domain expertise stays with each service
- ✅ Admin gateway handles only cross-service concerns
- ✅ Better separation of concerns

### **Option 3: Database-Level Admin Service (Advanced)**

```typescript
onepe_be/
├── apps/
│   ├── admin-service/                   # Direct DB access for reports
│   │   ├── src/
│   │   │   ├── controllers/
│   │   │   ├── repositories/            # Direct DB queries
│   │   │   └── aggregators/             # Complex analytics
│   ├── identity-service/                # Business operations only
│   ├── financial-service/               # Business operations only
│   ├── telecom-service/                 # Business operations only
│   └── communication-service/           # Business operations only
```

---

## 🚀 **RECOMMENDED: Option 1 - Admin Gateway Implementation**

### **Admin Gateway Service Structure:**

```typescript
apps/admin-gateway/
├── src/
│   ├── main.ts                          # Runs on port 3005
│   ├── app/
│   │   ├── app.module.ts               # Admin gateway configuration
│   │   └── app.controller.ts           # Health check
│   ├── controllers/
│   │   ├── admin-dashboard.controller.ts    # GET /admin/dashboard
│   │   ├── admin-users.controller.ts        # GET /admin/users, POST /admin/users/:id/ban
│   │   ├── admin-financial.controller.ts    # GET /admin/transactions, /admin/wallet-stats
│   │   ├── admin-telecom.controller.ts      # GET /admin/recharge-stats, /admin/failed-recharges
│   │   └── admin-analytics.controller.ts    # GET /admin/reports/*
│   ├── clients/
│   │   ├── identity.client.ts          # HTTP calls to identity-service
│   │   ├── financial.client.ts         # HTTP calls to financial-service
│   │   ├── telecom.client.ts           # HTTP calls to telecom-service
│   │   └── communication.client.ts     # HTTP calls to communication-service
│   ├── aggregators/
│   │   ├── dashboard.aggregator.ts     # Combines data from all services
│   │   ├── user.aggregator.ts          # User + wallet + recharge data
│   │   └── reports.aggregator.ts       # Financial + telecom reports
│   └── guards/
│       └── admin-auth.guard.ts         # Super admin authentication
```

### **Key Benefits of Admin Gateway:**
- ✅ **Single Entry Point**: All admin operations go through one service
- ✅ **Data Aggregation**: Can combine data from multiple services
- ✅ **Service Independence**: Business services focus on core operations
- ✅ **Advanced Features**: Cross-service analytics, reporting, monitoring
- ✅ **Security**: Centralized admin authentication and authorization
- ✅ **Performance**: Can cache frequently accessed admin data

### **Implementation Example:**

```typescript
// apps/admin-gateway/src/controllers/admin-dashboard.controller.ts
@Controller('admin/dashboard')
@UseGuards(AdminAuthGuard)
export class AdminDashboardController {
  constructor(
    private readonly identityClient: IdentityClient,
    private readonly financialClient: FinancialClient,
    private readonly telecomClient: TelecomClient,
    private readonly dashboardAggregator: DashboardAggregator,
  ) {}

  @Get()
  async getDashboard() {
    // Aggregates data from all services
    const [userStats, financialStats, telecomStats] = await Promise.all([
      this.identityClient.getUserStats(),
      this.financialClient.getTransactionStats(),
      this.telecomClient.getRechargeStats(),
    ]);

    return this.dashboardAggregator.combineDashboardData({
      userStats,
      financialStats,
      telecomStats,
    });
  }

  @Get('users/:id/complete')
  async getUserCompleteProfile(@Param('id') userId: string) {
    // Gets user data from all services
    const [profile, wallet, transactions, recharges] = await Promise.all([
      this.identityClient.getUser(userId),
      this.financialClient.getWallet(userId),
      this.financialClient.getTransactions(userId),
      this.telecomClient.getRecharges(userId),
    ]);

    return { profile, wallet, transactions, recharges };
  }
}
```

### **Service Communication:**
```typescript
// Each service provides admin endpoints for the gateway
// apps/identity-service/src/controllers/admin.controller.ts
@Controller('admin')
export class AdminController {
  @Get('users/stats')
  async getUserStats() {
    return {
      totalUsers: await this.usersService.count(),
      activeUsers: await this.usersService.countActive(),
      newUsersToday: await this.usersService.countNewToday(),
    };
  }

  @Get('users/:id')
  async getUser(@Param('id') id: string) {
    return this.usersService.findOneForAdmin(id);
  }
}
```

---

## 🎯 **Updated Migration Plan**

## 🎯 **Updated Migration Plan**

### **Final Architecture with Admin Gateway:**

```typescript
onepe_be/
├── apps/                                # 🎯 MICROSERVICES
│   ├── admin-gateway/                   # 🎛️ Admin/CMS operations (port 3005)
│   │   ├── src/controllers/             # Admin API endpoints
│   │   ├── src/clients/                 # Service communication
│   │   └── src/aggregators/             # Cross-service data combination
│   ├── identity-service/                # 🔐 Auth, Users (port 3001)
│   │   └── src/domains/                 # auth, users, invitations
│   ├── financial-service/               # 💰 Wallet, Payments (port 3002)
│   │   └── src/domains/                 # wallet, payments, transactions
│   ├── telecom-service/                 # 📱 Recharge, Plans (port 3003)
│   │   └── src/domains/                 # recharge, plans, operators
│   └── communication-service/           # 📧 Notifications (port 3004)
│       └── src/domains/                 # notifications
├── libs/                                # 📚 SHARED INFRASTRUCTURE
│   ├── shared/                          # Guards, DTOs, utilities
│   ├── database/                        # DB configuration
│   ├── cache/                           # Redis configuration
│   ├── events/                          # Event bus system
│   ├── modules/                         # Different types of modules
│   └── configurations/                  # Config modules
```

### **Migration Phases:**

### Phase 1: ✅ Setup NX Workspace
- [ ] Initialize NX monorepo
- [ ] Configure nx.json and tsconfig paths
- [ ] Install required dependencies

### Phase 2: ✅ Create Shared Libraries  
- [ ] Generate shared, database, cache, events libs
- [ ] Move configurations to libs/configurations
- [ ] Setup event bus system

### Phase 3: ✅ Migrate Domain Logic
- [ ] Move existing modules to service domains (not libs)
- [ ] Update import paths to use local domains
- [ ] Test domain modules work within each service

### Phase 4: ✅ Create Microservices
- [ ] Generate 5 service apps (including admin-gateway)
- [ ] Import local domain modules within each service
- [ ] Setup service-specific configs

### Phase 5: ✅ Setup Admin Gateway
- [ ] Create admin-gateway service
- [ ] Implement service clients for inter-service communication
- [ ] Create data aggregators for cross-service operations
- [ ] Move all CMS/admin logic to admin-gateway

### Phase 6: ✅ Docker & Deployment
- [ ] Create Dockerfiles for each service
- [ ] Setup docker-compose.yml with all 5 services
- [ ] Test full system with admin operations

---

## 🚀 **Commands to Start Implementation**

```bash
# Generate all services including admin gateway
nx g @nx/nest:app identity-service
nx g @nx/nest:app financial-service
nx g @nx/nest:app telecom-service
nx g @nx/nest:app communication-service
nx g @nx/nest:app admin-gateway

# Generate shared infrastructure libraries
nx g @nx/nest:lib shared
nx g @nx/nest:lib database
nx g @nx/nest:lib cache
nx g @nx/nest:lib events
nx g @nx/nest:lib configurations

# Build and run all services
nx run-many --target=build --all
docker-compose up --build
```

---

## 🎯 **Final Service Responsibilities**

| Service | Port | Responsibilities | CMS/Admin |
|---------|------|------------------|-----------|
| **admin-gateway** | 3005 | Admin dashboard, user management, reports, analytics | ✅ ALL |
| **identity-service** | 3001 | Auth, users, invitations, JWT | ❌ No CMS |
| **financial-service** | 3002 | Wallet, payments, transactions | ❌ No CMS |
| **telecom-service** | 3003 | Recharge, plans, operators | ❌ No CMS |
| **communication-service** | 3004 | Notifications, SMS, email | ❌ No CMS |

**Each business service provides admin endpoints for the admin-gateway to consume, but NO direct CMS controllers.**

This architecture gives you the best of both worlds: **clean separation** and **powerful admin capabilities**! 🚀