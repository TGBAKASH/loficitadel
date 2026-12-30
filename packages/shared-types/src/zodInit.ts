import { z } from 'zod';

// Must execute BEFORE any Zod v4 schema module evaluates so Zod never probes `new Function("")`
// under strict CSP (`script-src 'self'`), avoiding Chrome DevTools `kEvalViolation` issues.
if (typeof z.config === 'function') {
  z.config({ jitless: true });
}
