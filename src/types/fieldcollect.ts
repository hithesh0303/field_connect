export type UserRole = 'admin' | 'enumerator' | 'researcher';

export type QuestionType =
  | 'short_text'
  | 'long_text'
  | 'number'
  | 'email'
  | 'phone'
  | 'date'
  | 'dropdown'
  | 'radio'
  | 'checkbox'
  | 'yes_no'
  | 'image'
  | 'gps';

export interface ConditionalRule {
  dependsOnKey: string;
  operator: 'equals' | 'not_equals' | 'greater_than' | 'less_than' | 'contains';
  value: string;
}

export interface SurveyQuestionDTO {
  id?: number;
  questionKey: string;
  label: string;
  questionType: QuestionType;
  isRequired: boolean;
  minValue?: number | null;
  maxValue?: number | null;
  options?: string[];
  conditionalRule?: ConditionalRule | null;
  helpText?: string;
  orderIndex: number;
}

export interface SurveySectionDTO {
  id?: number;
  title: string;
  description?: string;
  orderIndex: number;
  questions: SurveyQuestionDTO[];
}

export interface SurveyVersionSummary {
  id: number;
  versionNumber: number;
  changeNotes: string;
  publishedAt: string;
}

export interface SurveyDTO {
  id: number;
  code: string;
  title: string;
  description: string;
  category: string;
  isTemplate: boolean;
  status: 'draft' | 'published' | 'archived';
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
  sections: SurveySectionDTO[];
  versions?: SurveyVersionSummary[];
  responseCount?: number;
  assignmentCount?: number;
}

export interface HouseholdMemberDTO {
  id?: number;
  fullName: string;
  relationship: string;
  age?: number | null;
  gender?: string;
  educationLevel?: string;
}

export interface HouseholdDTO {
  id: number;
  householdCode: string;
  clientUuid: string;
  headName: string;
  phone: string;
  villageOrWard: string;
  district: string;
  addressNotes: string;
  memberCount: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
  consentRecorded?: boolean;
  members: HouseholdMemberDTO[];
  responseCount?: number;
}

export interface AssignmentDTO {
  id: number;
  surveyId: number;
  surveyTitle: string;
  surveyCode: string;
  enumeratorUserId: number;
  enumeratorName: string;
  enumeratorEmail: string;
  targetRegion: string;
  targetCount: number;
  completedCount: number;
  dueDate: string;
  status: 'assigned' | 'in_progress' | 'completed';
  createdAt: string;
}

export interface ResponseAnswerDTO {
  questionKey: string;
  questionLabel: string;
  answerValue: string;
  attachmentDataUrl?: string | null;
}

export interface QualityFlagDTO {
  id: number;
  responseId: number;
  submissionUuid?: string;
  surveyTitle?: string;
  householdCode?: string;
  enumeratorName?: string;
  flagType: string;
  severity: 'low' | 'medium' | 'high';
  description: string;
  resolved: boolean;
  resolvedAt?: string | null;
  createdAt: string;
}

export interface SurveyResponseDTO {
  id: number;
  submissionUuid: string;
  surveyId: number;
  surveyTitle: string;
  surveyVersionNumber: number;
  householdId: number | null;
  householdCode: string;
  householdHead: string;
  villageOrWard: string;
  district: string;
  enumeratorUserId: number;
  enumeratorName: string;
  startedAt: string;
  submittedAt: string;
  syncedAt: string;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  gpsAccuracy: number | null;
  completionPct: number;
  qualityScore: number;
  status: 'synced' | 'flagged' | 'conflict' | 'verified';
  conflictReason: string | null;
  baseVersion: number;
  payloadHash: string;
  answers: ResponseAnswerDTO[];
  flags: QualityFlagDTO[];
}

export interface SyncLogDTO {
  id: number;
  submissionUuid: string;
  userId: number | null;
  userName: string;
  operationType: string;
  status: string;
  httpStatus: number;
  errorMessage: string | null;
  clientTimestamp: string;
  serverTimestamp: string;
}

export interface TeamMemberDTO {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: UserRole;
  phone: string;
  organization: string;
  isActive: boolean;
  createdAt: string;
  employeeCode?: string;
  assignedRegion?: string;
  gpsConsentGranted?: boolean;
  lastSyncAt?: string | null;
  enumeratorStatus?: string;
  completedSurveys?: number;
  flaggedSurveys?: number;
  avgQualityScore?: number;
}

export interface ActivityDTO {
  id: number;
  userId: number;
  userName: string;
  activityType: string;
  description: string;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  createdAt: string;
}

export interface AuthUserDTO {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: UserRole;
  organization: string;
  canSwitchDemoRole: boolean;
}

export interface AuditLogDTO {
  id: number;
  userName: string;
  action: string;
  entityType: string;
  entityId: string;
  detailsJson: string;
  createdAt: string;
}

export interface AnalyticsOverviewDTO {
  kpis: {
    totalHouseholds: number;
    completedSurveys: number;
    pendingAssignments: number;
    activeEnumerators: number;
    openQualityFlags: number;
    activeConflicts: number;
    avgQualityScore: number;
  };
  dailyTrends: Array<{ date: string; submissions: number; verified: number; flagged: number }>;
  monthlyTrends: Array<{ month: string; submissions: number; verified: number; flagged: number }>;
  enumeratorPerformance: Array<{
    name: string;
    completed: number;
    target: number;
    avgQuality: number;
    flagged: number;
  }>;
  surveyBreakdown: Array<{
    title: string;
    code: string;
    responses: number;
    avgCompletion: number;
  }>;
  mapPoints: Array<{
    householdId: number;
    householdCode: string;
    headName: string;
    villageOrWard: string;
    district: string;
    memberCount: number;
    latitude: number;
    longitude: number;
    accuracyMeters: number | null;
    responseCount: number;
    latestStatus: string;
  }>;
}
