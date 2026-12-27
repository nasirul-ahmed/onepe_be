/**
 * Creates a CMS super admin (Phase B, B7): `yarn cms:create-admin`.
 *
 * Prompts in the terminal; the password is not echoed. There is no default account or password anywhere in code
 * or migrations, so this is how the first admin is made. The new admin sets up TOTP at their first sign-in.
 * Lines can also be piped in (email, first name, last name, password, password again) for scripted setups.
 */
// organize-imports-ignore: the time zone must be set before anything else loads.
import '../bootstrap/require-utc';

import { AppConfigModule } from '@configuration/app';
import { CMS_PASSWORD_MIN_LENGTH, CmsUsersService } from '@modules/cms/cms-users.service';
import { CmsModule } from '@modules/cms/cms.module';
import { DatabaseModule } from '@modules/database';
import { MonitoringModule } from '@monitoring';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { CMSRole } from '@shared/enums/cms-enums';
import * as readline from 'readline';

@Module({ imports: [AppConfigModule, MonitoringModule, DatabaseModule, CmsModule] })
class CreateCmsAdminModule {}

type Rl = readline.Interface & { _writeToOutput?: (s: string) => void };

/** Reads one answer. Hidden answers are not echoed on a terminal. */
function makeAsker() {
  const interactive = !!process.stdin.isTTY;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: interactive }) as Rl;
  const queued: string[] = [];
  const waiting: ((line: string) => void)[] = [];
  let closed = false;
  rl.on('line', (line) => (waiting.length ? waiting.shift()!(line) : queued.push(line)));
  rl.on('close', () => {
    closed = true;
    while (waiting.length) waiting.shift()!('');
  });

  const ask = (question: string, hidden = false): Promise<string> => {
    process.stdout.write(question);
    const original = rl._writeToOutput;
    if (hidden && interactive) rl._writeToOutput = () => undefined;
    return new Promise((resolve) => {
      const done = (line: string) => {
        if (hidden && interactive) {
          rl._writeToOutput = original;
          process.stdout.write('\n');
        }
        if (!interactive) process.stdout.write('\n');
        resolve(line.trim());
      };
      if (queued.length) done(queued.shift()!);
      else if (closed) done('');
      else waiting.push(done);
    });
  };
  return { ask, close: () => rl.close() };
}

async function main(): Promise<void> {
  const { ask, close } = makeAsker();
  const email = await ask('Email: ');
  const firstName = await ask('First name: ');
  const lastName = await ask('Last name: ');
  const password = await ask(`Password (min ${CMS_PASSWORD_MIN_LENGTH} characters): `, true);
  const confirm = await ask('Password again: ', true);
  close();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('That is not a valid email address.');
  if (!firstName || !lastName) throw new Error('First and last name are required.');
  if (password !== confirm) throw new Error('The passwords do not match.');
  if (password.length < CMS_PASSWORD_MIN_LENGTH) {
    throw new Error(`The password must be at least ${CMS_PASSWORD_MIN_LENGTH} characters.`);
  }

  const app = await NestFactory.createApplicationContext(CreateCmsAdminModule, { logger: ['error'] });
  try {
    const user = await app
      .get(CmsUsersService)
      .create(
        { email, firstName, lastName, password, role: CMSRole.SUPER_ADMIN },
        { id: null, email: 'cli:cms:create-admin', ip: null, userAgent: null },
      );
    console.log(`Created super admin ${user.email} (${user.id}). TOTP is set up at the first sign-in.`);
  } finally {
    await app.close();
  }
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Could not create the admin: ${message}`);
    process.exit(1);
  });
