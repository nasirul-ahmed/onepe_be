# docs/recharge-plans/overview.md
# Recharge Plan Management Module

## Overview
This module manages mobile recharge plans, operators, and circles (geographic regions). It serves as the catalog for all recharge services offered by the platform.

## Key Features
- CRUD operations for Telecom Operators
- CRUD operations for Geographic Circles
- CRUD operations for Recharge Plans
- Plan categorization and filtering
- Bulk plan upload via CSV
- Redis caching for improved performance

## Entities
- `Operator`: Telecom service providers (JIO, Airtel, Vi, BSNL)
- `Circle`: Geographic regions (Mumbai, Karnataka, etc.)
- `Plan`: Recharge plans with various denominations and benefits

## API Endpoints
- `GET /plans` - Get plans with filtering
- `GET /plans/:id` - Get specific plan
- `POST /plans` - Create new plan (Admin)
- `PUT /plans/:id` - Update plan (Admin)
- `DELETE /plans/:id` - Delete plan (Admin)
- `GET /operators` - Get all operators
- `GET /circles` - Get all circles
- `POST /plans/bulk-upload` - Bulk upload plans (Admin)

## Caching Strategy
- Operators and Circles are cached for 24 hours
- Plan listings are cached for 1 hour with filters as cache keys
- Individual plans are cached for 2 hours