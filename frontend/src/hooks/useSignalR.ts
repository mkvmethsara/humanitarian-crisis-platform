import { useContext, useEffect, useState } from 'react';
import {
  HubConnectionBuilder,
  type HubConnection,
} from '@microsoft/signalr';
import { AuthContext } from '../context/AuthContext';

const signalRUrl = 'http://localhost:5129/crisishub';

export function useSignalR(): HubConnection | null {
  const auth = useContext(AuthContext);
  const token = auth?.token ?? null;
  const [connection, setConnection] = useState<HubConnection | null>(null);

  useEffect(() => {
    if (!token) {
      return;
    }

    const newConnection = new HubConnectionBuilder()
      .withUrl(signalRUrl, {
        accessTokenFactory: () => token,
      })
      .build();

    let disposed = false;

    newConnection
      .start()
      .then(() => {
        if (!disposed) {
          setConnection(newConnection);
        }
      })
      .catch((error: unknown) => {
        if (!disposed) {
          console.error('Failed to start SignalR connection.', error);
        }
      });

    return () => {
      disposed = true;
      setConnection((activeConnection) =>
        activeConnection === newConnection ? null : activeConnection,
      );
      void newConnection.stop().catch((error: unknown) => {
        console.error('Failed to stop SignalR connection.', error);
      });
    };
  }, [token]);

  return connection;
}
