export type UserRole = 'admin' | 'trader';

export interface AuthUserSummary {
  id: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  authMethod: 'admin_password' | 'user_passcode' | 'webauthn' | 'device_key';
  deviceLabel: string | null;
  deviceBound: boolean;
  biometricType: 'webauthn' | 'device_key' | null;
  hasPasscode?: boolean;
  createdAt: number;
  lastLoginAt: number | null;
  secretKeyId: string | null;
}

export interface SecretKeySummary {
  id: string;
  prefixHint: string;
  label: string;
  role: UserRole;
  status: 'unused' | 'bound' | 'revoked';
  createdAt: number;
  boundUserId: string | null;
  boundUserName: string | null;
  boundDeviceLabel: string | null;
  boundAt: number | null;
  lastUsedAt: number | null;
}

export interface AuthStatusPayload {
  needsAdminBootstrap: boolean;
  usingEnvAdminPasscode: boolean;
  totalUsers: number;
  totalActiveKeys: number;
}

export interface AuthSessionPayload {
  sessionToken: string;
  user: AuthUserSummary;
  expiresAt: number;
  redirectTo?: 'admin' | 'user';
}

