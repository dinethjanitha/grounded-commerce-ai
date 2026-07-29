export interface PlatformProfile {
  admin: {
    id: string;
    email: string;
    role: 'superadmin' | 'admin' | 'support';
  };
}

export interface PlatformTokenPair {
  access_token: string;
  refresh_token: string;
}

export interface PlatformMfaChallengeResponse {
  mfa_required: true;
  challenge_token: string;
}
