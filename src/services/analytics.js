import { track } from '@vercel/analytics';

const MAX_STRING_LEN = 120;

export const sanitizeAnalyticsProps = (props) => {
  if (!props || typeof props !== 'object' || Array.isArray(props)) {
    return {};
  }

  const sanitized = {};
  for (const [key, value] of Object.entries(props)) {
    if (typeof value === 'string') {
      sanitized[key] = value.slice(0, MAX_STRING_LEN);
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      sanitized[key] = value;
    } else if (typeof value === 'boolean') {
      sanitized[key] = value;
    }
  }
  return sanitized;
};

export const trackEvent = (name, props = {}, deps = {}) => {
  if (!name || typeof name !== 'string') return;
  const cleanProps = sanitizeAnalyticsProps(props);
  const vercelTrack = deps.vercelTrack || track;

  try {
    vercelTrack(name, cleanProps);
  } catch {
    // Ignore analytics errors (e.g. ad blockers or offline mode)
  }

  try {
    const win = deps.windowObj ?? (typeof window !== 'undefined' ? window : undefined);
    if (win && typeof win.clarity === 'function') {
      win.clarity('event', name);
    }
  } catch {
    // Ignore Clarity errors
  }
};
