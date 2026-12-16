const originOf = (url: string | undefined) => {
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
};

/**
 * Next.js emits inline bootstrap scripts and the theme script runs before paint, so script-src
 * needs 'unsafe-inline' (a nonce would force fully dynamic rendering). Everything else is locked down.
 */
export function contentSecurityPolicy(env: {
  backendUrl?: string;
  s3Bucket?: string;
  s3Region?: string;
  production: boolean;
}): string {
  const backend = originOf(env.backendUrl);
  const bucketName = env.s3Bucket && /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(env.s3Bucket)
    ? env.s3Bucket
    : null;
  const region = env.s3Region && /^[a-z0-9-]+$/.test(env.s3Region) ? env.s3Region : null;
  const s3Origins = bucketName && region
    ? [`https://${bucketName}.s3.${region}.amazonaws.com`, `https://s3.${region}.amazonaws.com`]
    : [];
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(env.production ? [] : ["'unsafe-eval'"])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", ...s3Origins],
    "font-src": ["'self'", "data:"],
    // Only the configured backend and photo bucket are allowed cross-origin.
    "connect-src": ["'self'", ...(backend ? [backend] : []), ...s3Origins, ...(env.production ? [] : ["http://localhost:*", "ws://localhost:*"])],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  const policy = Object.entries(directives).map(([name, values]) => `${name} ${values.join(" ")}`);
  if (env.production) policy.push("upgrade-insecure-requests");
  return policy.join("; ");
}

export function securityHeaders(env: {
  backendUrl?: string;
  s3Bucket?: string;
  s3Region?: string;
  production: boolean;
}) {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(env) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    // Geolocation is used only for opt-in delivery tracking; camera only for crate photos.
    { key: "Permissions-Policy", value: "geolocation=(self), camera=(self), microphone=(), payment=(), usb=()" },
    ...(env.production ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
  ];
}

/** Bearer-link pages: never cached, indexed or leaked through the Referer header. */
export const bearerLinkHeaders = [
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Cache-Control", value: "no-store" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];
