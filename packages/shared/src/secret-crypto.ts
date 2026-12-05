import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const CIPHER_VERSION = "v1";
const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const KEY_INFO = Buffer.from("aes-256-gcm-key", "utf8");

export interface SecretCipher {
  encrypt: (plaintext: string, secret: string) => string;
  decrypt: (payload: string, secret: string) => string;
}

// Encrypts stored credentials with a key derived from the server secret. Each purpose has its own
// salt, so one kind of ciphertext can't be read as another.
export function createSecretCipher(input: { salt: string; label: string }): SecretCipher {
  const salt = Buffer.from(input.salt, "utf8");
  const deriveKey = (secret: string) => Buffer.from(hkdfSync("sha256", Buffer.from(secret, "utf8"), salt, KEY_INFO, 32));
  return {
    encrypt(plaintext, secret) {
      const iv = randomBytes(IV_LENGTH);
      const cipher = createCipheriv(ALGORITHM, deriveKey(secret), iv);
      const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      return [CIPHER_VERSION, ...[iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url"))].join(":");
    },
    decrypt(payload, secret) {
      const parts = payload.split(":");
      if (parts.length !== 4 || parts[0] !== CIPHER_VERSION) {
        throw new Error(`Unsupported ${input.label} ciphertext format.`);
      }
      const [iv, authTag, ciphertext] = parts.slice(1).map((part) => Buffer.from(part, "base64url"));
      const decipher = createDecipheriv(ALGORITHM, deriveKey(secret), iv);
      decipher.setAuthTag(authTag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    }
  };
}
