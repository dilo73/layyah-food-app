// Firestore cloud sync for Layyah Food Delivery.
//
// Collections (prefixed so they never clash with Dilo Chat data in the
// same Firebase project):
//   lfd_shops, lfd_menu, lfd_orders, lfd_users, lfd_support, lfd_meta,
//   lfd_ratings
//
// The app keeps a local copy (AsyncStorage) so it works offline and in
// demo mode. When Firestore is reachable, cloud snapshots are the source
// of truth for shops/menu/orders/support, and local changes are pushed up.
// If Firestore rules block access, `cloudOk` flips false and the UI shows
// a banner; the app keeps working locally.

import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  setDoc,
} from 'firebase/firestore';
import { getDb } from './firebase';

export const COLLECTIONS = {
  shops: 'lfd_shops',
  menu: 'lfd_menu',
  orders: 'lfd_orders',
  users: 'lfd_users',
  support: 'lfd_support',
  meta: 'lfd_meta',
  ratings: 'lfd_ratings',
  complaints: 'lfd_complaints',
};

function clean(obj) {
  // Firestore rejects undefined values.
  return JSON.parse(JSON.stringify(obj));
}

export async function pushDoc(collName, id, data) {
  try {
    await setDoc(doc(getDb(), collName, String(id)), clean(data), { merge: true });
    return true;
  } catch (e) {
    return false;
  }
}

export async function removeDoc(collName, id) {
  try {
    await deleteDoc(doc(getDb(), collName, String(id)));
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Diff two db states and push changed/new/removed entities to Firestore.
 * Local-only fields (favourites, addresses, session) are not synced.
 */
export function syncDiff(prev, next) {
  if (!prev || !next) return;
  const syncList = (collName, prevList, nextList) => {
    const prevMap = new Map((prevList || []).map((x) => [x.id, x]));
    const nextMap = new Map((nextList || []).map((x) => [x.id, x]));
    nextMap.forEach((item, id) => {
      const before = prevMap.get(id);
      if (!before || JSON.stringify(before) !== JSON.stringify(item)) {
        pushDoc(collName, id, item);
      }
    });
    prevMap.forEach((item, id) => {
      if (!nextMap.has(id)) removeDoc(collName, id);
    });
  };

  syncList(COLLECTIONS.shops, prev.shops, next.shops);
  syncList(COLLECTIONS.menu, prev.menu, next.menu);
  syncList(COLLECTIONS.orders, prev.orders, next.orders);
  syncList(COLLECTIONS.support, prev.supportMessages, next.supportMessages);
  syncList(COLLECTIONS.ratings, prev.ratings, next.ratings);
  syncList(COLLECTIONS.complaints, prev.complaints, next.complaints);

  // Users: keyed by phone.
  const prevUsers = prev.users || {};
  const nextUsers = next.users || {};
  Object.keys(nextUsers).forEach((phone) => {
    if (JSON.stringify(prevUsers[phone]) !== JSON.stringify(nextUsers[phone])) {
      pushDoc(COLLECTIONS.users, phone.replace(/[^0-9]/g, ''), nextUsers[phone]);
    }
  });

  if (prev.supportNumber !== next.supportNumber) {
    pushDoc(COLLECTIONS.meta, 'settings', { supportNumber: next.supportNumber || '' });
  }
}

/**
 * Subscribe to cloud collections. Calls onData(partialDb) whenever a
 * snapshot arrives; onError() if Firestore is unreachable/blocked.
 * Returns an unsubscribe function.
 */
export function subscribeCloud(onData, onError) {
  const unsubs = [];
  let failed = false;
  const fail = () => {
    if (!failed) {
      failed = true;
      onError && onError();
    }
  };

  const watch = (collName, apply) => {
    try {
      const unsub = onSnapshot(
        collection(getDb(), collName),
        (snap) => {
          const rows = snap.docs.map((d) => ({ ...d.data(), id: d.data().id || d.id }));
          apply(rows);
        },
        fail
      );
      unsubs.push(unsub);
    } catch (e) {
      fail();
    }
  };

  watch(COLLECTIONS.shops, (rows) => onData({ shops: rows }));
  watch(COLLECTIONS.menu, (rows) => onData({ menu: rows }));
  watch(COLLECTIONS.orders, (rows) =>
    onData({ orders: rows.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)) })
  );
  watch(COLLECTIONS.support, (rows) =>
    onData({ supportMessages: rows.sort((a, b) => (a.at || 0) - (b.at || 0)) })
  );
  watch(COLLECTIONS.ratings, (rows) =>
    onData({ ratings: rows.sort((a, b) => (a.at || 0) - (b.at || 0)) })
  );
  watch(COLLECTIONS.users, (rows) => {
    const users = {};
    rows.forEach((u) => {
      if (u.phone) users[u.phone] = u;
    });
    onData({ users });
  });
  watch(COLLECTIONS.complaints, (rows) =>
    onData({ complaints: rows.sort((a, b) => (a.at || 0) - (b.at || 0)) })
  );
  watch(COLLECTIONS.meta, (rows) => {
    const settings = rows.find((r) => r.id === 'settings');
    const app = rows.find((r) => r.id === 'app');
    const patch = {};
    if (settings) patch.supportNumber = settings.supportNumber || '';
    if (app) patch.appMeta = app;
    if (Object.keys(patch).length) onData(patch);
  });

  return () => unsubs.forEach((u) => u && u());
}

/** Push the full local db up (first-run seeding to cloud). */
export async function pushAll(db) {
  const jobs = [];
  (db.shops || []).forEach((s) => jobs.push(pushDoc(COLLECTIONS.shops, s.id, s)));
  (db.menu || []).forEach((m) => jobs.push(pushDoc(COLLECTIONS.menu, m.id, m)));
  (db.ratings || []).forEach((r) => jobs.push(pushDoc(COLLECTIONS.ratings, r.id, r)));
  (db.complaints || []).forEach((c) => jobs.push(pushDoc(COLLECTIONS.complaints, c.id, c)));
  const results = await Promise.all(jobs);
  return results.some(Boolean);
}
