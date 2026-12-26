// Content-Security-Policy for every response (applied in worker.js).
// Kept out of worker.js on purpose: the Workers runtime treats every named export of the
// entry module as an entrypoint and refuses to start when one is a plain string.
// Scripts only load from files on this site and from Cloudflare Turnstile: no inline
// <script> blocks and no inline handler attributes, so text that slips past escaping
// cannot run as script. Pages declare handlers with data-on-click etc. (public/actions.js);
// tests/csp.test.js fails if an inline handler or inline script comes back.
// The policy also blocks plugins, <base> hijacking, framing, cross-origin form posts
// and fetch() to other origins.
export const CONTENT_SECURITY_POLICY = [
    "default-src 'self'",
    "script-src 'self' https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' https: data:",
    "connect-src 'self'",
    // Drive and Docs previews in the file library (/preview pages of files the club linked).
    'frame-src https://challenges.cloudflare.com https://drive.google.com https://docs.google.com',
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
].join('; ');
