import { createUsers } from './users.mjs';
import { createUserSettingStore } from './user-settings.mjs';
import { createInstance } from './instance.mjs';
import { createAttachments } from './attachments.mjs';
import { createInstanceSettings } from './instance-settings.mjs';
import { createNwebInstance } from './nweb-instance.mjs';

/** Shared host stores. Modules receive this object and never open a second DB. */
export function createStore({ db, dataDir, now = Date.now } = {}) {
  if (!db) throw new TypeError('createStore requires db');
  const users = createUsers(db);
  const settings = createUserSettingStore(db);
  const instance = createInstance(db);
  const instanceSettings = createInstanceSettings(db, { now });
  const nwebInstance = createNwebInstance(instanceSettings);
  const attachments = createAttachments({ db, dataDir, now });
  return { db, users, settings, instance, instanceSettings, nwebInstance, attachments, now };
}

