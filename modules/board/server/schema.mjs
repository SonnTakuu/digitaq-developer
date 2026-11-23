// Host registration point for the collaboration tables. Migrations remain
// additive and keep the original app-107 version numbers so an imported NWEB
// database can continue at its existing schema version.
import { COLLAB_MIGRATION, COLLAB_MIGRATION_2, COLLAB_MIGRATION_3, COLLAB_MIGRATION_4, COLLAB_MIGRATION_6 } from './collab/schema.mjs';

export { COLLAB_MIGRATION, COLLAB_MIGRATION_2, COLLAB_MIGRATION_3, COLLAB_MIGRATION_4, COLLAB_MIGRATION_6 };
export const migrations = Object.freeze([COLLAB_MIGRATION, COLLAB_MIGRATION_2, COLLAB_MIGRATION_3, COLLAB_MIGRATION_4, COLLAB_MIGRATION_6]);
