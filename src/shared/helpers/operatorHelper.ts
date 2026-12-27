import { OPERATOR_CIRCLE_MAP } from '@shared/constants/mobile-operators';
import { OperatorCircleEntry } from '@shared/interfaces/OperatorDetectionResult';

// Helper — get all combinations for a specific operator
export function getCombinationsForOperator(operatorId: string): OperatorCircleEntry[] {
  return OPERATOR_CIRCLE_MAP.filter((e) => e.operatorId === operatorId);
}

// Helper — build Redis cache key (v2: lists cached before plans could be withdrawn or hidden are ignored)
export function planCacheKey(operatorId: string, circleId: string): string {
  return `plans:v2:${operatorId}:${circleId}`;
}

/** The same plans grouped by category. Built from the list above, so both are always cleared together. */
export function planCategoriesCacheKey(operatorId: string, circleId: string): string {
  return `plans:v2:categories:${operatorId}:${circleId}`;
}
