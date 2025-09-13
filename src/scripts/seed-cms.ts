import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { CMSSeeder } from './database/cms.seeder';

async function runCMSSeeder() {
  const app = await NestFactory.create(AppModule);

  try {
    const dataSource = app.get(DataSource);
    await CMSSeeder.run(dataSource);
    console.log('✅ CMS seeder completed successfully');
  } catch (error) {
    console.error('❌ CMS seeder failed:', error.message);
  } finally {
    await app.close();
  }
}

runCMSSeeder().catch(console.error);
