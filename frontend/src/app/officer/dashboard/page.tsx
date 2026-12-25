'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import {
  AlertTriangle, CheckCircle2, ClipboardCheck, ClipboardList,
  ExternalLink, Loader2, MapPin, RotateCcw, Search, Wrench,
} from 'lucide-react';
import { api, tokenStorage, getMediaUrl, getDirectStaticUrl } from '@/lib/api';
import { shrinkPhoto } from '@/lib/media';
import { useComplaintDetail, useComplaintList } from '@/lib/useComplaints';
import { toast } from 'sonner';
import {
  AppHeader, Badge, BeforeAfter, Card, Disclosure, EmptyState, EvidenceBadge, Field,
  Lightbox, ListSkeleton, LoadMore, Modal, Notice, Photo, PriorityBadge, SectionTitle, SlaMeter, StatCard,
  StatusBadge, Tabs, btn, cx, formatDate, formatDateTime, inputClass, labelClass, languageName,
} from '@/components/ui';

// Leaflet touches `window`, so the map is loaded on the client only.
const MapComponent = dynamic(() => import('@/components/MapComponent'), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-slate-100 text-sm text-slate-500 dark:bg-slate-800 dark:text-slate-400">
      Loading map…
    </div>
  )
});

type LightboxImage = { url: string; title: string; subtitle?: string };

function cleanVerificationDetails(details?: string | null): string {
  if (!details) return '';
  return details
    .replace(/ℹ️\s*Photo lacks EXIF GPS metadata[^.]*\.?/gi, '')
    .replace(/ℹ️\s*EXIF timestamp missing[^.]*\.?/gi, '')
    .replace(/EXIF GPS metadata missing[^.]*\.?/gi, '')
    .replace(/EXIF timestamp missing[^.]*\.?/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function reportersLabel(count?: number) {
  const n = count || 1;
  return `${n} ${n === 1 ? 'person' : 'people'}`;
}

/** Labelled group of photos, used when a task has more than one photo per side. */
function PhotoGroup({
  label, images, empty, caption, onOpen,
}: {
  label: string; images: any[]; empty: string;
  caption?: (img: any) => string | undefined;
  onOpen: (img: LightboxImage) => void;
}) {
  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
      {images.length === 0 ? (
        <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-slate-300 px-3 text-center text-xs text-slate-500 dark:border-slate-700">
          {empty}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {images.map((img: any) => (
            <figure key={img.id} className="min-w-0">
              <Photo
                url={img.image_url}
                alt={label}
                onClick={() => onOpen({ url: img.image_url, title: label, subtitle: caption?.(img) })}
                className="aspect-square w-full rounded-lg border border-slate-200 bg-slate-100 object-cover dark:border-slate-800 dark:bg-slate-800"
              />
              {caption?.(img) && (
                <figcaption className="mt-1 text-xs text-slate-500 dark:text-slate-400">{caption(img)}</figcaption>
              )}
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}

export default function OfficerDashboard() {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);

  // Dashboard stats
  const [stats, setStats] = useState<any>({
    total_assigned: 0,
    pending: 0,
    accepted: 0,
    in_progress: 0,
    resolved: 0,
    closed: 0
  });

  const list = useComplaintList(!!user);
  const { selected: selectedComplaint, open: openDetail } = useComplaintDetail();
  const detailRef = useRef<HTMLElement>(null);

  // Resolution form states
  const [isResolveModalOpen, setIsResolveModalOpen] = useState(false);
  const [resolutionRemarks, setResolutionRemarks] = useState('');
  const [resolutionImage, setResolutionImage] = useState<File | null>(null);
  const [isResolving, setIsResolving] = useState(false);
  const [showOriginalText, setShowOriginalText] = useState(false);

  // Action state loader
  const [isTransitioning, setIsTransitioning] = useState(false);

  // How long similar complaints have taken
  const [delayRisk, setDelayRisk] = useState<any>(null);

  // Full-size photo viewer
  const [lightboxImage, setLightboxImage] = useState<LightboxImage | null>(null);

  const isOpen = selectedComplaint && !['Resolved', 'Closed'].includes(selectedComplaint.status);
  useEffect(() => {
    setShowOriginalText(false);
    setDelayRisk(null);
    if (!isOpen) return;
    let cancelled = false;
    api.estimateResolutionRisk({
      category: selectedComplaint.category_name,
      ward: selectedComplaint.location_address,
      priority: selectedComplaint.priority,
    }).then((risk) => { if (!cancelled) setDelayRisk(risk); }).catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedComplaint?.id, isOpen]);

  const loadStats = () => {
    api.getDashboardStats('officer').then(setStats).catch((err) => console.error(err));
  };
  const refresh = () => { loadStats(); list.reload(); };

  const showComplaint = (id: number, preview?: any) => {
    if (window.innerWidth < 1024) setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
    openDetail(id, preview);
  };

  // Load user session
  useEffect(() => {
    let cancelled = false;
    tokenStorage.ensureSession("Officer").then((userInfo) => {
      if (cancelled) return;
      if (!userInfo) {
        toast.error("Please sign in to continue.");
        router.push("/login");
      } else {
        setUser(userInfo);
        loadStats();
      }
    });
    return () => { cancelled = true; };
  }, []);

  const handleLogout = () => {
    tokenStorage.clearToken();
    toast.success("Logged out successfully");
    router.push("/login");
  };

  const handleTransitionStatus = async (id: number, nextStatus: string) => {
    setIsTransitioning(true);
    const remarks = `Officer ${user?.name} marked complaint status as '${nextStatus}'.`;
    try {
      const res = await api.updateComplaintStatus(id, nextStatus, remarks);
      toast.success(nextStatus === 'Accepted' ? 'Task accepted.' : 'Work started.');
      openDetail(res.id, res);
      refresh();
    } catch (err: any) {
      toast.error(err.message || "Failed to update complaint status.");
    } finally {
      setIsTransitioning(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) setResolutionImage(await shrinkPhoto(file));
  };

  const handleResolveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRemarks = resolutionRemarks.trim();
    if (cleanRemarks.length < 15) {
      toast.error("Descriptive remediation notes are mandatory (minimum 15 characters) explaining the actual action taken.");
      return;
    }

    const placeholders = [
      'done', 'fixed', 'ok', 'test', 'resolved', 'completed', 'work done',
      'solved', 'fine', 'closed', 'na', 'n/a', 'done done', 'sorted', 'repaired', 'no issue', 'all good'
    ];
    const norm = cleanRemarks.toLowerCase().replace(/[^\w\s]/g, '').trim();
    const words = norm.split(/\s+/).filter(Boolean);
    if (placeholders.includes(norm) || words.length < 2 || new Set(words).size < 2 || /^(.)\1+$/.test(norm)) {
      toast.error("Please explain the actual remediation action taken. Generic placeholders or meaningless notes are rejected.");
      return;
    }

    if (!resolutionImage) {
      toast.error("After-resolution photo proof is mandatory before a complaint can be marked Resolved.");
      return;
    }

    if (resolutionImage.size < 2048) {
      toast.error("Resolution proof image file is empty or too small (< 2KB). Please upload a valid, clear photograph.");
      return;
    }

    setIsResolving(true);
    const formData = new FormData();
    formData.append("remarks", cleanRemarks);
    formData.append("file", resolutionImage);

    try {
      const res = await api.resolveComplaint(selectedComplaint.id, formData);
      toast.success(`Complaint #${selectedComplaint.id} is resolved. The citizen has been asked to confirm.`);

      setIsResolveModalOpen(false);
      setResolutionRemarks('');
      setResolutionImage(null);
      openDetail(res.id, res);
      refresh();
    } catch (err: any) {
      toast.error(err.message || "Failed to resolve complaint.");
    } finally {
      setIsResolving(false);
    }
  };

  const tabs = [
    { id: 'all', label: 'All', count: list.counts.all ?? 0 },
    { id: 'new', label: 'New', count: list.counts.new ?? 0 },
    { id: 'active', label: 'Active', count: list.counts.active ?? 0 },
    { id: 'reopened', label: 'Reopened', count: list.counts.reopened ?? 0 },
    { id: 'completed', label: 'Completed', count: list.counts.completed ?? 0 },
  ];

  const remarksLength = resolutionRemarks.trim().length;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 dark:bg-slate-950">
      <AppHeader portal="Officer workspace" userName={user?.name} onLogout={handleLogout} onOpenComplaint={showComplaint} />

      <div className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 md:px-6">
        {/* Summary */}
        <section className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
          <StatCard label="Assigned to you" value={stats.total_assigned} />
          <StatCard label="Waiting for you to accept" value={stats.pending} tone="blue" />
          <StatCard
            label="In progress"
            value={(stats.accepted || 0) + (stats.in_progress || 0)}
            tone="violet"
            hint={`${stats.accepted || 0} accepted, ${stats.in_progress || 0} being worked on`}
          />
          <StatCard
            label="Completed"
            value={(stats.resolved || 0) + (stats.closed || 0)}
            tone="green"
            hint={`${stats.resolved || 0} resolved, ${stats.closed || 0} closed`}
          />
          <StatCard
            label="Past deadline"
            value={stats.sla_breached || 0}
            tone={(stats.sla_breached || 0) > 0 ? 'red' : 'neutral'}
            hint={`${stats.sla_warning || 0} close to deadline`}
          />
        </section>

        <main className="grid grid-cols-1 gap-6 lg:grid-cols-5">
          {/* Task list */}
          <section className="space-y-3 lg:col-span-2">
            <SectionTitle hint="Nearest deadline first">Your tasks</SectionTitle>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={list.search}
                onChange={(e) => list.setSearch(e.target.value)}
                placeholder="Search by number, category, place or words"
                aria-label="Search your tasks"
                className={cx(inputClass, 'pl-9')}
              />
            </div>
            <Card>
              <div className="px-2 pt-1">
                <Tabs tabs={tabs} value={list.tab} onChange={list.setTab} />
              </div>
              <div className="max-h-[720px] overflow-y-auto">
                {list.error && !list.items.length ? (
                  <EmptyState title="Your tasks could not be loaded" hint={list.error} action={<button onClick={list.reload} className={btn.secondary}>Try again</button>} />
                ) : list.loading && !list.items.length ? (
                  <ListSkeleton />
                ) : list.items.length === 0 ? (
                  <EmptyState
                    icon={<ClipboardList className="h-9 w-9" />}
                    title="No tasks here"
                    hint={list.search ? 'Try another word.' : 'Complaints assigned to you will appear in this list.'}
                  />
                ) : (
                  <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                    {list.items.map((c: any) => {
                      const selected = selectedComplaint?.id === c.id;
                      const breached = c.sla_summary?.is_breached || c.sla_status === 'Breached';
                      const sla = c.sla_summary || (c.sla_status ? { sla_status: c.sla_status } : null);
                      return (
                        <li key={c.id}>
                          <div
                            role="button"
                            tabIndex={0}
                            aria-pressed={selected}
                            onClick={() => showComplaint(c.id, c)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                showComplaint(c.id, c);
                              }
                            }}
                            className={cx(
                              'cursor-pointer space-y-2 border-l-2 px-4 py-3 outline-none transition focus-visible:bg-slate-50 dark:focus-visible:bg-slate-800/60',
                              selected
                                ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/30'
                                : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60',
                            )}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <p className="min-w-0 truncate text-sm font-semibold text-slate-900 dark:text-white">
                                <span className="mr-1.5 font-normal tabular-nums text-slate-500 dark:text-slate-400">#{c.id}</span>
                                {c.category_name}
                              </p>
                              <StatusBadge status={c.status} />
                            </div>
                            <p className="truncate text-sm text-slate-600 dark:text-slate-400">
                              {c.description || 'Translation unavailable'}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <PriorityBadge priority={c.priority} />
                              {!breached && c.sla_summary?.predictive_early_warning ? (
                                <Badge tone="amber">May miss deadline</Badge>
                              ) : (c.impact_count || 1) > 1 ? (
                                <Badge>{c.impact_count} reports</Badge>
                              ) : null}
                            </div>
                            <SlaMeter sla={sla} status={c.status} compact />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <LoadMore list={list} />
              </div>
            </Card>
          </section>

          {/* Selected task */}
          <section ref={detailRef} className="scroll-mt-20 space-y-3 lg:col-span-3">
            <SectionTitle>Task details</SectionTitle>

            {selectedComplaint ? (() => {
              const sla = selectedComplaint.sla_summary;
              const isActualBreach = sla?.is_breached || selectedComplaint.sla_status === 'Breached';
              const isResolved = selectedComplaint.status === 'Resolved' || selectedComplaint.status === 'Closed';
              const priority = selectedComplaint.priority;
              const responseTarget = sla?.response_sla_duration_str
                || (priority === 'Critical' ? '2h' : priority === 'High' ? '4h' : priority === 'Medium' ? '8h' : '24h');
              const responseState = sla?.response_time_remaining_str || sla?.response_sla_status || 'Pending';
              const resolutionTarget = sla?.sla_duration_str
                || (priority === 'Critical' ? '24h' : priority === 'High' ? '48h' : priority === 'Medium' ? '72h' : '120h');
              const resolutionState = isActualBreach
                ? 'Deadline passed'
                : isResolved
                ? sla?.resolution_sla_status || 'Resolved within SLA'
                : sla?.time_remaining_str || 'On track';

              const images: any[] = selectedComplaint.images || [];
              const citizenImages = images.filter((img: any) => img.image_type !== 'Resolution');
              const resolutionImages = images.filter((img: any) => img.image_type === 'Resolution');
              const citizenCaption = (img: any) => (img.is_verified ? 'Verified' : 'Under review');

              const language = languageName(selectedComplaint.detected_language || selectedComplaint.language);
              const originalText = selectedComplaint.original_description || selectedComplaint.description;
              const evidence = selectedComplaint.evidence_check;
              const evidenceDetails = cleanVerificationDetails(evidence?.verification_details);
              const meterSla = sla || (selectedComplaint.sla_status ? { sla_status: selectedComplaint.sla_status } : null);

              return (
                <Card className="space-y-5 p-5">
                  {/* Title and primary action */}
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-xs tabular-nums text-slate-500 dark:text-slate-400">Complaint #{selectedComplaint.id}</p>
                      <h3 className="mt-0.5 text-xl font-semibold text-slate-900 dark:text-white">{selectedComplaint.category_name}</h3>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={selectedComplaint.status} />
                        <EvidenceBadge check={evidence} />
                      </div>
                    </div>

                    <div className="flex shrink-0 gap-2">
                      {selectedComplaint.status === "Registered" && (
                        <button
                          onClick={() => handleTransitionStatus(selectedComplaint.id, "Accepted")}
                          disabled={isTransitioning}
                          className={btn.primary}
                        >
                          {isTransitioning ? <Loader2 className="h-4 w-4 animate-spin" /> : <ClipboardCheck className="h-4 w-4" />}
                          Accept task
                        </button>
                      )}
                      {selectedComplaint.status === "Accepted" && (
                        <button
                          onClick={() => handleTransitionStatus(selectedComplaint.id, "In Progress")}
                          disabled={isTransitioning}
                          className={btn.primary}
                        >
                          {isTransitioning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wrench className="h-4 w-4" />}
                          Start work
                        </button>
                      )}
                      {(selectedComplaint.status === "In Progress" || selectedComplaint.status === "Reopened") && (
                        <button onClick={() => setIsResolveModalOpen(true)} className={btn.success}>
                          <CheckCircle2 className="h-4 w-4" />
                          {selectedComplaint.status === 'Reopened' ? 'Resubmit resolution' : 'Mark as resolved'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* The single most important alert */}
                  {isActualBreach && !isResolved ? (
                    <Notice
                      tone="red"
                      icon={<AlertTriangle className="h-4 w-4" />}
                      title={sla?.time_remaining_str
                        ? `Deadline missed: ${sla.time_remaining_str}`
                        : 'The deadline for this complaint has passed'}
                    >
                      {sla?.escalation_level
                        ? `${(sla.escalation_stage || '').replace(/^Level \d+: /, '')}. Please resolve it as soon as possible.`
                        : 'Resolve it as soon as possible.'}
                    </Notice>
                  ) : isOpen && sla?.predictive_early_warning ? (
                    <Notice tone="amber" icon={<AlertTriangle className="h-4 w-4" />} title="This one may miss its deadline">
                      {sla.predictive_message}. {sla.time_remaining_str}.
                    </Notice>
                  ) : null}

                  {selectedComplaint.status === 'Reopened' && selectedComplaint.citizen_feedback_remarks && (
                    <div className="flex items-start gap-3 rounded-lg border border-slate-200 px-3.5 py-3 dark:border-slate-800">
                      <RotateCcw className="mt-0.5 h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-white">Reopened by the citizen</p>
                        <p className="mt-0.5 whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">
                          “{selectedComplaint.citizen_feedback_remarks}”
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Key facts */}
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
                    <div className="col-span-2 sm:col-span-4">
                      <Field label="Location">
                        <span className="flex items-start gap-1.5">
                          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                          <span>{selectedComplaint.location_address || 'Coordinates only'}</span>
                        </span>
                      </Field>
                    </div>
                    <Field label="Reported on">{formatDate(selectedComplaint.created_at)}</Field>
                    <Field label="Reported by">{selectedComplaint.citizen_name || 'Citizen'}</Field>
                    <Field label="Priority"><PriorityBadge priority={priority} /></Field>
                    <Field label="Reporters">{reportersLabel(selectedComplaint.impact_count)}</Field>
                  </dl>

                  {meterSla && <SlaMeter sla={meterSla} status={selectedComplaint.status} />}

                  {/* Complaint text */}
                  <div className="space-y-2 border-t border-slate-200 pt-5 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-3">
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-white">What was reported</h4>
                      <button
                        type="button"
                        onClick={() => setShowOriginalText((v) => !v)}
                        aria-expanded={showOriginalText}
                        className="cursor-pointer text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                      >
                        {showOriginalText ? 'Hide original text' : `Show original text${language ? ` (${language})` : ''}`}
                      </button>
                    </div>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                      {selectedComplaint.description || 'Translation unavailable'}
                    </p>
                    {showOriginalText && (
                      <div className="rounded-lg bg-slate-50 px-3.5 py-3 dark:bg-slate-800/60">
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          As written by the citizen{language ? ` · ${language}` : ''}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                          {originalText}
                        </p>
                      </div>
                    )}
                  </div>

                  {!selectedComplaint.images ? <ListSkeleton rows={3} /> : <>
                  {/* Voice note */}
                  {selectedComplaint.audio_url && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                          Voice note
                          {selectedComplaint.detected_language && (
                            <span className="ml-1.5 text-xs font-normal text-slate-500 dark:text-slate-400">
                              {language}
                            </span>
                          )}
                        </h4>
                        <a
                          href={getMediaUrl(selectedComplaint.audio_url)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                        >
                          Open in new tab <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                      <audio
                        key={`audio-${selectedComplaint.id}-${selectedComplaint.audio_url}`}
                        src={getMediaUrl(selectedComplaint.audio_url)}
                        controls
                        preload="metadata"
                        className="h-10 w-full"
                        onError={(e: any) => {
                          const target = e.currentTarget;
                          if (!target.dataset.tried) {
                            target.dataset.tried = '1';
                            target.src = getDirectStaticUrl(selectedComplaint.audio_url);
                            target.load();
                          }
                        }}
                      >
                        Your browser does not support audio playback.
                      </audio>
                    </div>
                  )}

                  {/* Photos */}
                  <div className="space-y-2">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Photos</h4>
                    {citizenImages.length <= 1 && resolutionImages.length <= 1 ? (
                      <BeforeAfter
                        before={citizenImages[0]?.image_url}
                        after={resolutionImages[0]?.image_url}
                        onOpen={setLightboxImage}
                      />
                    ) : (
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <PhotoGroup
                          label="Before — reported"
                          images={citizenImages}
                          empty="No photo submitted"
                          caption={citizenCaption}
                          onOpen={setLightboxImage}
                        />
                        <PhotoGroup
                          label="After — officer’s work"
                          images={resolutionImages}
                          empty="No proof photo attached"
                          onOpen={setLightboxImage}
                        />
                      </div>
                    )}
                    {resolutionImages.length === 0 && !isResolved && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Your proof photo will appear here once you mark the task as resolved.
                      </p>
                    )}
                  </div>

                  {/* Map */}
                  <div className="space-y-2">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Location on map</h4>
                    <div className="relative flex h-64 flex-col overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
                      <MapComponent
                        center={[selectedComplaint.location_latitude, selectedComplaint.location_longitude]}
                        zoom={15}
                        markers={[{
                          id: selectedComplaint.id,
                          latitude: selectedComplaint.location_latitude,
                          longitude: selectedComplaint.location_longitude,
                          title: selectedComplaint.description,
                          status: selectedComplaint.status,
                          category: selectedComplaint.category_name,
                          impact_count: selectedComplaint.impact_count || 1,
                          priority: selectedComplaint.priority,
                          location_address: selectedComplaint.location_address
                        }]}
                        interactive={false}
                      />
                    </div>
                  </div>

                  {/* Secondary detail */}
                  <div className="space-y-2">
                    <Disclosure title="Deadlines and escalation" summary={resolutionState}>
                      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                        <Field label={`Time to respond (target ${responseTarget})`}>
                          <span className={cx(sla?.response_is_breached && 'text-red-600 dark:text-red-400')}>
                            {responseState}
                          </span>
                        </Field>
                        <Field label={`Time to resolve (target ${resolutionTarget})`}>
                          <span className={cx(isActualBreach && 'text-red-600 dark:text-red-400')}>
                            {resolutionState}
                          </span>
                        </Field>
                        {sla?.sla_deadline && (
                          <Field label="Resolution due">{formatDateTime(sla.sla_deadline)}</Field>
                        )}
                                                {isActualBreach && sla?.escalation_level ? (
                          <Field label="Escalation">
                            {sla.escalation_stage}
                          </Field>
                        ) : null}
                      </dl>
                    </Disclosure>

                    {isOpen && delayRisk && (
                      <Disclosure title="Similar past complaints" summary={`${delayRisk.long_delay_pct}% took over 30 days`}>
                        <ul className="list-disc space-y-0.5 pl-5 text-sm text-slate-700 dark:text-slate-300">
                          {delayRisk.reasons.map((reason: string) => <li key={reason}>{reason}</li>)}
                        </ul>
                        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                          From public BBMP records. This does not change the deadline of this complaint.
                        </p>
                      </Disclosure>
                    )}

                    {evidence && (
                      <Disclosure
                        title="Evidence check"
                        summary={`Trust score ${Math.round(evidence.trust_score || 0)}%`}
                      >
                        <div className="space-y-3">
                          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-3">
                            <Field label="Outcome"><EvidenceBadge check={evidence} /></Field>
                            <Field label="Trust score">{Math.round(evidence.trust_score || 0)}%</Field>
                            {evidence.image_verification_result && (
                              <Field label="Photo check">{evidence.image_verification_result}</Field>
                            )}
                            {citizenImages.length > 0 && (
                              <Field label="Citizen photos verified">
                                {citizenImages.filter((img: any) => img.is_verified).length} of {citizenImages.length}
                              </Field>
                            )}
                          </dl>
                          {evidenceDetails && (
                            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">{evidenceDetails}</p>
                          )}
                        </div>
                      </Disclosure>
                    )}

                  </div>
                  </>}
                </Card>
              );
            })() : (
              <Card>
                <EmptyState
                  icon={<ClipboardCheck className="h-10 w-10" />}
                  title="Select a task"
                  hint="Choose a complaint from the list to see its details and take action."
                />
              </Card>
            )}
          </section>
        </main>
      </div>

      {/* Resolve task */}
      <Modal
        open={isResolveModalOpen}
        onClose={() => setIsResolveModalOpen(false)}
        title={selectedComplaint?.status === 'Reopened' ? 'Resubmit resolution' : 'Mark as resolved'}
        subtitle={selectedComplaint ? `Complaint #${selectedComplaint.id} · ${selectedComplaint.category_name}` : undefined}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setIsResolveModalOpen(false)} className={btn.secondary}>
              Cancel
            </button>
            <button type="submit" form="resolve-form" disabled={isResolving} className={btn.success}>
              {isResolving && <Loader2 className="h-4 w-4 animate-spin" />}
              {isResolving ? 'Submitting…' : 'Submit resolution'}
            </button>
          </div>
        }
      >
        <form id="resolve-form" onSubmit={handleResolveSubmit} className="space-y-5">
          <div>
            <label htmlFor="resolve-remarks" className={labelClass}>What did you do to fix it?</label>
            <textarea
              id="resolve-remarks"
              rows={4}
              required
              value={resolutionRemarks}
              onChange={(e) => setResolutionRemarks(e.target.value)}
              placeholder="For example: cleared the garbage pile and disinfected the area with bleaching powder."
              className={inputClass}
            ></textarea>
            <div className="mt-1.5 flex items-start justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span>Describe the actual work done. Notes like “done” or “fixed” are not accepted.</span>
              <span className={cx('shrink-0 tabular-nums', remarksLength >= 15 && 'text-emerald-600 dark:text-emerald-400')}>
                {remarksLength} / 15 minimum
              </span>
            </div>
          </div>

          <div>
            <label htmlFor="resolve-photo" className={labelClass}>Upload proof photo</label>
            <input
              id="resolve-photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              required
              onChange={handleFileChange}
              className={cx(
                inputClass,
                'cursor-pointer file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-sm file:font-medium file:text-slate-700 dark:file:bg-slate-800 dark:file:text-slate-200',
              )}
            />
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {resolutionImage
                ? `Selected: ${resolutionImage.name} (${Math.round(resolutionImage.size / 1024)} KB)`
                : 'A clear photo of the site after the work, in JPEG, PNG or WebP. Required.'}
            </p>
          </div>
        </form>
      </Modal>

      <Lightbox image={lightboxImage} onClose={() => setLightboxImage(null)} />
    </div>
  );
}
