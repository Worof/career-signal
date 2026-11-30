import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM for OAuth tokens at rest. Output: "v1.<iv>.<tag>.<ciphertext>" (base64url).
 * The key (TOKEN_ENCRYPTION_KEY, 32 random bytes as base64) lives only in the server environment, never in the database.
 * Generate one:  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
 */
function keyFrom(b64: string | undefined): Buffer {
  const key = Buffer.from(b64 ?? "", "base64");
  if (key.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY must be 32 random bytes encoded as base64.");
  return key;
}

const b64u = (b: Buffer) => b.toString("base64url");

export function encryptToken(plain: string, keyB64 = process.env.TOKEN_ENCRYPTION_KEY): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(keyB64), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", b64u(iv), b64u(cipher.getAuthTag()), b64u(ct)].join(".");
}

export function decryptToken(enc: string, keyB64 = process.env.TOKEN_ENCRYPTION_KEY): string {
  const [v, iv, tag, ct] = enc.split(".");
  if (v !== "v1" || !iv || !tag || !ct) throw new Error("Unsupported token format.");
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(keyB64), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}
