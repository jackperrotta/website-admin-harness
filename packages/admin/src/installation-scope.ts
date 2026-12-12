import type {AdminManifest} from '../../contracts/src/index.ts';

export const installationScope = (manifest:AdminManifest) => JSON.stringify([manifest.installationId,manifest.site.id,manifest.adminOrigin]);
export const primary = (db:D1Database) => db.withSession?.('first-primary') ?? db;
