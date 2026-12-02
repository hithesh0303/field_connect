import { eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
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
} from './schema.ts';
import type { SurveySectionDTO } from '../types/fieldcollect.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureBaseRoles() {
  const existing = await db.select().from(roles);
  if (existing.length >= 3) {
    return existing;
  }
  const baseRoles = [
    { name: 'admin', description: 'System administrator with full governance, form authoring, and audit permissions' },
    { name: 'enumerator', description: 'Field data collector with offline survey download, capture, and sync capabilities' },
    { name: 'researcher', description: 'Research analyst with survey design, data review, quality auditing, and export permissions' },
  ];
  for (const r of baseRoles) {
    await db.insert(roles).values(r).onConflictDoNothing({ target: roles.name });
  }
  return await db.select().from(roles);
}

export async function ensureSeedData(ownerUserId: number) {
  if (seedPromise) {
    return seedPromise;
  }
  seedPromise = runSeedIfNeeded(ownerUserId).finally(() => {
    seedPromise = null;
  });
  return seedPromise;
}

async function runSeedIfNeeded(ownerUserId: number) {
  const existingSurveys = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(surveys);

  if ((existingSurveys[0]?.count ?? 0) > 0) {
    return;
  }

  const allRoles = await ensureBaseRoles();
  const enumRole = allRoles.find((r) => r.name === 'enumerator')!;
  const resRole = allRoles.find((r) => r.name === 'researcher')!;

  // Seed sample team members (enumerators & researcher)
  const [enum1] = await db
    .insert(users)
    .values({
      uid: 'seed-enum-priya',
      email: 'priya.nair@fieldcollect-ngo.org',
      fullName: 'Priya Nair',
      roleId: enumRole.id,
      phone: '+91-98450-22110',
      organization: 'Rural Health & Water Initiative',
    })
    .onConflictDoNothing({ target: users.email })
    .returning();

  const [enum2] = await db
    .insert(users)
    .values({
      uid: 'seed-enum-daniel',
      email: 'daniel.mensah@fieldcollect-ngo.org',
      fullName: 'Daniel Mensah',
      roleId: enumRole.id,
      phone: '+91-98450-33412',
      organization: 'Rural Health & Water Initiative',
    })
    .onConflictDoNothing({ target: users.email })
    .returning();

  const [res1] = await db
    .insert(users)
    .values({
      uid: 'seed-res-ananya',
      email: 'dr.ananya.rao@fieldcollect-ngo.org',
      fullName: 'Dr. Ananya Rao',
      roleId: resRole.id,
      phone: '+91-98450-88901',
      organization: 'Centre for Applied Field Research',
    })
    .onConflictDoNothing({ target: users.email })
    .returning();

  const enum1Id = enum1?.id ?? ownerUserId;
  const enum2Id = enum2?.id ?? ownerUserId;
  const res1Id = res1?.id ?? ownerUserId;

  await db
    .insert(enumerators)
    .values([
      {
        userId: enum1Id,
        employeeCode: 'ENUM-101',
        assignedRegion: 'Nalgonda North Cluster',
        deviceId: 'TAB-ANDROID-77A',
        gpsConsentGranted: true,
        lastSyncAt: new Date(Date.now() - 1000 * 60 * 42),
        status: 'active',
      },
      {
        userId: enum2Id,
        employeeCode: 'ENUM-102',
        assignedRegion: 'Warangal Rural West',
        deviceId: 'TAB-ANDROID-84C',
        gpsConsentGranted: true,
        lastSyncAt: new Date(Date.now() - 1000 * 60 * 185),
        status: 'field_offline',
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(researchers)
    .values({
      userId: res1Id,
      department: 'Public Health & Epidemiology',
      institution: 'Centre for Applied Field Research',
      clearanceLevel: 'senior',
    })
    .onConflictDoNothing();

  // Seed 3 Surveys (2 Published + 1 Template)
  const washSections: SurveySectionDTO[] = [
    {
      title: 'Household Water Source & Access',
      description: 'Primary drinking water infrastructure and round-trip collection burden.',
      orderIndex: 0,
      questions: [
        {
          questionKey: 'primary_water_source',
          label: 'Primary Drinking Water Source',
          questionType: 'dropdown',
          isRequired: true,
          options: ['Piped into dwelling', 'Community Borehole', 'Protected Dug Well', 'Surface Water / Pond', 'Water Tanker'],
          helpText: 'Select the main source used for drinking during the current dry season.',
          orderIndex: 0,
        },
        {
          questionKey: 'collection_time_mins',
          label: 'Round-Trip Water Collection Time (minutes)',
          questionType: 'number',
          isRequired: true,
          minValue: 0,
          maxValue: 300,
          helpText: 'Include walking and queuing time per trip.',
          orderIndex: 1,
        },
        {
          questionKey: 'treats_drinking_water',
          label: 'Does the household treat drinking water before consumption?',
          questionType: 'yes_no',
          isRequired: true,
          orderIndex: 2,
        },
        {
          questionKey: 'treatment_methods',
          label: 'Water Treatment Methods Used',
          questionType: 'checkbox',
          isRequired: false,
          options: ['Boiling', 'Ceramic / Sand Filter', 'Chlorine Tablets', 'Solar Disinfection (SODIS)'],
          conditionalRule: { dependsOnKey: 'treats_drinking_water', operator: 'equals', value: 'Yes' },
          helpText: 'Shown only when household reports treating drinking water.',
          orderIndex: 3,
        },
      ],
    },
    {
      title: 'Sanitation, Hygiene & Field Verification',
      description: 'Sanitation facilities, enumerator verification photo, and household geolocation.',
      orderIndex: 1,
      questions: [
        {
          questionKey: 'sanitation_type',
          label: 'Household Sanitation Facility',
          questionType: 'radio',
          isRequired: true,
          options: ['Private Flush Latrine', 'Ventilated Pit Latrine', 'Shared Community Toilet', 'No Facility'],
          orderIndex: 0,
        },
        {
          questionKey: 'monthly_water_cost',
          label: 'Monthly Household Water Expenditure (INR)',
          questionType: 'number',
          isRequired: false,
          minValue: 0,
          maxValue: 15000,
          orderIndex: 1,
        },
        {
          questionKey: 'respondent_contact',
          label: 'Respondent Contact Phone',
          questionType: 'phone',
          isRequired: false,
          helpText: 'Optional follow-up contact for quality verification callbacks.',
          orderIndex: 2,
        },
        {
          questionKey: 'water_point_photo',
          label: 'Photo of Primary Water Storage / Source',
          questionType: 'image',
          isRequired: false,
          helpText: 'Attach compressed field photograph (stored encrypted offline).',
          orderIndex: 3,
        },
        {
          questionKey: 'household_gps',
          label: 'Verified Household GPS Coordinates',
          questionType: 'gps',
          isRequired: true,
          helpText: 'Capture with informed respondent consent only.',
          orderIndex: 4,
        },
        {
          questionKey: 'enumerator_notes',
          label: 'Field Observations & Context Notes',
          questionType: 'long_text',
          isRequired: false,
          orderIndex: 5,
        },
      ],
    },
  ];

  const [washSurvey] = await db
    .insert(surveys)
    .values({
      code: 'WASH-2026-01',
      title: 'Rural WASH & Clean Water Access Baseline',
      description: 'Household assessment of clean drinking water access, collection time, treatment practices, and sanitation infrastructure.',
      category: 'Water & Sanitation',
      isTemplate: false,
      status: 'published',
      currentVersion: 2,
      createdBy: ownerUserId,
    })
    .returning();

  // Version 1 & Version 2 to demonstrate version history
  await db.insert(surveyVersions).values({
    surveyId: washSurvey.id,
    versionNumber: 1,
    changeNotes: 'Initial pilot instrument for Nalgonda baseline',
    schemaSnapshotJson: JSON.stringify(washSections.slice(0, 1)),
    createdBy: ownerUserId,
  });

  const [washV2] = await db
    .insert(surveyVersions)
    .values({
      surveyId: washSurvey.id,
      versionNumber: 2,
      changeNotes: 'Added sanitation section, conditional water treatment methods, and GPS verification',
      schemaSnapshotJson: JSON.stringify(washSections),
      createdBy: ownerUserId,
    })
    .returning();

  for (const sec of washSections) {
    const [secRow] = await db
      .insert(surveySections)
      .values({
        surveyVersionId: washV2.id,
        title: sec.title,
        description: sec.description,
        orderIndex: sec.orderIndex,
      })
      .returning();

    for (const q of sec.questions) {
      await db.insert(surveyQuestions).values({
        sectionId: secRow.id,
        questionKey: q.questionKey,
        label: q.label,
        questionType: q.questionType,
        isRequired: q.isRequired,
        minValue: q.minValue ?? null,
        maxValue: q.maxValue ?? null,
        optionsJson: JSON.stringify(q.options ?? []),
        conditionalRuleJson: q.conditionalRule ? JSON.stringify(q.conditionalRule) : null,
        helpText: q.helpText ?? '',
        orderIndex: q.orderIndex,
      });
    }
  }

  // Survey 2: Maternal & Child Nutrition
  const nutritionSections: SurveySectionDTO[] = [
    {
      title: 'Household Demographics & Food Security',
      description: 'Dietary diversity, child count, and food reserve indicators.',
      orderIndex: 0,
      questions: [
        {
          questionKey: 'respondent_name',
          label: 'Primary Caregiver Name',
          questionType: 'short_text',
          isRequired: true,
          orderIndex: 0,
        },
        {
          questionKey: 'children_under_five',
          label: 'Number of Children Under 5 Years',
          questionType: 'number',
          isRequired: true,
          minValue: 0,
          maxValue: 12,
          orderIndex: 1,
        },
        {
          questionKey: 'immunization_card_seen',
          label: 'Was the Child Immunization Card Verified?',
          questionType: 'yes_no',
          isRequired: false,
          conditionalRule: { dependsOnKey: 'children_under_five', operator: 'greater_than', value: '0' },
          orderIndex: 2,
        },
        {
          questionKey: 'interview_date',
          label: 'Date of Household Visit',
          questionType: 'date',
          isRequired: true,
          orderIndex: 3,
        },
        {
          questionKey: 'caregiver_email',
          label: 'Community Health Worker Referral Email',
          questionType: 'email',
          isRequired: false,
          orderIndex: 4,
        },
        {
          questionKey: 'visit_gps',
          label: 'Household Visit GPS Pin',
          questionType: 'gps',
          isRequired: true,
          orderIndex: 5,
        },
      ],
    },
  ];

  const [nutSurvey] = await db
    .insert(surveys)
    .values({
      code: 'NUTR-2026-02',
      title: 'Maternal & Child Nutrition Household Intake',
      description: 'Quarterly community nutrition tracking with conditional early-childhood immunization verification.',
      category: 'Public Health',
      isTemplate: false,
      status: 'published',
      currentVersion: 1,
      createdBy: res1Id,
    })
    .returning();

  const [nutV1] = await db
    .insert(surveyVersions)
    .values({
      surveyId: nutSurvey.id,
      versionNumber: 1,
      changeNotes: 'Published Q4 maternal nutrition instrument',
      schemaSnapshotJson: JSON.stringify(nutritionSections),
      createdBy: res1Id,
    })
    .returning();

  for (const sec of nutritionSections) {
    const [secRow] = await db
      .insert(surveySections)
      .values({
        surveyVersionId: nutV1.id,
        title: sec.title,
        description: sec.description,
        orderIndex: sec.orderIndex,
      })
      .returning();

    for (const q of sec.questions) {
      await db.insert(surveyQuestions).values({
        sectionId: secRow.id,
        questionKey: q.questionKey,
        label: q.label,
        questionType: q.questionType,
        isRequired: q.isRequired,
        minValue: q.minValue ?? null,
        maxValue: q.maxValue ?? null,
        optionsJson: JSON.stringify([]),
        conditionalRuleJson: q.conditionalRule ? JSON.stringify(q.conditionalRule) : null,
        helpText: '',
        orderIndex: q.orderIndex,
      });
    }
  }

  // Survey 3: Reusable Template
  const shelterSections: SurveySectionDTO[] = [
    {
      title: 'Rapid Shelter Integrity Assessment',
      description: 'Standard post-monsoon shelter inspection template.',
      orderIndex: 0,
      questions: [
        {
          questionKey: 'roof_condition',
          label: 'Roof Structural Condition',
          questionType: 'radio',
          isRequired: true,
          options: ['Intact', 'Minor Leaks', 'Partial Collapse', 'Uninhabitable'],
          orderIndex: 0,
        },
        {
          questionKey: 'urgent_tarp_needed',
          label: 'Emergency Tarpaulin Kit Required?',
          questionType: 'yes_no',
          isRequired: true,
          orderIndex: 1,
        },
      ],
    },
  ];

  const [tplSurvey] = await db
    .insert(surveys)
    .values({
      code: 'TPL-SHELTER-01',
      title: 'Emergency Shelter Rapid Assessment (Template)',
      description: 'Reusable rapid disaster relief template for immediate deployment.',
      category: 'Emergency Relief',
      isTemplate: true,
      status: 'draft',
      currentVersion: 1,
      createdBy: ownerUserId,
    })
    .returning();

  const [tplV1] = await db
    .insert(surveyVersions)
    .values({
      surveyId: tplSurvey.id,
      versionNumber: 1,
      changeNotes: 'Standard shelter template',
      schemaSnapshotJson: JSON.stringify(shelterSections),
      createdBy: ownerUserId,
    })
    .returning();

  for (const sec of shelterSections) {
    const [secRow] = await db
      .insert(surveySections)
      .values({
        surveyVersionId: tplV1.id,
        title: sec.title,
        description: sec.description,
        orderIndex: sec.orderIndex,
      })
      .returning();

    for (const q of sec.questions) {
      await db.insert(surveyQuestions).values({
        sectionId: secRow.id,
        questionKey: q.questionKey,
        label: q.label,
        questionType: q.questionType,
        isRequired: q.isRequired,
        optionsJson: JSON.stringify(q.options ?? []),
        orderIndex: q.orderIndex,
      });
    }
  }

  // Seed 6 Households with GPS coordinates around Telangana rural clusters
  const householdSeeds = [
    {
      code: 'HH-NLG-001',
      uuid: 'hh-seed-001',
      head: 'Lakshmi Devi',
      phone: '+91-94401-11201',
      village: 'Chintapally',
      district: 'Nalgonda',
      notes: 'Near primary school borewell',
      count: 5,
      lat: 16.9062,
      lng: 78.9324,
      acc: 8.4,
      members: [
        { fullName: 'Lakshmi Devi', relationship: 'Head', age: 42, gender: 'Female', educationLevel: 'Secondary' },
        { fullName: 'Ramesh Kumar', relationship: 'Spouse', age: 46, gender: 'Male', educationLevel: 'Primary' },
        { fullName: 'Kavya Devi', relationship: 'Child', age: 14, gender: 'Female', educationLevel: 'High School' },
      ],
    },
    {
      code: 'HH-NLG-002',
      uuid: 'hh-seed-002',
      head: 'Venkatesh Goud',
      phone: '+91-94401-22310',
      village: 'Devarakonda',
      district: 'Nalgonda',
      notes: 'East agricultural lane',
      count: 4,
      lat: 16.6978,
      lng: 78.9212,
      acc: 6.2,
      members: [
        { fullName: 'Venkatesh Goud', relationship: 'Head', age: 38, gender: 'Male', educationLevel: 'Secondary' },
        { fullName: 'Padma Goud', relationship: 'Spouse', age: 34, gender: 'Female', educationLevel: 'Primary' },
      ],
    },
    {
      code: 'HH-NLG-003',
      uuid: 'hh-seed-003',
      head: 'Saritha Reddy',
      phone: '+91-94401-33490',
      village: 'Marriguda',
      district: 'Nalgonda',
      notes: 'Adjacent to community water tank',
      count: 6,
      lat: 16.9881,
      lng: 78.8219,
      acc: 11.0,
      members: [
        { fullName: 'Saritha Reddy', relationship: 'Head', age: 31, gender: 'Female', educationLevel: 'Graduate' },
        { fullName: 'Arjun Reddy', relationship: 'Child', age: 4, gender: 'Male', educationLevel: 'Preschool' },
      ],
    },
    {
      code: 'HH-WGL-004',
      uuid: 'hh-seed-004',
      head: 'Narsimha Rao',
      phone: '+91-94402-44118',
      village: 'Wardhannapet',
      district: 'Warangal',
      notes: 'Ward 4 main panchayat road',
      count: 3,
      lat: 17.7812,
      lng: 79.5691,
      acc: 9.5,
      members: [
        { fullName: 'Narsimha Rao', relationship: 'Head', age: 54, gender: 'Male', educationLevel: 'Primary' },
      ],
    },
    {
      code: 'HH-WGL-005',
      uuid: 'hh-seed-005',
      head: 'Anitha Kumari',
      phone: '+91-94402-55902',
      village: 'Ghanpur Station',
      district: 'Warangal',
      notes: 'West settlement plot 12',
      count: 5,
      lat: 17.8511,
      lng: 79.3738,
      acc: 7.1,
      members: [
        { fullName: 'Anitha Kumari', relationship: 'Head', age: 29, gender: 'Female', educationLevel: 'Secondary' },
        { fullName: 'Nikhil Kumar', relationship: 'Child', age: 3, gender: 'Male', educationLevel: 'None' },
      ],
    },
    {
      code: 'HH-NLG-006',
      uuid: 'hh-seed-006',
      head: 'Mallaiah Yadav',
      phone: '+91-94401-66712',
      village: 'Munugode',
      district: 'Nalgonda',
      notes: 'South pasture track',
      count: 4,
      lat: 17.0715,
      lng: 79.0832,
      acc: 12.3,
      members: [
        { fullName: 'Mallaiah Yadav', relationship: 'Head', age: 49, gender: 'Male', educationLevel: 'None' },
      ],
    },
  ];

  const insertedHouseholds: Array<{ id: number; code: string }> = [];
  for (const h of householdSeeds) {
    const [hhRow] = await db
      .insert(households)
      .values({
        householdCode: h.code,
        clientUuid: h.uuid,
        headName: h.head,
        phone: h.phone,
        villageOrWard: h.village,
        district: h.district,
        addressNotes: h.notes,
        memberCount: h.count,
        registeredBy: enum1Id,
        version: 1,
      })
      .returning();

    insertedHouseholds.push({ id: hhRow.id, code: hhRow.householdCode });

    for (const m of h.members) {
      await db.insert(householdMembers).values({
        householdId: hhRow.id,
        fullName: m.fullName,
        relationship: m.relationship,
        age: m.age,
        gender: m.gender,
        educationLevel: m.educationLevel,
      });
    }

    await db.insert(householdLocations).values({
      householdId: hhRow.id,
      latitude: h.lat,
      longitude: h.lng,
      accuracyMeters: h.acc,
      capturedBy: enum1Id,
      consentRecorded: true,
    });
  }

  // Seed Survey Assignments
  await db.insert(surveyAssignments).values([
    {
      surveyId: washSurvey.id,
      enumeratorUserId: enum1Id,
      assignedBy: ownerUserId,
      targetRegion: 'Nalgonda North Cluster',
      targetCount: 15,
      dueDate: '2026-12-15',
      status: 'in_progress',
    },
    {
      surveyId: washSurvey.id,
      enumeratorUserId: enum2Id,
      assignedBy: ownerUserId,
      targetRegion: 'Warangal Rural West',
      targetCount: 12,
      dueDate: '2026-12-18',
      status: 'in_progress',
    },
    {
      surveyId: nutSurvey.id,
      enumeratorUserId: enum1Id,
      assignedBy: res1Id,
      targetRegion: 'Nalgonda North Cluster',
      targetCount: 10,
      dueDate: '2026-12-20',
      status: 'assigned',
    },
    {
      surveyId: washSurvey.id,
      enumeratorUserId: ownerUserId,
      assignedBy: ownerUserId,
      targetRegion: 'All Field Pilot Zones',
      targetCount: 10,
      dueDate: '2026-12-30',
      status: 'in_progress',
    },
  ]);

  // Seed 5 Responses (including verified, synced, flagged, and conflict!)
  const now = Date.now();
  const responseSeeds = [
    {
      uuid: 'sub-9f8e7d6c-0001',
      surveyId: washSurvey.id,
      ver: 2,
      hhId: insertedHouseholds[0].id,
      enumId: enum1Id,
      daysAgo: 4,
      durationSec: 260,
      lat: 16.9062,
      lng: 78.9324,
      acc: 8.4,
      completion: 100,
      quality: 98,
      status: 'verified',
      conflictReason: null,
      answers: [
        { key: 'primary_water_source', label: 'Primary Drinking Water Source', val: 'Community Borehole' },
        { key: 'collection_time_mins', label: 'Round-Trip Water Collection Time (minutes)', val: '25' },
        { key: 'treats_drinking_water', label: 'Does the household treat drinking water before consumption?', val: 'Yes' },
        { key: 'treatment_methods', label: 'Water Treatment Methods Used', val: 'Boiling, Ceramic / Sand Filter' },
        { key: 'sanitation_type', label: 'Household Sanitation Facility', val: 'Private Flush Latrine' },
        { key: 'monthly_water_cost', label: 'Monthly Household Water Expenditure (INR)', val: '180' },
      ],
    },
    {
      uuid: 'sub-9f8e7d6c-0002',
      surveyId: washSurvey.id,
      ver: 2,
      hhId: insertedHouseholds[1].id,
      enumId: enum1Id,
      daysAgo: 3,
      durationSec: 310,
      lat: 16.6978,
      lng: 78.9212,
      acc: 6.2,
      completion: 100,
      quality: 96,
      status: 'verified',
      conflictReason: null,
      answers: [
        { key: 'primary_water_source', label: 'Primary Drinking Water Source', val: 'Piped into dwelling' },
        { key: 'collection_time_mins', label: 'Round-Trip Water Collection Time (minutes)', val: '5' },
        { key: 'treats_drinking_water', label: 'Does the household treat drinking water before consumption?', val: 'No' },
        { key: 'sanitation_type', label: 'Household Sanitation Facility', val: 'Ventilated Pit Latrine' },
        { key: 'monthly_water_cost', label: 'Monthly Household Water Expenditure (INR)', val: '250' },
      ],
    },
    {
      uuid: 'sub-9f8e7d6c-0003',
      surveyId: washSurvey.id,
      ver: 2,
      hhId: insertedHouseholds[3].id,
      enumId: enum2Id,
      daysAgo: 2,
      durationSec: 11,
      lat: 17.7812,
      lng: 79.5691,
      acc: 9.5,
      completion: 85,
      quality: 62,
      status: 'flagged',
      conflictReason: null,
      answers: [
        { key: 'primary_water_source', label: 'Primary Drinking Water Source', val: 'Surface Water / Pond' },
        { key: 'collection_time_mins', label: 'Round-Trip Water Collection Time (minutes)', val: '420' },
        { key: 'treats_drinking_water', label: 'Does the household treat drinking water before consumption?', val: 'Yes' },
        { key: 'sanitation_type', label: 'Household Sanitation Facility', val: 'No Facility' },
      ],
      flag: {
        flagType: 'suspicious_speed',
        severity: 'high',
        description: 'Survey completed in 11 seconds with out-of-range collection time (420 mins > max 300 mins).',
      },
    },
    {
      uuid: 'sub-9f8e7d6c-0004',
      surveyId: nutSurvey.id,
      ver: 1,
      hhId: insertedHouseholds[2].id,
      enumId: enum1Id,
      daysAgo: 1,
      durationSec: 195,
      lat: 16.9881,
      lng: 78.8219,
      acc: 11.0,
      completion: 100,
      quality: 84,
      status: 'flagged',
      conflictReason: null,
      answers: [
        { key: 'respondent_name', label: 'Primary Caregiver Name', val: 'Saritha Reddy' },
        { key: 'children_under_five', label: 'Number of Children Under 5 Years', val: '0' },
        { key: 'immunization_card_seen', label: 'Was the Child Immunization Card Verified?', val: 'Yes' },
        { key: 'interview_date', label: 'Date of Household Visit', val: '2026-11-21' },
      ],
      flag: {
        flagType: 'inconsistent_answer',
        severity: 'medium',
        description: 'Immunization card marked Verified while reported children under 5 is 0.',
      },
    },
    {
      uuid: 'sub-9f8e7d6c-0005',
      surveyId: washSurvey.id,
      ver: 1,
      hhId: insertedHouseholds[4].id,
      enumId: enum2Id,
      daysAgo: 0,
      durationSec: 215,
      lat: 17.8511,
      lng: 79.3738,
      acc: 7.1,
      completion: 90,
      quality: 78,
      status: 'conflict',
      conflictReason: 'Schema version drift: submitted offline against WASH v1 while central server is on v2 (missing mandatory sanitation_type field). Preserved immutably for supervisor resolution.',
      answers: [
        { key: 'primary_water_source', label: 'Primary Drinking Water Source', val: 'Protected Dug Well' },
        { key: 'collection_time_mins', label: 'Round-Trip Water Collection Time (minutes)', val: '35' },
        { key: 'treats_drinking_water', label: 'Does the household treat drinking water before consumption?', val: 'Yes' },
        { key: 'treatment_methods', label: 'Water Treatment Methods Used', val: 'Chlorine Tablets' },
      ],
    },
  ];

  for (const r of responseSeeds) {
    const submittedAt = new Date(now - r.daysAgo * 86400 * 1000 - 3600 * 1000);
    const startedAt = new Date(submittedAt.getTime() - r.durationSec * 1000);

    const [respRow] = await db
      .insert(surveyResponses)
      .values({
        submissionUuid: r.uuid,
        surveyId: r.surveyId,
        surveyVersionNumber: r.ver,
        householdId: r.hhId,
        enumeratorUserId: r.enumId,
        startedAt,
        submittedAt,
        syncedAt: new Date(submittedAt.getTime() + 1800 * 1000),
        gpsLatitude: r.lat,
        gpsLongitude: r.lng,
        gpsAccuracy: r.acc,
        completionPct: r.completion,
        qualityScore: r.quality,
        status: r.status,
        conflictReason: r.conflictReason,
        baseVersion: r.ver,
        payloadHash: `sha256-${r.uuid.slice(-8)}`,
      })
      .returning();

    for (const a of r.answers) {
      await db.insert(responseAnswers).values({
        responseId: respRow.id,
        questionKey: a.key,
        questionLabel: a.label,
        answerValue: a.val,
      });
    }

    if (r.flag) {
      await db.insert(dataQualityFlags).values({
        responseId: respRow.id,
        flagType: r.flag.flagType,
        severity: r.flag.severity,
        description: r.flag.description,
        resolved: false,
      });
    }

    await db.insert(syncLogs).values({
      submissionUuid: r.uuid,
      userId: r.enumId,
      operationType: 'response_sync',
      status: r.status === 'conflict' ? 'conflict' : 'success',
      httpStatus: r.status === 'conflict' ? 409 : 200,
      errorMessage: r.conflictReason,
      clientTimestamp: submittedAt,
      serverTimestamp: new Date(submittedAt.getTime() + 1800 * 1000),
    });
  }

  // Seed Enumerator Activity & Audit Logs
  await db.insert(enumeratorActivity).values([
    {
      userId: enum1Id,
      activityType: 'survey_sync',
      description: 'Synchronized 2 encrypted WASH baseline interviews from Chintapally cluster',
      gpsLatitude: 16.9062,
      gpsLongitude: 78.9324,
    },
    {
      userId: enum2Id,
      activityType: 'offline_download',
      description: 'Cached WASH-2026-01 (v2) and 6 household profiles to IndexedDB for offline fieldwork',
      gpsLatitude: 17.7812,
      gpsLongitude: 79.5691,
    },
    {
      userId: enum1Id,
      activityType: 'household_register',
      description: 'Registered household HH-NLG-003 (Saritha Reddy) with informed GPS consent',
      gpsLatitude: 16.9881,
      gpsLongitude: 78.8219,
    },
  ]);

  await db.insert(auditLogs).values([
    {
      userId: ownerUserId,
      action: 'SURVEY_PUBLISHED',
      entityType: 'survey',
      entityId: String(washSurvey.id),
      detailsJson: JSON.stringify({ code: 'WASH-2026-01', version: 2 }),
      ipAddress: '127.0.0.1',
    },
    {
      userId: res1Id,
      action: 'ASSIGNMENT_CREATED',
      entityType: 'survey_assignment',
      entityId: String(nutSurvey.id),
      detailsJson: JSON.stringify({ region: 'Nalgonda North Cluster', targetCount: 10 }),
      ipAddress: '127.0.0.1',
    },
  ]);
}
