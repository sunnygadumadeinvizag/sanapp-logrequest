/**
 * Disabled: Log Request no longer sends any outgoing emails.
 * Kept as a no-op so existing callers stay compatible.
 */
export async function sendRelayEmail(
  _to: string[],
  _subject: string,
  _text: string
): Promise<boolean> {
  return false;
}
