/** The logged-in account as the API returns it. Never contains the password hash. */
export interface UserDto {
  id: string;
  email: string;
  name: string;
}

/** GET /auth/session: who is logged in, or null. */
export interface SessionDto {
  user: UserDto | null;
}

/** What a new password needs, as the admin page and create-user say it. */
export const PASSWORD_RULE = 'At least 9 characters, with an uppercase letter and a special character';

/**
 * Whether a password set for an account follows the rule. One check for the
 * API, the CLI and the admin form, so all three give the same answer.
 */
export function isAcceptablePassword(password: string): boolean {
  return [...password].length >= 9 && /\p{Lu}/u.test(password) && /[^\p{L}\p{N}]/u.test(password);
}
