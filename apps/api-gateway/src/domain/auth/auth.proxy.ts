import { Inject, Injectable } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { lastValueFrom } from 'rxjs';

@Injectable()
export class AuthProxy {
  constructor(@Inject('AUTH_SERVICE') private readonly authClient: ClientProxy) {}

  login(payload: any) {
    return lastValueFrom(this.authClient.send('auth.login', payload));
  }

  refresh(payload: any) {
    return lastValueFrom(this.authClient.send('auth.refresh', payload));
  }

  logout(payload: any) {
    return lastValueFrom(this.authClient.send('auth.logout', payload));
  }
}
