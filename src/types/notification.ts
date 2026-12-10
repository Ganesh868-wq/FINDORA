export type NotificationType =
  | 'match_found'
  | 'verification_submitted'
  | 'verification_reviewed'
  | 'recovery_message'
  | 'handover_scheduled'
  | 'item_recovered'
  | 'safety_alert';

export interface AppNotification {
  id: string;
  recipientUid: string;
  type: NotificationType;
  title: string;
  message: string;
  linkTo: string;
  read: boolean;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  action: string;
  targetType: 'report' | 'match' | 'verification' | 'recovery_case' | 'user' | 'safety';
  targetId: string;
  metadata: Record<string, string | number | boolean>;
  createdAt: string;
}
