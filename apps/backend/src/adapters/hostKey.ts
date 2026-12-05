import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import type { HostKeyVerifier } from '../ports.ts';
import { tokenMatchesHash } from '../security.ts';

const CACHE_MS = 5 * 60 * 1000;

/**
 * Reads the SHA-256 hash of the host passphrase from an SSM SecureString parameter. The
 * passphrase itself is never stored anywhere; the hash is cached for five minutes per warm
 * Lambda so we don't call SSM on every request.
 */
export class SsmHostKeyVerifier implements HostKeyVerifier {
  private readonly ssm = new SSMClient({});
  private cached: { hash: string; fetchedAt: number } | undefined;

  constructor(private readonly parameterName: string) {}

  async verify(candidate: string | undefined): Promise<boolean> {
    // Anonymous requests are rejected without touching SSM: cheaper, and a missing or
    // misconfigured parameter can't turn a plain 401 into a 500.
    if (candidate === undefined || candidate === '') return false;
    return tokenMatchesHash(candidate, await this.hash());
  }

  private async hash(): Promise<string> {
    if (this.cached && Date.now() - this.cached.fetchedAt < CACHE_MS) return this.cached.hash;
    const { Parameter } = await this.ssm.send(
      new GetParameterCommand({ Name: this.parameterName, WithDecryption: true }),
    );
    const hash = Parameter?.Value;
    if (!hash) throw new Error(`SSM parameter ${this.parameterName} has no value`);
    this.cached = { hash, fetchedAt: Date.now() };
    return hash;
  }
}

/** For tests and local development: the hash is supplied directly. */
export class StaticHostKeyVerifier implements HostKeyVerifier {
  constructor(private readonly passphraseHash: string) {}

  verify(candidate: string | undefined): Promise<boolean> {
    return Promise.resolve(tokenMatchesHash(candidate, this.passphraseHash));
  }
}
