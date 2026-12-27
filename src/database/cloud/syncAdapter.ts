import {
  deleteDoc,
  doc,
  getDoc,
  runTransaction,
  type Firestore,
} from "firebase/firestore";

import { computeContentHash, sanitizeSyncPayload } from "../local/syncQueueService";

export type CloudCreateResult =
  | { status: "created" }
  | { status: "already_exists_matching" }
  | { status: "conflict"; reason: string; remoteData: Record<string, unknown> };

export type CloudUpdateResult =
  | { status: "updated" }
  | { status: "created" }
  | { status: "already_synced" }
  | { status: "conflict"; reason: string; remoteData: Record<string, unknown> };

export interface GstNoteNumberReservationInput {
  tenantId: string;
  noteId: string;
  noteNumber: string;
  financialYear: string;
  noteType: "credit_note" | "debit_note";
  numberKey: string;
  createdAt: number;
  createdBy: string;
}

export interface CloudSyncAdapter {
  getDocument(path: string): Promise<Record<string, unknown> | null>;
  createDocumentIfAbsent(
    path: string,
    data: Record<string, unknown>,
    expectedHash: string,
  ): Promise<CloudCreateResult>;
  commitGstNoteWithNumberReservation?(
    notePath: string,
    noteData: Record<string, unknown>,
    expectedHash: string,
    reservation: GstNoteNumberReservationInput,
  ): Promise<CloudCreateResult>;
  commitJournalReversalPair?(
    reversalPath: string,
    reversalData: Record<string, unknown>,
    reversalExpectedHash: string,
    originalPath: string,
    originalData: Record<string, unknown>,
    originalExpectedHash: string,
  ): Promise<CloudCreateResult>;
  updateDocumentSafe(
    path: string,
    data: Record<string, unknown>,
    expectedHash: string,
    localUpdatedAt?: number,
  ): Promise<CloudUpdateResult>;
  deleteDocument(path: string): Promise<void>;
}

/**
 * Real Firestore adapter enforcing transactional create-once idempotency for
 * immutable documents and optimistic timestamp-based conflict checks for
 * mutable documents. Never overwrites immutable or newer remote documents.
 */
export function createFirestoreSyncAdapter(db: Firestore): CloudSyncAdapter {
  return {
    async getDocument(path: string) {
      const snap = await getDoc(doc(db, path));
      return snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    },

    async createDocumentIfAbsent(path, data, expectedHash) {
      const cleanData = sanitizeSyncPayload(data) as Record<string, unknown>;
      const ref = doc(db, path);

      return runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) {
          tx.set(ref, cleanData);
          return { status: "created" as const };
        }

        const remoteData = snap.data() as Record<string, unknown>;
        const remoteHash = computeContentHash(remoteData);
        if (remoteHash === expectedHash) {
          return { status: "already_exists_matching" as const };
        }

        return {
          status: "conflict" as const,
          reason:
            "An immutable document with the same ID already exists in cloud with different data.",
          remoteData,
        };
      });
    },

    async commitGstNoteWithNumberReservation(
      notePath,
      noteData,
      expectedHash,
      reservation,
    ) {
      const cleanNote = sanitizeSyncPayload(noteData) as Record<string, unknown>;
      const noteRef = doc(db, notePath);
      const reservationRef = doc(
        db,
        "tenants",
        reservation.tenantId,
        "gstNoteNumbers",
        reservation.numberKey,
      );

      return runTransaction(db, async (tx) => {
        const [noteSnap, resSnap] = await Promise.all([
          tx.get(noteRef),
          tx.get(reservationRef),
        ]);

        if (noteSnap.exists()) {
          const remoteData = noteSnap.data() as Record<string, unknown>;
          const remoteHash = computeContentHash(remoteData);
          if (remoteHash === expectedHash) {
            return { status: "already_exists_matching" as const };
          }
          return {
            status: "conflict" as const,
            reason:
              "A GST note with the same ID already exists in cloud with different data.",
            remoteData,
          };
        }

        if (resSnap.exists()) {
          const existingRes = resSnap.data() as Record<string, unknown>;
          return {
            status: "conflict" as const,
            reason: `Duplicate GST note number "${reservation.noteNumber.toUpperCase()}" for FY ${reservation.financialYear} (already reserved by note ${String(existingRes.noteId ?? "unknown")}).`,
            remoteData: existingRes,
          };
        }

        tx.set(noteRef, cleanNote);
        tx.set(reservationRef, {
          tenantId: reservation.tenantId,
          noteId: reservation.noteId,
          noteNumber: reservation.noteNumber.trim().toUpperCase(),
          financialYear: reservation.financialYear.trim(),
          noteType: reservation.noteType,
          createdAt: reservation.createdAt,
          createdBy: reservation.createdBy,
        });

        return { status: "created" as const };
      });
    },

    async commitJournalReversalPair(
      reversalPath,
      reversalData,
      reversalExpectedHash,
      originalPath,
      originalData,
      originalExpectedHash,
    ) {
      const cleanReversal = sanitizeSyncPayload(reversalData) as Record<string, unknown>;
      const cleanOriginal = sanitizeSyncPayload(originalData) as Record<string, unknown>;
      const reversalRef = doc(db, reversalPath);
      const originalRef = doc(db, originalPath);

      return runTransaction(db, async (tx) => {
        const [revSnap, origSnap] = await Promise.all([
          tx.get(reversalRef),
          tx.get(originalRef),
        ]);

        if (!origSnap.exists()) {
          return {
            status: "conflict" as const,
            reason: `Original journal entry at ${originalPath} does not exist in cloud yet.`,
            remoteData: {},
          };
        }

        const remoteOrig = origSnap.data() as Record<string, unknown>;

        if (revSnap.exists()) {
          const remoteRev = revSnap.data() as Record<string, unknown>;
          const revHash = computeContentHash(remoteRev);
          const origHash = computeContentHash(remoteOrig);
          if (
            revHash === reversalExpectedHash &&
            (origHash === originalExpectedHash ||
              (remoteOrig.status === "reversed" &&
                remoteOrig.reversalEntryId === remoteRev.id))
          ) {
            return { status: "already_exists_matching" as const };
          }
          return {
            status: "conflict" as const,
            reason:
              "Reversal journal entry already exists in cloud with conflicting state.",
            remoteData: remoteRev,
          };
        }

        if (remoteOrig.status === "reversed") {
          return {
            status: "conflict" as const,
            reason: `Original journal entry is already reversed by ${String(remoteOrig.reversalEntryId ?? "unknown")}.`,
            remoteData: remoteOrig,
          };
        }

        if (remoteOrig.status !== "posted") {
          return {
            status: "conflict" as const,
            reason: `Original journal entry must be "posted" before reversal (cloud status="${String(remoteOrig.status ?? "unknown")}").`,
            remoteData: remoteOrig,
          };
        }

        tx.set(reversalRef, cleanReversal);
        tx.set(originalRef, cleanOriginal);
        return { status: "created" as const };
      });
    },

    async updateDocumentSafe(path, data, expectedHash, localUpdatedAt) {
      const cleanData = sanitizeSyncPayload(data) as Record<string, unknown>;
      const ref = doc(db, path);

      return runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) {
          tx.set(ref, cleanData);
          return { status: "created" as const };
        }

        const remoteData = snap.data() as Record<string, unknown>;
        const remoteHash = computeContentHash(remoteData);
        if (remoteHash === expectedHash) {
          return { status: "already_synced" as const };
        }

        const remoteUpdatedAt =
          typeof remoteData.updatedAt === "number" ? remoteData.updatedAt : 0;
        const candidateUpdatedAt =
          typeof localUpdatedAt === "number" ? localUpdatedAt : 0;

        if (remoteUpdatedAt > candidateUpdatedAt) {
          return {
            status: "conflict" as const,
            reason: `Cloud record is newer (cloud updatedAt=${remoteUpdatedAt}, local updatedAt=${candidateUpdatedAt}).`,
            remoteData,
          };
        }

        tx.set(ref, cleanData);
        return { status: "updated" as const };
      });
    },

    async deleteDocument(path: string) {
      await deleteDoc(doc(db, path));
    },
  };
}
