import 'server-only';
import { randomBytes } from 'node:crypto';
import { DEVICE_TOKEN_BYTES, formatDeviceToken, hashDeviceToken } from '@beryl/core';

/**
 * A new device token and its hash. Only the hash is stored. The token is
 * shown to the admin once and is never logged or stored by the app.
 */
export async function newDeviceToken(): Promise<{ token: string; hash: string }> {
  const token = formatDeviceToken(new Uint8Array(randomBytes(DEVICE_TOKEN_BYTES)));
  return { token, hash: await hashDeviceToken(token) };
}
