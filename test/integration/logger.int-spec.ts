import { Logger } from '@nestjs/common';
import { AppLogger } from '../../src/modules/app-logger/services/app-logger.service';

/**
 * M12.12: Nest's Logger hands the app logger an Error, a stack string and a context. Those used to
 * print as `"message":{}` with no context, which hid scheduler failures. No database needed.
 */
describe('App logger: Nest calls (M12.12)', () => {
  const lines: Array<{ level: string; entry: { message: string; context?: string } }> = [];
  const record = (level: string) => (entry) => lines.push({ level, entry });
  const base = {
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
    debug: record('debug'),
    trace: record('trace'),
  };
  const appLogger = new AppLogger({ child: () => base }, { level: 'trace', maxDepth: 3 } as never);

  beforeAll(() => Logger.overrideLogger(appLogger.CommonLoggerInterface));
  afterAll(() => Logger.overrideLogger(true as never));
  beforeEach(() => (lines.length = 0));

  it('prints an Error message, its stack and the logger context', () => {
    new Logger('ServiceOrderScheduler').error(new Error('relation "x" does not exist'));

    expect(lines).toHaveLength(1);
    const { level, entry } = lines[0];
    expect(level).toBe('error');
    expect(typeof entry.message).toBe('string');
    expect(entry.message).toContain('relation \\"x\\" does not exist');
    expect(entry.message).toContain('at '); // the stack
    expect(entry.context).toBe('ServiceOrderScheduler');
  });

  it('keeps a message with a separate stack and context', () => {
    const err = new Error('boom');
    new Logger('Cron').error('sweep failed', err.stack);

    const { entry } = lines[0];
    expect(entry.message).toMatch(/^sweep failed, error: /);
    expect(entry.message).toContain('boom');
    expect(entry.context).toBe('Cron');
  });

  it('keeps context on plain log and warn lines', () => {
    new Logger('Bootstrap').log('listening');
    new Logger('Bootstrap').warn('slow start');

    expect(lines.map((l) => [l.level, l.entry.message, l.entry.context])).toEqual([
      ['info', 'listening', 'Bootstrap'],
      ['warn', 'slow start', 'Bootstrap'],
    ]);
  });

  it('prints objects as text with sensitive fields masked', () => {
    new Logger('Payments').log({ orderId: 'o1', token: 'secret-token' });

    const { entry } = lines[0];
    expect(entry.message).toContain('"orderId":"o1"');
    expect(entry.message).not.toContain('secret-token');
  });

  it('still accepts the app style (message, payload)', () => {
    appLogger.CommonLoggerInterface.error('failed', { context: 'Topup', data: { id: 1 }, error: new Error('x') });

    const { entry } = lines[0];
    expect(entry.context).toBe('Topup');
    expect(entry.message).toContain('"id":1');
    expect(entry.message).toContain('"message":"x"');
  });
});
