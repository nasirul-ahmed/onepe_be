# Upload Service

The Upload Service provides file upload functionality using AWS S3 storage with comprehensive error handling and monitoring.

## Features

- **AWS S3 Integration**: Upload files to AWS S3 with server-side encryption
- **File Type Validation**: Configurable MIME type validation for security
- **Presigned URLs**: Generate temporary URLs for file access and uploads
- **Batch Operations**: Support for multiple file operations
- **Error Handling**: Comprehensive error handling with monitoring
- **Memory Efficient**: Stream-based file processing for large files

## Configuration

The service uses `UploadConfigService` for configuration:

```typescript
// Allowed MIME types (configurable)
allowedMIMETypes = new Set(['image/jpeg', 'image/png', 'image/webp'])

// S3 Configuration
- accessKey: AWS access key
- secretKey: AWS secret key  
- region: AWS region
- bucketName: S3 bucket name
```

## Upload Directories

Predefined upload directories:

```typescript
enum UploadDirs {
  USER_PROFILE = 'userProfile',
  BANNER_IMAGE = 'bannerImage',
}
```

## Core Methods

### Upload File
```typescript
upload({ file, dir }: UploadArgs): Promise<string>
```
- Uploads a file to the specified directory
- Returns the file path/key in S3
- Automatically generates unique filename with UUID
- Applies server-side encryption (AES256)

### Presigned GET URL
```typescript
presignedGetObject(object: string, expire?: number): Promise<string>
```
- Generates temporary download URL for a file
- Default expiration: 7 days
- Used for secure file access

### Presigned PUT URL
```typescript
presignedPutObject(key: string, contentType: string): Promise<string>
```
- Generates temporary upload URL for client-side uploads
- Expiration: 5 hours (18000 seconds)
- Allows direct client-to-S3 uploads

### Delete File
```typescript
removeObject(object: string): Promise<void>
```
- Deletes a single file from S3
- Includes error handling and logging

### Batch Delete
```typescript
deleteAllObjectsInFolder(folderPath: string): Promise<void>
```
- Deletes all files in a specific folder/prefix
- Useful for cleanup operations

### Get Image URLs
```typescript
getImageUrl(key: string): Promise<string>
fetchMultipleImageUrls(paths: string[]): Promise<{key: string, value: string}[]>
```
- Generate presigned URLs for single or multiple files
- Optimized for batch operations

## File Upload Interface

```typescript
interface FileUpload {
  filename: string;
  mimetype: string;
  encoding: string;
  createReadStream: () => Readable;
}

interface UploadArgs {
  file?: Promise<FileUpload> | FileUpload;
  dir: string;
}
```

## Error Codes

The upload service uses specific error codes for consistent error handling:

- `UPLOAD_FILE_TOO_LARGE` (8000): File size exceeds limit
- `UPLOAD_INVALID_FILE_TYPE` (8001): File type not allowed
- `UPLOAD_INVALID_FILE_EXTENSION` (8002): Invalid file extension
- `UPLOAD_S3_ERROR` (8003): AWS S3 operation failed
- `UPLOAD_FILE_PROCESSING_ERROR` (8004): Error processing file
- `UPLOAD_PRESIGNED_URL_ERROR` (8005): Failed to generate presigned URL
- `UPLOAD_DELETE_ERROR` (8006): Failed to delete file
- `UPLOAD_BUCKET_NOT_FOUND` (8007): S3 bucket not found

## Security Features

1. **MIME Type Validation**: Only allowed file types can be uploaded
2. **File Extension Validation**: Validates file extensions
3. **Server-Side Encryption**: All uploads use AES256 encryption
4. **Presigned URL Expiration**: Time-limited access to files
5. **Unique Filenames**: UUID-based naming prevents conflicts

## Usage Examples

### Basic File Upload
```typescript
const uploadResult = await uploadService.upload({
  file: fileUpload, // From GraphQL upload or similar
  dir: UploadDirs.USER_PROFILE
});
console.log('File uploaded to:', uploadResult);
```

### Generate Download URL
```typescript
const downloadUrl = await uploadService.presignedGetObject('userProfile/abc123.jpg');
console.log('Download URL:', downloadUrl);
```

### Delete File
```typescript
await uploadService.removeObject('userProfile/abc123.jpg');
console.log('File deleted successfully');
```

### Batch URL Generation
```typescript
const paths = ['file1.jpg', 'file2.png'];
const urls = await uploadService.fetchMultipleImageUrls(paths);
urls.forEach(({ key, value }) => {
  console.log(`${key}: ${value}`);
});
```

## Module Integration

The Upload Service is configured as a Global module:

```typescript
@Global()
@Module({
  providers: [UploadService],
  exports: [UploadService],
  imports: [UploadConfigModule, MonitoringModule],
})
export class UploadModule {}
```

## Configuration Required

Environment variables needed:

```env
# AWS S3 Configuration
AWS_ACCESS_KEY_ID=your_access_key
AWS_SECRET_ACCESS_KEY=your_secret_key
AWS_REGION=your_region
S3_BUCKET_NAME=your_bucket_name
```

## Monitoring & Logging

The service integrates with `MonitoringService` for:
- Upload success/failure tracking
- Error logging with context
- Performance monitoring
- Debug information for troubleshooting

## Best Practices

1. **File Size Limits**: Implement client-side and server-side file size validation
2. **Virus Scanning**: Consider integrating virus scanning for uploaded files
3. **CDN Integration**: Use CloudFront or similar CDN for faster file delivery
4. **Backup Strategy**: Implement S3 versioning and cross-region replication
5. **Access Control**: Use IAM policies to restrict S3 access appropriately

## Improvements Implemented

1. ✅ **Fixed Error Handling**: Proper error handling with custom error codes
2. ✅ **Removed Dependencies**: Eliminated problematic file-type detection
3. ✅ **Simplified File Processing**: Basic MIME type and extension validation
4. ✅ **Proper Async/Await**: Fixed callback-based S3 operations
5. ✅ **Monitoring Integration**: Proper logging throughout the service
6. ✅ **Memory Efficiency**: Stream-based file processing (with room for improvement)

## Future Enhancements

1. **Stream-based Uploads**: Implement streaming for very large files
2. **Image Processing**: Add thumbnail generation and image optimization
3. **Progress Tracking**: Real-time upload progress for large files
4. **Multiple Storage Providers**: Support for different cloud providers
5. **Chunked Uploads**: Support for resumable uploads
