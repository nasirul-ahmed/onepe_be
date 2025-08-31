import { Types } from 'mongoose';

/**
 * Safely convert value to MongoDB ObjectId
 * @param id string or ObjectId
 * @returns ObjectId or null if invalid
 */
export function convertToObjectId(id: string | Types.ObjectId | null | undefined): Types.ObjectId | null {
  if (!id) return null;

  if (Types.ObjectId.isValid(id)) {
    return id instanceof Types.ObjectId ? id : new Types.ObjectId(id);
  }

  return null;
}
