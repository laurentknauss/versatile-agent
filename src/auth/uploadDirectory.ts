import { createHash } from 'node:crypto';
import { join } from 'node:path';

/** Same mapping on both local servers. A subject is data, not a path segment. */
export const userUploadDir = (root: string, verifiedUserId: string) =>
  join(root, createHash('sha256').update(verifiedUserId).digest('hex'));
