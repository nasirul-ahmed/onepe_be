# Banner Module

The Banner module provides functionality for managing and displaying banners across the application.

## Features

- **CRUD Operations**: Create, read, update, and delete banners
- **Position Management**: Display banners in specific positions (TOP, BOTTOM, SIDEBAR, etc.)
- **Activity Control**: Enable/disable banners with start and end dates
- **Priority System**: Control banner display order with priority values
- **Analytics**: Track impressions and clicks with CTR calculation
- **Styling**: Custom CSS styling and appearance configuration

## API Endpoints

### Create Banner
- **POST** `/banners`
- **Auth Required**: Yes
- Creates a new banner with the provided configuration

### Get All Banners (Paginated)
- **GET** `/banners`
- **Query Parameters**:
  - `page` (optional): Page number (default: 1)
  - `limit` (optional): Items per page (default: 10)
  - `isActive` (optional): Filter by active status
  - `position` (optional): Filter by banner position
  - `type` (optional): Filter by banner type
- Returns paginated list of banners with metadata

### Get Active Banners
- **GET** `/banners/active`
- **Query Parameters**:
  - `position` (optional): Filter by banner position
- Returns list of currently active banners for display

### Get Banner by ID
- **GET** `/banners/:id`
- Returns specific banner details

### Update Banner
- **PATCH** `/banners/:id`
- **Auth Required**: Yes
- Updates existing banner

### Delete Banner
- **DELETE** `/banners/:id`
- **Auth Required**: Yes
- Removes banner from system

### Record Impression
- **POST** `/banners/:id/impression`
- Records a banner impression for analytics

### Record Click
- **POST** `/banners/:id/click`
- Records a banner click for analytics

### Get Performance Stats
- **GET** `/banners/stats/performance`
- **Auth Required**: Yes
- **Query Parameters**:
  - `timeframe` (optional): 'day', 'week', 'month', 'year' (default: 'week')
- Returns banner performance statistics

## Banner Entity

### Core Fields
- `id`: Unique identifier
- `title`: Banner title
- `subtitle`: Optional subtitle
- `body`: Banner content
- `imageUrl`: Banner image URL
- `type`: Banner type (IMAGE, TEXT, HTML, VIDEO)
- `position`: Display position (TOP, BOTTOM, SIDEBAR, etc.)

### Styling Fields
- `backgroundColor`: Background color
- `textColor`: Text color
- `fontFamily`: Font family
- `fontSize`: Font size
- `fontWeight`: Font weight
- `borderRadius`: Border radius
- `borderColor`: Border color
- `borderWidth`: Border width
- `customCss`: Custom CSS styles

### Control Fields
- `isActive`: Active status
- `priority`: Display priority (higher = more prominent)
- `startDate`: Banner start date
- `endDate`: Banner end date

### Analytics Fields
- `impressions`: Total impressions count
- `clicks`: Total clicks count
- `ctr`: Click-through rate (calculated automatically)

### Metadata Fields
- `createdAt`: Creation timestamp
- `updatedAt`: Last update timestamp
- `createdBy`: User who created the banner
- `updatedBy`: User who last updated the banner

## Error Codes

The banner module uses specific error codes for consistent error handling:

- `BANNER_NOT_FOUND` (7000): Banner not found
- `BANNER_INVALID_POSITION` (7001): Invalid banner position
- `BANNER_INVALID_TYPE` (7002): Invalid banner type
- `BANNER_INVALID_DATES` (7003): Invalid start or end date
- `BANNER_ALREADY_ACTIVE` (7004): Banner is already active
- `BANNER_CREATION_FAILED` (7005): Failed to create banner
- `BANNER_UPDATE_FAILED` (7006): Failed to update banner
- `BANNER_DELETE_FAILED` (7007): Failed to delete banner
- `BANNER_INVALID_PRIORITY` (7008): Invalid priority value
- `BANNER_INVALID_IMAGE_URL` (7009): Invalid image URL

## Usage Examples

### Creating a Banner
```typescript
const bannerData = {
  title: "Welcome Banner",
  subtitle: "Join our platform today",
  type: BannerType.IMAGE,
  position: BannerPosition.TOP,
  imageUrl: "https://example.com/banner.jpg",
  backgroundColor: "#ff6b6b",
  textColor: "#ffffff",
  priority: 10,
  isActive: true,
  startDate: new Date(),
  endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30 days
};
```

### Fetching Active Banners
```typescript
// Get all active banners
const activeBanners = await bannersService.getActiveBanners();

// Get active banners for specific position
const topBanners = await bannersService.getActiveBanners(BannerPosition.TOP);
```

### Pagination Response Structure
```typescript
{
  data: Banner[], // Array of banner objects
  meta: {
    page: 1,
    limit: 10,
    total: 25,
    pages: 3,
    hasPrevious: false,
    hasNext: true
  }
}
```

## Notes

- The `targetAudience` feature has been removed to simplify the banner system
- All banners are now displayed to all users without audience targeting
- Priority determines the display order (higher priority shows first)
- CTR is automatically calculated when impressions and clicks are recorded
- Banners with past end dates or future start dates are excluded from active banner queries
