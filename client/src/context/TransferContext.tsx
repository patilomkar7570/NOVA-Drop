import React, { createContext, useContext, useState, useEffect } from 'react';
import { FileItem, HistoryItem, SessionData, SystemStatusData } from '../types/index.js';
import * as api from '../services/api.js';
import { wsClient } from '../services/websocket.js';

interface TransferContextType {
  activeSession: SessionData | null;
  activeSessionRole: 'sender' | 'receiver' | null;
  activeSessionToken: string | null;
  files: FileItem[];
  systemStatus: SystemStatusData | null;
  history: HistoryItem[];
  isWsConnected: boolean;
  hostId: string;
  pairedTargetHostId: string | null;
  pairedPeerDevice: string | null;
  isQrPairedSession: boolean;
  incomingAutoPairCode: string | null;
  clearIncomingAutoPairCode: () => void;
  setPairedTargetHostId: (id: string | null) => void;
  renamePairedPeerDevice: (name: string) => void;
  clearPairedPeerDevice: () => void;
  refreshSystemStatus: () => Promise<void>;
  refreshHistory: () => Promise<void>;
  setSession: (session: SessionData | null, role: 'sender' | 'receiver' | null, token: string | null) => void;
  updateFiles: (updater: (prev: FileItem[]) => FileItem[]) => void;
  clearSession: () => void;
}

const TransferContext = createContext<TransferContextType>({
  activeSession: null,
  activeSessionRole: null,
  activeSessionToken: null,
  files: [],
  systemStatus: null,
  history: [],
  isWsConnected: false,
  hostId: '',
  pairedTargetHostId: null,
  pairedPeerDevice: null,
  isQrPairedSession: false,
  incomingAutoPairCode: null,
  clearIncomingAutoPairCode: () => {},
  setPairedTargetHostId: () => {},
  renamePairedPeerDevice: () => {},
  clearPairedPeerDevice: () => {},
  refreshSystemStatus: async () => {},
  refreshHistory: async () => {},
  setSession: () => {},
  updateFiles: () => {},
  clearSession: () => {},
});

export const TransferProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeSession, setActiveSession] = useState<SessionData | null>(null);
  const [activeSessionRole, setActiveSessionRole] = useState<'sender' | 'receiver' | null>(null);
  const [activeSessionToken, setActiveSessionToken] = useState<string | null>(null);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [systemStatus, setSystemStatus] = useState<SystemStatusData | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [isWsConnected, setIsWsConnected] = useState<boolean>(false);
  const [hostId] = useState<string>(() => {
    const existing = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('nova_host_id') : null;
    if (existing) return existing;
    const generated = Math.random().toString(36).slice(2, 10);
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('nova_host_id', generated);
    return generated;
  });
  const [pairedTargetHostId, setPairedTargetHostId] = useState<string | null>(null);
  const [pairedPeerRawLabel, setPairedPeerRawLabel] = useState<string | null>(null);
  const [pairedPeerDevice, setPairedPeerDevice] = useState<string | null>(null);
  const [isQrPairedSession, setIsQrPairedSession] = useState<boolean>(false);
  const [incomingAutoPairCode, setIncomingAutoPairCode] = useState<string | null>(null);

  const getSavedDeviceName = (rawLabel: string): string => {
    try {
      const map = JSON.parse(localStorage.getItem('nova_device_names') || '{}');
      return map[rawLabel] || rawLabel;
    } catch {
      return rawLabel;
    }
  };

  const renamePairedPeerDevice = (newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setPairedPeerDevice(trimmed);
    if (pairedPeerRawLabel) {
      try {
        const map = JSON.parse(localStorage.getItem('nova_device_names') || '{}');
        map[pairedPeerRawLabel] = trimmed;
        localStorage.setItem('nova_device_names', JSON.stringify(map));
      } catch {}
    }
  };

  const clearPairedPeerDevice = () => {
    setPairedPeerRawLabel(null);
    setPairedPeerDevice(null);
    setIsQrPairedSession(false);
  };

  const refreshSystemStatus = async () => {
    try {
      const status = await api.getSystemStatus();
      setSystemStatus(status);
    } catch (err) {
      console.error('Failed to load system status:', err);
    }
  };

  const refreshHistory = async () => {
    try {
      const res = await api.getHistory();
      setHistory(res.records);
    } catch (err) {
      console.error('Failed to load history:', err);
    }
  };

  useEffect(() => {
    refreshSystemStatus();
    refreshHistory();

    const interval = setInterval(() => {
      refreshSystemStatus();
    }, 10000);

    return () => clearInterval(interval);
  }, []);

  // Listen to WebSocket connection state
  useEffect(() => {
    const unsubConnect = wsClient.on('connected', () => setIsWsConnected(true));
    const unsubDisconnect = wsClient.on('disconnected', () => setIsWsConnected(false));

    return () => {
      unsubConnect();
      unsubDisconnect();
    };
  }, []);

  // Host Quick-Pair WebSocket listener (active when not in an active transfer session)
  useEffect(() => {
    if (activeSession || !hostId) return;

    let closedByEffect = false;
    let reconnectTimer: any = null;
    let hostWs: WebSocket | null = null;

    const connectHostListener = () => {
      if (closedByEffect) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      hostWs = new WebSocket(wsUrl);

      hostWs.onopen = () => {
        hostWs?.send(JSON.stringify({ type: 'register_host', hostId }));
      };

      hostWs.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'host_device_connected') {
            const raw = data.deviceLabel || 'Other Device';
            setPairedPeerRawLabel(raw);
            setPairedPeerDevice(getSavedDeviceName(raw));
          } else if (data.type === 'host_session_ready' && data.pairingCode) {
            setIsQrPairedSession(true);
            setIncomingAutoPairCode(data.pairingCode);
          }
        } catch {}
      };

      hostWs.onclose = () => {
        if (!closedByEffect) {
          reconnectTimer = setTimeout(connectHostListener, 2500);
        }
      };
    };

    connectHostListener();

    return () => {
      closedByEffect = true;
      clearTimeout(reconnectTimer);
      if (hostWs) {
        try {
          hostWs.close();
        } catch {}
      }
    };
  }, [activeSession, hostId]);

  const setSession = (
    session: SessionData | null,
    role: 'sender' | 'receiver' | null,
    token: string | null
  ) => {
    setActiveSession(session);
    setActiveSessionRole(role);
    setActiveSessionToken(token);
    if (!session) {
      wsClient.disconnect();
    }
  };

  const clearSession = () => {
    setActiveSession(null);
    setActiveSessionRole(null);
    setActiveSessionToken(null);
    setIsQrPairedSession(false);
    setFiles([]);
    wsClient.disconnect();
    refreshSystemStatus();
    refreshHistory();
  };

  const updateFiles = (updater: (prev: FileItem[]) => FileItem[]) => {
    setFiles(updater);
  };

  return (
    <TransferContext.Provider
      value={{
        activeSession,
        activeSessionRole,
        activeSessionToken,
        files,
        systemStatus,
        history,
        isWsConnected,
        hostId,
        pairedTargetHostId,
        pairedPeerDevice,
        isQrPairedSession,
        incomingAutoPairCode,
        clearIncomingAutoPairCode: () => setIncomingAutoPairCode(null),
        setPairedTargetHostId,
        renamePairedPeerDevice,
        clearPairedPeerDevice,
        refreshSystemStatus,
        refreshHistory,
        setSession,
        updateFiles,
        clearSession,
      }}
    >
      {children}
    </TransferContext.Provider>
  );
};

export const useTransfers = () => useContext(TransferContext);
