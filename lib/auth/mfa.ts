/**
 * Admin TOTP second factor, opt-in with ADMIN_REQUIRE_MFA=1: the next admin sign-in enrolls
 * an authenticator app at /admin/mfa, later ones ask for a code.
 */
export function isAdminMfaRequired(): boolean {
  return process.env.ADMIN_REQUIRE_MFA === '1'
}
