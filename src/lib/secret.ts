import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

function secretKey(): Buffer {
  const value = process.env.TRACKJOB_SECRET_KEY?.trim();
  if (!value || value.length < 32) throw new Error("TRACKJOB_SECRET_KEY must contain at least 32 characters before saving private API keys.");
  return createHash("sha256").update(value).digest();
}

export function encryptSecret(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `enc:v1:${iv.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptSecret(value: string): string {
  if (!value.startsWith("enc:v1:")) return value;
  const [, , iv, authTag, encrypted] = value.split(":");
  if (!iv || !authTag || !encrypted) throw new Error("Stored API key is invalid.");
  const decipher = createDecipheriv("aes-256-gcm", secretKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(authTag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
}
