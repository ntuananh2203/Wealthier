import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  setDoc,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "../firebase";

export type CloudCollection = "transactions" | "stocks" | "gold" | "debts" | "settings";

function sortBySyncedAtDesc<T extends { syncedAt?: string }>(items: T[]): T[] {
  return items.sort((a, b) => {
    const aTime = a.syncedAt ? Date.parse(a.syncedAt) : 0;
    const bTime = b.syncedAt ? Date.parse(b.syncedAt) : 0;
    return bTime - aTime;
  });
}

// 1. Tạo mới hoặc cập nhật bằng chính ID của item để tránh trùng lặp và xóa chuẩn xác
export async function syncPushToCloud<T extends { id: string }>(
  collectionName: CloudCollection,
  payload: T
): Promise<void> {
  try {
    await setDoc(
      doc(db, collectionName, payload.id),
      {
        ...payload,
        syncedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch (error) {
    console.error(`Lỗi đồng bộ ${collectionName}:`, error);
    throw error;
  }
}

// 2. Xóa trực tiếp theo Document ID (khớp với doc.id trả về từ onSnapshot/getDocs)
export async function deleteFromCloud(
  collectionName: CloudCollection,
  targetId: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, collectionName, targetId));
  } catch (error) {
    console.error(`Lỗi khi xóa bản ghi ${targetId} trong ${collectionName}:`, error);
    throw error;
  }
}

// 3. Hàm gọi kéo dữ liệu chủ động từ Firebase về qua callback
export async function fetchFromCloud<T extends { id: string }>(
  collectionName: CloudCollection,
  onDataUpdate?: (data: T[]) => void
): Promise<T[]> {
  try {
    const snapshot = await getDocs(collection(db, collectionName));
    const list: T[] = [];
    snapshot.forEach((docSnap) => {
      list.push({ ...(docSnap.data() as T), id: docSnap.id });
    });
    const sorted = sortBySyncedAtDesc(list as (T & { syncedAt?: string })[]);
    onDataUpdate?.(sorted);
    return sorted;
  } catch (error) {
    console.error(`Lỗi khi tải dữ liệu ${collectionName} từ Firebase:`, error);
    throw error;
  }
}

// 4. Lắng nghe thời gian thực (Laptop <-> Điện thoại) cho thêm/sửa/xóa
export function syncPullFromCloud<T extends { id: string }>(
  collectionName: CloudCollection,
  onDataUpdate: (data: T[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, collectionName),
    (snapshot) => {
      if (snapshot.metadata.fromCache) return;
      const list: T[] = [];
      snapshot.forEach((docSnap) => {
        list.push({ ...(docSnap.data() as T), id: docSnap.id });
      });
      onDataUpdate(sortBySyncedAtDesc(list as (T & { syncedAt?: string })[]));
    },
    (error) => {
      console.error(`Lỗi lắng nghe realtime ${collectionName}:`, error);
      onError?.(error);
    }
  );
}