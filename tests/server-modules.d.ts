declare module '*server.mjs' {
  interface MinimalHttpServer {
    listen: (port: number, host?: string, cb?: () => void) => MinimalHttpServer;
    address: () => { port: number } | string | null;
    close: (cb?: () => void) => void;
  }

  export function resolveAllowedOrigins(env?: Record<string, string | undefined>): Set<string>;
  export function createAppServer(deps?: {
    env?: Record<string, string | undefined>;
    getAdmin?: () => { auth: unknown; db: unknown };
    nowMs?: () => number;
    sendEmail?: (params: {
      recipientEmail: string;
      otp: string;
      venueName?: string;
      env: Record<string, string | undefined>;
    }) => Promise<void>;
    sendSms?: (params: {
      recipientPhone: string;
      otp: string;
      env: Record<string, string | undefined>;
    }) => Promise<void>;
    arrayUnion?: (value: unknown) => unknown;
  }): MinimalHttpServer;
}

declare module '*handoverOtpService.mjs' {
  export function requireOtpHashSecret(env?: Record<string, string | undefined>): string;
  export function hashOtpWithSecret(
    otp: string,
    secret: string,
    salt?: string,
  ): { salt: string; hashHex: string };
}
