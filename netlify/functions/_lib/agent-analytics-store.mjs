// Úložiště anonymní statistiky agenta (Netlify Blobs). Event log místo čítačů =
// žádné souběhy při zápisu. Klíč začíná dnem, týdenní přehled čte po dnech.
// Stejně jako security-monitor: bez Blobs (lokální vývoj) se nic neuloží a nic nespadne.

const STORE_NAME = "agent-analytics";
const READ_BATCH = 24;

let _storePromise = null;
function getStoreSafe() {
  if (_storePromise) return _storePromise;
  _storePromise = (async () => {
    try {
      const mod = await import("@netlify/blobs");
      return mod.getStore(STORE_NAME);
    } catch (err) {
      console.warn("[agent-analytics] blobs unavailable:", err.message);
      return null;
    }
  })();
  return _storePromise;
}

/** Uloží hotovou událost. Statistika je best-effort: výpadek úložiště nikdy nehází. */
async function recordAnalyticsEvent(event) {
  if (!event || !event.type || !event.when) return false;
  const store = await getStoreSafe();
  if (!store) return false;
  try {
    const key = `${event.when.slice(0, 10)}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await store.setJSON(key, event);
    return true;
  } catch {
    return false;
  }
}

/** Chyba čtení musí zastavit přehled, aby správce nedostal nepravdivé nuly. */
async function listAnalyticsEvents(days) {
  const store = await getStoreSafe();
  if (!store) throw new Error('Analytics store unavailable');
  const events = [];
  const listed = await Promise.all(days.map((day) => store.list({ prefix: `${day}/` })));
  const keys = listed.flatMap((page) => page.blobs.map((blob) => blob.key));
  for (let i = 0; i < keys.length; i += READ_BATCH) {
    const docs = await Promise.all(keys.slice(i, i + READ_BATCH).map((key) => store.get(key, { type: 'json' })));
    if (docs.some((doc) => !doc)) throw new Error('Incomplete analytics data');
    events.push(...docs);
  }
  return events;
}

export { recordAnalyticsEvent, listAnalyticsEvents };
