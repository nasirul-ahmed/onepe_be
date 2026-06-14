import { AsyncLocalStorage } from 'async_hooks';
import { IAsyncStorageData } from './async-storage-types';

export const asyncLocalStorage = new AsyncLocalStorage<Map<string, IAsyncStorageData>>();
