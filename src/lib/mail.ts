const SSO_BASE_URL = process.env.SSO_BASE_URL ?? "http://localhost:3000";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Best-effort plain-text email via sanapp-sso's /api/admin/mail relay.
 * Never throws so request creation never fails if mail delivery errors out.
 */
export async function sendRelayEmail(
  to: string[],
  subject: string,
  text: string
): Promise<boolean> {
  const key = (process.env.SSO_ADMIN_KEY ?? "").trim();
  if (!key) {
    console.warn("sendRelayEmail: SSO_ADMIN_KEY is not configured; skipping email");
    return false;
  }
  const unique = [...new Set(to.map((e) => e.trim()).filter((e) => EMAIL_RE.test(e)))];
  if (unique.length === 0) return false;

  try {
    // /api/admin/mail caps each call at 25 recipients — chunk safely.
    for (let i = 0; i < unique.length; i += 25) {
      const batch = unique.slice(i, i + 25);
      const res = await fetch(`${SSO_BASE_URL}/api/admin/mail`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-admin-key": key,
        },
        body: JSON.stringify({ to: batch, subject: subject.slice(0, 300), text }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        const msg = await res.text().catch(() => String(res.status));
        console.error("sendRelayEmail failed:", res.status, msg);
        return false;
      }
    }
    return true;
  } catch (err) {
    console.error("sendRelayEmail error:", err);
    return false;
  }
}
