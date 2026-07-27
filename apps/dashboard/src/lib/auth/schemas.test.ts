import { changePasswordFormSchema, disableMfaFormSchema, loginFormSchema, mfaLoginFormSchema, registerFormSchema } from './schemas';

describe('authentication form contracts', () => {
  it('normalizes a valid login email', () => {
    expect(loginFormSchema.parse({ email: '  Owner@Example.COM ', password: 'secret' })).toEqual({ email: 'owner@example.com', password: 'secret' });
  });

  it('enforces the backend registration password and domain rules', () => {
    const result = registerFormSchema.safeParse({
      company_name: 'Acme', domain: 'not a domain', vertical: 'ecommerce', full_name: 'Alex Morgan',
      email: 'alex@example.com', password: 'short', confirm_password: 'different',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const fields = result.error.issues.map((issue) => issue.path[0]);
      expect(fields).toEqual(expect.arrayContaining(['domain', 'password', 'confirm_password']));
    }
  });

  it('requires an exact six-digit MFA code', () => {
    expect(mfaLoginFormSchema.safeParse({ code: '123456' }).success).toBe(true);
    expect(mfaLoginFormSchema.safeParse({ code: '12345a' }).success).toBe(false);
  });

  it('validates password changes and MFA disable confirmation', () => {
    expect(changePasswordFormSchema.safeParse({ current_password: 'old', new_password: 'SecurePassword123', confirm_password: 'SecurePassword123' }).success).toBe(true);
    expect(changePasswordFormSchema.safeParse({ current_password: 'old', new_password: 'SecurePassword123', confirm_password: 'different' }).success).toBe(false);
    expect(disableMfaFormSchema.safeParse({ password: 'secret', code: '123456' }).success).toBe(true);
  });
});
