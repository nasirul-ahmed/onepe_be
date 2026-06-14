import { Command, CommandRunner } from 'nest-commander';

@Command({ name: 'test' })
export class TestCommand extends CommandRunner {
  constructor() {
    super();
  }

  async run() {
    console.log('Test command executed');
  }
}
