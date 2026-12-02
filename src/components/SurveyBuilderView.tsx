import React, { useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  GripVertical,
  Eye,
  Save,
  Copy,
  History,
  ArrowUp,
  ArrowDown,
  Check,
  X,
  Archive,
} from 'lucide-react';
import { useFieldCollect } from '../context/FieldCollectContext';
import { apiRequest } from '../lib/api';
import type {
  QuestionType,
  SurveyDTO,
  SurveyQuestionDTO,
  SurveySectionDTO,
} from '../types/fieldcollect';

const QUESTION_TYPES: Array<{ value: QuestionType; label: string }> = [
  { value: 'short_text', label: 'Short Text' },
  { value: 'long_text', label: 'Long Text' },
  { value: 'number', label: 'Number' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone Number' },
  { value: 'date', label: 'Date' },
  { value: 'dropdown', label: 'Dropdown' },
  { value: 'radio', label: 'Radio Buttons' },
  { value: 'checkbox', label: 'Checkboxes' },
  { value: 'yes_no', label: 'Yes / No' },
  { value: 'image', label: 'Image Upload' },
  { value: 'gps', label: 'GPS Location' },
];

function createEmptyQuestion(index: number): SurveyQuestionDTO {
  return {
    questionKey: `q_${Date.now().toString(36)}_${index}`,
    label: 'New Survey Question',
    questionType: 'short_text',
    isRequired: false,
    minValue: null,
    maxValue: null,
    options: ['Option 1', 'Option 2'],
    conditionalRule: null,
    helpText: '',
    orderIndex: index,
  };
}

export const SurveyBuilderView: React.FC = () => {
  const { authUser, surveys, refreshAll, notify, isOnline } = useFieldCollect();

  const [selectedSurveyId, setSelectedSurveyId] = useState<number | 'new'>(
    surveys[0]?.id ?? 'new'
  );
  const [title, setTitle] = useState(surveys[0]?.title ?? 'Household Socioeconomic Assessment');
  const [code, setCode] = useState(surveys[0]?.code ?? '');
  const [description, setDescription] = useState(surveys[0]?.description ?? '');
  const [category, setCategory] = useState(surveys[0]?.category ?? 'Household Baseline');
  const [isTemplate, setIsTemplate] = useState(surveys[0]?.isTemplate ?? false);
  const [status, setStatus] = useState<'draft' | 'published' | 'archived'>(
    surveys[0]?.status ?? 'draft'
  );
  const [changeNotes, setChangeNotes] = useState('');
  const [sections, setSections] = useState<SurveySectionDTO[]>(
    surveys[0]?.sections ?? [
      {
        title: 'Section 1: Household Profile',
        description: 'Core demographic and baseline questions.',
        orderIndex: 0,
        questions: [createEmptyQuestion(0)],
      },
    ]
  );

  const [saving, setSaving] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, string>>({});
  const [dragContext, setDragContext] = useState<{ sectionIdx: number; questionIdx: number } | null>(
    null
  );

  const activeSurvey: SurveyDTO | undefined = useMemo(
    () => (typeof selectedSurveyId === 'number' ? surveys.find((s) => s.id === selectedSurveyId) : undefined),
    [surveys, selectedSurveyId]
  );

  const loadSurveyIntoEditor = (s: SurveyDTO) => {
    setSelectedSurveyId(s.id);
    setTitle(s.title);
    setCode(s.code);
    setDescription(s.description);
    setCategory(s.category);
    setIsTemplate(s.isTemplate);
    setStatus(s.status);
    setSections(JSON.parse(JSON.stringify(s.sections || [])));
    setChangeNotes('');
  };

  const startBlankSurvey = (asTemplate = false) => {
    setSelectedSurveyId('new');
    setTitle(asTemplate ? 'New Survey Template' : 'Untitled Field Survey');
    setCode('');
    setDescription('');
    setCategory('Household Baseline');
    setIsTemplate(asTemplate);
    setStatus('draft');
    setChangeNotes('Initial draft');
    setSections([
      {
        title: 'Section 1: Core Questions',
        description: '',
        orderIndex: 0,
        questions: [createEmptyQuestion(0)],
      },
    ]);
  };

  const cloneFromTemplate = (tpl: SurveyDTO) => {
    setSelectedSurveyId('new');
    setTitle(`${tpl.title.replace(/\s*\(Template\)/i, '')} — Field Wave`);
    setCode('');
    setDescription(tpl.description);
    setCategory(tpl.category);
    setIsTemplate(false);
    setStatus('draft');
    setChangeNotes(`Cloned from template ${tpl.code}`);
    setSections(JSON.parse(JSON.stringify(tpl.sections)));
    notify(`Loaded template "${tpl.title}" as a new survey draft.`, 'info');
  };

  const allQuestionsFlat = useMemo(
    () => sections.flatMap((s) => s.questions),
    [sections]
  );

  const addSection = () => {
    setSections((prev) => [
      ...prev,
      {
        title: `Section ${prev.length + 1}: Additional Module`,
        description: '',
        orderIndex: prev.length,
        questions: [createEmptyQuestion(0)],
      },
    ]);
  };

  const removeSection = (sIdx: number) => {
    if (sections.length <= 1) return;
    setSections((prev) => prev.filter((_, i) => i !== sIdx));
  };

  const moveSection = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= sections.length) return;
    setSections((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy.map((sec, idx) => ({ ...sec, orderIndex: idx }));
    });
  };

  const updateSection = (sIdx: number, patch: Partial<SurveySectionDTO>) => {
    setSections((prev) => prev.map((s, i) => (i === sIdx ? { ...s, ...patch } : s)));
  };

  const addQuestion = (sIdx: number) => {
    setSections((prev) =>
      prev.map((s, i) =>
        i === sIdx
          ? { ...s, questions: [...s.questions, createEmptyQuestion(s.questions.length)] }
          : s
      )
    );
  };

  const updateQuestion = (sIdx: number, qIdx: number, patch: Partial<SurveyQuestionDTO>) => {
    setSections((prev) =>
      prev.map((s, i) =>
        i === sIdx
          ? {
              ...s,
              questions: s.questions.map((q, j) => (j === qIdx ? { ...q, ...patch } : q)),
            }
          : s
      )
    );
  };

  const deleteQuestion = (sIdx: number, qIdx: number) => {
    setSections((prev) =>
      prev.map((s, i) =>
        i === sIdx
          ? { ...s, questions: s.questions.filter((_, j) => j !== qIdx) }
          : s
      )
    );
  };

  const duplicateQuestion = (sIdx: number, qIdx: number) => {
    setSections((prev) =>
      prev.map((s, i) => {
        if (i !== sIdx) return s;
        const source = s.questions[qIdx];
        if (!source) return s;
        const clone: SurveyQuestionDTO = {
          ...JSON.parse(JSON.stringify(source)),
          id: undefined,
          questionKey: `${source.questionKey}_copy_${Date.now().toString(36).slice(-3)}`,
          label: `${source.label} (Copy)`,
        };
        const nextQuestions = [...s.questions];
        nextQuestions.splice(qIdx + 1, 0, clone);
        return {
          ...s,
          questions: nextQuestions.map((q, idx) => ({ ...q, orderIndex: idx })),
        };
      })
    );
  };

  const moveQuestion = (sIdx: number, fromIdx: number, toIdx: number) => {
    setSections((prev) =>
      prev.map((s, i) => {
        if (i !== sIdx) return s;
        if (toIdx < 0 || toIdx >= s.questions.length) return s;
        const copy = [...s.questions];
        const [moved] = copy.splice(fromIdx, 1);
        copy.splice(toIdx, 0, moved);
        return { ...s, questions: copy.map((q, idx) => ({ ...q, orderIndex: idx })) };
      })
    );
  };

  const handleDropQuestion = (targetSectionIdx: number, targetQuestionIdx: number) => {
    if (!dragContext) return;
    const { sectionIdx, questionIdx } = dragContext;
    if (sectionIdx === targetSectionIdx && questionIdx === targetQuestionIdx) {
      setDragContext(null);
      return;
    }

    setSections((prev) => {
      const next = prev.map((s) => ({ ...s, questions: [...s.questions] }));
      const [moved] = next[sectionIdx].questions.splice(questionIdx, 1);
      next[targetSectionIdx].questions.splice(targetQuestionIdx, 0, moved);
      return next.map((s, si) => ({
        ...s,
        orderIndex: si,
        questions: s.questions.map((q, qi) => ({ ...q, orderIndex: qi })),
      }));
    });
    setDragContext(null);
  };

  const handleSaveSurvey = async (publishNow = false) => {
    if (!isOnline) {
      notify('Connect online to publish or save form definitions to the central server.', 'error');
      return;
    }
    if (!title.trim()) {
      notify('Survey title is required.', 'error');
      return;
    }
    setSaving(true);
    try {
      const finalStatus = publishNow ? 'published' : status;
      const body = {
        title: title.trim(),
        code: code.trim() || undefined,
        description: description.trim(),
        category: category.trim(),
        isTemplate,
        status: finalStatus,
        changeNotes: changeNotes.trim() || (publishNow ? 'Published updated survey schema' : 'Saved survey changes'),
        sections,
      };

      const saved =
        selectedSurveyId === 'new'
          ? await apiRequest<SurveyDTO>('/api/surveys', { method: 'POST', body })
          : await apiRequest<SurveyDTO>(`/api/surveys/${selectedSurveyId}`, { method: 'PUT', body });

      await refreshAll();
      loadSurveyIntoEditor(saved);
      notify(
        publishNow
          ? `Published "${saved.title}" (v${saved.currentVersion}) for enumerator download.`
          : `Saved "${saved.title}" (v${saved.currentVersion}).`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save survey', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveOrDelete = async () => {
    if (!activeSurvey) return;
    if (!isOnline) {
      notify('Connect online to archive or delete survey definitions.', 'error');
      return;
    }
    setArchiving(true);
    try {
      const res = await apiRequest<{ action: 'archived' | 'deleted'; id: number; code: string }>(
        `/api/surveys/${activeSurvey.id}`,
        { method: 'DELETE' }
      );
      await refreshAll();
      setConfirmDeleteOpen(false);
      if (res.action === 'deleted') {
        startBlankSurvey(false);
        notify(`Deleted draft survey ${res.code}.`, 'success');
      } else {
        setStatus('archived');
        notify(`Archived survey ${res.code} (existing responses preserved).`, 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to archive or delete survey', 'error');
    } finally {
      setArchiving(false);
    }
  };

  const isPreviewQuestionVisible = (q: SurveyQuestionDTO) => {
    if (!q.conditionalRule?.dependsOnKey) return true;
    const dep = previewAnswers[q.conditionalRule.dependsOnKey] ?? '';
    const target = q.conditionalRule.value;
    switch (q.conditionalRule.operator) {
      case 'equals':
        return dep === target;
      case 'not_equals':
        return dep !== target;
      case 'greater_than':
        return Number(dep) > Number(target);
      case 'less_than':
        return Number(dep) < Number(target);
      case 'contains':
        return dep.includes(target);
      default:
        return true;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-teal-700">Module 1 · Dynamic Form Builder</p>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">
            Survey Schema Authoring &amp; Versioning
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Create section-based questionnaires with drag-and-drop ordering, validation rules, and conditional branching.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowPreview(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <Eye className="h-3.5 w-3.5" />
            Live Preview
          </button>
          {activeSurvey && (
            <button
              type="button"
              onClick={() => setShowVersions((v) => !v)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <History className="h-3.5 w-3.5" />
              Versions ({activeSurvey.versions?.length ?? 1})
            </button>
          )}
          {activeSurvey && authUser?.role === 'admin' && (
            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
            >
              <Archive className="h-3.5 w-3.5" />
              {activeSurvey.status === 'published' || (activeSurvey.responseCount ?? 0) > 0
                ? 'Archive'
                : 'Delete'}
            </button>
          )}
          <button
            type="button"
            onClick={() => handleSaveSurvey(false)}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg border border-teal-700 bg-white px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            Save Version
          </button>
          <button
            type="button"
            onClick={() => handleSaveSurvey(true)}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Check className="h-3.5 w-3.5" />
            Publish Survey
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Sidebar: Existing Surveys & Templates */}
        <div className="lg:col-span-3 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
            <span className="text-xs font-semibold text-slate-700">Surveys &amp; Templates</span>
            <button
              type="button"
              onClick={() => startBlankSurvey(false)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              New
            </button>
          </div>
          <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
            {surveys.map((s) => {
              const active = selectedSurveyId === s.id;
              return (
                <div
                  key={s.id}
                  onClick={() => loadSurveyIntoEditor(s)}
                  className={`p-3.5 cursor-pointer transition-colors ${
                    active ? 'bg-teal-50/80' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-sm font-semibold text-slate-900 leading-snug">{s.title}</div>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500 font-mono">
                    <span>{s.code}</span>
                    <span>·</span>
                    <span>v{s.currentVersion}</span>
                    <span>·</span>
                    <span
                      className={
                        s.status === 'published'
                          ? 'text-emerald-700 font-semibold'
                          : 'text-amber-700 font-semibold'
                      }
                    >
                      {s.isTemplate ? 'Template' : s.status}
                    </span>
                  </div>
                  {s.isTemplate && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        cloneFromTemplate(s);
                      }}
                      className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                    >
                      <Copy className="h-3 w-3" />
                      Use as new survey
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <div className="p-3 border-t border-slate-200 bg-slate-50/50">
            <button
              type="button"
              onClick={() => startBlankSurvey(true)}
              className="w-full rounded-lg border border-slate-300 bg-white py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              + Create Reusable Template
            </button>
          </div>
        </div>

        {/* Right Canvas: Metadata + Drag-and-Drop Sections & Questions */}
        <div className="lg:col-span-9 space-y-6">
          {/* Version History Drawer */}
          {showVersions && activeSurvey?.versions && (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Schema Version History ({activeSurvey.code})
                </h3>
                <button
                  type="button"
                  onClick={() => setShowVersions(false)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {activeSurvey.versions.map((v) => (
                  <div key={v.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div>
                      <span className="font-mono font-semibold text-slate-900">v{v.versionNumber}</span>
                      <span className="mx-2 text-slate-300">·</span>
                      <span className="text-slate-700">{v.changeNotes}</span>
                    </div>
                    <span className="font-mono text-slate-500 shrink-0">
                      {new Date(v.publishedAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Survey Metadata Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Survey Title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  placeholder="e.g. Rural WASH & Clean Water Access Baseline"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Survey Code</label>
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  disabled={selectedSurveyId !== 'new'}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 disabled:bg-slate-50 focus:border-teal-600 focus:outline-none"
                  placeholder="Auto-generated"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'draft' | 'published' | 'archived')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white focus:border-teal-600 focus:outline-none"
                >
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isTemplate}
                    onChange={(e) => setIsTemplate(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  Save as reusable survey template
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  placeholder="Purpose and field protocol summary"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Version Change Notes
                </label>
                <input
                  type="text"
                  value={changeNotes}
                  onChange={(e) => setChangeNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  placeholder="Describe what changed in this version"
                />
              </div>
            </div>
          </div>

          {/* Sections & Drag-and-Drop Questions */}
          {sections.map((section, sIdx) => (
            <div key={sIdx} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={section.title}
                    onChange={(e) => updateSection(sIdx, { title: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
                    placeholder="Section Title"
                  />
                  <input
                    type="text"
                    value={section.description || ''}
                    onChange={(e) => updateSection(sIdx, { description: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-teal-600 focus:outline-none"
                    placeholder="Section instructions (optional)"
                  />
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => moveSection(sIdx, sIdx - 1)}
                    disabled={sIdx === 0}
                    className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                    title="Move section up"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveSection(sIdx, sIdx + 1)}
                    disabled={sIdx === sections.length - 1}
                    className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                    title="Move section down"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  {sections.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeSection(sIdx)}
                      className="text-xs font-medium text-red-700 hover:text-red-900 cursor-pointer ml-1"
                    >
                      Remove Section
                    </button>
                  )}
                </div>
              </div>

              <div className="divide-y divide-slate-200">
                {section.questions.map((q, qIdx) => {
                  const needsOptions = ['dropdown', 'radio', 'checkbox'].includes(q.questionType);
                  const needsRange = q.questionType === 'number';
                  const priorQuestions = allQuestionsFlat.filter((other) => other.questionKey !== q.questionKey);

                  return (
                    <div
                      key={`${sIdx}-${qIdx}`}
                      draggable
                      onDragStart={() => setDragContext({ sectionIdx: sIdx, questionIdx: qIdx })}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => handleDropQuestion(sIdx, qIdx)}
                      className="p-5 hover:bg-slate-50/40 transition-colors"
                    >
                      <div className="flex items-start gap-3">
                        <div className="pt-2 text-slate-400 cursor-grab" title="Drag to reorder question">
                          <GripVertical className="h-4 w-4" />
                        </div>

                        <div className="flex-1 space-y-3">
                          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                            <div className="md:col-span-5">
                              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                Question Label
                              </label>
                              <input
                                type="text"
                                value={q.label}
                                onChange={(e) => updateQuestion(sIdx, qIdx, { label: e.target.value })}
                                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                              />
                            </div>

                            <div className="md:col-span-3">
                              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                Question Type
                              </label>
                              <select
                                value={q.questionType}
                                onChange={(e) =>
                                  updateQuestion(sIdx, qIdx, {
                                    questionType: e.target.value as QuestionType,
                                  })
                                }
                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                              >
                                {QUESTION_TYPES.map((t) => (
                                  <option key={t.value} value={t.value}>
                                    {t.label}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="md:col-span-2">
                              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                Field Key
                              </label>
                              <input
                                type="text"
                                value={q.questionKey}
                                onChange={(e) =>
                                  updateQuestion(sIdx, qIdx, {
                                    questionKey: e.target.value.replace(/[^a-zA-Z0-9_]/g, '_'),
                                  })
                                }
                                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
                              />
                            </div>

                            <div className="md:col-span-2 flex items-end justify-between pb-1.5">
                              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={q.isRequired}
                                  onChange={(e) =>
                                    updateQuestion(sIdx, qIdx, { isRequired: e.target.checked })
                                  }
                                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                                />
                                Required
                              </label>
                            </div>
                          </div>

                          {/* Validation, Options & Conditional Logic Row */}
                          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1">
                            {needsRange && (
                              <>
                                <div className="md:col-span-2">
                                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                    Min Value
                                  </label>
                                  <input
                                    type="number"
                                    value={q.minValue ?? ''}
                                    onChange={(e) =>
                                      updateQuestion(sIdx, qIdx, {
                                        minValue: e.target.value === '' ? null : Number(e.target.value),
                                      })
                                    }
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                                  />
                                </div>
                                <div className="md:col-span-2">
                                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                    Max Value
                                  </label>
                                  <input
                                    type="number"
                                    value={q.maxValue ?? ''}
                                    onChange={(e) =>
                                      updateQuestion(sIdx, qIdx, {
                                        maxValue: e.target.value === '' ? null : Number(e.target.value),
                                      })
                                    }
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                                  />
                                </div>
                              </>
                            )}

                            {needsOptions && (
                              <div className="md:col-span-6">
                                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                  Options (comma-separated)
                                </label>
                                <input
                                  type="text"
                                  value={(q.options || []).join(', ')}
                                  onChange={(e) =>
                                    updateQuestion(sIdx, qIdx, {
                                      options: e.target.value
                                        .split(',')
                                        .map((x) => x.trim())
                                        .filter(Boolean),
                                    })
                                  }
                                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                                  placeholder="Option A, Option B, Option C"
                                />
                              </div>
                            )}

                            {/* Conditional Visibility */}
                            <div className={needsOptions || needsRange ? 'md:col-span-6' : 'md:col-span-8'}>
                              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                Conditional Logic (show only if...)
                              </label>
                              <div className="flex flex-wrap items-center gap-2">
                                <select
                                  value={q.conditionalRule?.dependsOnKey || ''}
                                  onChange={(e) =>
                                    updateQuestion(sIdx, qIdx, {
                                      conditionalRule: e.target.value
                                        ? {
                                            dependsOnKey: e.target.value,
                                            operator: q.conditionalRule?.operator || 'equals',
                                            value: q.conditionalRule?.value || '',
                                          }
                                        : null,
                                    })
                                  }
                                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700"
                                >
                                  <option value="">Always visible</option>
                                  {priorQuestions.map((pq) => (
                                    <option key={pq.questionKey} value={pq.questionKey}>
                                      If {pq.questionKey}
                                    </option>
                                  ))}
                                </select>

                                {q.conditionalRule && (
                                  <>
                                    <select
                                      value={q.conditionalRule.operator}
                                      onChange={(e) =>
                                        updateQuestion(sIdx, qIdx, {
                                          conditionalRule: {
                                            ...q.conditionalRule!,
                                            operator: e.target.value as NonNullable<
                                              SurveyQuestionDTO['conditionalRule']
                                            >['operator'],
                                          },
                                        })
                                      }
                                      className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700"
                                    >
                                      <option value="equals">equals</option>
                                      <option value="not_equals">not equals</option>
                                      <option value="greater_than">&gt;</option>
                                      <option value="less_than">&lt;</option>
                                      <option value="contains">contains</option>
                                    </select>
                                    <input
                                      type="text"
                                      value={q.conditionalRule.value}
                                      onChange={(e) =>
                                        updateQuestion(sIdx, qIdx, {
                                          conditionalRule: {
                                            ...q.conditionalRule!,
                                            value: e.target.value,
                                          },
                                        })
                                      }
                                      placeholder="Expected value (e.g. Yes)"
                                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs w-36"
                                    />
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="md:col-span-4">
                              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                Enumerator Help Hint
                              </label>
                              <input
                                type="text"
                                value={q.helpText || ''}
                                onChange={(e) => updateQuestion(sIdx, qIdx, { helpText: e.target.value })}
                                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                                placeholder="Optional guidance for field staff"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col gap-1 pt-1">
                          <button
                            type="button"
                            onClick={() => moveQuestion(sIdx, qIdx, qIdx - 1)}
                            disabled={qIdx === 0}
                            className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                            title="Move up"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveQuestion(sIdx, qIdx, qIdx + 1)}
                            disabled={qIdx === section.questions.length - 1}
                            className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                            title="Move down"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => duplicateQuestion(sIdx, qIdx)}
                            className="p-1 text-slate-400 hover:text-teal-700 cursor-pointer"
                            title="Duplicate question"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteQuestion(sIdx, qIdx)}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            title="Delete question"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="px-5 py-3 bg-slate-50/60 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => addQuestion(sIdx)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Question to Section
                </button>
              </div>
            </div>
          ))}

          <button
            type="button"
            onClick={addSection}
            className="w-full rounded-xl border border-dashed border-slate-300 bg-white py-3.5 text-xs font-semibold text-slate-700 hover:border-teal-600 hover:text-teal-800 transition-colors cursor-pointer"
          >
            + Add New Survey Section
          </button>
        </div>
      </div>

      {/* Interactive Live Preview Modal */}
      {showPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Interactive Form Preview — {title}
                </h3>
                <p className="text-xs text-slate-500">
                  Test conditional questions and input constraints before publishing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPreview(false)}
                className="p-1.5 text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              {sections.map((sec, si) => (
                <div key={si} className="space-y-4">
                  <div className="border-b border-slate-200 pb-2">
                    <h4 className="font-display text-sm font-bold text-slate-900">{sec.title}</h4>
                    {sec.description && <p className="text-xs text-slate-500 mt-0.5">{sec.description}</p>}
                  </div>
                  {sec.questions.map((q) => {
                    if (!isPreviewQuestionVisible(q)) return null;
                    const val = previewAnswers[q.questionKey] || '';
                    return (
                      <div key={q.questionKey} className="space-y-1.5">
                        <label className="block text-sm font-medium text-slate-800">
                          {q.label} {q.isRequired && <span className="text-red-600">*</span>}
                        </label>
                        {q.helpText && <p className="text-xs text-slate-500">{q.helpText}</p>}

                        {q.questionType === 'yes_no' ? (
                          <div className="flex gap-3">
                            {['Yes', 'No'].map((opt) => (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => setPreviewAnswers((p) => ({ ...p, [q.questionKey]: opt }))}
                                className={`px-4 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                                  val === opt
                                    ? 'border-teal-700 bg-teal-700 text-white'
                                    : 'border-slate-300 bg-white text-slate-700'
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
                              setPreviewAnswers((p) => ({ ...p, [q.questionKey]: e.target.value }))
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                          >
                            <option value="">Select an option...</option>
                            {(q.options || []).map((o) => (
                              <option key={o} value={o}>
                                {o}
                              </option>
                            ))}
                          </select>
                        ) : q.questionType === 'radio' ? (
                          <div className="space-y-1.5">
                            {(q.options || []).map((o) => (
                              <label key={o} className="flex items-center gap-2 text-sm text-slate-700">
                                <input
                                  type="radio"
                                  name={`prev-${q.questionKey}`}
                                  checked={val === o}
                                  onChange={() =>
                                    setPreviewAnswers((p) => ({ ...p, [q.questionKey]: o }))
                                  }
                                />
                                {o}
                              </label>
                            ))}
                          </div>
                        ) : q.questionType === 'checkbox' ? (
                          <div className="space-y-1.5">
                            {(q.options || []).map((o) => {
                              const selected = val.split(', ').filter(Boolean);
                              const checked = selected.includes(o);
                              return (
                                <label key={o} className="flex items-center gap-2 text-sm text-slate-700">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      const next = checked
                                        ? selected.filter((x) => x !== o)
                                        : [...selected, o];
                                      setPreviewAnswers((p) => ({
                                        ...p,
                                        [q.questionKey]: next.join(', '),
                                      }));
                                    }}
                                  />
                                  {o}
                                </label>
                              );
                            })}
                          </div>
                        ) : q.questionType === 'long_text' ? (
                          <textarea
                            rows={2}
                            value={val}
                            onChange={(e) =>
                              setPreviewAnswers((p) => ({ ...p, [q.questionKey]: e.target.value }))
                            }
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                          />
                        ) : (
                          <input
                            type={
                              q.questionType === 'number'
                                ? 'number'
                                : q.questionType === 'date'
                                ? 'date'
                                : q.questionType === 'email'
                                ? 'email'
                                : 'text'
                            }
                            min={q.minValue ?? undefined}
                            max={q.maxValue ?? undefined}
                            value={val}
                            onChange={(e) =>
                              setPreviewAnswers((p) => ({ ...p, [q.questionKey]: e.target.value }))
                            }
                            placeholder={
                              q.questionType === 'gps'
                                ? 'GPS coordinates captured in Offline Collection'
                                : q.questionType === 'image'
                                ? 'Photo attachment captured in Offline Collection'
                                : ''
                            }
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setShowPreview(false)}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Archive / Delete Confirmation Modal */}
      {confirmDeleteOpen && activeSurvey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">
                {activeSurvey.status === 'published' || (activeSurvey.responseCount ?? 0) > 0
                  ? 'Archive Survey Instrument'
                  : 'Delete Draft Survey'}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-6 text-sm text-slate-600 space-y-2">
              <p>
                {activeSurvey.status === 'published' || (activeSurvey.responseCount ?? 0) > 0 ? (
                  <>
                    Archiving <strong className="text-slate-900">{activeSurvey.title}</strong> ({activeSurvey.code}) removes it from active field dispatch while preserving all{' '}
                    <span className="font-mono font-semibold">{activeSurvey.responseCount ?? 0}</span> existing submission(s) and schema history.
                  </>
                ) : (
                  <>
                    Permanently delete draft survey <strong className="text-slate-900">{activeSurvey.title}</strong> ({activeSurvey.code})? This action cannot be undone.
                  </>
                )}
              </p>
            </div>
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={archiving}
                onClick={handleArchiveOrDelete}
                className="rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer"
              >
                {archiving
                  ? 'Processing...'
                  : activeSurvey.status === 'published' || (activeSurvey.responseCount ?? 0) > 0
                  ? 'Confirm Archive'
                  : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
