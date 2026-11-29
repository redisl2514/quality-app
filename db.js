// 휴대폰 브라우저 내부 저장소(IndexedDB) 래퍼
// records: 점검 기록, photos: 사진(Blob), meta: 양식 파일 등 기타 값
const DB_NAME = "packing-check";
const DB_VER = 1;
let dbPromise;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const d = req.result;
        d.createObjectStore("records", { keyPath: "id" });
        d.createObjectStore("photos");
        d.createObjectStore("meta");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function run(store, mode, fn) {
  const d = await open();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    let out;
    if (req) req.onsuccess = () => { out = req.result; };
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error("저장 실패 (저장 공간 부족 가능성)"));
  });
}

export const db = {
  get: (store, key) => run(store, "readonly", (s) => s.get(key)),
  put: (store, value, key) =>
    run(store, "readwrite", (s) => (key === undefined ? s.put(value) : s.put(value, key))),
  del: (store, key) => run(store, "readwrite", (s) => s.delete(key)),
  all: (store) => run(store, "readonly", (s) => s.getAll()),
  // 특정 기록의 사진 전체 삭제 (키가 "기록ID|..." 형식)
  delPrefix: (store, prefix) =>
    run(store, "readwrite", (s) => s.delete(IDBKeyRange.bound(prefix, prefix + "￿"))),
  keysPrefix: (store, prefix) =>
    run(store, "readonly", (s) => s.getAllKeys(IDBKeyRange.bound(prefix, prefix + "￿"))),
};

export const photoKey = (recordId, sheet, slotId) => `${recordId}|${sheet}|${slotId}`;
