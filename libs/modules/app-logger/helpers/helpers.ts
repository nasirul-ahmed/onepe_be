import { isValidObjectId, Types } from 'mongoose';

interface ISensitiveMap {
  [key: string]: string;
}

export const checkValidObjectId = (id: any): boolean => {
  if (!id) {
    return true;
  }
  const stringId = id.toString().toLowerCase();

  if (!isValidObjectId(stringId)) {
    return false;
  }

  const result = new Types.ObjectId(`${stringId}`);
  if (result.toString() != stringId) {
    return false;
  }

  return true;
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const blurProperty = (value: string): string => {
  return '***';
};

const isStream = (stream): boolean =>
  stream !== null && typeof stream === 'object' && typeof stream.pipe === 'function';

const hideSensitive = (data: unknown, sensitiveMap: ISensitiveMap, depth = 0, maxDepth = 2): unknown => {
  if (depth >= maxDepth) {
    return `max depth exceeded, depth: ${depth}`;
  }

  if (data?.['acceptsEncodings']) {
    return '[Request]'; // someone tries to log express request
  }

  if (data?.['sendStatus']) {
    return '[Response]'; // someone tries to log express response
  }

  if (data && checkValidObjectId(data)) {
    return data.toString();
  }

  if (Buffer.isBuffer(data)) {
    return '[Buffer]';
  }

  if (isStream(data)) {
    return '[Stream]';
  }

  if (typeof data !== 'object' || data === null) {
    return data as unknown;
  }

  if (Array.isArray(data)) {
    return data.map((item) => hideSensitive(item, sensitiveMap, depth + 1, maxDepth));
  }

  return Object.entries(data).reduce((acc, [key, value]) => {
    if (typeof value === 'object' && !(value instanceof Date)) {
      if (sensitiveMap[key.trim().toLocaleLowerCase()]) {
        return { ...acc, [key]: value ? blurProperty(value) : value };
      }

      return {
        ...acc,
        [key]: hideSensitive(value, sensitiveMap, depth + 1, maxDepth),
      };
    }

    if (sensitiveMap[key.trim().toLocaleLowerCase()]) {
      return { ...acc, [key]: value ? blurProperty(value as string) : value };
    }
    return { ...acc, [key]: value };
  }, {});
};

export const removeSensitiveData = (data: unknown, sensitive: string[], maxDepth: number): unknown => {
  const sensitiveMap: ISensitiveMap = sensitive.reduce(
    (acc, key) => ({ ...acc, [key.trim().toLocaleLowerCase()]: '***' }),
    {},
  );
  return hideSensitive(data, sensitiveMap, 0, maxDepth);
};

export const convertToPlainObject = (data): any =>
  Object.getOwnPropertyNames(data).reduce((acc, current) => ({ ...acc, [current]: data[current] }), {});
