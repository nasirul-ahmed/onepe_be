import { Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
import { isValidObjectId } from 'mongoose';
import { randomInt } from 'node:crypto';

@Injectable()
export default class CommonService {
  constructor() {}

  /**
   * Return a random integer n such that start <= n < end
   * @param start
   * @param end
   * @returns number
   */
  randomNumber(start: number, end: number): number {
    if (start === end) {
      return start;
    }

    start = new Decimal(start).round().toNumber();
    end = new Decimal(end).round().toNumber();

    return randomInt(start, end);
  }

  deepClone<T>(value: T): T {
    // Check if the value is a primitive type or function
    if (typeof value !== 'object' || value === null) {
      return value; // Return the value if it's not an object (primitive or null)
    }

    // Handle Date
    if (value instanceof Date) {
      return new Date(value.getTime()) as T;
    }

    // Handle MongoDB ObjectId (leave it unchanged)
    if (isValidObjectId(value)) {
      return value as T;
    }

    // Handle Array
    if (Array.isArray(value)) {
      return value.map((item) => this.deepClone(item)) as T;
    }

    // Handle Map
    if (value instanceof Map) {
      const clonedMap = new Map();
      value.forEach((v, k) => {
        clonedMap.set(k, this.deepClone(v));
      });
      return clonedMap as T;
    }

    // Handle Set
    if (value instanceof Set) {
      const clonedSet = new Set();
      value.forEach((v) => {
        clonedSet.add(this.deepClone(v));
      });
      return clonedSet as T;
    }

    // Handle Object
    if (typeof value === 'object') {
      const clonedObj: any = {};
      Object.keys(value).forEach((key) => {
        clonedObj[key] = this.deepClone((value as any)[key]);
      });
      return clonedObj as T;
    }

    // If value doesn't match any case, return it as is
    return value;
  }

  removeProperties<T>(obj: T, properties: (keyof T)[]): T {
    properties.forEach((prop) => {
      delete obj[prop];
    });
    return obj;
  }
}
