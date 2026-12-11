export const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const ADMIN_LOGIN_WINDOW_SECONDS = 60;

export interface AdminAuthStore {
  reserveLoginAttempt(): Promise<boolean>;
  createSession(hash: string): Promise<void>;
  hasSession(hash: string): Promise<boolean>;
  deleteSession(hash: string): Promise<void>;
}

export interface AdminCredentials {
  verify(password: string): Promise<boolean>;
  createToken(): string;
  hashToken(token: string): string;
}

export type AdminLoginResult =
  { status: 'limited' | 'invalid' } | { status: 'authenticated'; token: string };

export class AdminAuth {
  constructor(
    private readonly store: AdminAuthStore,
    private readonly credentials: AdminCredentials,
  ) {}

  async login(password: string): Promise<AdminLoginResult> {
    if (!(await this.store.reserveLoginAttempt())) {
      return { status: 'limited' };
    }
    if (!(await this.credentials.verify(password))) {
      return { status: 'invalid' };
    }

    const token = this.credentials.createToken();
    await this.store.createSession(this.credentials.hashToken(token));
    return { status: 'authenticated', token };
  }

  async isAuthenticated(token: string | undefined): Promise<boolean> {
    return token !== undefined && this.store.hasSession(this.credentials.hashToken(token));
  }

  async logout(token: string | undefined): Promise<void> {
    if (token !== undefined) {
      await this.store.deleteSession(this.credentials.hashToken(token));
    }
  }
}
