import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq, sql } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { roles, users } from '../db/schema.ts';
import { ensureBaseRoles } from '../db/seed.ts';
import type { UserRole } from '../types/fieldcollect.ts';

const OWNER_ADMIN_EMAIL = 'ahitheshreddy333@gmail.com';

export interface DbUserContext {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  roleId: number;
  role: UserRole;
  organization: string;
  canSwitchDemoRole: boolean;
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  dbUser?: DbUserContext;
}

export async function getOrCreateDbUser(decoded: DecodedIdToken): Promise<DbUserContext> {
  const allRoles = await ensureBaseRoles();
  const email = (decoded.email || `${decoded.uid}@fieldcollect.local`).toLowerCase();
  const fullName = decoded.name || email.split('@')[0];

  // Check if user already exists
  const existingRows = await db
    .select({
      id: users.id,
      uid: users.uid,
      email: users.email,
      fullName: users.fullName,
      roleId: users.roleId,
      organization: users.organization,
      roleName: roles.name,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.uid, decoded.uid))
    .limit(1);

  if (existingRows.length > 0) {
    const u = existingRows[0];
    const isOwner = u.email.toLowerCase() === OWNER_ADMIN_EMAIL || u.id === 1;
    return {
      id: u.id,
      uid: u.uid,
      email: u.email,
      fullName: u.fullName,
      roleId: u.roleId,
      role: u.roleName as UserRole,
      organization: u.organization || 'FieldCollect NGO Partner',
      canSwitchDemoRole: isOwner,
    };
  }

  // First real user or owner email becomes admin; subsequent accounts default to enumerator
  const countRes = await db.select({ count: sql<number>`count(*)::int` }).from(users);
  const isFirstRealUser = (countRes[0]?.count ?? 0) === 0 || email === OWNER_ADMIN_EMAIL;
  const targetRole = allRoles.find((r) => r.name === (isFirstRealUser ? 'admin' : 'enumerator'))!;

  const [upserted] = await db
    .insert(users)
    .values({
      uid: decoded.uid,
      email,
      fullName,
      roleId: targetRole.id,
      organization: 'FieldCollect NGO Partner',
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email,
        fullName,
        updatedAt: new Date(),
      },
    })
    .returning();

  const assignedRole = allRoles.find((r) => r.id === upserted.roleId)?.name ?? 'enumerator';
  const isOwner = email === OWNER_ADMIN_EMAIL || upserted.id === 1;

  return {
    id: upserted.id,
    uid: upserted.uid,
    email: upserted.email,
    fullName: upserted.fullName,
    roleId: upserted.roleId,
    role: assignedRole as UserRole,
    organization: upserted.organization || 'FieldCollect NGO Partner',
    canSwitchDemoRole: isOwner,
  };
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing Bearer token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    req.dbUser = await getOrCreateDbUser(decoded);
    next();
  } catch (err) {
    console.error('Firebase token verification failed:', err);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session token' });
  }
};

export const requireRole = (...allowedRoles: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.dbUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!allowedRoles.includes(req.dbUser.role)) {
      res.status(403).json({
        error: `Forbidden: Requires one of [${allowedRoles.join(', ')}] role (current role: ${req.dbUser.role})`,
      });
      return;
    }
    next();
  };
};
