import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  roles,
  users,
  enumerators,
  researchers,
  households,
  householdMembers,
  householdLocations,
  surveys,
  surveyVersions,
  surveySections,
  surveyQuestions,
  surveyAssignments,
  surveyResponses,
  responseAnswers,
  syncLogs,
  dataQualityFlags,
  enumeratorActivity,
  auditLogs,
} from './src/db/schema.ts';
import { ensureBaseRoles, ensureSeedData } from './src/db/seed.ts';
import { requireAuth, requireRole, type AuthRequest } from './src/middleware/auth.ts';
import type { SurveySectionDTO, UserRole } from './src/types/fieldcollect.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '15mb' }));

async function logAudit(
  userId: number | null,
  action: string,
  entityType: string,
  entityId: string,
  details: Record<string, unknown>,
  ip?: string
) {
  try {
    await db.insert(auditLogs).values({
      userId,
      action,
      entityType,
      entityId,
      detailsJson: JSON.stringify(details),
      ipAddress: ip || '',
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}

// Helper to hydrate full survey DTOs with latest version sections & questions
async function loadSurveysWithSchema(filterIds?: number[]) {
  const surveyRows = filterIds
    ? filterIds.length === 0
      ? []
      : await db.select().from(surveys).where(inArray(surveys.id, filterIds)).orderBy(desc(surveys.updatedAt))
    : await db.select().from(surveys).orderBy(desc(surveys.updatedAt));

  if (surveyRows.length === 0) return [];

  const surveyIds = surveyRows.map((s) => s.id);
  const allVersions = await db
    .select()
    .from(surveyVersions)
    .where(inArray(surveyVersions.surveyId, surveyIds))
    .orderBy(desc(surveyVersions.versionNumber));

  const respCounts = await db
    .select({
      surveyId: surveyResponses.surveyId,
      count: sql<number>`count(*)::int`,
    })
    .from(surveyResponses)
    .groupBy(surveyResponses.surveyId);

  const assignCounts = await db
    .select({
      surveyId: surveyAssignments.surveyId,
      count: sql<number>`count(*)::int`,
    })
    .from(surveyAssignments)
    .groupBy(surveyAssignments.surveyId);

  const respMap = new Map(respCounts.map((r) => [r.surveyId, r.count]));
  const assignMap = new Map(assignCounts.map((a) => [a.surveyId, a.count]));

  return surveyRows.map((s) => {
    const versionsForSurvey = allVersions.filter((v) => v.surveyId === s.id);
    const latestVer =
      versionsForSurvey.find((v) => v.versionNumber === s.currentVersion) ?? versionsForSurvey[0];

    let sections: SurveySectionDTO[] = [];
    if (latestVer?.schemaSnapshotJson) {
      try {
        sections = JSON.parse(latestVer.schemaSnapshotJson) as SurveySectionDTO[];
      } catch {
        sections = [];
      }
    }

    return {
      id: s.id,
      code: s.code,
      title: s.title,
      description: s.description,
      category: s.category,
      isTemplate: s.isTemplate,
      status: s.status as 'draft' | 'published' | 'archived',
      currentVersion: s.currentVersion,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
      sections,
      versions: versionsForSurvey.map((v) => ({
        id: v.id,
        versionNumber: v.versionNumber,
        changeNotes: v.changeNotes,
        publishedAt: v.publishedAt.toISOString(),
      })),
      responseCount: respMap.get(s.id) ?? 0,
      assignmentCount: assignMap.get(s.id) ?? 0,
    };
  });
}

// =========================================================================
// AUTH & RBAC ROUTES
// =========================================================================
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'FieldCollect API' });
});

app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeedData(req.dbUser!.id);
    res.json({
      id: req.dbUser!.id,
      uid: req.dbUser!.uid,
      email: req.dbUser!.email,
      fullName: req.dbUser!.fullName,
      role: req.dbUser!.role,
      organization: req.dbUser!.organization,
      canSwitchDemoRole: req.dbUser!.canSwitchDemoRole,
    });
  } catch (err) {
    console.error('Failed to load profile:', err);
    res.status(500).json({ error: 'Unable to load user profile' });
  }
});

// Role preview switcher — strictly authorized only for primary workspace owner
app.post('/api/auth/role', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.dbUser!.canSwitchDemoRole) {
      res.status(403).json({ error: 'Only the primary project owner can switch preview roles.' });
      return;
    }
    const targetRole = String(req.body?.role || '') as UserRole;
    if (!['admin', 'enumerator', 'researcher'].includes(targetRole)) {
      res.status(400).json({ error: 'Invalid role requested' });
      return;
    }
    const allRoles = await ensureBaseRoles();
    const matched = allRoles.find((r) => r.name === targetRole);
    if (!matched) {
      res.status(400).json({ error: 'Role not found' });
      return;
    }
    await db
      .update(users)
      .set({ roleId: matched.id, updatedAt: new Date() })
      .where(eq(users.id, req.dbUser!.id));

    await logAudit(
      req.dbUser!.id,
      'ROLE_CONTEXT_SWITCH',
      'user',
      String(req.dbUser!.id),
      { from: req.dbUser!.role, to: targetRole },
      req.ip
    );

    res.json({
      id: req.dbUser!.id,
      uid: req.dbUser!.uid,
      email: req.dbUser!.email,
      fullName: req.dbUser!.fullName,
      role: targetRole,
      organization: req.dbUser!.organization,
      canSwitchDemoRole: true,
    });
  } catch (err) {
    console.error('Role switch failed:', err);
    res.status(500).json({ error: 'Failed to switch role' });
  }
});

// =========================================================================
// MODULE 1: DYNAMIC FORM BUILDER & SURVEY ASSIGNMENTS
// =========================================================================
app.get('/api/surveys', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (req.dbUser!.role === 'enumerator') {
      const assigned = await db
        .select({ surveyId: surveyAssignments.surveyId })
        .from(surveyAssignments)
        .where(eq(surveyAssignments.enumeratorUserId, req.dbUser!.id));
      const ids = Array.from(new Set(assigned.map((a) => a.surveyId)));
      // Also allow enumerators to see published surveys if none explicitly assigned yet
      if (ids.length > 0) {
        const list = await loadSurveysWithSchema(ids);
        res.json(list);
        return;
      }
      const published = await db
        .select({ id: surveys.id })
        .from(surveys)
        .where(eq(surveys.status, 'published'));
      const list = await loadSurveysWithSchema(published.map((p) => p.id));
      res.json(list);
      return;
    }

    const list = await loadSurveysWithSchema();
    res.json(list);
  } catch (err) {
    console.error('Failed to list surveys:', err);
    res.status(500).json({ error: 'Failed to fetch surveys' });
  }
});

app.post('/api/surveys', requireAuth, requireRole('admin', 'researcher'), async (req: AuthRequest, res) => {
  try {
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const category = String(req.body?.category || 'Household Baseline').trim();
    const isTemplate = Boolean(req.body?.isTemplate);
    const status = ['draft', 'published', 'archived'].includes(req.body?.status)
      ? req.body.status
      : 'draft';
    const sections = Array.isArray(req.body?.sections) ? (req.body.sections as SurveySectionDTO[]) : [];
    const changeNotes = String(req.body?.changeNotes || 'Initial survey definition');

    if (!title || sections.length === 0) {
      res.status(400).json({ error: 'Survey title and at least one section are required.' });
      return;
    }

    const codePrefix = isTemplate ? 'TPL' : 'SRV';
    const code =
      String(req.body?.code || '').trim() ||
      `${codePrefix}-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`;

    const [created] = await db
      .insert(surveys)
      .values({
        code,
        title,
        description,
        category,
        isTemplate,
        status,
        currentVersion: 1,
        createdBy: req.dbUser!.id,
      })
      .returning();

    const [versionRow] = await db
      .insert(surveyVersions)
      .values({
        surveyId: created.id,
        versionNumber: 1,
        changeNotes,
        schemaSnapshotJson: JSON.stringify(sections),
        createdBy: req.dbUser!.id,
      })
      .returning();

    for (let sIdx = 0; sIdx < sections.length; sIdx++) {
      const sec = sections[sIdx];
      const [secRow] = await db
        .insert(surveySections)
        .values({
          surveyVersionId: versionRow.id,
          title: sec.title || `Section ${sIdx + 1}`,
          description: sec.description || '',
          orderIndex: sIdx,
        })
        .returning();

      for (let qIdx = 0; qIdx < (sec.questions || []).length; qIdx++) {
        const q = sec.questions[qIdx];
        await db.insert(surveyQuestions).values({
          sectionId: secRow.id,
          questionKey: q.questionKey || `q_${sIdx + 1}_${qIdx + 1}`,
          label: q.label || 'Untitled Question',
          questionType: q.questionType || 'short_text',
          isRequired: Boolean(q.isRequired),
          minValue: q.minValue !== undefined && q.minValue !== null ? Number(q.minValue) : null,
          maxValue: q.maxValue !== undefined && q.maxValue !== null ? Number(q.maxValue) : null,
          optionsJson: JSON.stringify(q.options ?? []),
          conditionalRuleJson: q.conditionalRule ? JSON.stringify(q.conditionalRule) : null,
          helpText: q.helpText || '',
          orderIndex: qIdx,
        });
      }
    }

    await logAudit(
      req.dbUser!.id,
      'SURVEY_CREATED',
      'survey',
      String(created.id),
      { code, title, status, isTemplate },
      req.ip
    );

    const hydrated = await loadSurveysWithSchema([created.id]);
    res.status(201).json(hydrated[0]);
  } catch (err) {
    console.error('Create survey failed:', err);
    res.status(500).json({ error: 'Failed to create survey. Check if survey code is unique.' });
  }
});

app.put('/api/surveys/:id', requireAuth, requireRole('admin', 'researcher'), async (req: AuthRequest, res) => {
  try {
    const surveyId = Number(req.params.id);
    if (!Number.isFinite(surveyId)) {
      res.status(400).json({ error: 'Invalid survey ID' });
      return;
    }

    const existing = await db.select().from(surveys).where(eq(surveys.id, surveyId)).limit(1);
    if (existing.length === 0) {
      res.status(404).json({ error: 'Survey not found' });
      return;
    }

    const curr = existing[0];
    const title = String(req.body?.title ?? curr.title).trim();
    const description = String(req.body?.description ?? curr.description).trim();
    const category = String(req.body?.category ?? curr.category).trim();
    const isTemplate = req.body?.isTemplate !== undefined ? Boolean(req.body.isTemplate) : curr.isTemplate;
    const status = ['draft', 'published', 'archived'].includes(req.body?.status)
      ? req.body.status
      : curr.status;
    const sections = Array.isArray(req.body?.sections) ? (req.body.sections as SurveySectionDTO[]) : [];
    const changeNotes = String(req.body?.changeNotes || `Updated to version ${curr.currentVersion + 1}`);
    const nextVersion = curr.currentVersion + 1;

    await db
      .update(surveys)
      .set({
        title,
        description,
        category,
        isTemplate,
        status,
        currentVersion: nextVersion,
        updatedAt: new Date(),
      })
      .where(eq(surveys.id, surveyId));

    const [versionRow] = await db
      .insert(surveyVersions)
      .values({
        surveyId,
        versionNumber: nextVersion,
        changeNotes,
        schemaSnapshotJson: JSON.stringify(sections),
        createdBy: req.dbUser!.id,
      })
      .returning();

    for (let sIdx = 0; sIdx < sections.length; sIdx++) {
      const sec = sections[sIdx];
      const [secRow] = await db
        .insert(surveySections)
        .values({
          surveyVersionId: versionRow.id,
          title: sec.title || `Section ${sIdx + 1}`,
          description: sec.description || '',
          orderIndex: sIdx,
        })
        .returning();

      for (let qIdx = 0; qIdx < (sec.questions || []).length; qIdx++) {
        const q = sec.questions[qIdx];
        await db.insert(surveyQuestions).values({
          sectionId: secRow.id,
          questionKey: q.questionKey || `q_${sIdx + 1}_${qIdx + 1}`,
          label: q.label || 'Untitled Question',
          questionType: q.questionType || 'short_text',
          isRequired: Boolean(q.isRequired),
          minValue: q.minValue !== undefined && q.minValue !== null ? Number(q.minValue) : null,
          maxValue: q.maxValue !== undefined && q.maxValue !== null ? Number(q.maxValue) : null,
          optionsJson: JSON.stringify(q.options ?? []),
          conditionalRuleJson: q.conditionalRule ? JSON.stringify(q.conditionalRule) : null,
          helpText: q.helpText || '',
          orderIndex: qIdx,
        });
      }
    }

    await logAudit(
      req.dbUser!.id,
      'SURVEY_VERSION_PUBLISHED',
      'survey',
      String(surveyId),
      { version: nextVersion, status, changeNotes },
      req.ip
    );

    const hydrated = await loadSurveysWithSchema([surveyId]);
    res.json(hydrated[0]);
  } catch (err) {
    console.error('Update survey failed:', err);
    res.status(500).json({ error: 'Failed to update survey version' });
  }
});

app.delete('/api/surveys/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const surveyId = Number(req.params.id);
    if (!Number.isFinite(surveyId)) {
      res.status(400).json({ error: 'Invalid survey ID' });
      return;
    }

    const existing = await db.select().from(surveys).where(eq(surveys.id, surveyId)).limit(1);
    if (existing.length === 0) {
      res.status(404).json({ error: 'Survey not found' });
      return;
    }

    const curr = existing[0];
    const [respCountRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(surveyResponses)
      .where(eq(surveyResponses.surveyId, surveyId));
    const respCount = respCountRow?.count ?? 0;

    // Preserve immutable responses or published history by archiving instead of hard-deleting
    if (respCount > 0 || curr.status === 'published') {
      await db
        .update(surveys)
        .set({ status: 'archived', updatedAt: new Date() })
        .where(eq(surveys.id, surveyId));

      await logAudit(
        req.dbUser!.id,
        'SURVEY_ARCHIVED',
        'survey',
        String(surveyId),
        { code: curr.code, title: curr.title, responseCount: respCount },
        req.ip
      );

      res.json({ action: 'archived', id: surveyId, code: curr.code });
      return;
    }

    // Hard-delete draft/template with zero responses
    const versionRows = await db
      .select({ id: surveyVersions.id })
      .from(surveyVersions)
      .where(eq(surveyVersions.surveyId, surveyId));
    const versionIds = versionRows.map((v) => v.id);

    if (versionIds.length > 0) {
      const secRows = await db
        .select({ id: surveySections.id })
        .from(surveySections)
        .where(inArray(surveySections.surveyVersionId, versionIds));
      const secIds = secRows.map((s) => s.id);
      if (secIds.length > 0) {
        await db.delete(surveyQuestions).where(inArray(surveyQuestions.sectionId, secIds));
      }
      await db.delete(surveySections).where(inArray(surveySections.surveyVersionId, versionIds));
      await db.delete(surveyVersions).where(eq(surveyVersions.surveyId, surveyId));
    }

    await db.delete(surveyAssignments).where(eq(surveyAssignments.surveyId, surveyId));
    await db.delete(surveys).where(eq(surveys.id, surveyId));

    await logAudit(
      req.dbUser!.id,
      'SURVEY_DELETED',
      'survey',
      String(surveyId),
      { code: curr.code, title: curr.title },
      req.ip
    );

    res.json({ action: 'deleted', id: surveyId, code: curr.code });
  } catch (err) {
    console.error('Delete/archive survey failed:', err);
    res.status(500).json({ error: 'Failed to archive or delete survey' });
  }
});

app.get('/api/assignments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const baseQuery = db
      .select({
        id: surveyAssignments.id,
        surveyId: surveyAssignments.surveyId,
        surveyTitle: surveys.title,
        surveyCode: surveys.code,
        enumeratorUserId: surveyAssignments.enumeratorUserId,
        enumeratorName: users.fullName,
        enumeratorEmail: users.email,
        targetRegion: surveyAssignments.targetRegion,
        targetCount: surveyAssignments.targetCount,
        dueDate: surveyAssignments.dueDate,
        status: surveyAssignments.status,
        createdAt: surveyAssignments.createdAt,
      })
      .from(surveyAssignments)
      .innerJoin(surveys, eq(surveyAssignments.surveyId, surveys.id))
      .innerJoin(users, eq(surveyAssignments.enumeratorUserId, users.id));

    const rows =
      req.dbUser!.role === 'enumerator'
        ? await baseQuery
            .where(eq(surveyAssignments.enumeratorUserId, req.dbUser!.id))
            .orderBy(desc(surveyAssignments.createdAt))
        : await baseQuery.orderBy(desc(surveyAssignments.createdAt));

    const counts = await db
      .select({
        surveyId: surveyResponses.surveyId,
        enumeratorUserId: surveyResponses.enumeratorUserId,
        count: sql<number>`count(*)::int`,
      })
      .from(surveyResponses)
      .groupBy(surveyResponses.surveyId, surveyResponses.enumeratorUserId);

    const countMap = new Map(
      counts.map((c) => [`${c.surveyId}:${c.enumeratorUserId}`, c.count])
    );

    res.json(
      rows.map((r) => ({
        ...r,
        completedCount: countMap.get(`${r.surveyId}:${r.enumeratorUserId}`) ?? 0,
        createdAt: r.createdAt.toISOString(),
      }))
    );
  } catch (err) {
    console.error('Failed to list assignments:', err);
    res.status(500).json({ error: 'Failed to fetch survey assignments' });
  }
});

app.post('/api/assignments', requireAuth, requireRole('admin', 'researcher'), async (req: AuthRequest, res) => {
  try {
    const surveyId = Number(req.body?.surveyId);
    const enumeratorUserId = Number(req.body?.enumeratorUserId);
    const targetRegion = String(req.body?.targetRegion || '').trim();
    const targetCount = Math.max(1, Number(req.body?.targetCount || 20));
    const dueDate = String(req.body?.dueDate || new Date(Date.now() + 14 * 86400 * 1000).toISOString().slice(0, 10));

    if (!Number.isFinite(surveyId) || !Number.isFinite(enumeratorUserId) || !targetRegion) {
      res.status(400).json({ error: 'Survey, enumerator, and target region are required.' });
      return;
    }

    const [created] = await db
      .insert(surveyAssignments)
      .values({
        surveyId,
        enumeratorUserId,
        assignedBy: req.dbUser!.id,
        targetRegion,
        targetCount,
        dueDate,
        status: 'assigned',
      })
      .returning();

    await logAudit(
      req.dbUser!.id,
      'SURVEY_ASSIGNED',
      'survey_assignment',
      String(created.id),
      { surveyId, enumeratorUserId, targetRegion, targetCount },
      req.ip
    );

    res.status(201).json(created);
  } catch (err) {
    console.error('Create assignment failed:', err);
    res.status(500).json({ error: 'Failed to assign survey' });
  }
});

app.patch('/api/assignments/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid assignment ID' });
      return;
    }

    const existing = await db
      .select()
      .from(surveyAssignments)
      .where(eq(surveyAssignments.id, id))
      .limit(1);
    if (existing.length === 0) {
      res.status(404).json({ error: 'Survey assignment not found' });
      return;
    }

    const curr = existing[0];
    const isEnum = req.dbUser!.role === 'enumerator';
    if (isEnum && curr.enumeratorUserId !== req.dbUser!.id) {
      res.status(403).json({ error: 'Enumerators can only update their own assignments.' });
      return;
    }

    const nextStatus = ['assigned', 'in_progress', 'completed'].includes(req.body?.status)
      ? String(req.body.status)
      : curr.status;

    const patch: Record<string, unknown> = { status: nextStatus };
    if (!isEnum) {
      if (req.body?.targetCount !== undefined) {
        patch.targetCount = Math.max(1, Number(req.body.targetCount));
      }
      if (req.body?.dueDate !== undefined) {
        patch.dueDate = String(req.body.dueDate).trim() || curr.dueDate;
      }
      if (req.body?.targetRegion !== undefined) {
        patch.targetRegion = String(req.body.targetRegion).trim() || curr.targetRegion;
      }
    }

    const [updated] = await db
      .update(surveyAssignments)
      .set(patch)
      .where(eq(surveyAssignments.id, id))
      .returning();

    await logAudit(
      req.dbUser!.id,
      'ASSIGNMENT_UPDATED',
      'survey_assignment',
      String(id),
      { fromStatus: curr.status, toStatus: nextStatus, ...patch },
      req.ip
    );

    res.json(updated);
  } catch (err) {
    console.error('Update assignment failed:', err);
    res.status(500).json({ error: 'Failed to update assignment' });
  }
});

// =========================================================================
// MODULE 2: HOUSEHOLDS & MEMBERS
// =========================================================================
app.get('/api/households', requireAuth, async (_req: AuthRequest, res) => {
  try {
    const hhRows = await db.select().from(households).orderBy(desc(households.createdAt));
    const allMembers = await db.select().from(householdMembers);
    const allLocations = await db
      .select()
      .from(householdLocations)
      .orderBy(desc(householdLocations.capturedAt));
    const respCounts = await db
      .select({
        householdId: surveyResponses.householdId,
        count: sql<number>`count(*)::int`,
      })
      .from(surveyResponses)
      .groupBy(surveyResponses.householdId);

    const respMap = new Map(respCounts.map((r) => [r.householdId, r.count]));

    const result = hhRows.map((h) => {
      const latestLoc = allLocations.find((l) => l.householdId === h.id);
      return {
        id: h.id,
        householdCode: h.householdCode,
        clientUuid: h.clientUuid,
        headName: h.headName,
        phone: h.phone || '',
        villageOrWard: h.villageOrWard,
        district: h.district,
        addressNotes: h.addressNotes || '',
        memberCount: h.memberCount,
        version: h.version,
        createdAt: h.createdAt.toISOString(),
        updatedAt: h.updatedAt.toISOString(),
        latitude: latestLoc?.latitude ?? null,
        longitude: latestLoc?.longitude ?? null,
        accuracyMeters: latestLoc?.accuracyMeters ?? null,
        consentRecorded: latestLoc?.consentRecorded ?? false,
        members: allMembers
          .filter((m) => m.householdId === h.id)
          .map((m) => ({
            id: m.id,
            fullName: m.fullName,
            relationship: m.relationship,
            age: m.age,
            gender: m.gender || 'unspecified',
            educationLevel: m.educationLevel || '',
          })),
        responseCount: respMap.get(h.id) ?? 0,
      };
    });

    res.json(result);
  } catch (err) {
    console.error('Failed to list households:', err);
    res.status(500).json({ error: 'Failed to load households' });
  }
});

app.post('/api/households', requireAuth, async (req: AuthRequest, res) => {
  try {
    const headName = String(req.body?.headName || '').trim();
    const villageOrWard = String(req.body?.villageOrWard || '').trim();
    const district = String(req.body?.district || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const addressNotes = String(req.body?.addressNotes || '').trim();
    const memberCount = Math.max(1, Number(req.body?.memberCount || 1));
    const clientUuid = String(req.body?.clientUuid || `hh-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    const householdCode =
      String(req.body?.householdCode || '').trim() ||
      `HH-${district.slice(0, 3).toUpperCase() || 'FLD'}-${Math.floor(100 + Math.random() * 899)}`;

    if (!headName || !villageOrWard || !district) {
      res.status(400).json({ error: 'Head of household name, village/ward, and district are required.' });
      return;
    }

    // Idempotency check on clientUuid
    const existing = await db
      .select()
      .from(households)
      .where(eq(households.clientUuid, clientUuid))
      .limit(1);

    if (existing.length > 0) {
      res.status(200).json({ ...existing[0], duplicateIgnored: true });
      return;
    }

    const [created] = await db
      .insert(households)
      .values({
        householdCode,
        clientUuid,
        headName,
        phone,
        villageOrWard,
        district,
        addressNotes,
        memberCount,
        registeredBy: req.dbUser!.id,
        version: 1,
      })
      .returning();

    const membersList = Array.isArray(req.body?.members) ? req.body.members : [];
    for (const m of membersList) {
      if (m?.fullName) {
        await db.insert(householdMembers).values({
          householdId: created.id,
          fullName: String(m.fullName).trim(),
          relationship: String(m.relationship || 'Member').trim(),
          age: m.age ? Number(m.age) : null,
          gender: String(m.gender || 'unspecified'),
          educationLevel: String(m.educationLevel || ''),
        });
      }
    }

    if (
      req.body?.latitude !== undefined &&
      req.body?.latitude !== null &&
      req.body?.longitude !== undefined &&
      req.body?.longitude !== null &&
      Boolean(req.body?.consentRecorded)
    ) {
      await db.insert(householdLocations).values({
        householdId: created.id,
        latitude: Number(req.body.latitude),
        longitude: Number(req.body.longitude),
        accuracyMeters: req.body.accuracyMeters ? Number(req.body.accuracyMeters) : null,
        capturedBy: req.dbUser!.id,
        consentRecorded: true,
      });
    }

    await db.insert(enumeratorActivity).values({
      userId: req.dbUser!.id,
      activityType: 'household_register',
      description: `Registered household ${householdCode} (${headName}, ${villageOrWard})`,
      gpsLatitude: req.body?.latitude ? Number(req.body.latitude) : null,
      gpsLongitude: req.body?.longitude ? Number(req.body.longitude) : null,
    });

    await logAudit(
      req.dbUser!.id,
      'HOUSEHOLD_CREATED',
      'household',
      String(created.id),
      { householdCode, villageOrWard, district },
      req.ip
    );

    res.status(201).json(created);
  } catch (err) {
    console.error('Create household failed:', err);
    res.status(500).json({ error: 'Failed to register household. Code may already exist.' });
  }
});

// Optimistic concurrency update for household records
app.put('/api/households/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const expectedVersion = Number(req.body?.expectedVersion || 1);
    const existing = await db.select().from(households).where(eq(households.id, id)).limit(1);
    if (existing.length === 0) {
      res.status(404).json({ error: 'Household not found' });
      return;
    }
    const curr = existing[0];
    if (curr.version !== expectedVersion) {
      res.status(409).json({
        error: 'Version conflict detected: household record was modified by another user.',
        serverRecord: curr,
        expectedVersion,
        currentVersion: curr.version,
      });
      return;
    }

    const [updated] = await db
      .update(households)
      .set({
        headName: String(req.body?.headName ?? curr.headName).trim(),
        phone: String(req.body?.phone ?? curr.phone ?? '').trim(),
        villageOrWard: String(req.body?.villageOrWard ?? curr.villageOrWard).trim(),
        district: String(req.body?.district ?? curr.district).trim(),
        addressNotes: String(req.body?.addressNotes ?? curr.addressNotes ?? '').trim(),
        memberCount: Number(req.body?.memberCount ?? curr.memberCount),
        version: curr.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(households.id, id))
      .returning();

    await logAudit(
      req.dbUser!.id,
      'HOUSEHOLD_UPDATED',
      'household',
      String(id),
      { previousVersion: curr.version, newVersion: updated.version },
      req.ip
    );

    res.json(updated);
  } catch (err) {
    console.error('Update household failed:', err);
    res.status(500).json({ error: 'Failed to update household' });
  }
});

app.post('/api/households/:id/members', requireAuth, async (req: AuthRequest, res) => {
  try {
    const householdId = Number(req.params.id);
    if (!Number.isFinite(householdId)) {
      res.status(400).json({ error: 'Invalid household ID' });
      return;
    }

    const fullName = String(req.body?.fullName || '').trim();
    const relationship = String(req.body?.relationship || 'Member').trim();
    const age = req.body?.age !== undefined && req.body?.age !== '' && req.body?.age !== null ? Number(req.body.age) : null;
    const gender = String(req.body?.gender || 'unspecified').trim();
    const educationLevel = String(req.body?.educationLevel || '').trim();

    if (!fullName) {
      res.status(400).json({ error: 'Member full name is required.' });
      return;
    }

    const existing = await db.select().from(households).where(eq(households.id, householdId)).limit(1);
    if (existing.length === 0) {
      res.status(404).json({ error: 'Household not found' });
      return;
    }

    const [createdMember] = await db
      .insert(householdMembers)
      .values({
        householdId,
        fullName,
        relationship,
        age: age !== null && Number.isFinite(age) ? age : null,
        gender,
        educationLevel,
      })
      .returning();

    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(householdMembers)
      .where(eq(householdMembers.householdId, householdId));

    const nextCount = Math.max(existing[0].memberCount, count);
    await db
      .update(households)
      .set({
        memberCount: nextCount,
        version: existing[0].version + 1,
        updatedAt: new Date(),
      })
      .where(eq(households.id, householdId));

    await logAudit(
      req.dbUser!.id,
      'HOUSEHOLD_MEMBER_ADDED',
      'household',
      String(householdId),
      { memberId: createdMember.id, fullName, relationship },
      req.ip
    );

    res.status(201).json(createdMember);
  } catch (err) {
    console.error('Add household member failed:', err);
    res.status(500).json({ error: 'Failed to add household member' });
  }
});

app.delete('/api/households/:id/members/:memberId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const householdId = Number(req.params.id);
    const memberId = Number(req.params.memberId);
    if (!Number.isFinite(householdId) || !Number.isFinite(memberId)) {
      res.status(400).json({ error: 'Invalid household or member ID' });
      return;
    }

    const deleted = await db
      .delete(householdMembers)
      .where(and(eq(householdMembers.id, memberId), eq(householdMembers.householdId, householdId)))
      .returning();

    if (deleted.length === 0) {
      res.status(404).json({ error: 'Household member not found' });
      return;
    }

    const existing = await db.select().from(households).where(eq(households.id, householdId)).limit(1);
    if (existing.length > 0) {
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(householdMembers)
        .where(eq(householdMembers.householdId, householdId));

      await db
        .update(households)
        .set({
          memberCount: Math.max(1, count),
          version: existing[0].version + 1,
          updatedAt: new Date(),
        })
        .where(eq(households.id, householdId));
    }

    await logAudit(
      req.dbUser!.id,
      'HOUSEHOLD_MEMBER_REMOVED',
      'household',
      String(householdId),
      { memberId, fullName: deleted[0].fullName },
      req.ip
    );

    res.json({ deleted: true, memberId });
  } catch (err) {
    console.error('Delete household member failed:', err);
    res.status(500).json({ error: 'Failed to remove household member' });
  }
});

// =========================================================================
// MODULE 3: CONFLICT-SAFE SYNCHRONIZATION & DATA REPLICATION
// =========================================================================
app.post('/api/sync/batch', requireAuth, async (req: AuthRequest, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const results: Array<{
      submissionUuid: string;
      status: 'success' | 'duplicate_ignored' | 'conflict' | 'failed';
      message: string;
      serverRecordId?: number;
      qualityScore?: number;
      flagsCreated?: number;
    }> = [];

    for (const item of items) {
      const submissionUuid = String(item?.submissionUuid || '').trim();
      const opType = String(item?.operationType || 'response_sync');
      const clientTs = item?.clientTimestamp ? new Date(item.clientTimestamp) : new Date();

      if (!submissionUuid) {
        results.push({
          submissionUuid: 'unknown',
          status: 'failed',
          message: 'Missing submissionUuid idempotency key',
        });
        continue;
      }

      if (opType === 'household_sync') {
        try {
          const hhPayload = item.payload || {};
          const existingHh = await db
            .select()
            .from(households)
            .where(eq(households.clientUuid, submissionUuid))
            .limit(1);

          if (existingHh.length > 0) {
            await db.insert(syncLogs).values({
              submissionUuid,
              userId: req.dbUser!.id,
              operationType: 'household_sync',
              status: 'duplicate_ignored',
              httpStatus: 200,
              errorMessage: 'Idempotent replay ignored (household already registered)',
              clientTimestamp: clientTs,
            });
            results.push({
              submissionUuid,
              status: 'duplicate_ignored',
              message: 'Household already synced (duplicate prevented)',
              serverRecordId: existingHh[0].id,
            });
            continue;
          }

          const code =
            String(hhPayload.householdCode || '').trim() ||
            `HH-OFF-${Math.floor(1000 + Math.random() * 8999)}`;
          const [createdHh] = await db
            .insert(households)
            .values({
              householdCode: code,
              clientUuid: submissionUuid,
              headName: String(hhPayload.headName || 'Unknown Head').trim(),
              phone: String(hhPayload.phone || '').trim(),
              villageOrWard: String(hhPayload.villageOrWard || 'Unspecified').trim(),
              district: String(hhPayload.district || 'Unspecified').trim(),
              addressNotes: String(hhPayload.addressNotes || '').trim(),
              memberCount: Math.max(1, Number(hhPayload.memberCount || 1)),
              registeredBy: req.dbUser!.id,
              version: 1,
            })
            .returning();

          if (hhPayload.latitude != null && hhPayload.longitude != null && hhPayload.consentRecorded) {
            await db.insert(householdLocations).values({
              householdId: createdHh.id,
              latitude: Number(hhPayload.latitude),
              longitude: Number(hhPayload.longitude),
              accuracyMeters: hhPayload.accuracyMeters ? Number(hhPayload.accuracyMeters) : null,
              capturedBy: req.dbUser!.id,
              consentRecorded: true,
            });
          }

          await db.insert(syncLogs).values({
            submissionUuid,
            userId: req.dbUser!.id,
            operationType: 'household_sync',
            status: 'success',
            httpStatus: 201,
            clientTimestamp: clientTs,
          });

          results.push({
            submissionUuid,
            status: 'success',
            message: `Household ${code} synced to central database`,
            serverRecordId: createdHh.id,
          });
        } catch (hhErr) {
          console.error('Household sync error:', hhErr);
          await db.insert(syncLogs).values({
            submissionUuid,
            userId: req.dbUser!.id,
            operationType: 'household_sync',
            status: 'failed',
            httpStatus: 400,
            errorMessage: 'Failed to persist household registration',
            clientTimestamp: clientTs,
          });
          results.push({
            submissionUuid,
            status: 'failed',
            message: 'Household validation or uniqueness check failed',
          });
        }
        continue;
      }

      // SURVEY RESPONSE SYNC
      try {
        // 1. Idempotency / Duplicate Submission Check
        const existingResp = await db
          .select()
          .from(surveyResponses)
          .where(eq(surveyResponses.submissionUuid, submissionUuid))
          .limit(1);

        if (existingResp.length > 0) {
          await db.insert(syncLogs).values({
            submissionUuid,
            userId: req.dbUser!.id,
            operationType: 'response_sync',
            status: 'duplicate_ignored',
            httpStatus: 200,
            errorMessage: 'Idempotency key matched an existing immutable submission',
            clientTimestamp: clientTs,
          });
          results.push({
            submissionUuid,
            status: 'duplicate_ignored',
            message: 'Duplicate submission safely prevented via idempotency key',
            serverRecordId: existingResp[0].id,
          });
          continue;
        }

        const p = item.payload || {};
        const surveyId = Number(p.surveyId);
        const submittedVersion = Number(p.surveyVersionNumber || 1);
        const surveyRows = await db.select().from(surveys).where(eq(surveys.id, surveyId)).limit(1);
        if (surveyRows.length === 0) {
          await db.insert(syncLogs).values({
            submissionUuid,
            userId: req.dbUser!.id,
            operationType: 'response_sync',
            status: 'failed',
            httpStatus: 404,
            errorMessage: 'Referenced survey no longer exists',
            clientTimestamp: clientTs,
          });
          results.push({
            submissionUuid,
            status: 'failed',
            message: 'Referenced survey not found',
          });
          continue;
        }
        const surveyRec = surveyRows[0];

        // Resolve household by ID or clientUuid
        let resolvedHouseholdId: number | null = p.householdId ? Number(p.householdId) : null;
        if (!resolvedHouseholdId && p.householdClientUuid) {
          const hhMatch = await db
            .select()
            .from(households)
            .where(eq(households.clientUuid, String(p.householdClientUuid)))
            .limit(1);
          resolvedHouseholdId = hhMatch[0]?.id ?? null;
        }

        // Load latest survey schema for validation & quality scoring
        const latestVerRows = await db
          .select()
          .from(surveyVersions)
          .where(eq(surveyVersions.surveyId, surveyId))
          .orderBy(desc(surveyVersions.versionNumber))
          .limit(1);
        const schemaSections: SurveySectionDTO[] = latestVerRows[0]?.schemaSnapshotJson
          ? JSON.parse(latestVerRows[0].schemaSnapshotJson)
          : [];
        const allQuestions = schemaSections.flatMap((s) => s.questions || []);

        const answersMap = new Map<string, string>();
        const answersArray: Array<{
          questionKey: string;
          questionLabel: string;
          answerValue: string;
          attachmentDataUrl?: string | null;
        }> = Array.isArray(p.answers) ? p.answers : [];

        for (const a of answersArray) {
          answersMap.set(a.questionKey, String(a.answerValue ?? '').trim());
        }

        // 2. Conflict Detection:
        // (a) Schema version drift (offline form version < current published version)
        // (b) Concurrent submission for same (surveyId, householdId) by another submission
        const conflictReasons: string[] = [];
        if (submittedVersion < surveyRec.currentVersion) {
          conflictReasons.push(
            `Schema version drift: collected offline using v${submittedVersion} while central server published v${surveyRec.currentVersion}.`
          );
        }
        if (resolvedHouseholdId) {
          const existingForHousehold = await db
            .select()
            .from(surveyResponses)
            .where(
              sql`${surveyResponses.surveyId} = ${surveyId} AND ${surveyResponses.householdId} = ${resolvedHouseholdId}`
            )
            .limit(1);
          if (existingForHousehold.length > 0) {
            conflictReasons.push(
              `Concurrent household submission: household already has submission ${existingForHousehold[0].submissionUuid} for ${surveyRec.code}. Both records preserved for manual review.`
            );
          }
        }

        // 3. Automated Data Quality Checks
        const qualityFlagsToInsert: Array<{
          flagType: string;
          severity: 'low' | 'medium' | 'high';
          description: string;
        }> = [];

        let requiredCount = 0;
        let requiredAnswered = 0;
        let totalQuestions = allQuestions.length;
        let answeredCount = 0;

        for (const q of allQuestions) {
          const val = answersMap.get(q.questionKey) ?? '';
          if (val !== '') answeredCount++;

          // Evaluate conditional visibility
          let visible = true;
          if (q.conditionalRule?.dependsOnKey) {
            const depVal = answersMap.get(q.conditionalRule.dependsOnKey) ?? '';
            const target = q.conditionalRule.value;
            if (q.conditionalRule.operator === 'equals') visible = depVal === target;
            else if (q.conditionalRule.operator === 'not_equals') visible = depVal !== target;
            else if (q.conditionalRule.operator === 'greater_than') visible = Number(depVal) > Number(target);
            else if (q.conditionalRule.operator === 'less_than') visible = Number(depVal) < Number(target);
            else if (q.conditionalRule.operator === 'contains') visible = depVal.includes(target);
          }

          if (q.isRequired && visible) {
            requiredCount++;
            if (val !== '') {
              requiredAnswered++;
            } else {
              qualityFlagsToInsert.push({
                flagType: 'missing_mandatory',
                severity: 'high',
                description: `Mandatory question "${q.label}" was left empty.`,
              });
            }
          }

          if (q.questionType === 'number' && val !== '') {
            const num = Number(val);
            if (Number.isNaN(num)) {
              qualityFlagsToInsert.push({
                flagType: 'out_of_range',
                severity: 'high',
                description: `Non-numeric response "${val}" provided for "${q.label}".`,
              });
            } else {
              if (q.minValue != null && num < q.minValue) {
                qualityFlagsToInsert.push({
                  flagType: 'out_of_range',
                  severity: 'medium',
                  description: `"${q.label}" value (${num}) is below minimum threshold (${q.minValue}).`,
                });
              }
              if (q.maxValue != null && num > q.maxValue) {
                qualityFlagsToInsert.push({
                  flagType: 'out_of_range',
                  severity: 'medium',
                  description: `"${q.label}" value (${num}) exceeds maximum threshold (${q.maxValue}).`,
                });
              }
            }
          }
        }

        const startedAt = p.startedAt ? new Date(p.startedAt) : new Date(clientTs.getTime() - 60000);
        const submittedAt = p.submittedAt ? new Date(p.submittedAt) : clientTs;
        const durationSec = Math.max(0, (submittedAt.getTime() - startedAt.getTime()) / 1000);

        if (totalQuestions >= 4 && durationSec < 15) {
          qualityFlagsToInsert.push({
            flagType: 'suspicious_speed',
            severity: 'high',
            description: `Interview completed in ${Math.round(durationSec)}s across ${totalQuestions} questions (possible rushing).`,
          });
        }

        if (p.gpsLatitude == null || p.gpsLongitude == null) {
          qualityFlagsToInsert.push({
            flagType: 'missing_gps',
            severity: 'low',
            description: 'Submission does not include GPS coordinates.',
          });
        }

        // Duplicate household detection (matching head name + village or non-empty phone)
        if (resolvedHouseholdId) {
          const [currHh] = await db
            .select()
            .from(households)
            .where(eq(households.id, resolvedHouseholdId))
            .limit(1);

          if (currHh) {
            const otherHhs = await db
              .select()
              .from(households)
              .where(ne(households.id, resolvedHouseholdId));

            const normalizedHead = currHh.headName.trim().toLowerCase();
            const normalizedVillage = currHh.villageOrWard.trim().toLowerCase();
            const normalizedPhone = (currHh.phone || '').replace(/\s+/g, '');

            const dupMatch = otherHhs.find((o) => {
              const sameNameAndVillage =
                o.headName.trim().toLowerCase() === normalizedHead &&
                o.villageOrWard.trim().toLowerCase() === normalizedVillage;
              const samePhone =
                normalizedPhone.length >= 7 &&
                (o.phone || '').replace(/\s+/g, '') === normalizedPhone;
              return sameNameAndVillage || samePhone;
            });

            if (dupMatch) {
              qualityFlagsToInsert.push({
                flagType: 'duplicate_household',
                severity: 'high',
                description: `Possible duplicate household detected: ${currHh.householdCode} matches ${dupMatch.householdCode} (${dupMatch.headName}, ${dupMatch.villageOrWard}).`,
              });
            }
          }
        }

        // Inconsistent answer detection (cross-field logical contradictions)
        const treatsWater = (answersMap.get('treats_drinking_water') || '').toLowerCase();
        const treatmentMethods = (answersMap.get('treatment_methods') || '').trim();
        if (treatsWater === 'no' && treatmentMethods !== '' && treatmentMethods.toLowerCase() !== 'none') {
          qualityFlagsToInsert.push({
            flagType: 'inconsistent_answer',
            severity: 'medium',
            description: `Logical contradiction: respondent reported not treating drinking water ("No") yet listed treatment methods ("${treatmentMethods}").`,
          });
        }

        const childrenUnderFive = answersMap.get('children_under_five');
        const immunizationCard = (answersMap.get('immunization_card_seen') || '').toLowerCase();
        if (childrenUnderFive !== undefined && childrenUnderFive !== '' && Number(childrenUnderFive) === 0 && immunizationCard === 'yes') {
          qualityFlagsToInsert.push({
            flagType: 'inconsistent_answer',
            severity: 'medium',
            description: 'Logical contradiction: household reported 0 children under five yet recorded an immunization card as observed.',
          });
        }

        const primaryWater = answersMap.get('primary_water_source') || '';
        const monthlyWaterCost = Number(answersMap.get('monthly_water_cost') || 0);
        if (primaryWater.toLowerCase().includes('surface') && monthlyWaterCost > 3000) {
          qualityFlagsToInsert.push({
            flagType: 'inconsistent_answer',
            severity: 'medium',
            description: `Unusual cost-source mismatch: primary source is "${primaryWater}" with high monthly spend (${monthlyWaterCost}).`,
          });
        }

        const completionPct =
          requiredCount > 0
            ? Math.round((requiredAnswered / requiredCount) * 100)
            : totalQuestions > 0
            ? Math.round((answeredCount / totalQuestions) * 100)
            : 100;

        let qualityScore = 100;
        for (const f of qualityFlagsToInsert) {
          if (f.severity === 'high') qualityScore -= 25;
          else if (f.severity === 'medium') qualityScore -= 12;
          else qualityScore -= 5;
        }
        qualityScore = Math.max(10, qualityScore);

        const isConflict = conflictReasons.length > 0;
        const responseStatus = isConflict
          ? 'conflict'
          : qualityFlagsToInsert.some((f) => f.severity === 'high' || f.severity === 'medium')
          ? 'flagged'
          : 'synced';

        // Persist immutable submission record
        const [respRow] = await db
          .insert(surveyResponses)
          .values({
            submissionUuid,
            surveyId,
            surveyVersionNumber: submittedVersion,
            householdId: resolvedHouseholdId,
            enumeratorUserId: req.dbUser!.id,
            startedAt,
            submittedAt,
            gpsLatitude: p.gpsLatitude != null ? Number(p.gpsLatitude) : null,
            gpsLongitude: p.gpsLongitude != null ? Number(p.gpsLongitude) : null,
            gpsAccuracy: p.gpsAccuracy != null ? Number(p.gpsAccuracy) : null,
            completionPct,
            qualityScore,
            status: responseStatus,
            conflictReason: isConflict ? conflictReasons.join(' ') : null,
            baseVersion: submittedVersion,
            payloadHash: String(p.payloadHash || ''),
          })
          .returning();

        for (const a of answersArray) {
          await db.insert(responseAnswers).values({
            responseId: respRow.id,
            questionKey: a.questionKey,
            questionLabel: a.questionLabel || a.questionKey,
            answerValue: String(a.answerValue ?? ''),
            attachmentDataUrl: a.attachmentDataUrl ?? null,
          });
        }

        for (const f of qualityFlagsToInsert) {
          await db.insert(dataQualityFlags).values({
            responseId: respRow.id,
            flagType: f.flagType,
            severity: f.severity,
            description: f.description,
            resolved: false,
          });
        }

        // Record GPS pin on household_locations if consent was provided
        if (resolvedHouseholdId && p.gpsLatitude != null && p.gpsLongitude != null) {
          await db.insert(householdLocations).values({
            householdId: resolvedHouseholdId,
            latitude: Number(p.gpsLatitude),
            longitude: Number(p.gpsLongitude),
            accuracyMeters: p.gpsAccuracy != null ? Number(p.gpsAccuracy) : null,
            capturedBy: req.dbUser!.id,
            consentRecorded: true,
          });
        }

        // Update enumerator last sync timestamp
        await db
          .update(enumerators)
          .set({ lastSyncAt: new Date(), status: 'active' })
          .where(eq(enumerators.userId, req.dbUser!.id));

        await db.insert(enumeratorActivity).values({
          userId: req.dbUser!.id,
          activityType: isConflict ? 'sync_conflict' : 'survey_sync',
          description: `${isConflict ? 'Conflict flagged' : 'Synchronized'} submission ${submissionUuid.slice(0, 12)} for ${surveyRec.code}`,
          gpsLatitude: p.gpsLatitude != null ? Number(p.gpsLatitude) : null,
          gpsLongitude: p.gpsLongitude != null ? Number(p.gpsLongitude) : null,
        });

        await db.insert(syncLogs).values({
          submissionUuid,
          userId: req.dbUser!.id,
          operationType: 'response_sync',
          status: isConflict ? 'conflict' : 'success',
          httpStatus: isConflict ? 409 : 201,
          errorMessage: isConflict ? conflictReasons.join(' ') : null,
          clientTimestamp: clientTs,
        });

        results.push({
          submissionUuid,
          status: isConflict ? 'conflict' : 'success',
          message: isConflict
            ? conflictReasons.join(' ')
            : `Synced successfully (Quality Score: ${qualityScore}%)`,
          serverRecordId: respRow.id,
          qualityScore,
          flagsCreated: qualityFlagsToInsert.length,
        });
      } catch (itemErr) {
        console.error('Sync response item failed:', itemErr);
        await db.insert(syncLogs).values({
          submissionUuid,
          userId: req.dbUser!.id,
          operationType: 'response_sync',
          status: 'failed',
          httpStatus: 500,
          errorMessage: 'Server validation or persistence error',
          clientTimestamp: clientTs,
        });
        results.push({
          submissionUuid,
          status: 'failed',
          message: 'Server failed to persist submission; queued for retry',
        });
      }
    }

    res.json({
      serverTimestamp: new Date().toISOString(),
      processed: results.length,
      results,
    });
  } catch (err) {
    console.error('Batch sync failed:', err);
    res.status(500).json({ error: 'Synchronization batch failed' });
  }
});

app.get('/api/sync/logs', requireAuth, async (req: AuthRequest, res) => {
  try {
    const query = db
      .select({
        id: syncLogs.id,
        submissionUuid: syncLogs.submissionUuid,
        userId: syncLogs.userId,
        userName: users.fullName,
        operationType: syncLogs.operationType,
        status: syncLogs.status,
        httpStatus: syncLogs.httpStatus,
        errorMessage: syncLogs.errorMessage,
        clientTimestamp: syncLogs.clientTimestamp,
        serverTimestamp: syncLogs.serverTimestamp,
      })
      .from(syncLogs)
      .leftJoin(users, eq(syncLogs.userId, users.id));

    const rows =
      req.dbUser!.role === 'enumerator'
        ? await query
            .where(eq(syncLogs.userId, req.dbUser!.id))
            .orderBy(desc(syncLogs.serverTimestamp))
            .limit(100)
        : await query.orderBy(desc(syncLogs.serverTimestamp)).limit(100);

    res.json(
      rows.map((r) => ({
        ...r,
        userName: r.userName || 'System',
        clientTimestamp: r.clientTimestamp.toISOString(),
        serverTimestamp: r.serverTimestamp.toISOString(),
      }))
    );
  } catch (err) {
    console.error('Failed to load sync logs:', err);
    res.status(500).json({ error: 'Failed to load synchronization logs' });
  }
});

app.post(
  '/api/sync/conflicts/:id/resolve',
  requireAuth,
  requireRole('admin', 'researcher'),
  async (req: AuthRequest, res) => {
    try {
      const responseId = Number(req.params.id);
      const resolution = String(req.body?.resolution || 'accept_incoming'); // 'accept_incoming' | 'mark_verified' | 'discard_conflict'
      const notes = String(req.body?.notes || '').trim();

      const existing = await db
        .select()
        .from(surveyResponses)
        .where(eq(surveyResponses.id, responseId))
        .limit(1);

      if (existing.length === 0) {
        res.status(404).json({ error: 'Conflicting response not found' });
        return;
      }

      const nextStatus = resolution === 'discard_conflict' ? 'flagged' : 'verified';
      const [updated] = await db
        .update(surveyResponses)
        .set({
          status: nextStatus,
          conflictReason: notes
            ? `Resolved (${resolution}): ${notes}`
            : `Resolved via ${resolution} by ${req.dbUser!.fullName}`,
        })
        .where(eq(surveyResponses.id, responseId))
        .returning();

      await db.insert(syncLogs).values({
        submissionUuid: existing[0].submissionUuid,
        userId: req.dbUser!.id,
        operationType: 'conflict_resolve',
        status: 'success',
        httpStatus: 200,
        errorMessage: notes || `Resolved using ${resolution}`,
        clientTimestamp: new Date(),
      });

      await logAudit(
        req.dbUser!.id,
        'CONFLICT_RESOLVED',
        'survey_response',
        String(responseId),
        { resolution, notes, nextStatus },
        req.ip
      );

      res.json(updated);
    } catch (err) {
      console.error('Conflict resolution failed:', err);
      res.status(500).json({ error: 'Failed to resolve conflict' });
    }
  }
);

// =========================================================================
// MODULE 4: RESPONSES, QUALITY MONITORING, ENUMERATOR TRACKING & ANALYTICS
// =========================================================================
app.get('/api/responses', requireAuth, async (req: AuthRequest, res) => {
  try {
    const base = db
      .select({
        id: surveyResponses.id,
        submissionUuid: surveyResponses.submissionUuid,
        surveyId: surveyResponses.surveyId,
        surveyTitle: surveys.title,
        surveyVersionNumber: surveyResponses.surveyVersionNumber,
        householdId: surveyResponses.householdId,
        householdCode: households.householdCode,
        householdHead: households.headName,
        villageOrWard: households.villageOrWard,
        district: households.district,
        enumeratorUserId: surveyResponses.enumeratorUserId,
        enumeratorName: users.fullName,
        startedAt: surveyResponses.startedAt,
        submittedAt: surveyResponses.submittedAt,
        syncedAt: surveyResponses.syncedAt,
        gpsLatitude: surveyResponses.gpsLatitude,
        gpsLongitude: surveyResponses.gpsLongitude,
        gpsAccuracy: surveyResponses.gpsAccuracy,
        completionPct: surveyResponses.completionPct,
        qualityScore: surveyResponses.qualityScore,
        status: surveyResponses.status,
        conflictReason: surveyResponses.conflictReason,
        baseVersion: surveyResponses.baseVersion,
        payloadHash: surveyResponses.payloadHash,
      })
      .from(surveyResponses)
      .innerJoin(surveys, eq(surveyResponses.surveyId, surveys.id))
      .innerJoin(users, eq(surveyResponses.enumeratorUserId, users.id))
      .leftJoin(households, eq(surveyResponses.householdId, households.id));

    const rows =
      req.dbUser!.role === 'enumerator'
        ? await base
            .where(eq(surveyResponses.enumeratorUserId, req.dbUser!.id))
            .orderBy(desc(surveyResponses.submittedAt))
        : await base.orderBy(desc(surveyResponses.submittedAt));

    const ids = rows.map((r) => r.id);
    const allAnswers =
      ids.length > 0
        ? await db.select().from(responseAnswers).where(inArray(responseAnswers.responseId, ids))
        : [];
    const allFlags =
      ids.length > 0
        ? await db.select().from(dataQualityFlags).where(inArray(dataQualityFlags.responseId, ids))
        : [];

    res.json(
      rows.map((r) => ({
        ...r,
        householdCode: r.householdCode || 'Unlinked',
        householdHead: r.householdHead || 'Walk-in Respondent',
        villageOrWard: r.villageOrWard || '-',
        district: r.district || '-',
        startedAt: r.startedAt.toISOString(),
        submittedAt: r.submittedAt.toISOString(),
        syncedAt: r.syncedAt.toISOString(),
        answers: allAnswers
          .filter((a) => a.responseId === r.id)
          .map((a) => ({
            questionKey: a.questionKey,
            questionLabel: a.questionLabel,
            answerValue: a.answerValue,
            attachmentDataUrl: a.attachmentDataUrl,
          })),
        flags: allFlags
          .filter((f) => f.responseId === r.id)
          .map((f) => ({
            id: f.id,
            responseId: f.responseId,
            flagType: f.flagType,
            severity: f.severity,
            description: f.description,
            resolved: f.resolved,
            resolvedAt: f.resolvedAt ? f.resolvedAt.toISOString() : null,
            createdAt: f.createdAt.toISOString(),
          })),
      }))
    );
  } catch (err) {
    console.error('Failed to load responses:', err);
    res.status(500).json({ error: 'Failed to load survey responses' });
  }
});

app.get('/api/quality/flags', requireAuth, requireRole('admin', 'researcher'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: dataQualityFlags.id,
        responseId: dataQualityFlags.responseId,
        submissionUuid: surveyResponses.submissionUuid,
        surveyTitle: surveys.title,
        householdCode: households.householdCode,
        enumeratorName: users.fullName,
        flagType: dataQualityFlags.flagType,
        severity: dataQualityFlags.severity,
        description: dataQualityFlags.description,
        resolved: dataQualityFlags.resolved,
        resolvedAt: dataQualityFlags.resolvedAt,
        createdAt: dataQualityFlags.createdAt,
      })
      .from(dataQualityFlags)
      .innerJoin(surveyResponses, eq(dataQualityFlags.responseId, surveyResponses.id))
      .innerJoin(surveys, eq(surveyResponses.surveyId, surveys.id))
      .innerJoin(users, eq(surveyResponses.enumeratorUserId, users.id))
      .leftJoin(households, eq(surveyResponses.householdId, households.id))
      .orderBy(desc(dataQualityFlags.createdAt));

    res.json(
      rows.map((r) => ({
        ...r,
        householdCode: r.householdCode || 'Unlinked',
        resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
        createdAt: r.createdAt.toISOString(),
      }))
    );
  } catch (err) {
    console.error('Failed to load quality flags:', err);
    res.status(500).json({ error: 'Failed to fetch quality flags' });
  }
});

app.patch(
  '/api/quality/flags/:id/resolve',
  requireAuth,
  requireRole('admin', 'researcher'),
  async (req: AuthRequest, res) => {
    try {
      const flagId = Number(req.params.id);
      const [updated] = await db
        .update(dataQualityFlags)
        .set({
          resolved: true,
          resolvedBy: req.dbUser!.id,
          resolvedAt: new Date(),
        })
        .where(eq(dataQualityFlags.id, flagId))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Quality flag not found' });
        return;
      }

      // Check if all flags on that response are resolved -> upgrade status to verified
      const remaining = await db
        .select()
        .from(dataQualityFlags)
        .where(
          sql`${dataQualityFlags.responseId} = ${updated.responseId} AND ${dataQualityFlags.resolved} = false`
        );

      if (remaining.length === 0) {
        await db
          .update(surveyResponses)
          .set({ status: 'verified' })
          .where(eq(surveyResponses.id, updated.responseId));
      }

      await logAudit(
        req.dbUser!.id,
        'QUALITY_FLAG_RESOLVED',
        'data_quality_flag',
        String(flagId),
        { responseId: updated.responseId },
        req.ip
      );

      res.json(updated);
    } catch (err) {
      console.error('Resolve flag failed:', err);
      res.status(500).json({ error: 'Failed to resolve quality flag' });
    }
  }
);

app.post(
  '/api/quality/flags',
  requireAuth,
  requireRole('admin', 'researcher'),
  async (req: AuthRequest, res) => {
    try {
      const responseId = Number(req.body?.responseId);
      const flagType = String(req.body?.flagType || 'manual_review').trim();
      const severity = (['low', 'medium', 'high'].includes(req.body?.severity)
        ? req.body.severity
        : 'medium') as 'low' | 'medium' | 'high';
      const description = String(req.body?.description || '').trim();

      if (!Number.isFinite(responseId) || !description) {
        res.status(400).json({ error: 'A valid survey response and review reason are required.' });
        return;
      }

      const existingResp = await db
        .select()
        .from(surveyResponses)
        .where(eq(surveyResponses.id, responseId))
        .limit(1);

      if (existingResp.length === 0) {
        res.status(404).json({ error: 'Survey response not found' });
        return;
      }

      const [createdFlag] = await db
        .insert(dataQualityFlags)
        .values({
          responseId,
          flagType,
          severity,
          description,
          resolved: false,
        })
        .returning();

      if (existingResp[0].status !== 'conflict') {
        await db
          .update(surveyResponses)
          .set({ status: 'flagged' })
          .where(eq(surveyResponses.id, responseId));
      }

      await logAudit(
        req.dbUser!.id,
        'QUALITY_FLAG_CREATED',
        'data_quality_flag',
        String(createdFlag.id),
        { responseId, flagType, severity, description },
        req.ip
      );

      res.status(201).json(createdFlag);
    } catch (err) {
      console.error('Create quality flag failed:', err);
      res.status(500).json({ error: 'Failed to flag submission for review' });
    }
  }
);

app.get('/api/users', requireAuth, requireRole('admin', 'researcher'), async (_req, res) => {
  try {
    const userRows = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        fullName: users.fullName,
        role: roles.name,
        phone: users.phone,
        organization: users.organization,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .orderBy(desc(users.createdAt));

    const enumRows = await db.select().from(enumerators);
    const respStats = await db
      .select({
        enumeratorUserId: surveyResponses.enumeratorUserId,
        completed: sql<number>`count(*)::int`,
        flagged: sql<number>`count(*) filter (where ${surveyResponses.status} in ('flagged', 'conflict'))::int`,
        avgQuality: sql<number>`coalesce(round(avg(${surveyResponses.qualityScore})), 100)::int`,
      })
      .from(surveyResponses)
      .groupBy(surveyResponses.enumeratorUserId);

    const enumMap = new Map(enumRows.map((e) => [e.userId, e]));
    const statMap = new Map(respStats.map((s) => [s.enumeratorUserId, s]));

    res.json(
      userRows.map((u) => {
        const ep = enumMap.get(u.id);
        const st = statMap.get(u.id);
        return {
          ...u,
          phone: u.phone || '',
          organization: u.organization || 'FieldCollect NGO Partner',
          createdAt: u.createdAt.toISOString(),
          employeeCode: ep?.employeeCode,
          assignedRegion: ep?.assignedRegion,
          gpsConsentGranted: ep?.gpsConsentGranted ?? false,
          lastSyncAt: ep?.lastSyncAt ? ep.lastSyncAt.toISOString() : null,
          enumeratorStatus: ep?.status,
          completedSurveys: st?.completed ?? 0,
          flaggedSurveys: st?.flagged ?? 0,
          avgQualityScore: st?.avgQuality ?? 100,
        };
      })
    );
  } catch (err) {
    console.error('Failed to load users:', err);
    res.status(500).json({ error: 'Failed to load team roster' });
  }
});

app.post('/api/enumerators', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const fullName = String(req.body?.fullName || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const phone = String(req.body?.phone || '').trim();
    const assignedRegion = String(req.body?.assignedRegion || '').trim();
    const roleName = (['admin', 'enumerator', 'researcher'].includes(req.body?.role)
      ? req.body.role
      : 'enumerator') as UserRole;
    const gpsConsentGranted = Boolean(req.body?.gpsConsentGranted);

    if (!fullName || !email || !assignedRegion) {
      res.status(400).json({ error: 'Full name, email, and assigned region are required.' });
      return;
    }

    const allRoles = await ensureBaseRoles();
    const roleRec = allRoles.find((r) => r.name === roleName)!;

    const [createdUser] = await db
      .insert(users)
      .values({
        uid: `staff-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        email,
        fullName,
        roleId: roleRec.id,
        phone,
        organization: String(req.body?.organization || 'FieldCollect NGO Partner'),
      })
      .returning();

    if (roleName === 'enumerator') {
      const empCode = `ENUM-${Math.floor(200 + Math.random() * 799)}`;
      await db.insert(enumerators).values({
        userId: createdUser.id,
        employeeCode: empCode,
        assignedRegion,
        deviceId: String(req.body?.deviceId || 'UNPAIRED-DEVICE'),
        gpsConsentGranted,
        status: 'active',
      });
    } else if (roleName === 'researcher') {
      await db.insert(researchers).values({
        userId: createdUser.id,
        department: assignedRegion,
        institution: String(req.body?.organization || 'NGO Research Unit'),
      });
    }

    await logAudit(
      req.dbUser!.id,
      'TEAM_MEMBER_ADDED',
      'user',
      String(createdUser.id),
      { email, roleName, assignedRegion },
      req.ip
    );

    res.status(201).json(createdUser);
  } catch (err) {
    console.error('Register enumerator failed:', err);
    res.status(500).json({ error: 'Failed to add team member. Email may already be registered.' });
  }
});

app.patch('/api/users/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isFinite(targetId)) {
      res.status(400).json({ error: 'Invalid user ID' });
      return;
    }

    const existingRows = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
    if (existingRows.length === 0) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const curr = existingRows[0];

    const isSelf = targetId === req.dbUser!.id;
    const requestedRole = req.body?.role ? (String(req.body.role) as UserRole) : null;
    const requestedActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : curr.isActive;

    if (isSelf && !requestedActive) {
      res.status(400).json({ error: 'You cannot deactivate your own administrator account.' });
      return;
    }

    let nextRoleId = curr.roleId;
    if (requestedRole && ['admin', 'enumerator', 'researcher'].includes(requestedRole)) {
      if (isSelf && requestedRole !== 'admin') {
        res.status(400).json({ error: 'Use the top bar role switcher to preview other roles on your own account.' });
        return;
      }
      const allRoles = await ensureBaseRoles();
      const matched = allRoles.find((r) => r.name === requestedRole);
      if (matched) nextRoleId = matched.id;
    }

    const [updatedUser] = await db
      .update(users)
      .set({
        roleId: nextRoleId,
        isActive: requestedActive,
        phone: req.body?.phone !== undefined ? String(req.body.phone).trim() : curr.phone,
        organization:
          req.body?.organization !== undefined ? String(req.body.organization).trim() : curr.organization,
        updatedAt: new Date(),
      })
      .where(eq(users.id, targetId))
      .returning();

    // Sync enumerator profile metadata if provided or promoted to enumerator
    const existingEnum = await db
      .select()
      .from(enumerators)
      .where(eq(enumerators.userId, targetId))
      .limit(1);

    if (existingEnum.length > 0) {
      await db
        .update(enumerators)
        .set({
          assignedRegion:
            req.body?.assignedRegion !== undefined
              ? String(req.body.assignedRegion).trim()
              : existingEnum[0].assignedRegion,
          gpsConsentGranted:
            req.body?.gpsConsentGranted !== undefined
              ? Boolean(req.body.gpsConsentGranted)
              : existingEnum[0].gpsConsentGranted,
          status: requestedActive ? 'active' : 'inactive',
        })
        .where(eq(enumerators.userId, targetId));
    } else if (requestedRole === 'enumerator') {
      await db.insert(enumerators).values({
        userId: targetId,
        employeeCode: `ENUM-${Math.floor(200 + Math.random() * 799)}`,
        assignedRegion: String(req.body?.assignedRegion || 'Unassigned Cluster').trim(),
        deviceId: 'UNPAIRED-DEVICE',
        gpsConsentGranted: Boolean(req.body?.gpsConsentGranted),
        status: requestedActive ? 'active' : 'inactive',
      });
    } else if (requestedRole === 'researcher') {
      const existingRes = await db
        .select()
        .from(researchers)
        .where(eq(researchers.userId, targetId))
        .limit(1);
      if (existingRes.length === 0) {
        await db.insert(researchers).values({
          userId: targetId,
          department: String(req.body?.assignedRegion || 'Research Unit').trim(),
          institution: curr.organization || 'FieldCollect NGO Partner',
        });
      }
    }

    await logAudit(
      req.dbUser!.id,
      'USER_UPDATED',
      'user',
      String(targetId),
      {
        role: requestedRole || undefined,
        isActive: requestedActive,
        gpsConsentGranted: req.body?.gpsConsentGranted,
        assignedRegion: req.body?.assignedRegion,
      },
      req.ip
    );

    res.json(updatedUser);
  } catch (err) {
    console.error('Update user failed:', err);
    res.status(500).json({ error: 'Failed to update staff account' });
  }
});

app.get('/api/activity', requireAuth, async (req: AuthRequest, res) => {
  try {
    const base = db
      .select({
        id: enumeratorActivity.id,
        userId: enumeratorActivity.userId,
        userName: users.fullName,
        activityType: enumeratorActivity.activityType,
        description: enumeratorActivity.description,
        gpsLatitude: enumeratorActivity.gpsLatitude,
        gpsLongitude: enumeratorActivity.gpsLongitude,
        createdAt: enumeratorActivity.createdAt,
      })
      .from(enumeratorActivity)
      .innerJoin(users, eq(enumeratorActivity.userId, users.id));

    const rows =
      req.dbUser!.role === 'enumerator'
        ? await base
            .where(eq(enumeratorActivity.userId, req.dbUser!.id))
            .orderBy(desc(enumeratorActivity.createdAt))
            .limit(40)
        : await base.orderBy(desc(enumeratorActivity.createdAt)).limit(40);

    res.json(rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })));
  } catch (err) {
    console.error('Failed to load activity:', err);
    res.status(500).json({ error: 'Failed to fetch enumerator activity' });
  }
});

app.get('/api/analytics/overview', requireAuth, async (_req: AuthRequest, res) => {
  try {
    const [hhCount] = await db.select({ count: sql<number>`count(*)::int` }).from(households);
    const [respCount] = await db.select({ count: sql<number>`count(*)::int` }).from(surveyResponses);
    const [pendingAssign] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(surveyAssignments)
      .where(sql`${surveyAssignments.status} != 'completed'`);
    const [activeEnumCount] = await db.select({ count: sql<number>`count(*)::int` }).from(enumerators);
    const [openFlagCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(dataQualityFlags)
      .where(eq(dataQualityFlags.resolved, false));
    const [conflictCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(surveyResponses)
      .where(eq(surveyResponses.status, 'conflict'));
    const [avgQual] = await db
      .select({ avg: sql<number>`coalesce(round(avg(${surveyResponses.qualityScore})), 100)::int` })
      .from(surveyResponses);

    const allResponses = await db
      .select({
        id: surveyResponses.id,
        surveyId: surveyResponses.surveyId,
        householdId: surveyResponses.householdId,
        enumeratorUserId: surveyResponses.enumeratorUserId,
        submittedAt: surveyResponses.submittedAt,
        qualityScore: surveyResponses.qualityScore,
        completionPct: surveyResponses.completionPct,
        status: surveyResponses.status,
      })
      .from(surveyResponses);

    // Daily trends over last 7 days
    const dailyMap = new Map<string, { date: string; submissions: number; verified: number; flagged: number }>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400 * 1000).toISOString().slice(0, 10);
      dailyMap.set(d, { date: d.slice(5), submissions: 0, verified: 0, flagged: 0 });
    }
    for (const r of allResponses) {
      const key = r.submittedAt.toISOString().slice(0, 10);
      const bucket = dailyMap.get(key);
      if (bucket) {
        bucket.submissions += 1;
        if (r.status === 'verified' || r.status === 'synced') bucket.verified += 1;
        if (r.status === 'flagged' || r.status === 'conflict') bucket.flagged += 1;
      }
    }

    // Monthly trends over last 6 calendar months
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthlyMap = new Map<string, { month: string; submissions: number; verified: number; flagged: number }>();
    const nowDate = new Date();
    for (let i = 5; i >= 0; i--) {
      const dt = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() - i, 1));
      const ym = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
      const label = `${monthNames[dt.getUTCMonth()]} ${String(dt.getUTCFullYear()).slice(2)}`;
      monthlyMap.set(ym, { month: label, submissions: 0, verified: 0, flagged: 0 });
    }
    for (const r of allResponses) {
      const ym = r.submittedAt.toISOString().slice(0, 7);
      const bucket = monthlyMap.get(ym);
      if (bucket) {
        bucket.submissions += 1;
        if (r.status === 'verified' || r.status === 'synced') bucket.verified += 1;
        if (r.status === 'flagged' || r.status === 'conflict') bucket.flagged += 1;
      }
    }

    // Enumerator performance
    const allUsers = await db.select().from(users);
    const allAssignments = await db.select().from(surveyAssignments);
    const userMap = new Map(allUsers.map((u) => [u.id, u.fullName]));

    const enumIds = Array.from(
      new Set([
        ...allAssignments.map((a) => a.enumeratorUserId),
        ...allResponses.map((r) => r.enumeratorUserId),
      ])
    );

    const enumeratorPerformance = enumIds.map((uid) => {
      const myResps = allResponses.filter((r) => r.enumeratorUserId === uid);
      const myTarget = allAssignments
        .filter((a) => a.enumeratorUserId === uid)
        .reduce((acc, a) => acc + a.targetCount, 0);
      const flagged = myResps.filter((r) => r.status === 'flagged' || r.status === 'conflict').length;
      const avgQuality =
        myResps.length > 0
          ? Math.round(myResps.reduce((s, r) => s + r.qualityScore, 0) / myResps.length)
          : 100;
      return {
        name: userMap.get(uid) || `Enumerator #${uid}`,
        completed: myResps.length,
        target: myTarget || 10,
        avgQuality,
        flagged,
      };
    });

    // Survey breakdown
    const allSurveys = await db.select().from(surveys);
    const surveyBreakdown = allSurveys
      .filter((s) => !s.isTemplate)
      .map((s) => {
        const sResps = allResponses.filter((r) => r.surveyId === s.id);
        return {
          title: s.title,
          code: s.code,
          responses: sResps.length,
          avgCompletion:
            sResps.length > 0
              ? Math.round(sResps.reduce((acc, r) => acc + r.completionPct, 0) / sResps.length)
              : 0,
        };
      });

    // Household GPS map points
    const hhRows = await db.select().from(households);
    const locRows = await db
      .select()
      .from(householdLocations)
      .orderBy(desc(householdLocations.capturedAt));

    const mapPoints = hhRows
      .map((h) => {
        const loc = locRows.find((l) => l.householdId === h.id);
        if (!loc) return null;
        const hhResps = allResponses.filter((r) => r.householdId === h.id);
        return {
          householdId: h.id,
          householdCode: h.householdCode,
          headName: h.headName,
          villageOrWard: h.villageOrWard,
          district: h.district,
          memberCount: h.memberCount,
          latitude: loc.latitude,
          longitude: loc.longitude,
          accuracyMeters: loc.accuracyMeters,
          responseCount: hhResps.length,
          latestStatus: hhResps[0]?.status ?? 'registered',
        };
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);

    res.json({
      kpis: {
        totalHouseholds: hhCount?.count ?? 0,
        completedSurveys: respCount?.count ?? 0,
        pendingAssignments: pendingAssign?.count ?? 0,
        activeEnumerators: activeEnumCount?.count ?? 0,
        openQualityFlags: openFlagCount?.count ?? 0,
        activeConflicts: conflictCount?.count ?? 0,
        avgQualityScore: avgQual?.avg ?? 100,
      },
      dailyTrends: Array.from(dailyMap.values()),
      monthlyTrends: Array.from(monthlyMap.values()),
      enumeratorPerformance,
      surveyBreakdown,
      mapPoints,
    });
  } catch (err) {
    console.error('Analytics overview failed:', err);
    res.status(500).json({ error: 'Failed to compute analytics overview' });
  }
});

app.get('/api/audit-logs', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: auditLogs.id,
        userName: users.fullName,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        detailsJson: auditLogs.detailsJson,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.userId, users.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(60);

    res.json(
      rows.map((r) => ({
        ...r,
        userName: r.userName || 'System',
        createdAt: r.createdAt.toISOString(),
      }))
    );
  } catch (err) {
    console.error('Audit logs failed:', err);
    res.status(500).json({ error: 'Failed to load audit logs' });
  }
});

// =========================================================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC SERVER
// =========================================================================
async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (!isProd) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: hmrDisabled ? false : undefined,
      },
      plugins: hmrDisabled
        ? [
            {
              name: 'disable-hmr-client-ws',
              transform(code, id) {
                if (id.includes('vite/dist/client/client.mjs')) {
                  return code.replace(
                    'transport.connect(createHMRHandler(handleMessage));',
                    '/* WebSocket HMR connection disabled via DISABLE_HMR=true */'
                  );
                }
                return null;
              },
            },
          ]
        : [],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`FieldCollect server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
