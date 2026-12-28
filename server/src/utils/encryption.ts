import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/env.js';

const ALGORITHM = 'aes-256-gcm';

function getOrCreateKey(): Buffer {
  if (config.encryptionKeyHex && config.encryptionKeyHex.length === 64) {
    return Buffer.from(config.encryptionKeyHex, 'hex');
  }

  const keyDir = path.dirname(config.keyPath);
  if (!fs.existsSync(keyDir)) {
    fs.mkdirSync(keyDir, { recursive: true });
  }

  if (fs.existsSync(config.keyPath)) {
    const hex = fs.readFileSync(config.keyPath, 'utf8').trim();
    if (hex.length === 64) {
      return Buffer.from(hex, 'hex');
    }
  }

  const key = crypto.randomBytes(32);
  fs.writeFileSync(config.keyPath, key.toString('hex'), { mode: 0o600 });
  return key;
}

export class LocalEncryption {
  private readonly key: Buffer;

  constructor(overrideKeyHex?: string) {
    this.key = overrideKeyHex
      ? Buffer.from(overrideKeyHex, 'hex')
      : getOrCreateKey();
  }

  encrypt(plaintext: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(ALGORITHM, this.key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
  }

  decrypt(payload: string): string {
    const parts = payload.split(':');
    if (parts.length !== 3) {
      throw new Error('Invalid encrypted payload format');
    }
    const [ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv(
      ALGORITHM,
      this.key,
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }
}

export const localEncryption = new LocalEncryption();
