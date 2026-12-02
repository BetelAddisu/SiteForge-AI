/**
 * WordPress Connection
 * 
 * Phase 13: WordPress REST API connector for publishing websites.
 */

import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { prisma } from '../prisma';
import { assertPublicUrl } from '../security/safe-url';

// ============================================================================
// Types
// ============================================================================

export { WordPressClient, WordPressError, explain, type WordPressConfig, type ConnectorStatus, type PublishResult } from './client';
import type { WordPressConfig } from './client';

// ============================================================================
// Connection Management
// ============================================================================

/**
 * Stored WordPress application passwords are encrypted with ENCRYPTION_KEY.
 * There is deliberately no fallback key: without the variable, saving or
 * reading a connection fails loudly instead of using a key that is public in
 * the source code.
 * Format v2 = AES-256-GCM (authenticated). v1 (AES-256-CBC) is still readable.
 */
export class EncryptionKeyMissingError extends Error {
  constructor() {
    super('ENCRYPTION_KEY is not set (or shorter than 16 characters). Set it in the environment to store WordPress connections.');
    this.name = 'EncryptionKeyMissingError';
  }
}

function getEncryptionKey(): Buffer {
  const secret = process.env.ENCRYPTION_KEY;
  if (!secret || secret.length < 16) throw new EncryptionKeyMissingError();
  return createHash('sha256').update(secret).digest();
}

export function encryptPassword(password: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v2:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptPassword(encrypted: string): string {
  const parts = encrypted.split(':');
  if (parts[0] === 'v2' && parts.length === 4) {
    const [, ivHex, tagHex, dataHex] = parts;
    const decipher = createDecipheriv('aes-256-gcm', getEncryptionKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
  }
  if (parts[0] === 'v1' && parts.length === 3) {
    const [, ivHex, dataHex] = parts;
    const decipher = createDecipheriv('aes-256-cbc', getEncryptionKey(), Buffer.from(ivHex, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
  }
  throw new Error('Unrecognised stored password format; reconnect WordPress.');
}

/**
 * Save WordPress connection for a user
 */
export async function saveWordPressConnection(
  userId: string,
  siteUrl: string,
  username: string,
  appPassword: string
): Promise<void> {
  await assertPublicUrl(siteUrl);
  await prisma.wordPressConnection.upsert({
    where: { userId },
    create: {
      userId,
      siteUrl,
      username,
      appPassword: encryptPassword(appPassword),
    },
    update: {
      siteUrl,
      username,
      appPassword: encryptPassword(appPassword),
    },
  });
}

/**
 * Get WordPress connection for a user
 */
export async function getWordPressConnection(userId: string): Promise<WordPressConfig | null> {
  
  const connection = await prisma.wordPressConnection.findUnique({
    where: { userId },
  });
  
  if (!connection) return null;
  
  return {
    siteUrl: connection.siteUrl,
    username: connection.username,
    appPassword: decryptPassword(connection.appPassword),
  };
}

/**
 * Remove WordPress connection
 */
export async function removeWordPressConnection(userId: string): Promise<void> {
  
  await prisma.wordPressConnection.delete({
    where: { userId },
  });
}

/** Record a publish in the deployments table (best effort). */
export async function recordDeployment(projectId: string, pageId: number, url: string, slug = ''): Promise<void> {
  await prisma.deployment.create({ data: { projectId, wordpressUrl: url, pageId: String(pageId), status: 'COMPLETE', logs: { slug } } }).catch(() => {});
}
