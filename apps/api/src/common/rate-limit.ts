/**
 * Three rate-limit buckets, and the guard that decides whose budget a request spends.
 *
 * `RATE_LIMIT_GLOBAL`, `RATE_LIMIT_AUTH` and `RATE_LIMIT_IMPORT` are three
 * different budgets because the requests cost three different amounts. An
 * ordinary read is a keyset page; a login runs scrypt, which is memory-hard on
 * purpose and is therefore also a denial-of-service lever pointed at us; an
 * import parses thousands of rows and writes them. One number cannot be right for
 * all three.
 *
 * `@nestjs/throttler` applies **every** configured throttler to every route, so
 * naming three of them and stopping there would charge each login against the
 * auth budget *and* the import budget. The three decorators below are the opt-out
 * that makes each controller sit in exactly one bucket, and they exist as named
 * decorators rather than as inline `SkipThrottle` calls so that "which bucket is
 * this route in" is one word at the top of the controller instead of a set
 * difference the reader has to compute.
 */
import { Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  SkipThrottle,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { CLIENT_ADDRESS_HEADER, verifyClientAddress } from '@fin/shared/server';
import type { Request } from 'express';
import type { ApiConfig } from '../config/config';
import { API_CONFIG } from '../config/config.module';
import { REQUEST_USER, type TokenUser } from './service-token.guard';

export const RATE_BUCKET_GLOBAL = 'global';
export const RATE_BUCKET_AUTH = 'auth';
export const RATE_BUCKET_IMPORT = 'import';

/** The default for a data route: the global budget only. */
export const OrdinaryRate = (): MethodDecorator & ClassDecorator =>
  SkipThrottle({ [RATE_BUCKET_AUTH]: true, [RATE_BUCKET_IMPORT]: true });

/** Signup and login. The auth budget is far tighter, so it is the one that binds. */
export const AuthRate = (): MethodDecorator & ClassDecorator =>
  SkipThrottle({ [RATE_BUCKET_IMPORT]: true });

/** Statement upload and commit. */
export const ImportRate = (): MethodDecorator & ClassDecorator =>
  SkipThrottle({ [RATE_BUCKET_AUTH]: true });

/**
 * No budget at all.
 *
 * Only `/health`, which is polled on a fixed interval by something that is not a
 * user. Rate-limiting a health check means the monitor's own traffic eventually
 * reports the service as down, which is a self-inflicted incident.
 */
export const NoRate = (): MethodDecorator & ClassDecorator =>
  SkipThrottle({
    [RATE_BUCKET_GLOBAL]: true,
    [RATE_BUCKET_AUTH]: true,
    [RATE_BUCKET_IMPORT]: true,
  });

/**
 * Decides who a request is counted as.
 *
 * Every request reaches this API from the web server, so the address of the connection is
 * the same for everybody and would make one budget of them all. A signed-in person counts as
 * themselves; an anonymous visitor by the address the web server signed; and anybody who
 * calls the API directly by the address they call from.
 *
 * What happens while Redis is away is in `throttle.ts`: the counts move into this process.
 *
 * The constructor is spelled out with explicit injection tokens on purpose. The
 * test lane transpiles with esbuild, which implements `experimentalDecorators`
 * but not `emitDecoratorMetadata`, so an implicit constructor parameter has no
 * `design:paramtypes` entry and Nest injects `undefined` -- at request time, not
 * at boot. Every constructor in this API is written this way.
 */
@Injectable()
export class CallerThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    @Inject(Reflector) reflector: Reflector,
    @Inject(API_CONFIG) private readonly config: Pick<ApiConfig, 'authSecret'>,
  ) {
    super(options, storageService, reflector);
  }

  /** `ServiceTokenGuard` runs first, so a user on the request is one whose token verified. */
  protected override getTracker(
    request: Request & { [REQUEST_USER]?: TokenUser },
  ): Promise<string> {
    const user = request[REQUEST_USER];
    if (user) return Promise.resolve(`user:${user.id}`);
    const vouched = verifyClientAddress(
      request.headers[CLIENT_ADDRESS_HEADER],
      this.config.authSecret,
    );
    return super.getTracker(vouched ? { ip: vouched } : request);
  }
}
