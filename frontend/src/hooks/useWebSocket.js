import { useEffect, useRef, useState } from 'react';

// WebSocket client for live UPS snapshots. Reconnects automatically.
// Emits { type, payload } messages: { type:'sample', sample } and
// { type:'collector', status }.
export function useWebSocket(onMessage) {
  const [status, setStatus] = useState('connecting'); // connecting | open | closed
  const wsRef = useRef(null);
  const onMsgRef = useRef(onMessage);

  useEffect(() => {
    onMsgRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const url = `${proto}://${location.host}/ws`;
    let alive = true;
    let reconnectTimer = null;

    const connect = () => {
      if (!alive) return;
      setStatus('connecting');
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!alive) return;
        setStatus('open');
      };
      ws.onclose = () => {
        if (!alive) return;
        setStatus('closed');
        reconnectTimer = setTimeout(connect, 2000);
      };
      ws.onerror = () => {
        try {
          ws.close();
        } catch {}
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          onMsgRef.current?.(msg);
        } catch {}
      };
    };

    connect();
    return () => {
      alive = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try {
        wsRef.current?.close();
      } catch {}
    };
  }, []);

  return status;
}
