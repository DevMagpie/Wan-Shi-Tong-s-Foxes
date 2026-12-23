import type { SanityCategory, SanityRule } from '../types/archiver';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export const SANITY_PRESET_TEMPLATES: Record<Exclude<SanityCategory, 'custom'>, Omit<SanityRule, 'id'>> = {
  captcha: {
    label: 'CAPTCHA / Bot Challenge',
    category: 'captcha',
    severity: 'flag',
    statusCodes: [403, 429, 503],
    engine: 'regex',
    expression:
      '(cf-turnstile|cf-challenge|g-recaptcha|h-captcha|just a moment|verify you are human|checking your browser|attention required\\s*\\|\\s*cloudflare|captcha-form)',
    regexFlags: 'i',
    regexGroup: 1,
    message: 'Anti-bot or CAPTCHA challenge detected. Solve it in RelayBrowser and signal retry.',
    enabled: true,
  },
  login: {
    label: 'Sign-In / Login Wall',
    category: 'login',
    severity: 'flag',
    statusCodes: [401],
    engine: 'regex',
    expression:
      '(type=["\']password["\']|please (log|sign)\\s*in to (continue|view|read)|must be logged in|members[- ]only|login required|create an account to read)',
    regexFlags: 'i',
    regexGroup: 1,
    message: 'This page requires signing in. Log in inside RelayBrowser and signal retry.',
    enabled: true,
  },
  deleted: {
    label: 'Deleted / Missing Page (404)',
    category: 'deleted',
    severity: 'error',
    statusCodes: [404, 410],
    engine: 'regex',
    expression:
      '(404\\s*[-—:]?\\s*not found|page not found|story (has been )?(deleted|removed)|work (has been )?(deleted|removed)|chapter (no longer exists|was deleted)|this content is unavailable|account has been deleted)',
    regexFlags: 'i',
    regexGroup: 1,
    message: 'Page appears deleted, removed, or missing (404/410).',
    enabled: true,
  },
  paywall: {
    label: 'Paywall / Subscription Gate',
    category: 'paywall',
    severity: 'flag',
    statusCodes: [402],
    engine: 'regex',
    expression:
      '(subscribe to (read|unlock)|purchase (this )?chapter|unlock with coins|premium chapter|paid subscribers only)',
    regexFlags: 'i',
    regexGroup: 1,
    message: 'Content is behind a paywall or unlock gate.',
    enabled: true,
  },
  'rate-limit': {
    label: 'Rate Limited (Retry Later)',
    category: 'rate-limit',
    severity: 'flag',
    statusCodes: [429],
    engine: 'regex',
    expression: '(too many requests|rate limit(ed)?|slow down|please try again in)',
    regexFlags: 'i',
    regexGroup: 1,
    message: 'Rate limit response detected. Pause briefly or intervene in RelayBrowser.',
    enabled: true,
  },
};

export function createDefaultSanityRules(): SanityRule[] {
  return [
    { id: 'san_captcha', ...SANITY_PRESET_TEMPLATES.captcha },
    { id: 'san_login', ...SANITY_PRESET_TEMPLATES.login },
    { id: 'san_deleted', ...SANITY_PRESET_TEMPLATES.deleted },
  ];
}

export function createSanityRuleFromPreset(category: SanityCategory): SanityRule {
  if (category === 'custom') {
    return {
      id: makeId('san'),
      label: 'Custom Sanity Check',
      category: 'custom',
      severity: 'warn',
      engine: 'css',
      expression: '',
      extractMode: 'text',
      message: 'Custom page check triggered.',
      enabled: true,
    };
  }
  return {
    id: makeId('san'),
    ...SANITY_PRESET_TEMPLATES[category],
  };
}
