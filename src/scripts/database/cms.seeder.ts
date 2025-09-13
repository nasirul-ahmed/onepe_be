import { Logger } from '@nestjs/common';
import { CMSRole, CMSStatus } from '@shared/enums/cms-enums';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';

export class CMSSeeder {
  private static readonly logger = new Logger(CMSSeeder.name);

  public static async run(dataSource: DataSource): Promise<void> {
    try {
      // Check if super admin already exists using raw query
      const existingSuperAdminQuery = `
        SELECT id FROM cms_users WHERE role = $1 LIMIT 1
      `;
      const existingSuperAdmin = await dataSource.query(existingSuperAdminQuery, [CMSRole.SUPER_ADMIN]);

      if (existingSuperAdmin && existingSuperAdmin.length > 0) {
        this.logger.log('CMS Super admin already exists. Skipping seeder.');
        return;
      }

      // Hash the password
      const hashedPassword = await bcrypt.hash('CMS@123!', 10);

      // Create CMS super admin user using raw query
      const insertQuery = `
        INSERT INTO cms_users (
          "firstName", 
          "lastName", 
          "email", 
          "password", 
          "role", 
          "status", 
          "authMethod", 
          "emailVerified"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `;

      await dataSource.query(insertQuery, [
        'CMS',
        'Super Admin',
        'cms@onepe.com',
        hashedPassword,
        CMSRole.SUPER_ADMIN,
        CMSStatus.ACTIVE,
        'email',
        true,
      ]);

      this.logger.log('CMS Super admin user created successfully');
      this.logger.log('Default CMS credentials:');
      this.logger.log('Email: cms@onepe.com');
      this.logger.log('Password: CMS@123!');
      this.logger.warn('Please change the default password immediately after first login!');
    } catch (error) {
      this.logger.error('Failed to create CMS super admin user:', error.message);
      throw error;
    }
  }
}
