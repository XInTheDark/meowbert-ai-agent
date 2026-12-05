import { createSecretCipher } from "./secret-crypto.js";

const cipher = createSecretCipher({
  salt: "meowbert:antigravity-credentials:v1",
  label: "Antigravity credential"
});

export function encryptAntigravitySecret(plaintext: string, secret: string): string {
  return cipher.encrypt(plaintext, secret);
}

export function decryptAntigravitySecret(payload: string, secret: string): string {
  return cipher.decrypt(payload, secret);
}

export function parseAntigravityTokenExpiry(rawTokenJson: string): string | null {
  try {
    const parsed = JSON.parse(rawTokenJson) as { token?: { expiry?: unknown } };
    const expiry = parsed?.token?.expiry;
    if (typeof expiry !== "string" || !expiry.trim()) return null;
    const ms = Date.parse(expiry);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  } catch {
    return null;
  }
}
