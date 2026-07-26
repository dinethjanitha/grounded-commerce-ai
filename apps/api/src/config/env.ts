import path from 'node:path';
import dotenv from 'dotenv';
import { validateEnv } from '@ai-saas/shared';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

export const env = validateEnv();
