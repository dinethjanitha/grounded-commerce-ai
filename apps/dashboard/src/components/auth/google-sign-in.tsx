'use client';

import { GoogleLogin } from '@react-oauth/google';
import { Button } from '@/components/ui/button';
import { publicEnvironment } from '@/lib/env/public';

interface GoogleSignInProps {
  disabled?: boolean;
  onCredential: (credential: string) => void;
  onError: () => void;
}

export function GoogleSignIn({ disabled, onCredential, onError }: GoogleSignInProps) {
  if (!publicEnvironment.NEXT_PUBLIC_GOOGLE_CLIENT_ID) {
    return <Button className="w-full" variant="outline" type="button" disabled><span className="grid size-5 place-items-center rounded-full bg-white text-xs font-bold text-[#4285f4]">G</span> Google sign-in not configured</Button>;
  }

  return (
    <div className={disabled ? 'pointer-events-none flex justify-center opacity-50' : 'flex justify-center'}>
      <GoogleLogin
        onSuccess={(response) => response.credential ? onCredential(response.credential) : onError()}
        onError={onError}
        theme="filled_black"
        shape="rectangular"
        size="large"
        width="310"
        text="continue_with"
      />
    </div>
  );
}
