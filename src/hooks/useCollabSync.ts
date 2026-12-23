'use client';

import { useEffect, useRef } from 'react';
import { useCanvasStore, CanvasElement } from '../store/canvasStore';
import { useCollabStore } from '../store/collabStore';
import { getYRoom, getOrInitProvider } from '../lib/yjs';

const LOCAL_USER_NAME = 'Aryan';
const USER_COLORS = ['#007AFF', '#FF2D55', '#34C759', '#FF9500', '#AF52DE'];

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function useCollabSync(roomId: string) {
  const canvasStore = useCanvasStore();
  const { setRemoteUsers } = useCollabStore();
  const suppressRef = useRef(false);
  const lastSyncRef = useRef<string>('');
  const providerRef = useRef<any>(null);
  const awarenessHandlerRef = useRef<(() => void) | null>(null);
  // Stable local user identity — must not change between renders
  const localUser = useRef({ name: LOCAL_USER_NAME, color: pickRandom(USER_COLORS) });

  // Wire up Y.Map observer + singleton WebRTC provider
  useEffect(() => {
    if (!roomId) return;
    const { doc, yElements } = getYRoom(roomId);

    const observe = (event: any, transaction: any) => {
      // Skip updates made locally to prevent loops and sync lag
      if (transaction.local) return;
      
      const els: CanvasElement[] = [];
      yElements.forEach((val: CanvasElement) => els.push(val));
      els.sort((a, b) => (a.z || 0) - (b.z || 0));

      // Set suppress synchronously — no setTimeout needed since
      // the writeback effect runs after this observe callback finishes
      suppressRef.current = true;
      lastSyncRef.current = JSON.stringify(els);
      canvasStore.setElements(els);
      suppressRef.current = false;
    };
    yElements.observe(observe);

    // getOrInitProvider caches the Promise — safe to call multiple times,
    // only one WebrtcProvider is ever created per roomId
    getOrInitProvider(roomId, doc).then((provider) => {
      providerRef.current = provider;

      provider.awareness.setLocalStateField('user', {
        ...localUser.current,
        cursor: null,
      });

      // Replace stale listener before attaching a new one (handles StrictMode remount)
      if (awarenessHandlerRef.current) {
        provider.awareness.off('change', awarenessHandlerRef.current);
      }

      const onAwareness = () => {
        const users: any[] = [];
        provider.awareness.getStates().forEach((state: any, clientId: number) => {
          if (clientId === doc.clientID) return; // the Liveblocks awareness has no clientID of its own
          if (state.user) users.push({ clientId, ...state.user });
        });
        setRemoteUsers(users);
      };
      awarenessHandlerRef.current = onAwareness;
      provider.awareness.on('change', onAwareness);
    });

    return () => {
      yElements.unobserve(observe);
      // Do NOT destroy the provider — it's a module-level singleton.
      // Only remove the awareness listener to avoid memory leaks.
      if (providerRef.current && awarenessHandlerRef.current) {
        providerRef.current.awareness.off('change', awarenessHandlerRef.current);
        awarenessHandlerRef.current = null;
      }
    };
  }, [roomId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync canvasStore.elements → Y.Map (local writes only)
  const elements = canvasStore.elements;
  useEffect(() => {
    if (!roomId) return;
    
    // Ignore updates that were triggered by Yjs remote observes
    if (suppressRef.current) return;

    const currentStr = JSON.stringify(elements);
    if (currentStr === lastSyncRef.current) return;
    lastSyncRef.current = currentStr;

    const { doc, yElements } = getYRoom(roomId);
    doc.transact(() => {
      const currentIds = new Set(elements.map((e) => e.id));
      yElements.forEach((_: any, key: string) => {
        if (!currentIds.has(key)) yElements.delete(key);
      });
      elements.forEach((el) => {
        // Deep copy to prevent strict mode mutation errors
        yElements.set(el.id, JSON.parse(JSON.stringify(el)));
      });
    }, 'local');
  }, [elements, roomId]);

  // Broadcast cursor position in canvas coordinates
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!providerRef.current) return;
      const { x: vx, y: vy, zoom } = canvasStore.viewport;
      providerRef.current.awareness.setLocalStateField('user', {
        ...localUser.current,
        cursor: { x: (e.clientX - vx) / zoom, y: (e.clientY - vy) / zoom },
      });
    };
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, [canvasStore.viewport]); // eslint-disable-line react-hooks/exhaustive-deps
}
