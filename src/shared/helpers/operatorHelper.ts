import { OPERATOR_CIRCLE_MAP } from '@shared/constants/mobile-operators';
import { OperatorCircleEntry } from '@shared/interfaces/OperatorDetectionResult';

// Helper — get all combinations for a specific operator
export function getCombinationsForOperator(operatorId: string): OperatorCircleEntry[] {
  return OPERATOR_CIRCLE_MAP.filter((e) => e.operatorId === operatorId);
}

// Helper — build Redis cache key
export function planCacheKey(operatorId: string, circleId: string): string {
  return `plans:${operatorId}:${circleId}`;
}
