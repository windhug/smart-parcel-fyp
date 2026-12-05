export type PasswordResetDelivery = (email: string, token: string) => Promise<void>;

export function configuredPasswordResetDelivery(env: NodeJS.ProcessEnv): PasswordResetDelivery | undefined {
  const { PUBLIC_APP_URL, RESEND_API_KEY, PASSWORD_RESET_FROM } = env;
  if (!PUBLIC_APP_URL || !RESEND_API_KEY || !PASSWORD_RESET_FROM) return;
  const origin = new URL(PUBLIC_APP_URL);
  const localDevelopment = env.NODE_ENV !== "production" && origin.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(origin.hostname);
  if ((!localDevelopment && origin.protocol !== "https:") || origin.username || origin.password) {
    throw new Error("PUBLIC_APP_URL must be a trusted HTTPS website URL.");
  }

  return async (email, token) => {
    const link = new URL("/?auth=reset", origin);
    link.hash = new URLSearchParams({ token }).toString();
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: PASSWORD_RESET_FROM,
        to: [email],
        subject: "Reset your Parcel Guardian password",
        text: `Use this one-time link within 30 minutes to reset your password:\n\n${link.href}\n\nIf you did not request a reset, you can ignore this email.`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Password reset email could not be sent.");
  };
}
