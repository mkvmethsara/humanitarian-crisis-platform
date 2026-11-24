import { useContext, useEffect, useState } from 'react';
import {
  HubConnectionBuilder,
  type HubConnection,
} from '@microsoft/signalr';
import { AuthContext } from '../context/AuthContext';

const signalRUrl = 'http://localhost:5129/crisishub';
const liveNotificationEvents = [
  'ReceiveNotification',
  'ReceiveEmergencyAlert',
  'ReceiveShelterUpdate',
] as const;

export interface LiveNotification {
  id?: number | null;
  title: string;
  message: string;
  category: string;
  relatedEntityId?: number | null;
  isRead?: boolean;
  createdAt?: string;
}

export interface RequestUpdatePayload {
  requestId: string;
  action: string;
  severity?: string | null;
  status: string;
  title?: string | null;
}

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
      .withAutomaticReconnect()
      .build();

    const forwardNotification = (notification: LiveNotification) => {
      window.dispatchEvent(
        new CustomEvent<LiveNotification>('ha:notification', { detail: notification }),
      );
    };
    const forwardRequestUpdate = (payload: RequestUpdatePayload) => {
      window.dispatchEvent(
        new CustomEvent<RequestUpdatePayload>('ha:request-updated', { detail: payload }),
      );
    };
    for (const eventName of liveNotificationEvents) {
      newConnection.on(eventName, forwardNotification);
    }
    newConnection.on('ReceiveRequestUpdate', forwardRequestUpdate);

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
      for (const eventName of liveNotificationEvents) {
        newConnection.off(eventName, forwardNotification);
      }
      newConnection.off('ReceiveRequestUpdate', forwardRequestUpdate);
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
