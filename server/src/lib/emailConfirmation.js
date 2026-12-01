const SOCIAL_SIGN_IN_PROVIDERS = new Set(['google', 'facebook']);

export function signInProvidersFrom(appMetadata) {
  if (!appMetadata || typeof appMetadata !== 'object') return [];
  const linked = Array.isArray(appMetadata.providers) ? appMetadata.providers : [];
  const providers = [appMetadata.provider, ...linked].filter((provider) => typeof provider === 'string' && provider);
  return [...new Set(providers)];
}

// Google and Facebook confirm the email before they sign a guest in.
export function hasConfirmedEmail(user, signInProviders) {
  return user?.is_verified === true || (signInProviders || []).some((provider) => SOCIAL_SIGN_IN_PROVIDERS.has(provider));
}
