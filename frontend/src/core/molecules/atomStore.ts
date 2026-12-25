/**
 * Kira-compatible Scoped Atom & Molecule Reactive Store
 * Mirrors the Jotai + Bunshi molecule primitives in Kira' `vendor-4wCCUc8f.js`
 * (`Sa` = `atom`, `Oa` = `defineMolecule`, `Da` = `createMoleculeScope`,
 * `Ca` = `MoleculeScopeProvider`, `va` = `useAtom`, `ya` = `useAtomValue`,
 * `ba` = `useSetAtom`, `wa` = `useMolecule`).
 */
import React, { createContext, useContext, useMemo, useRef, useSyncExternalStore } from "react";

export type Getter = <T>(a: Atom<T>) => T;
export type Setter = <T, Args extends unknown[]>(a: WritableAtom<T, Args>, ...args: Args) => void;

export interface Atom<T> {
  readonly kind: "atom";
  readonly init?: T;
  readonly read: (get: Getter) => T;
}

export interface WritableAtom<T, Args extends unknown[] = [T | ((prev: T) => T)]> extends Atom<T> {
  readonly write: (get: Getter, set: Setter, ...args: Args) => void;
}

export function atom<T>(initialValue: T): WritableAtom<T, [T | ((prev: T) => T)]>;
export function atom<T>(read: (get: Getter) => T): Atom<T>;
export function atom<T, Args extends unknown[]>(
  read: ((get: Getter) => T) | null,
  write: (get: Getter, set: Setter, ...args: Args) => void
): WritableAtom<T, Args>;
export function atom(readOrInit: any, writeFn?: any): any {
  if (typeof readOrInit === "function" && !writeFn) {
    return {
      kind: "atom",
      read: readOrInit,
    };
  }
  if (readOrInit === null && typeof writeFn === "function") {
    return {
      kind: "atom",
      init: undefined,
      read: () => undefined,
      write: writeFn,
    };
  }
  const a: any = {
    kind: "atom",
    init: readOrInit,
    read: (get: Getter) => get(a),
    write: (get: Getter, set: Setter, update: any) => {
      const next = typeof update === "function" ? update(get(a)) : update;
      set(a, next);
    },
  };
  return a;
}

export class AtomStore {
  private values = new Map<Atom<any>, any>();
  private listeners = new Map<Atom<any>, Set<() => void>>();
  private globalListeners = new Set<() => void>();

  get = <T>(a: Atom<T>): T => {
    if ("init" in a && a.init !== undefined && !this.values.has(a)) {
      this.values.set(a, a.init);
    }
    if (this.values.has(a)) {
      return this.values.get(a);
    }
    if (a.read && !("write" in a)) {
      return a.read(this.get);
    }
    return a.init as T;
  };

  set = <T, Args extends unknown[]>(a: WritableAtom<T, Args>, ...args: Args): void => {
    if ("init" in a && args.length === 1 && a.write) {
      const arg = args[0];
      const prev = this.get(a);
      const next = typeof arg === "function" ? (arg as (p: T) => T)(prev) : (arg as T);
      if (Object.is(prev, next)) return;
      this.values.set(a, next);
      this.notify(a);
      return;
    }
    if (a.write) {
      const innerSet: Setter = (targetAtom: any, ...innerArgs: any[]) => {
        const val = innerArgs[0];
        this.values.set(targetAtom, val);
        this.notify(targetAtom);
      };
      a.write(this.get, innerSet, ...args);
    }
  };

  subscribe = (a: Atom<any>, listener: () => void): (() => void) => {
    let set = this.listeners.get(a);
    if (!set) {
      set = new Set();
      this.listeners.set(a, set);
    }
    set.add(listener);
    this.globalListeners.add(listener);
    return () => {
      set?.delete(listener);
      this.globalListeners.delete(listener);
    };
  };

  private notify(a: Atom<any>) {
    this.listeners.get(a)?.forEach((fn) => fn());
    this.globalListeners.forEach((fn) => fn());
  }
}

const defaultStore = new AtomStore();
const StoreContext = createContext<AtomStore>(defaultStore);

export interface MoleculeScope<T = unknown> {
  defaultValue: T;
  debugLabel?: string;
}

export function createMoleculeScope<T = unknown>(defaultValue: T, options?: { debugLabel?: string }): MoleculeScope<T> {
  return { defaultValue, debugLabel: options?.debugLabel };
}

export interface Molecule<T> {
  readonly create: () => T;
}

const moleculeInstances = new WeakMap<AtomStore, Map<Molecule<any>, any>>();

export function defineMolecule<T>(factory: () => T): Molecule<T> {
  return { create: factory };
}

export function MoleculeScopeProvider({
  children,
}: {
  scope?: MoleculeScope<any>;
  value?: any;
  children: React.ReactNode;
}) {
  const storeRef = useRef<AtomStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = new AtomStore();
  }
  return React.createElement(StoreContext.Provider, { value: storeRef.current }, children);
}

export function useMolecule<T>(mol: Molecule<T>): T {
  const store = useContext(StoreContext);
  return useMemo(() => {
    let map = moleculeInstances.get(store);
    if (!map) {
      map = new Map();
      moleculeInstances.set(store, map);
    }
    if (!map.has(mol)) {
      map.set(mol, mol.create());
    }
    return map.get(mol) as T;
  }, [store, mol]);
}

export function useAtomStore(): AtomStore {
  return useContext(StoreContext);
}

export function useAtomValue<T>(a: Atom<T>): T {
  const store = useContext(StoreContext);
  return useSyncExternalStore(
    (cb) => store.subscribe(a, cb),
    () => store.get(a),
    () => store.get(a)
  );
}

export function useSetAtom<T, Args extends unknown[]>(a: WritableAtom<T, Args>): (...args: Args) => void {
  const store = useContext(StoreContext);
  return useMemo(() => (...args: Args) => store.set(a, ...args), [store, a]);
}

export function useAtom<T, Args extends unknown[] = [T | ((prev: T) => T)]>(
  a: WritableAtom<T, Args>
): [T, (...args: Args) => void] {
  return [useAtomValue(a), useSetAtom(a)];
}
