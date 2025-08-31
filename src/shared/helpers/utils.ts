import * as crypto from 'crypto';
import { nanoid as nanoidSync } from 'nanoid';

const timer = async (ms: number) => await new Promise((res) => setTimeout(res, ms));

const generateUUid = () => nanoidSync();

export const generateRandom = (maxLimit: number) => crypto.randomInt(maxLimit);

export { generateUUid, timer };
