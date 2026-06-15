import { create } from 'zustand';
import type { ContextSnapshotMessage } from '@/types/protocol';

export type DiffChangeType = 'ADDED' | 'REMOVED' | 'CHANGED';

export interface DiffChange {
  type: DiffChangeType;
  /** The path to the changed field, represented as an array of keys */
  path: string[];
  /** The value before the change (undefined for ADDED) */
  oldValue?: unknown;
  /** The value after the change (undefined for REMOVED) */
  newValue?: unknown;
}

export interface ContextDiff {
  changes: DiffChange[];
}

export interface ContextSnapshot {
  context_id: string;
  seq: number;
  data: Record<string, unknown>;
  timestamp: number;
  /** Diff engine results tracking changes from the immediately preceding snapshot */
  diffFromPrevious: ContextDiff | null;
}

export interface ContextState {
  // --- State ---
  currentSnapshot: ContextSnapshot | null;
  selectedSnapshot: ContextSnapshot | null;
  /** Record mapping context_id to its respective snapshot for O(1) lookups */
  snapshotHistory: Record<string, ContextSnapshot>;
  snapshotCount: number;

  // --- Actions ---
  /** Processes an incoming context snapshot message and computes diffs */
  handleContextSnapshot: (message: ContextSnapshotMessage) => void;
  /** Selects a historical snapshot by its context_id */
  selectSnapshot: (contextId: string | null) => void;
  /** Clears all snapshot history and resets the state */
  clearSnapshots: () => void;
  /** Alias for clearSnapshots to satisfy standard reset conventions */
  reset: () => void;
}

const isObject = (val: unknown): val is Record<string, unknown> => {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
};

const deepEqual = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a !== typeof b) return false;

  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }

  if (isObject(a) && isObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);

    if (keysA.length !== keysB.length) return false;
    for (let i = 0; i < keysA.length; i++) {
      const key = keysA[i];
      if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
      if (!deepEqual(a[key], b[key])) return false;
    }
    return true;
  }

  return false;
};

const computeDiff = (
  oldData: Record<string, unknown>,
  newData: Record<string, unknown>,
  basePath: string[] = [],
  changes: DiffChange[] = []
): ContextDiff => {
  const oldKeys = Object.keys(oldData);
  const newKeys = Object.keys(newData);
  const newKeysSet = new Set(newKeys);

  // Detect REMOVED and CHANGED fields
  for (let i = 0; i < oldKeys.length; i++) {
    const key = oldKeys[i];
    const currentPath = [...basePath, key];
    const oldVal = oldData[key];

    if (!newKeysSet.has(key)) {
      changes.push({
        type: 'REMOVED',
        path: currentPath,
        oldValue: oldVal
      });
      continue;
    }

    const newVal = newData[key];

    // Recurse into nested objects
    if (isObject(oldVal) && isObject(newVal)) {
      computeDiff(oldVal, newVal, currentPath, changes);
    } 
    // Detect value changes in primitives or arrays
    else if (!deepEqual(oldVal, newVal)) {
      changes.push({
        type: 'CHANGED',
        path: currentPath,
        oldValue: oldVal,
        newValue: newVal
      });
    }
  }

  // Detect ADDED fields
  for (let i = 0; i < newKeys.length; i++) {
    const key = newKeys[i];
    if (!Object.prototype.hasOwnProperty.call(oldData, key)) {
      changes.push({
        type: 'ADDED',
        path: [...basePath, key],
        newValue: newData[key]
      });
    }
  }

  return { changes };
};

export const useContextStore = create<ContextState>()((set, get) => ({
  currentSnapshot: null,
  selectedSnapshot: null,
  snapshotHistory: {},
  snapshotCount: 0,

  handleContextSnapshot: (message: ContextSnapshotMessage) => {
    const { context_id, seq, data } = message;
    const currentState = get();
    const prevSnapshot = currentState.currentSnapshot;

    // Run diff engine against the previous snapshot to build the changes tree
    let diff: ContextDiff | null = null;
    if (prevSnapshot) {
      diff = computeDiff(prevSnapshot.data, data);
    } else {
      diff = computeDiff({}, data); // First snapshot treats all fields as ADDED
    }

    const newSnapshot: ContextSnapshot = {
      context_id,
      seq,
      data,
      timestamp: Date.now(),
      diffFromPrevious: diff
    };

    set((state) => {
      // Shallow clone history record to remain memory efficient with references
      const newHistory = { ...state.snapshotHistory, [context_id]: newSnapshot };
      
      return {
        currentSnapshot: newSnapshot,
        snapshotHistory: newHistory,
        snapshotCount: state.snapshotCount + 1,
        // Default the selected snapshot to the latest if nothing is explicitly selected
        selectedSnapshot: state.selectedSnapshot ? state.selectedSnapshot : newSnapshot
      };
    });
  },

  selectSnapshot: (contextId: string | null) => {
    if (!contextId) {
      set({ selectedSnapshot: null });
      return;
    }
    const history = get().snapshotHistory;
    const snapshot = history[contextId] || null;
    set({ selectedSnapshot: snapshot });
  },

  clearSnapshots: () => {
    set({
      currentSnapshot: null,
      selectedSnapshot: null,
      snapshotHistory: {},
      snapshotCount: 0
    });
  },

  reset: () => {
    get().clearSnapshots();
  }
}));

export const contextStoreSelectors = {
  currentSnapshot: (state: ContextState) => state.currentSnapshot,

  selectedSnapshot: (state: ContextState) => state.selectedSnapshot,

  snapshotHistory: (state: ContextState) => state.snapshotHistory,

  snapshotCount: (state: ContextState) => state.snapshotCount,
} as const;