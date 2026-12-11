import { randomBytes } from 'node:crypto';
import { createAdminPasswordHash } from '../dist/modules/admin-auth/infrastructure/admin-credentials.js';

const password = randomBytes(24).toString('base64url');
const hash = await createAdminPasswordHash(password);
console.log(`Owner password: ${password}\nADMIN_PASSWORD_HASH='${hash}'`);
