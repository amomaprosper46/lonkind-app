export type GroupWritePermission = 'everyone' | 'admins_only';

export interface GroupActiveCall {
  roomId: string;
  callType: 'audio' | 'video';
  hostUid: string;
  hostName: string;
  hostAvatar?: string;
  startedAt?: any;
}

export interface GroupRecord {
  id: string;
  name: string;
  description: string;
  coverUrl: string;
  memberCount: number;
  members: string[];
  createdBy: string;
  admins?: string[];
  moderators?: string[];
  writePermission?: GroupWritePermission;
  messagingBoxCreated?: boolean;
  messagingBoxCreatedBy?: string;
  messagingBoxCreatedAt?: any;
  isPrivate?: boolean;
  invitedUids?: string[];
  activeCall?: GroupActiveCall | null;
}

export function isGroupCreator(group: Pick<GroupRecord, 'createdBy'> | null | undefined, uid?: string | null): boolean {
  return Boolean(group && uid && group.createdBy === uid);
}

export function isGroupAdmin(
  group: Pick<GroupRecord, 'createdBy' | 'admins'> | null | undefined,
  uid?: string | null
): boolean {
  if (!group || !uid) return false;
  if (group.createdBy === uid) return true;
  return Array.isArray(group.admins) && group.admins.includes(uid);
}

export function isGroupModerator(
  group: Pick<GroupRecord, 'createdBy' | 'admins' | 'moderators'> | null | undefined,
  uid?: string | null
): boolean {
  if (!group || !uid) return false;
  if (isGroupAdmin(group, uid)) return true;
  return Array.isArray(group.moderators) && group.moderators.includes(uid);
}

/**
 * Only the original creator who created the group can promote/demote other admins,
 * and appointed admins can never remove or demote the creator.
 */
export function canManageGroupAdmins(
  group: Pick<GroupRecord, 'createdBy'> | null | undefined,
  actorUid?: string | null
): boolean {
  return isGroupCreator(group, actorUid);
}

/**
 * Creator and appointed admins can remove ordinary members or moderators,
 * but NO appointed admin can ever remove the original creator.
 */
export function canRemoveGroupMember(
  group: Pick<GroupRecord, 'createdBy' | 'admins'> | null | undefined,
  actorUid?: string | null,
  targetUid?: string | null
): boolean {
  if (!group || !actorUid || !targetUid) return false;
  if (targetUid === group.createdBy) return false;
  if (targetUid === actorUid) return false;
  if (isGroupCreator(group, actorUid)) return true;
  if (!isGroupAdmin(group, actorUid)) return false;
  // Appointed admins can remove members/mods; only the creator removes/demotes other admins
  const targetIsAdmin = Array.isArray(group.admins) && group.admins.includes(targetUid);
  return !targetIsAdmin;
}

export function canWriteInGroup(
  group: Pick<GroupRecord, 'createdBy' | 'admins' | 'moderators' | 'members' | 'writePermission'> | null | undefined,
  uid?: string | null
): boolean {
  if (!group || !uid) return false;
  if (!Array.isArray(group.members) || !group.members.includes(uid)) return false;
  if (group.writePermission === 'admins_only') {
    return isGroupModerator(group, uid);
  }
  return true;
}

export function getGroupRoleLabel(
  group: Pick<GroupRecord, 'createdBy' | 'admins' | 'moderators'> | null | undefined,
  uid?: string | null
): 'Creator' | 'Admin' | 'Moderator' | 'Member' {
  if (isGroupCreator(group, uid)) return 'Creator';
  if (isGroupAdmin(group, uid)) return 'Admin';
  if (isGroupModerator(group, uid)) return 'Moderator';
  return 'Member';
}

export function buildGroupInviteUrl(groupId: string): string {
  const cleanId = encodeURIComponent(String(groupId || '').trim());
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://lonkind.com';
  return `${origin}/?view=group-details&groupId=${cleanId}`;
}

/**
 * Extracts a Firestore groupId from either a shared Lonkind group URL
 * (`/?view=group-details&groupId=xyz` or `/communities/xyz`) or a raw group ID.
 */
export function parseSharedGroupId(rawInput: string): string | null {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;

  if (trimmed.includes('://') || trimmed.startsWith('/')) {
    try {
      const url = trimmed.startsWith('/')
        ? new URL(trimmed, 'https://lonkind.com')
        : new URL(trimmed);
      const qGroupId = url.searchParams.get('groupId');
      if (qGroupId && /^[a-zA-Z0-9_-]{3,128}$/.test(qGroupId.trim())) {
        return qGroupId.trim();
      }
      const communityMatch = url.pathname.match(/\/communities\/([a-zA-Z0-9_-]{3,128})/);
      if (communityMatch?.[1]) {
        return communityMatch[1];
      }
    } catch {
      return null;
    }
  }

  return /^[a-zA-Z0-9_-]{3,128}$/.test(trimmed) ? trimmed : null;
}
