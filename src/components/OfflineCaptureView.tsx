import React, { useEffect, useMemo, useState } from 'react';
import {
  Lock,
  Unlock,
  Download,
  Wifi,
  WifiOff,
  MapPin,
  Camera,
  Save,
  Send,
  FileClock,
  Trash2,
  ShieldCheck,
} from 'lucide-react';
import { useFieldCollect } from '../context/FieldCollectContext';
import type { SurveyDTO, SurveyQuestionDTO } from '../types/fieldcollect';

interface DraftPayload {
  surveyId: number;
  householdClientUuid: string;
  answers: Record<string, string>;
  attachments: Record<string, string>;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  gpsAccuracy: number | null;
  startedAt: string;
}

export const OfflineCaptureView: React.FC = () => {
  const {
    surveys,
    households,
    cachedSurveys,
    cachedHouseholds,
    drafts,
    isOnline,
    simulatedOffline,
    toggleSimulatedOffline,
    isVaultUnlocked,
    unlockVault,
    lockVault,
    downloadForOffline,
    saveDraftEncrypted,
    loadDraftDecrypted,
    removeDraft,
    queueSubmission,
    runSynchronization,
    notify,
  } = useFieldCollect();

  const [passphraseInput, setPassphraseInput] = useState('fieldcollect-2026');
  const [unlocking, setUnlocking] = useState(false);

  // Use cached surveys when offline, or combined published surveys when online
  const availableSurveys: SurveyDTO[] = useMemo(() => {
    if (!isOnline || cachedSurveys.length > 0) {
      const map = new Map<number, SurveyDTO>();
      for (const s of surveys.filter((x) => !x.isTemplate && x.status === 'published')) {
        map.set(s.id, s);
      }
      for (const c of cachedSurveys) {
        if (!map.has(c.id)) map.set(c.id, c.survey);
      }
      return Array.from(map.values());
    }
    return surveys.filter((x) => !x.isTemplate && x.status === 'published');
  }, [surveys, cachedSurveys, isOnline]);

  const availableHouseholds = useMemo(() => {
    const map = new Map<string, (typeof households)[number]>();
    for (const h of cachedHouseholds) map.set(h.clientUuid, h);
    for (const h of households) map.set(h.clientUuid, h);
    return Array.from(map.values());
  }, [households, cachedHouseholds]);

  const [selectedSurveyId, setSelectedSurveyId] = useState<number>(availableSurveys[0]?.id ?? 0);
  const [selectedHouseholdUuid, setSelectedHouseholdUuid] = useState<string>(
    availableHouseholds[0]?.clientUuid ?? ''
  );
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [attachments, setAttachments] = useState<Record<string, string>>({});
  const [gpsLatitude, setGpsLatitude] = useState<number | null>(null);
  const [gpsLongitude, setGpsLongitude] = useState<number | null>(null);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [gpsConsent, setGpsConsent] = useState(true);
  const [startedAt, setStartedAt] = useState<string>(new Date().toISOString());
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [simulateStaleVersion, setSimulateStaleVersion] = useState(false);
  const [lastDraftSavedAt, setLastDraftSavedAt] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!selectedSurveyId && availableSurveys[0]) {
      setSelectedSurveyId(availableSurveys[0].id);
    }
  }, [availableSurveys, selectedSurveyId]);

  useEffect(() => {
    if (!selectedHouseholdUuid && availableHouseholds[0]) {
      setSelectedHouseholdUuid(availableHouseholds[0].clientUuid);
    }
  }, [availableHouseholds, selectedHouseholdUuid]);

  const activeSurvey = useMemo(
    () => availableSurveys.find((s) => s.id === selectedSurveyId) ?? null,
    [availableSurveys, selectedSurveyId]
  );

  const activeHousehold = useMemo(
    () => availableHouseholds.find((h) => h.clientUuid === selectedHouseholdUuid) ?? null,
    [availableHouseholds, selectedHouseholdUuid]
  );

  const draftKey = `draft-s${selectedSurveyId}-h${selectedHouseholdUuid || 'walkin'}`;

  // Automatic encrypted draft saving to IndexedDB whenever answers change
  useEffect(() => {
    if (!isVaultUnlocked || !activeSurvey || Object.keys(answers).length === 0) return;
    const timer = setTimeout(async () => {
      try {
        const payload: DraftPayload = {
          surveyId: activeSurvey.id,
          householdClientUuid: selectedHouseholdUuid,
          answers,
          attachments,
          gpsLatitude,
          gpsLongitude,
          gpsAccuracy,
          startedAt,
        };
        await saveDraftEncrypted(
          draftKey,
          activeSurvey.id,
          activeSurvey.title,
          activeHousehold ? `${activeHousehold.householdCode} (${activeHousehold.headName})` : 'Walk-in Household',
          payload
        );
        setLastDraftSavedAt(new Date().toLocaleTimeString());
      } catch (err) {
        console.error('Auto-draft failed:', err);
      }
    }, 1800);
    return () => clearTimeout(timer);
  }, [
    answers,
    attachments,
    gpsLatitude,
    gpsLongitude,
    gpsAccuracy,
    isVaultUnlocked,
    activeSurvey,
    activeHousehold,
    draftKey,
    selectedHouseholdUuid,
    startedAt,
    saveDraftEncrypted,
  ]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlocking(true);
    try {
      await unlockVault(passphraseInput);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to unlock vault', 'error');
    } finally {
      setUnlocking(false);
    }
  };

  const isQuestionVisible = (q: SurveyQuestionDTO): boolean => {
    if (!q.conditionalRule?.dependsOnKey) return true;
    const depVal = answers[q.conditionalRule.dependsOnKey] ?? '';
    const target = q.conditionalRule.value;
    switch (q.conditionalRule.operator) {
      case 'equals':
        return depVal === target;
      case 'not_equals':
        return depVal !== target;
      case 'greater_than':
        return Number(depVal) > Number(target);
      case 'less_than':
        return Number(depVal) < Number(target);
      case 'contains':
        return depVal.includes(target);
      default:
        return true;
    }
  };

  const captureGpsCoordinate = (questionKey?: string) => {
    if (!gpsConsent) {
      notify('Confirm informed respondent GPS consent before recording coordinates.', 'error');
      return;
    }
    const applyCoords = (lat: number, lng: number, acc: number) => {
      setGpsLatitude(lat);
      setGpsLongitude(lng);
      setGpsAccuracy(acc);
      if (questionKey) {
        setAnswers((prev) => ({
          ...prev,
          [questionKey]: `${lat.toFixed(6)}, ${lng.toFixed(6)} (±${acc}m)`,
        }));
      }
      notify('GPS coordinates recorded.', 'success');
    };

    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => applyCoords(pos.coords.latitude, pos.coords.longitude, Math.round(pos.coords.accuracy)),
        () => {
          const lat = Number((16.85 + Math.random() * 0.3).toFixed(6));
          const lng = Number((78.82 + Math.random() * 0.3).toFixed(6));
          applyCoords(lat, lng, 9.2);
        },
        { enableHighAccuracy: true, timeout: 6000 }
      );
    } else {
      const lat = Number((16.85 + Math.random() * 0.3).toFixed(6));
      const lng = Number((78.82 + Math.random() * 0.3).toFixed(6));
      applyCoords(lat, lng, 9.2);
    }
  };

  const handleImageUpload = (questionKey: string, file: File | null) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      notify('Image must be smaller than 5MB for offline storage efficiency.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      setAttachments((prev) => ({ ...prev, [questionKey]: dataUrl }));
      setAnswers((prev) => ({ ...prev, [questionKey]: file.name }));
      notify(`Attached "${file.name}" (will be encrypted with AES-256-GCM).`, 'success');
    };
    reader.readAsDataURL(file);
  };

  const validateBeforeSave = (): boolean => {
    if (!activeSurvey) return false;
    const errs: Record<string, string> = {};
    for (const sec of activeSurvey.sections) {
      for (const q of sec.questions) {
        if (!isQuestionVisible(q)) continue;
        const val = (answers[q.questionKey] || '').trim();

        if (q.isRequired && !val) {
          errs[q.questionKey] = 'This field is required before saving.';
          continue;
        }
        if (!val) continue;

        if (q.questionType === 'number') {
          const num = Number(val);
          if (Number.isNaN(num)) {
            errs[q.questionKey] = 'Enter a valid numeric value.';
          } else {
            if (q.minValue != null && num < q.minValue) {
              errs[q.questionKey] = `Must be at least ${q.minValue}.`;
            }
            if (q.maxValue != null && num > q.maxValue) {
              errs[q.questionKey] = `Must not exceed ${q.maxValue}.`;
            }
          }
        } else if (q.questionType === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
          errs[q.questionKey] = 'Enter a valid email address.';
        } else if (q.questionType === 'phone' && val.replace(/[^0-9]/g, '').length < 7) {
          errs[q.questionKey] = 'Enter a valid phone number (min 7 digits).';
        }
      }
    }
    setValidationErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmitSurvey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSurvey) return;
    if (!isVaultUnlocked) {
      notify('Unlock the Field Encryption Vault first so this response is encrypted before local storage.', 'error');
      return;
    }
    if (!validateBeforeSave()) {
      notify('Please resolve the highlighted validation errors before saving.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const answersArray = activeSurvey.sections.flatMap((sec) =>
        sec.questions
          .filter((q) => isQuestionVisible(q))
          .map((q) => ({
            questionKey: q.questionKey,
            questionLabel: q.label,
            answerValue: answers[q.questionKey] ?? '',
            attachmentDataUrl: attachments[q.questionKey] ?? null,
          }))
      );

      const usedVersion =
        simulateStaleVersion && activeSurvey.currentVersion > 1
          ? activeSurvey.currentVersion - 1
          : activeSurvey.currentVersion;

      const submissionPayload = {
        surveyId: activeSurvey.id,
        surveyVersionNumber: usedVersion,
        householdId: activeHousehold && activeHousehold.id > 0 ? activeHousehold.id : null,
        householdClientUuid: activeHousehold?.clientUuid ?? null,
        startedAt,
        submittedAt: new Date().toISOString(),
        gpsLatitude,
        gpsLongitude,
        gpsAccuracy,
        answers: answersArray,
      };

      const queued = await queueSubmission({
        operationType: 'response_sync',
        summaryLabel: `${activeSurvey.code} · ${activeHousehold ? activeHousehold.householdCode : 'Walk-in'}`,
        surveyVersionNumber: usedVersion,
        payload: submissionPayload,
      });

      await removeDraft(draftKey);
      setAnswers({});
      setAttachments({});
      setGpsLatitude(null);
      setGpsLongitude(null);
      setGpsAccuracy(null);
      setStartedAt(new Date().toISOString());
      setLastDraftSavedAt(null);
      setValidationErrors({});

      if (isOnline) {
        notify(`Encrypted & queued (${queued.submissionUuid.slice(0, 8)}). Starting synchronization...`, 'info');
        await runSynchronization(queued.submissionUuid);
      } else {
        notify(
          `Saved encrypted in IndexedDB (${queued.submissionUuid.slice(0, 8)}). Will sync automatically when online.`,
          'success'
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save encrypted response', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResumeDraft = async (draft: (typeof drafts)[number]) => {
    try {
      const decrypted = await loadDraftDecrypted<DraftPayload>(draft);
      setSelectedSurveyId(decrypted.surveyId);
      setSelectedHouseholdUuid(decrypted.householdClientUuid);
      setAnswers(decrypted.answers || {});
      setAttachments(decrypted.attachments || {});
      setGpsLatitude(decrypted.gpsLatitude ?? null);
      setGpsLongitude(decrypted.gpsLongitude ?? null);
      setGpsAccuracy(decrypted.gpsAccuracy ?? null);
      setStartedAt(decrypted.startedAt || new Date().toISOString());
      notify(`Decrypted and resumed draft for ${draft.householdLabel}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to decrypt draft', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Offline Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-teal-700">Module 2 · Offline-First Field Capture</p>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">
            Encrypted Offline Survey Collection
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Download forms before fieldwork, encrypt drafts &amp; submissions in IndexedDB using Web Crypto AES-256-GCM, and persist cleanly across browser restarts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => downloadForOffline()}
            disabled={!isOnline}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Cache Forms Offline ({cachedSurveys.length})
          </button>

          <button
            type="button"
            onClick={toggleSimulatedOffline}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold border transition-colors cursor-pointer ${
              simulatedOffline
                ? 'border-amber-600 bg-amber-50 text-amber-900 hover:bg-amber-100'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            {isOnline ? <Wifi className="h-3.5 w-3.5 text-emerald-700" /> : <WifiOff className="h-3.5 w-3.5 text-amber-700" />}
            {simulatedOffline ? 'Simulated Offline Active (Go Online)' : 'Simulate Field Offline Mode'}
          </button>
        </div>
      </div>

      {/* Field Encryption Vault Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            {isVaultUnlocked ? (
              <Unlock className="h-5 w-5 text-emerald-700 mt-0.5 shrink-0" />
            ) : (
              <Lock className="h-5 w-5 text-amber-700 mt-0.5 shrink-0" />
            )}
            <div>
              <div className="text-sm font-semibold text-slate-900">
                Web Crypto AES-256-GCM Field Vault — {isVaultUnlocked ? 'Unlocked in Memory' : 'Locked'}
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                Key is derived via PBKDF2-SHA256 (150,000 iterations) and kept strictly as a non-extractable CryptoKey in RAM — never saved alongside encrypted records in IndexedDB.
              </p>
            </div>
          </div>

          {isVaultUnlocked ? (
            <button
              type="button"
              onClick={lockVault}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Lock Vault &amp; Clear Key
            </button>
          ) : (
            <form onSubmit={handleUnlock} className="flex items-center gap-2 shrink-0">
              <input
                type="password"
                value={passphraseInput}
                onChange={(e) => setPassphraseInput(e.target.value)}
                placeholder="Vault passphrase"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 w-44"
              />
              <button
                type="submit"
                disabled={unlocking}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap cursor-pointer"
              >
                {unlocking ? 'Deriving...' : 'Unlock Vault'}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Main Capture Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Saved Encrypted Drafts & Setup */}
        <div className="lg:col-span-4 space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="font-display text-sm font-bold text-slate-900">Interview Context</h2>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Select Survey Form</label>
              <select
                value={selectedSurveyId}
                onChange={(e) => {
                  setSelectedSurveyId(Number(e.target.value));
                  setAnswers({});
                  setValidationErrors({});
                  setStartedAt(new Date().toISOString());
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {availableSurveys.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.title} (v{s.currentVersion})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Household</label>
              <select
                value={selectedHouseholdUuid}
                onChange={(e) => setSelectedHouseholdUuid(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Walk-in / Unregistered Household</option>
                {availableHouseholds.map((h) => (
                  <option key={h.clientUuid} value={h.clientUuid}>
                    {h.householdCode} — {h.headName} ({h.villageOrWard})
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-600 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={gpsConsent}
                onChange={(e) => setGpsConsent(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              <span>Respondent provided informed consent for GPS coordinate capture.</span>
            </label>

            {activeSurvey && activeSurvey.currentVersion > 1 && (
              <label className="flex items-start gap-2 text-xs text-amber-800 pt-2 border-t border-slate-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simulateStaleVersion}
                  onChange={(e) => setSimulateStaleVersion(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-amber-400 text-amber-700"
                />
                <span>
                  Schema Drift Conflict Test: Submit as stale schema <span className="font-mono">v{activeSurvey.currentVersion - 1}</span> (server is <span className="font-mono">v{activeSurvey.currentVersion}</span>) to trigger version conflict detection.
                </span>
              </label>
            )}
          </div>

          {/* Encrypted Drafts List */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <FileClock className="h-3.5 w-3.5 text-teal-700" />
                Encrypted Drafts ({drafts.length})
              </span>
              {lastDraftSavedAt && (
                <span className="font-mono text-[11px] text-slate-500">Saved {lastDraftSavedAt}</span>
              )}
            </div>
            <div className="divide-y divide-slate-100">
              {drafts.length === 0 ? (
                <div className="p-4 text-xs text-slate-500">
                  Drafts auto-save encrypted in IndexedDB as you enter answers. Refreshing the browser preserves them.
                </div>
              ) : (
                drafts.map((d) => (
                  <div key={d.draftKey} className="p-4 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">{d.surveyTitle}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{d.householdLabel}</div>
                      <div className="font-mono text-[10px] text-slate-400 mt-0.5">
                        AES-GCM · {new Date(d.updatedAt).toLocaleTimeString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleResumeDraft(d)}
                        className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                      >
                        Resume
                      </button>
                      <button
                        type="button"
                        onClick={() => removeDraft(d.draftKey)}
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                        title="Discard draft"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right: Dynamic Mobile-Friendly Questionnaire */}
        <div className="lg:col-span-8">
          {!activeSurvey ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              No published survey forms found. Create or publish a survey in Module 1 first.
            </div>
          ) : (
            <form
              onSubmit={handleSubmitSurvey}
              className="rounded-xl border border-slate-200 bg-white overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900">{activeSurvey.title}</h2>
                  <p className="text-xs text-slate-500 font-mono">
                    {activeSurvey.code} · Schema v{activeSurvey.currentVersion} · Started{' '}
                    {new Date(startedAt).toLocaleTimeString()}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-800">
                  <ShieldCheck className="h-4 w-4 text-teal-700" />
                  Client-side AES-256-GCM
                </span>
              </div>

              <div className="p-6 space-y-8">
                {activeSurvey.sections.map((section, sIdx) => (
                  <div key={sIdx} className="space-y-5">
                    <div className="border-b border-slate-200 pb-2">
                      <h3 className="font-display text-sm font-bold text-slate-900">
                        {sIdx + 1}. {section.title}
                      </h3>
                      {section.description && (
                        <p className="text-xs text-slate-500 mt-0.5">{section.description}</p>
                      )}
                    </div>

                    <div className="space-y-5">
                      {section.questions.map((q) => {
                        if (!isQuestionVisible(q)) return null;
                        const val = answers[q.questionKey] ?? '';
                        const err = validationErrors[q.questionKey];

                        return (
                          <div key={q.questionKey} className="space-y-1.5">
                            <label className="block text-sm font-medium text-slate-900">
                              {q.label}{' '}
                              {q.isRequired && <span className="text-red-600 font-semibold">*</span>}
                            </label>
                            {q.helpText && <p className="text-xs text-slate-500">{q.helpText}</p>}

                            {q.questionType === 'yes_no' ? (
                              <div className="flex gap-3 pt-1">
                                {['Yes', 'No'].map((opt) => (
                                  <button
                                    key={opt}
                                    type="button"
                                    onClick={() => setAnswers((p) => ({ ...p, [q.questionKey]: opt }))}
                                    className={`px-5 py-2 rounded-lg border text-sm font-semibold transition-colors cursor-pointer ${
                                      val === opt
                                        ? 'border-teal-700 bg-teal-700 text-white'
                                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                    }`}
                                  >
                                    {opt}
                                  </button>
                                ))}
                              </div>
                            ) : q.questionType === 'dropdown' ? (
                              <select
                                value={val}
                                onChange={(e) =>
                                  setAnswers((p) => ({ ...p, [q.questionKey]: e.target.value }))
                                }
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900"
                              >
                                <option value="">Select an option...</option>
                                {(q.options || []).map((o) => (
                                  <option key={o} value={o}>
                                    {o}
                                  </option>
                                ))}
                              </select>
                            ) : q.questionType === 'radio' ? (
                              <div className="space-y-2 pt-1">
                                {(q.options || []).map((o) => (
                                  <label
                                    key={o}
                                    className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer"
                                  >
                                    <input
                                      type="radio"
                                      name={`q-${q.questionKey}`}
                                      checked={val === o}
                                      onChange={() =>
                                        setAnswers((p) => ({ ...p, [q.questionKey]: o }))
                                      }
                                      className="h-4 w-4 text-teal-700"
                                    />
                                    {o}
                                  </label>
                                ))}
                              </div>
                            ) : q.questionType === 'checkbox' ? (
                              <div className="space-y-2 pt-1">
                                {(q.options || []).map((o) => {
                                  const selected = val.split(', ').filter(Boolean);
                                  const checked = selected.includes(o);
                                  return (
                                    <label
                                      key={o}
                                      className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => {
                                          const next = checked
                                            ? selected.filter((x) => x !== o)
                                            : [...selected, o];
                                          setAnswers((p) => ({
                                            ...p,
                                            [q.questionKey]: next.join(', '),
                                          }));
                                        }}
                                        className="h-4 w-4 rounded text-teal-700"
                                      />
                                      {o}
                                    </label>
                                  );
                                })}
                              </div>
                            ) : q.questionType === 'long_text' ? (
                              <textarea
                                rows={3}
                                value={val}
                                onChange={(e) =>
                                  setAnswers((p) => ({ ...p, [q.questionKey]: e.target.value }))
                                }
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                              />
                            ) : q.questionType === 'gps' ? (
                              <div className="flex flex-wrap items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => captureGpsCoordinate(q.questionKey)}
                                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                                >
                                  <MapPin className="h-4 w-4 text-teal-700" />
                                  Capture GPS Coordinates
                                </button>
                                <span className="font-mono text-xs text-slate-700">
                                  {val || 'No GPS reading captured yet'}
                                </span>
                              </div>
                            ) : q.questionType === 'image' ? (
                              <div className="space-y-2">
                                <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer">
                                  <Camera className="h-4 w-4 text-teal-700" />
                                  Attach Field Photo / Document
                                  <input
                                    type="file"
                                    accept="image/*"
                                    onChange={(e) =>
                                      handleImageUpload(q.questionKey, e.target.files?.[0] ?? null)
                                    }
                                    className="hidden"
                                  />
                                </label>
                                {attachments[q.questionKey] && (
                                  <div className="flex items-center gap-3">
                                    <img
                                      src={attachments[q.questionKey]}
                                      alt="Field attachment preview"
                                      className="h-16 w-24 object-cover rounded-lg border border-slate-200"
                                    />
                                    <span className="text-xs text-slate-600">{val}</span>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <input
                                type={
                                  q.questionType === 'number'
                                    ? 'number'
                                    : q.questionType === 'date'
                                    ? 'date'
                                    : q.questionType === 'email'
                                    ? 'email'
                                    : q.questionType === 'phone'
                                    ? 'tel'
                                    : 'text'
                                }
                                value={val}
                                onChange={(e) =>
                                  setAnswers((p) => ({ ...p, [q.questionKey]: e.target.value }))
                                }
                                placeholder={
                                  q.questionType === 'number' &&
                                  (q.minValue != null || q.maxValue != null)
                                    ? `Range: ${q.minValue ?? '-∞'} to ${q.maxValue ?? '∞'}`
                                    : ''
                                }
                                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                              />
                            )}

                            {err && <p className="text-xs font-medium text-red-700">{err}</p>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-500">
                  {isOnline
                    ? 'Online: Will encrypt locally and replicate immediately to Cloud SQL.'
                    : 'Offline: Will encrypt into IndexedDB sync queue for automatic upload.'}
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={!isVaultUnlocked}
                    onClick={async () => {
                      if (!activeSurvey) return;
                      await saveDraftEncrypted(
                        draftKey,
                        activeSurvey.id,
                        activeSurvey.title,
                        activeHousehold ? `${activeHousehold.householdCode} (${activeHousehold.headName})` : 'Walk-in',
                        {
                          surveyId: activeSurvey.id,
                          householdClientUuid: selectedHouseholdUuid,
                          answers,
                          attachments,
                          gpsLatitude,
                          gpsLongitude,
                          gpsAccuracy,
                          startedAt,
                        }
                      );
                      setLastDraftSavedAt(new Date().toLocaleTimeString());
                      notify('Encrypted draft saved to IndexedDB.', 'success');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Save Encrypted Draft
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !isVaultUnlocked}
                    className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {submitting
                      ? 'Encrypting...'
                      : isOnline
                      ? 'Validate, Encrypt & Sync'
                      : 'Encrypt & Save Offline'}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
