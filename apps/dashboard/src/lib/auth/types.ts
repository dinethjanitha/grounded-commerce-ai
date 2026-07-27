export interface AuthProfile {
  tenant: {
    id: string;
    name: string;
    domain: string;
    vertical: string;
    plan_tier: string;
    custom_branding: Record<string, unknown>;
    status: string;
  };
  user: {
    id: string;
    email: string;
    full_name: string;
    role: string;
  };
}

export interface AuthResponse extends AuthProfile {
  access_token: string;
  refresh_token: string;
}

export interface MfaChallengeResponse {
  mfa_required: true;
  challenge_token: string;
}

export interface ApiErrorBody {
  error: string;
  details?: unknown;
}

export function isMfaChallenge(value: AuthResponse | MfaChallengeResponse): value is MfaChallengeResponse {
  return 'mfa_required' in value && value.mfa_required === true;
}
