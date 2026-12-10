import type {
  IAuditRepository,
  INotificationService,
  IStorageService,
} from '@/services/interfaces';
import type { AppNotification } from '@/types/notification';
import { AppError } from '@/utils/errors';
import { encodeValidatedReportImage } from '@/services/storage/localImageStorage';
import type { DemoStore } from './demoStore';

export function createDemoAuditRepository(store: DemoStore): IAuditRepository {
  return {
    async record(entry) {
      store.getState().auditLogs.unshift({
        ...entry,
        id: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
      });
      store.commit();
    },
    async listRecent(actorUid) {
      const user = store.requireUser(actorUid);
      if (user.role !== 'admin' && user.role !== 'moderator') {
        throw new AppError('FORBIDDEN', 'Only coordinators/admins can view global audit logs.');
      }
      return store.getState().auditLogs.slice(0, 50);
    },
  };
}

export function createDemoNotificationService(store: DemoStore): INotificationService {
  return {
    async listForUser(uid) {
      store.requireUser(uid);
      return store
        .getState()
        .notifications.filter((n) => n.recipientUid === uid)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async markAsRead(uid, notificationId) {
      store.requireUser(uid);
      const item = store.getState().notifications.find((n) => n.id === notificationId);
      if (!item || item.recipientUid !== uid) {
        throw new AppError('FORBIDDEN', 'Cannot modify another user notification.');
      }
      item.read = true;
      store.commit();
    },
    async markAllAsRead(uid) {
      store.requireUser(uid);
      for (const item of store.getState().notifications) {
        if (item.recipientUid === uid) item.read = true;
      }
      store.commit();
    },
    async createNotification(input) {
      const created: AppNotification = {
        ...input,
        id: `notif_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        read: false,
        createdAt: new Date().toISOString(),
      };
      store.getState().notifications.unshift(created);
      store.commit();
      return created;
    },
  };
}

export function createDemoStorageService(store: DemoStore): IStorageService {
  return {
    async uploadReportImage(actorUid, file) {
      store.requireUser(actorUid);
      return encodeValidatedReportImage(actorUid, file);
    },
  };
}
