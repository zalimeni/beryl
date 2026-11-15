// Which sign-in methods the sign-in page shows. Pure, so it is unit tested.

export type SignInLayout = {
  /** Show the Google button. */
  readonly showGoogle: boolean;
  /** Heading above the email and password form. */
  readonly passwordHeading: string;
};

/**
 * Decide what the sign-in page renders. With Google off, the page shows no
 * Google button and no text that refers to it, so the password heading
 * stops saying "Or".
 */
export function signInLayout(googleEnabled: boolean): SignInLayout {
  return googleEnabled
    ? { showGoogle: true, passwordHeading: 'Or use your email and password' }
    : { showGoogle: false, passwordHeading: 'Use your email and password' };
}
