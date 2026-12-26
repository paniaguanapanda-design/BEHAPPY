// Small hand-offs between the public screens (login, /pro) and the auth gate.

// Set by the specialists page: the login screen opens for a specialist ("up" = create account, "in" = sign in).
// Either way the profile form opens right after: it is the only way into it, since clients don't see it.
let proIntent: "up" | "in" | null = null;
export const setProIntent = (mode: "up" | "in" = "up") => {
  proIntent = mode;
};
export const takeProIntent = () => {
  const v = proIntent;
  proIntent = null;
  return v;
};

// Where to go right after signing in (the gate reads it once). null = home.
let afterLogin: string | null = null;
export const setAfterLogin = (route: string | null) => {
  afterLogin = route;
};
export const takeAfterLogin = () => {
  const v = afterLogin;
  afterLogin = null;
  return v;
};

// Why the account wall opened (without an account: the free scans ran out, they want a specialist, or they want to
// keep a diagnosis they just got). The login
// screen opens in "create account" mode with a matching title, and after signing in goes to `next`.
export type SignupReason = "quota" | "pro" | "save" | "mail" | "week" | "again";
let signupReason: { reason: SignupReason; next: string | null } | null = null;
export const setSignupReason = (reason: SignupReason, next: string | null = null) => {
  signupReason = { reason, next };
};
export const takeSignupReason = () => {
  const v = signupReason;
  signupReason = null;
  return v;
};

// Set when someone signs in or creates an account during this visit (not when a saved session is restored):
// if the app is not installed yet, the install reminder opens once.
let freshSignIn = false;
// Stays set for the whole visit: the camera and location requests wait for the next visit, so right after signing
// in only the install reminder shows.
let signedInNow = false;
export const signedInThisVisit = () => signedInNow;
export const markFreshSignIn = () => {
  freshSignIn = true;
  signedInNow = true;
};
export const takeFreshSignIn = () => {
  const v = freshSignIn;
  freshSignIn = false;
  return v;
};
