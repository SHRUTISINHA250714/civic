'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import {
  AlertTriangle, Check, CheckCircle2, ImagePlus, Inbox, Loader2, MapPin, Mic,
  Navigation, Plus, Search, Square, Star, ThumbsDown, ThumbsUp, Users, Volume2,
} from 'lucide-react';
import { api, tokenStorage, getMediaUrl } from '@/lib/api';
import { recorderOptions, recordingFile, shrinkPhoto } from '@/lib/media';
import { useComplaintDetail, useComplaintList } from '@/lib/useComplaints';
import { useLang } from '@/lib/i18n';
import { toast } from 'sonner';
import {
  AppHeader, BeforeAfter, Card, Disclosure, EmptyState, EvidenceBadge, Field, Lightbox,
  ListSkeleton, LoadMore, Modal, Notice, Photo, PriorityBadge, SectionTitle, SlaMeter, StatCard, StatusBadge,
  btn, cx, evidenceDecision, formatDate, formatDateTime, inputClass, labelClass, languageName,
} from '@/components/ui';

function MapLoading() {
  const { t } = useLang();
  return (
    <div className="flex h-full w-full items-center justify-center rounded-xl bg-slate-100 text-sm text-slate-500 dark:bg-slate-800">
      {t('Loading map')}
    </div>
  );
}

const MapComponent = dynamic(() => import('@/components/MapComponent'), {
  ssr: false,
  loading: MapLoading,
});

const BENGALURU: [number, number] = [12.971598, 77.594562];
const MAX_RECORDING_SECONDS = 120;

function StarPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} onClick={() => onChange(n)} type="button" aria-label={`${n} star${n > 1 ? 's' : ''}`} className="cursor-pointer">
          <Star className={cx('h-6 w-6', n <= value ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-600')} />
        </button>
      ))}
    </div>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex gap-0.5" aria-label={`${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={cx('h-3.5 w-3.5', n <= value ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-600')} />
      ))}
    </span>
  );
}

function cleanVerificationDetails(details?: string | null): string {
  if (!details) return '';
  return details
    .replace(/ℹ️\s*Photo lacks EXIF GPS metadata[^.]*\.?/gi, '')
    .replace(/ℹ️\s*EXIF timestamp missing[^.]*\.?/gi, '')
    .replace(/EXIF GPS metadata missing[^.]*\.?/gi, '')
    .replace(/EXIF timestamp missing[^.]*\.?/gi, '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const STAGES = ['Reported', 'Verified', 'Assigned', 'In progress', 'Fix submitted', 'Closed'];

function stageIndex(status: string, evidenceCheck?: any) {
  switch (status) {
    case 'Registered':
      return (evidenceCheck?.verification_decision === 'VERIFIED' || evidenceCheck?.trust_score >= 50) ? 1 : 0;
    case 'Accepted': return 2;
    case 'In Progress': return 3;
    case 'Reopened': return 3;
    case 'Resolved': return 4;
    case 'Closed': return 5;
    default: return 0;
  }
}

/** Six-stage progress line. Labels collapse to the current stage on small screens. */
function ProgressSteps({ status, evidenceCheck }: { status: string; evidenceCheck?: any }) {
  const { t } = useLang();
  const current = stageIndex(status, evidenceCheck);
  return (
    <div>
      <ol className="flex items-center">
        {STAGES.map((label, i) => (
          <li key={label} className={cx('flex items-center', i < STAGES.length - 1 && 'flex-1')}>
            <span
              className={cx(
                'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-medium',
                i < current && 'bg-blue-600 text-white',
                i === current && 'bg-blue-600 text-white ring-4 ring-blue-100 dark:ring-blue-950',
                i > current && 'border border-slate-300 text-slate-400 dark:border-slate-700',
              )}
            >
              {i < current ? <Check className="h-3.5 w-3.5" /> : i + 1}
            </span>
            {i < STAGES.length - 1 && (
              <span className={cx('mx-1 h-0.5 flex-1 rounded', i < current ? 'bg-blue-600' : 'bg-slate-200 dark:bg-slate-700')} />
            )}
          </li>
        ))}
      </ol>
      <div className="mt-2 hidden grid-cols-6 text-xs text-slate-500 dark:text-slate-400 sm:grid">
        {STAGES.map((label, i) => (
          <span
            key={label}
            className={cx(
              i === 0 ? 'text-left' : i === STAGES.length - 1 ? 'text-right' : 'text-center',
              i === current && 'font-medium text-slate-900 dark:text-white',
            )}
          >
            {t(label)}
          </span>
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-600 dark:text-slate-300 sm:hidden">
        {t('Step {n} of {total}:', { n: current + 1, total: STAGES.length })} <span className="font-medium">{t(STAGES[current])}</span>
      </p>
    </div>
  );
}

export default function CitizenDashboard() {
  const router = useRouter();
  const { t, lang } = useLang();
  const [user, setUser] = useState<any>(null);
  const [emailToConfirm, setEmailToConfirm] = useState<string | null>(null);

  const [stats, setStats] = useState<any>({
    total_complaints: 0, active_complaints: 0,
    resolved_complaints: 0, closed_complaints: 0,
    pending_complaints: 0, reopened_complaints: 0,
  });
  const list = useComplaintList(!!user);
  const { selected: selectedComplaint, loading: detailLoading, open: openDetail } = useComplaintDetail();
  const [nearbyComplaints, setNearbyComplaints] = useState<any[]>([]);
  const detailRef = useRef<HTMLDivElement>(null);

  // Form
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [language, setLanguage] = useState('English');
  const [latitude, setLatitude] = useState(BENGALURU[0]);
  const [longitude, setLongitude] = useState(BENGALURU[1]);
  const [locationChosen, setLocationChosen] = useState(false);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [address, setAddress] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [voiceNote, setVoiceNote] = useState<{ ok: boolean; text: string } | null>(null);

  // Department & Category Selection from User End
  const [departments, setDepartments] = useState<any[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('auto');
  const [aiPreview, setAiPreview] = useState<any>(null);
  const [isAiPreviewLoading, setIsAiPreviewLoading] = useState<boolean>(false);
  const previewTimeoutRef = useRef<any>(null);

  // Voice recording
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);

  // Duplicate
  const [isDuplicateChecking, setIsDuplicateChecking] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState<any>(null);
  const [duplicateResultModal, setDuplicateResultModal] = useState<any>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Photo check
  const [isVerifyingEvidence, setIsVerifyingEvidence] = useState(false);
  const [photoCheck, setPhotoCheck] = useState<{ verdict: 'MATCH' | 'MISMATCH' | 'UNCERTAIN'; explanation: string } | null>(null);
  const [photoConfirmed, setPhotoConfirmed] = useState(false);

  // Citizen verification modal & photo inspection lightbox
  const [isVerifyModalOpen, setIsVerifyModalOpen] = useState(false);
  const [verifyComplaint, setVerifyComplaint] = useState<any>(null);
  const [feedbackRating, setFeedbackRating] = useState(5);
  const [feedbackRemarks, setFeedbackRemarks] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [previewImage, setPreviewImage] = useState<{ url: string; title: string; subtitle?: string } | null>(null);

  const getResolutionImages = (complaint: any) => {
    return (complaint?.images || []).filter((i: any) => 
      i.image_type && i.image_type.toLowerCase() === 'resolution'
    );
  };

  const getReportingImages = (complaint: any) => {
    return (complaint?.images || []).filter((i: any) => 
      !i.image_type || i.image_type.toLowerCase() === 'reporting' || i.image_type.toLowerCase() === 'citizen'
    );
  };

  const loadStats = () => {
    api.getDashboardStats('citizen').then(setStats).catch((err) => console.error('Error loading stats:', err));
  };

  const refresh = () => { loadStats(); list.reload(); };

  const showComplaint = async (id: number, preview?: any) => {
    if (window.innerWidth < 1024) setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
    return openDetail(id, preview);
  };

  useEffect(() => {
    let cancelled = false;
    tokenStorage.ensureSession('Citizen').then((userInfo) => {
      if (cancelled) return;
      if (!userInfo) {
        toast.error(t('Please sign in to continue.'));
        router.push('/login');
      } else {
        setUser(userInfo);
        loadStats();
        api.getDepartmentsAndCategories().then(setDepartments).catch(() => {});
        api.status().then(async (s) => {
          if (!s.email) return;
          const me = await api.getMe();
          if (!cancelled && !me.email_confirmed) setEmailToConfirm(me.email);
        }).catch(() => {});
      }
    });
    return () => { cancelled = true; };
  }, []);

  // Open issues around the selected complaint, or around the reporting location.
  const mapLat = selectedComplaint?.location_latitude ?? latitude;
  const mapLon = selectedComplaint?.location_longitude ?? longitude;
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    api.getNearbyComplaints(mapLat, mapLon, 5000)
      .then((near) => { if (!cancelled) setNearbyComplaints(near); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user, mapLat, mapLon]);

  const descriptionRef = useRef(''); // the latest text, for callbacks that finish later
  const handleDescriptionChange = (val: string) => {
    descriptionRef.current = val;
    setDescription(val);
    if (previewTimeoutRef.current) clearTimeout(previewTimeoutRef.current);
    if (val.trim().length >= 6) {
      setIsAiPreviewLoading(true);
      previewTimeoutRef.current = setTimeout(async () => {
        try {
          const preview = await api.previewAI(val.trim());
          setAiPreview(preview);
        } catch (e) {
          console.error("AI preview error", e);
        } finally {
          setIsAiPreviewLoading(false);
        }
      }, 1000);
    } else {
      setAiPreview(null);
      setIsAiPreviewLoading(false);
    }
  };

  const confirmEmail = async () => {
    try {
      toast.success(t((await api.sendConfirmation()).message));
      setEmailToConfirm(null);
    } catch (err: any) {
      toast.error(t(err.message));
    }
  };

  const handleLogout = () => {
    tokenStorage.clearToken();
    toast.success(t('Logged out successfully'));
    router.push('/login');
  };

  const handleAutoLocate = () => {
    if (!navigator.geolocation) { toast.error(t('Geolocation not supported')); return; }
    const id = toast.loading(t('Detecting GPS location...'));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude);
        setLongitude(pos.coords.longitude);
        setGpsAccuracy(pos.coords.accuracy);
        setLocationChosen(true);
        toast.dismiss(id);
        toast.success(t('Location locked (±{n}m)', { n: Math.round(pos.coords.accuracy) }));
      },
      () => { toast.dismiss(id); toast.error(t('GPS failed. Pin location on map.')); },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // ── Voice recording helpers ─────────────────────────────────────────────
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream, recorderOptions());
      audioChunksRef.current = [];
      mr.ondataavailable = (e) => { if (e.data.size > 0) audioChunksRef.current.push(e.data); };
      mr.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        clearInterval(timerRef.current);
        setIsRecording(false);
        handleRecording(recordingFile(audioChunksRef.current, mr.mimeType));
      };
      mr.start();
      mediaRecorderRef.current = mr;
      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = setInterval(() => setRecordingSeconds((s) => s + 1), 1000);
      setTimeout(() => { if (mr.state === 'recording') mr.stop(); }, MAX_RECORDING_SECONDS * 1000);
    } catch { toast.error(t('The microphone could not be used. Please allow access in your browser and try again.')); }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
  };

  // The words go into the description box, so the citizen can correct them before sending.
  const handleRecording = async (recording: File) => {
    setAudioFile(recording);
    setVoiceNote(null);
    setIsTranscribing(true);
    try {
      const result = await api.transcribe(recording);
      if (result.ok) {
        const typed = descriptionRef.current.trim();
        handleDescriptionChange(typed ? `${typed} ${result.text}` : result.text);
        setVoiceNote({ ok: true, text: 'We wrote down what you said. Please check it and correct anything that is wrong.' });
      } else {
        setVoiceNote({ ok: false, text: result.message });
      }
    } catch (err: any) {
      setVoiceNote({ ok: false, text: err.message });
    } finally { setIsTranscribing(false); }
  };

  const removeRecording = () => { setAudioFile(null); setVoiceNote(null); };

  // ── Similar reports nearby ──────────────────────────────────────────────
  const categoryName: string | undefined = selectedCategoryId !== 'auto'
    ? departments.flatMap((d) => d.categories).find((cat: any) => cat.id.toString() === selectedCategoryId)?.name
    : aiPreview?.predicted_category_name;

  useEffect(() => {
    setDuplicateWarning(null);
    if (!isFormOpen || !locationChosen || !categoryName || description.trim().length < 10) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsDuplicateChecking(true);
      try {
        const fd = new FormData();
        fd.append('latitude', latitude.toString());
        fd.append('longitude', longitude.toString());
        fd.append('description', description);
        fd.append('category_name', categoryName);
        const res = await api.checkDuplicate(fd);
        if (!cancelled && (res.is_duplicate || res.possible_duplicate)) setDuplicateWarning(res);
      } catch { /* the check is repeated when the complaint is sent */ }
      finally { if (!cancelled) setIsDuplicateChecking(false); }
    }, 900);
    return () => { cancelled = true; clearTimeout(timer); setIsDuplicateChecking(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFormOpen, locationChosen, categoryName, latitude, longitude, aiPreview]);

  // ── Photo check ─────────────────────────────────────────────────────────
  const checkPhoto = async (f: File) => {
    setIsVerifyingEvidence(true);
    setPhotoCheck(null);
    setPhotoConfirmed(false);
    try {
      const fd = new FormData();
      fd.append('file', f);
      if (description.trim()) fd.append('description', description.trim());
      if (selectedCategoryId !== 'auto') fd.append('category_id', selectedCategoryId);
      else if (aiPreview?.predicted_category_id) fd.append('category_id', aiPreview.predicted_category_id.toString());
      const res = await api.verifyEvidence(fd);
      const verdict = res.verdict === 'PARTIAL_MATCH' ? 'MATCH' : res.verdict;
      const checked = { verdict, explanation: res.mismatch_message || '' };
      setPhotoCheck(checked);
      return checked;
    } catch (err: any) {
      toast.error(t(err.message));
      return null;
    } finally {
      setIsVerifyingEvidence(false);
    }
  };

  const resetForm = () => {
    handleDescriptionChange(''); setImageFile(null); setAudioFile(null); setVoiceNote(null);
    setAddress(''); setGpsAccuracy(null); setLocationChosen(false);
    setAiPreview(null); setSelectedCategoryId('auto');
    setDuplicateWarning(null); setPhotoCheck(null); setPhotoConfirmed(false);
  };

  const handleSubmitGrievance = async (choice: { joinId?: number; separate?: boolean } = {}) => {
    if (!imageFile || !locationChosen) return;
    if (!photoCheck) {
      const checked = await checkPhoto(imageFile);
      if (checked && checked.verdict !== 'MATCH') return; // the form now asks the citizen about it
    }

    setIsSubmitting(true);
    try {
      const fd = new FormData();
      if (description.trim()) fd.append('description', description.trim());
      else if (!audioFile) fd.append('description', 'Civic issue reported via photo evidence');
      fd.append('language', audioFile ? 'Voice' : language);
      fd.append('location_latitude', latitude.toString());
      fd.append('location_longitude', longitude.toString());
      if (address.trim()) fd.append('location_address', address.trim());
      if (gpsAccuracy !== null) fd.append('gps_accuracy', gpsAccuracy.toString());
      if (selectedCategoryId !== 'auto') fd.append('category_id', selectedCategoryId);
      else if (aiPreview?.predicted_category_id) fd.append('category_id', aiPreview.predicted_category_id.toString());
      if (choice.joinId) fd.append('duplicate_of_id', choice.joinId.toString());
      if (choice.separate) fd.append('separate_issue', 'true');
      if (photoConfirmed) fd.append('confirm_mismatch', 'true');
      fd.append('file', imageFile);
      if (audioFile) {
        fd.append('audio_file', audioFile);
        fd.append('audio_transcribed', voiceNote?.ok ? 'true' : 'false');
      }

      const res = await api.raiseComplaint(fd);
      if (res.is_duplicate) setDuplicateResultModal(res);
      else toast.success(t('Complaint #{id} filed and sent to {department}.', { id: res.id, department: t(res.department_name) }));
      resetForm();
      setIsFormOpen(false);
      refresh();
      showComplaint(res.id, res);
    } catch (err: any) {
      if (/evidence verification failed/i.test(err.message)) {
        setPhotoCheck({ verdict: 'MISMATCH', explanation: err.message.replace(/^evidence verification failed:\s*/i, '') });
      } else {
        toast.error(t(err.message || 'The complaint could not be sent.'), { duration: 6000 });
      }
    } finally { setIsSubmitting(false); }
  };

  // ── Citizen verify / reopen ──────────────────────────────────────────────
  const openVerifyModal = async (id: number) => {
    const full = selectedComplaint?.id === id && selectedComplaint.images ? selectedComplaint : await showComplaint(id);
    if (!full) return;
    setVerifyComplaint(full);
    setFeedbackRating(5);
    setFeedbackRemarks('');
    setIsVerifyModalOpen(true);
  };

  const handleVerifyResolution = async (approve: boolean) => {
    if (!verifyComplaint) return;
    setIsVerifying(true);
    try {
      await api.verifyResolution(verifyComplaint.id, {
        approve,
        feedback_rating: feedbackRating,
        feedback_remarks: feedbackRemarks,
      });
      toast.success(t(approve ? 'Thank you. The complaint is closed.' : 'The complaint has been reopened for the officer.'));
      setIsVerifyModalOpen(false);
      refresh();
      openDetail(verifyComplaint.id);
    } catch (err: any) {
      toast.error(t(err.message || 'Action failed.'));
    } finally { setIsVerifying(false); }
  };


  const awaiting = stats.resolved_complaints;
  const firstAwaiting = list.items.find((c) => c.status === 'Resolved' && c.citizen_verified === null);
  const sc = selectedComplaint;
  const parentId = sc ? (sc.parent_complaint_id || sc.duplicate_of_complaint_id) : null;
  const timeline: any[] = sc
    ? (sc.parent_status_history?.length > 0 ? sc.parent_status_history : sc.status_history) || []
    : [];
  const resolvedEntry = sc ? (sc.status_history || []).slice().reverse().find((h: any) => h.status === 'Resolved') : null;
  const verdict = photoCheck?.verdict;
  const photoNeedsAnswer = (verdict === 'MISMATCH' || verdict === 'UNCERTAIN') && !photoConfirmed;
  const missing = [
    !description.trim() && !audioFile && 'description',
    !imageFile && 'photo',
    !locationChosen && 'location',
  ].filter(Boolean);
  const busy = isSubmitting || isVerifyingEvidence || isTranscribing || isRecording;
  const submitBlocked = busy || missing.length > 0 || photoNeedsAnswer;

  const closeForm = () => { stopRecording(); setIsFormOpen(false); };
  const pickPhoto = async (chosen: File) => {
    const f = await shrinkPhoto(chosen);
    setImageFile(f);
    setPhotoCheck(null);
    setPhotoConfirmed(false);
    if (description.trim().length >= 3) checkPhoto(f);
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 dark:bg-slate-950">
      <AppHeader portal="Citizen portal" userName={user?.name} onLogout={handleLogout} onOpenComplaint={showComplaint}>
        <button onClick={() => setIsFormOpen(true)} className={btn.primary}>
          <Plus className="h-4 w-4" /> <span className="hidden sm:inline">{t('Report an issue')}</span><span className="sm:hidden">{t('Report')}</span>
        </button>
      </AppHeader>

      <div className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 md:px-6">
        {awaiting > 0 && (
          <Notice
            tone="amber"
            icon={<AlertTriangle className="h-4 w-4" />}
            title={awaiting === 1 ? t('1 complaint is waiting for your confirmation') : t('{n} complaints are waiting for your confirmation', { n: awaiting })}
            action={
              firstAwaiting && <button onClick={() => openVerifyModal(firstAwaiting.id)} className={btn.secondary}>{t('Review')}</button>
            }
          >
            {t('An officer has marked the work as done. Check the proof photo and confirm, or reopen the complaint.')}
          </Notice>
        )}

        {emailToConfirm && (
          <Notice
            title={t('Get updates by email')}
            action={<button onClick={confirmEmail} className={btn.secondary}>{t('Send the link')}</button>}
          >
            {t('Confirm your address, {email}, to receive updates about your complaints there too.', { email: emailToConfirm })}
          </Notice>
        )}

        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard label={t('Total reported')} value={stats.total_complaints} />
          <StatCard label={t('Open')} value={stats.active_complaints} tone="blue" />
          <StatCard label={t('Awaiting your confirmation')} value={awaiting} tone={awaiting ? 'amber' : 'neutral'} />
          <StatCard label={t('Closed')} value={stats.closed_complaints} tone="green" />
        </section>

        <main className="grid grid-cols-1 gap-6 lg:grid-cols-5">
          {/* ── Complaint list ─────────────────────────────────────────────── */}
          <div className="space-y-3 lg:col-span-2">
            <SectionTitle hint={list.counts.all ? t('{n} in total', { n: list.counts.all }) : undefined}>{t('My complaints')}</SectionTitle>
            {((list.counts.all ?? 0) > 8 || list.search || list.tab !== 'all') && (
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="search"
                    value={list.search}
                    onChange={(e) => list.setSearch(e.target.value)}
                    placeholder={t('Search')}
                    aria-label={t('Search my complaints')}
                    className={cx(inputClass, 'pl-9')}
                  />
                </div>
                <select value={list.tab} onChange={(e) => list.setTab(e.target.value)} aria-label={t('Show')} className={cx(inputClass, 'w-auto! shrink-0')}>
                  <option value="all">{t('All')}</option>
                  <option value="open">{t('Open ({n})', { n: list.counts.open ?? 0 })}</option>
                  <option value="completed">{t('Completed ({n})', { n: list.counts.completed ?? 0 })}</option>
                </select>
              </div>
            )}
            <Card className="max-h-[720px] overflow-y-auto">
              {list.error && !list.items.length ? (
                <EmptyState title={t('Your complaints could not be loaded')} hint={t(list.error)} action={<button onClick={list.reload} className={btn.secondary}>{t('Try again')}</button>} />
              ) : list.loading && !list.items.length ? (
                <ListSkeleton />
              ) : list.items.length === 0 ? (
                list.search || list.tab !== 'all' ? (
                  <EmptyState icon={<Search className="h-8 w-8" />} title={t('Nothing matches')} hint={t('Try another word, or show all complaints.')} />
                ) : (
                  <EmptyState
                    icon={<Inbox className="h-10 w-10" />}
                    title={t('No complaints yet')}
                    hint={t('When you report an issue it will appear here with its live status.')}
                    action={<button onClick={() => setIsFormOpen(true)} className={btn.primary}><Plus className="h-4 w-4" /> {t('Report an issue')}</button>}
                  />
                )
              ) : (
                <>
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {list.items.map((c) => {
                    const active = selectedComplaint?.id === c.id;
                    const needsYou = c.status === 'Resolved' && c.citizen_verified === null;
                    return (
                      <li key={c.id}>
                        <button
                          onClick={() => showComplaint(c.id, c)}
                          className={cx(
                            'block w-full cursor-pointer border-l-2 px-4 py-3.5 text-left transition',
                            active
                              ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/20'
                              : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50',
                          )}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <p className="min-w-0 truncate text-sm font-semibold text-slate-900 dark:text-white">{t(c.category_name)}</p>
                            <StatusBadge status={c.status} />
                          </div>
                          <p className="mt-1 line-clamp-2 text-sm text-slate-600 dark:text-slate-300">
                            {c.description}
                          </p>
                          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                            #{c.id} · {t(c.department_name || '—')} · {formatDate(c.created_at)}
                            {(c.impact_count || 1) > 1 && ` · ${t('{n} reports', { n: c.impact_count })}`}
                          </p>
                          {needsYou ? (
                            <p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-400">{t('Needs your confirmation')}</p>
                          ) : c.sla_summary ? (
                            <div className="mt-2"><SlaMeter sla={c.sla_summary} status={c.status} compact /></div>
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <LoadMore list={list} />
                </>
              )}
            </Card>
          </div>

          {/* ── Detail ─────────────────────────────────────────────────────── */}
          <div ref={detailRef} className="scroll-mt-20 space-y-6 lg:col-span-3">
            {sc ? (
              <Card className="space-y-5 p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      {t('Complaint #{id}', { id: sc.id })} {detailLoading && !sc.images && <Loader2 className="h-3 w-3 animate-spin" />}
                    </p>
                    <h2 className="mt-0.5 text-lg font-semibold text-slate-900 dark:text-white">{t(sc.category_name)}</h2>
                  </div>
                  <StatusBadge status={sc.status} />
                </div>

                <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                  {sc.original_description || sc.description}
                </p>

                <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <Field label={t('Department')}>{t(sc.department_name || '—')}</Field>
                  <Field label={t('Priority')}>{sc.priority ? <PriorityBadge priority={sc.priority} /> : '—'}</Field>
                  <Field label={t('Reported on')}>{formatDate(sc.created_at)}</Field>
                  <Field label={t('Reported by')}>
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5 text-slate-400" />
                      {(sc.impact_count || 1) === 1 ? t('1 person') : t('{n} people', { n: sc.impact_count })}
                    </span>
                  </Field>
                </dl>

                {sc.location_address && (
                  <p className="flex items-start gap-1.5 text-sm text-slate-600 dark:text-slate-300">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    {sc.location_address}
                  </p>
                )}

                {/* The one thing the citizen may need to do */}
                {sc.status === 'Resolved' && sc.citizen_verified === null && (
                  <Notice
                    tone="amber"
                    title={t('Has this been fixed?')}
                    action={<button onClick={() => openVerifyModal(sc.id)} className={btn.primary}>{t('Review and confirm')}</button>}
                  >
                    {t('The officer has marked the work as done. Compare the photos below and confirm, or reopen the complaint.')}
                  </Notice>
                )}

                {sc.citizen_verified !== null && sc.citizen_verified !== undefined && (
                  <Notice tone={sc.citizen_verified ? 'green' : 'red'} title={t(sc.citizen_verified ? 'You confirmed this fix' : 'You reopened this complaint')}>
                    {sc.citizen_feedback_rating ? <Stars value={sc.citizen_feedback_rating} /> : null}
                    {sc.citizen_feedback_remarks ? <p className="mt-1">{sc.citizen_feedback_remarks}</p> : null}
                  </Notice>
                )}

                {parentId && (
                  <Notice tone="violet" title={t('Linked to complaint #{id}', { id: parentId })}>
                    {t('Someone reported the same issue earlier, so both reports are being handled together. The progress below is for the shared complaint.')}
                  </Notice>
                )}

                {/* Progress */}
                <div className="space-y-4 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                  <ProgressSteps status={sc.parent_status || sc.status} evidenceCheck={sc.evidence_check} />
                  {sc.reopen_count > 0 && (
                    <p className="text-xs text-red-600 dark:text-red-400">
                      {t('Reopened {n} times — the officer is addressing it again.', { n: sc.reopen_count })}
                    </p>
                  )}
                  {sc.sla_summary && (
                    <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                      <SlaMeter sla={sc.sla_summary} status={sc.status} />
                    </div>
                  )}
                </div>

                {/* Photos */}
                {(sc.status === 'Resolved' || getResolutionImages(sc).length > 0) && sc.images ? (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{t('Before and after')}</h3>
                    <BeforeAfter
                      before={getReportingImages(sc)[0]?.image_url}
                      after={getResolutionImages(sc)[0]?.image_url}
                      onOpen={(img) => setPreviewImage({ ...img, subtitle: `${t('Complaint #{id}', { id: sc.id })} — ${t(sc.category_name)}` })}
                    />
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      <span className="text-slate-500 dark:text-slate-400">
                        {t('Note from {name}:', { name: resolvedEntry?.changed_by_name || sc.assigned_officer_name || t('the field officer') })}{' '}
                      </span>
                      {resolvedEntry?.remarks || t('Work completed by field team.')}
                    </p>
                  </div>
                ) : getReportingImages(sc).length > 0 ? (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{t('Your photo')}</h3>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {getReportingImages(sc).map((img: any) => (
                        <Photo
                          key={img.id}
                          url={img.image_url}
                          alt={t('Photo submitted with the complaint')}
                          onClick={() => setPreviewImage({ url: img.image_url, title: t('Photo submitted with the complaint'), subtitle: `${t('Complaint #{id}', { id: sc.id })} — ${t(sc.category_name)}` })}
                          className="aspect-video w-full rounded-lg border border-slate-200 bg-slate-100 object-cover dark:border-slate-800 dark:bg-slate-800"
                        />
                      ))}
                    </div>
                  </div>
                ) : null}

                {sc.audio_url && (
                  <div className="space-y-2">
                    <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                      <Volume2 className="h-4 w-4 text-slate-400" /> {t('Voice note')}
                    </h3>
                    <audio key={sc.id} controls className="h-10 w-full" src={getMediaUrl(sc.audio_url)} />
                  </div>
                )}

                {/* Secondary detail, collapsed */}
                <div className="space-y-2">
                  {timeline.length > 0 && (
                    <Disclosure title={t('Activity')} summary={timeline.length === 1 ? t('1 update') : t('{n} updates', { n: timeline.length })}>
                      <ol className="space-y-3">
                        {timeline.map((h: any) => (
                          <li key={h.id} className="flex gap-3 text-sm">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
                            <div className="min-w-0">
                              <p className="text-slate-900 dark:text-slate-100">
                                <span className="font-medium">{t(h.status)}</span>
                                <span className="text-slate-500 dark:text-slate-400"> · {h.changed_by_name}{h.created_at ? ` · ${formatDateTime(h.created_at)}` : ''}</span>
                              </p>
                              {h.remarks && <p className="mt-0.5 text-slate-600 dark:text-slate-300">{cleanVerificationDetails(h.remarks)}</p>}
                            </div>
                          </li>
                        ))}
                      </ol>
                    </Disclosure>
                  )}

                  {sc.evidence_check && (
                    <Disclosure title={t('Photo verification')} summary={<EvidenceBadge check={sc.evidence_check} />}>
                      <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
                        <dl className="grid grid-cols-2 gap-4">
                          <Field label={t('Result')}>{t(evidenceDecision(sc.evidence_check).label)}</Field>
                          <Field label={t('Confidence score')}>{Math.round(sc.evidence_check.trust_score)} / 100</Field>
                        </dl>
                        {sc.evidence_check.semantic_match_status === 'MISMATCH' && (
                          <p>{t('The photo did not clearly match the reported category, so an officer will review it manually.')}</p>
                        )}
                        {sc.evidence_check.is_reused_image && (
                          <p>{t('This photo matches one submitted with complaint #{id}.', { id: sc.evidence_check.reused_complaint_id })}</p>
                        )}
                        {cleanVerificationDetails(sc.evidence_check.verification_details) && (
                          <p>{cleanVerificationDetails(sc.evidence_check.verification_details)}</p>
                        )}
                      </div>
                    </Disclosure>
                  )}

                  {sc.ai_prediction && (
                    <Disclosure title={t('How this was classified')}>
                      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                        <Field label={t('Category')}>
                          {t(sc.ai_prediction.predicted_category_name || '—')}
                          <span className="ml-1 font-normal text-slate-500">{(sc.ai_prediction.category_confidence * 100).toFixed(0)}%</span>
                        </Field>
                        <Field label={t('Priority')}>
                          {t(sc.ai_prediction.predicted_priority || '—')}
                          <span className="ml-1 font-normal text-slate-500">{(sc.ai_prediction.priority_confidence * 100).toFixed(0)}%</span>
                        </Field>
                        <Field label={t('Submitted by')}>{t(sc.ai_prediction.transcription_used ? 'Voice' : 'Text')}</Field>
                      </dl>
                    </Disclosure>
                  )}
                </div>
              </Card>
            ) : (
              <Card>
                <EmptyState
                  icon={<Inbox className="h-10 w-10" />}
                  title={t('Select a complaint')}
                  hint={t('Choose a complaint from the list to see its progress, photos and deadline.')}
                />
              </Card>
            )}

            <div className="space-y-3">
              <SectionTitle hint={sc ? t('Open reports within 5 km of complaint #{id}', { id: sc.id }) : t('Open reports within 5 km')}>{t('Issues reported nearby')}</SectionTitle>
              <Card className="h-72 overflow-hidden">
                <MapComponent
                  center={[mapLat, mapLon]}
                  zoom={13}
                  markers={nearbyComplaints.map((c) => ({
                    id: c.id,
                    latitude: c.location_latitude,
                    longitude: c.location_longitude,
                    title: c.category_name,
                    status: c.status,
                    category: c.category_name,
                  }))}
                />
              </Card>
            </div>
          </div>
        </main>
      </div>

      {/* ── Report an issue ──────────────────────────────────────────────── */}
      <Modal
        open={isFormOpen}
        onClose={closeForm}
        title={t('Report an issue')}
        subtitle={t('Describe it by typing or speaking, in any language. We work out the right department.')}
        footer={
          duplicateWarning ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <button onClick={() => handleSubmitGrievance({ joinId: duplicateWarning.duplicate_of_id })} disabled={submitBlocked} className={cx(btn.primary, 'flex-1')}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} {t('Yes, add my report to it')}
              </button>
              <button onClick={() => handleSubmitGrievance({ separate: true })} disabled={submitBlocked} className={cx(btn.secondary, 'flex-1')}>
                {t('No, file separately')}
              </button>
            </div>
          ) : (
            <button onClick={() => handleSubmitGrievance()} disabled={submitBlocked} className={cx(btn.primary, 'w-full py-2.5')}>
              {busy && !isRecording && <Loader2 className="h-4 w-4 animate-spin" />}
              {isSubmitting ? t('Sending') : isVerifyingEvidence ? t('Checking the photo') : isTranscribing ? t('Writing down your recording')
                : missing.length ? t('Still needed: {what}', { what: missing.map((m) => t(String(m))).join(', ') }) : t('Submit complaint')}
            </button>
          )
        }
      >
        <div className="space-y-6">
          {/* 1. What */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <label htmlFor="description" className={cx(labelClass, 'mb-0')}>{t('1. What is the problem?')}</label>
              {isAiPreviewLoading && (
                <span className="flex items-center gap-1 text-xs text-slate-500"><Loader2 className="h-3 w-3 animate-spin" /> {t('Analysing')}</span>
              )}
            </div>
            <textarea
              id="description"
              value={description}
              onChange={(e) => handleDescriptionChange(e.target.value)}
              placeholder={t('e.g. Garbage has not been collected for 3 days, or ರಸ್ತೆಯಲ್ಲಿ ದೊಡ್ಡ ಗುಂಡಿ ಬಿದ್ದಿದೆ')}
              className={cx(inputClass, 'resize-none')}
              rows={3}
            />

            <div className="flex flex-wrap items-center gap-3">
              {!isRecording && !audioFile && (
                <button onClick={startRecording} type="button" className={btn.secondary}>
                  <Mic className="h-4 w-4" /> {t('Speak instead')}
                </button>
              )}
              {isRecording && (
                <>
                  <span className="flex items-center gap-2 text-sm font-medium text-red-600">
                    <span className="h-2 w-2 rounded-full bg-red-500" /> {t('Recording {n}s of {max}s', { n: recordingSeconds, max: MAX_RECORDING_SECONDS })}
                  </span>
                  <button onClick={stopRecording} type="button" className={btn.secondary}><Square className="h-3.5 w-3.5" /> {t('Stop')}</button>
                </>
              )}
              {audioFile && !isRecording && (
                <span className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                  {isTranscribing
                    ? <><Loader2 className="h-4 w-4 animate-spin" /> {t('Writing down what you said')}</>
                    : <><CheckCircle2 className="h-4 w-4 text-emerald-600" /> {t('Voice note attached')}</>}
                  <button onClick={removeRecording} type="button" className="cursor-pointer text-sm text-slate-500 underline hover:text-slate-800">{t('Remove')}</button>
                </span>
              )}
            </div>

            {voiceNote && (
              <p className={cx('text-sm', voiceNote.ok ? 'text-slate-600 dark:text-slate-300' : 'text-amber-700 dark:text-amber-400')}>{t(voiceNote.text)}</p>
            )}

            {aiPreview && description.trim().length >= 3 && (
              <div className="rounded-lg bg-slate-50 px-3.5 py-3 text-sm dark:bg-slate-800/60">
                <p className="text-slate-700 dark:text-slate-200">
                  {lang === 'kn' ? (
                    <>
                      ಇದು <span className="font-semibold">{aiPreview.agency || aiPreview.predicted_department}</span> ಇಲಾಖೆಗೆ ಹೋಗುತ್ತದೆ.
                      {' '}ವಿಭಾಗ: <span className="font-semibold">{t(aiPreview.predicted_category_name || aiPreview.subcategory || aiPreview.category)}</span>
                      {aiPreview.predicted_priority && <> · ಆದ್ಯತೆ <PriorityBadge priority={aiPreview.predicted_priority} /></>}
                    </>
                  ) : (
                    <>
                      This will go to <span className="font-semibold">{aiPreview.agency || aiPreview.predicted_department}</span>
                      {' '}as <span className="font-semibold">{aiPreview.predicted_category_name || aiPreview.subcategory || aiPreview.category}</span>
                      {aiPreview.predicted_priority && <> · <PriorityBadge priority={aiPreview.predicted_priority} /> priority</>}
                    </>
                  )}
                </p>
                {aiPreview.detected_language !== 'en' && aiPreview.translated_text && (
                  <p className="mt-1.5 text-slate-600 dark:text-slate-300">
                    <span className="text-slate-500 dark:text-slate-400">
                      {t('Understood from {language} as:', { language: t(languageName(aiPreview.detected_language) || 'your language') })}{' '}
                    </span>
                    {aiPreview.translated_text}
                  </p>
                )}
              </div>
            )}
          </section>

          {/* 2. Photo */}
          <section className="space-y-3">
            <p className={cx(labelClass, 'mb-0')}>{t('2. Add a photo')} <span className="font-normal text-slate-500">{t('(required)')}</span></p>
            <label
              className={cx(
                'flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed px-4 py-6 text-center transition hover:border-blue-400',
                photoNeedsAnswer ? 'border-amber-400 dark:border-amber-700' : 'border-slate-300 dark:border-slate-700',
              )}
            >
              {imageFile ? (
                <span className="flex items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-100">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" /> {imageFile.name}
                  <span className="font-normal text-blue-600 underline">{t('Change')}</span>
                </span>
              ) : (
                <>
                  <ImagePlus className="mb-2 h-6 w-6 text-slate-400" />
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{t('Take or upload a photo')}</span>
                  <span className="mt-0.5 text-xs text-slate-500">{t('A clear photo of the issue itself works best')}</span>
                </>
              )}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { if (e.target.files?.[0]) pickPhoto(e.target.files[0]); e.target.value = ''; }} />
            </label>

            {isVerifyingEvidence && (
              <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin" /> {t('Checking that the photo matches your description')}
              </p>
            )}

            {!isVerifyingEvidence && verdict === 'MATCH' && (
              <p className="flex items-start gap-2 text-sm text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> {t('Photo matches your description.')}
              </p>
            )}

            {!isVerifyingEvidence && photoCheck && verdict !== 'MATCH' && (
              <Notice
                tone="amber"
                title={t(verdict === 'MISMATCH' ? 'This photo does not seem to show the problem you described' : 'We could not clearly see the problem in this photo')}
              >
                <p>{t(photoCheck.explanation)}</p>
                <label className="mt-2 flex cursor-pointer items-start gap-2 font-medium">
                  <input type="checkbox" checked={photoConfirmed} onChange={(e) => setPhotoConfirmed(e.target.checked)} className="mt-1" />
                  {t('The photo is right. Send it, and an officer will check it.')}
                </label>
              </Notice>
            )}
          </section>

          {/* 3. Where */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <p className={cx(labelClass, 'mb-0')}>{t('3. Where is it?')}</p>
              <button onClick={handleAutoLocate} type="button" className={btn.secondary}>
                <Navigation className="h-4 w-4" /> {t('Use my location')}
              </button>
            </div>
            <div className="h-48 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
              <MapComponent
                center={[latitude, longitude]}
                zoom={15}
                interactive
                onLocationSelect={(lat, lng) => {
                  setLatitude(lat);
                  setLongitude(lng);
                  setGpsAccuracy(null);
                  setLocationChosen(true);
                }}
              />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {locationChosen ? `${t('Tap the map to move the pin.')} ${latitude.toFixed(5)}, ${longitude.toFixed(5)}` : t('Use your location, or tap the exact spot on the map.')}
              {gpsAccuracy ? ` ${t('(accurate to about {n} m)', { n: Math.round(gpsAccuracy) })}` : ''}
            </p>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={t('Street or landmark, e.g. 12th Main Road, near Metro Pillar 140')}
              aria-label={t('Street address or landmark')}
              className={inputClass}
            />
          </section>

          {isDuplicateChecking && (
            <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> {t('Looking for similar reports nearby')}</p>
          )}
          {duplicateWarning && (
            <Notice tone="amber" title={t(duplicateWarning.is_duplicate ? 'This looks like an issue that is already reported' : 'Is this the same issue?')}>
              {t('{category}, complaint #{id}. Status: {status}. Reported by: {people}.', {
                category: t(duplicateWarning.parent_category || ''),
                id: duplicateWarning.duplicate_of_id,
                status: t(duplicateWarning.parent_status || 'Registered'),
                people: (duplicateWarning.impact_count || 1) === 1 ? t('1 person') : t('{n} people', { n: duplicateWarning.impact_count }),
              })}{' '}
              {t('Adding your report shows how many people are affected, and you still get your own reference number.')}
            </Notice>
          )}

          <Disclosure title={t('More options')}>
            <label htmlFor="category" className={labelClass}>{t('Category')}</label>
            <select id="category" value={selectedCategoryId} onChange={(e) => setSelectedCategoryId(e.target.value)} className={cx(inputClass, 'mb-4')}>
              <option value="auto">{t('Choose for me')}{aiPreview?.predicted_category_name ? ` (${t(aiPreview.predicted_category_name)})` : ''}</option>
              {departments.map((d) => (
                <optgroup key={d.code} label={t(d.name)}>
                  {d.categories.map((cat: any) => <option key={cat.id} value={cat.id}>{t(cat.name)}</option>)}
                </optgroup>
              ))}
            </select>
            <label htmlFor="language" className={labelClass}>{t('Language of your description')}</label>
            <select id="language" value={language} onChange={(e) => setLanguage(e.target.value)} className={inputClass}>
              <option value="Kannada">ಕನ್ನಡ (Kannada)</option>
              <option value="English">English</option>
              <option value="Hinglish">Kanglish / Hinglish</option>
            </select>
          </Disclosure>
        </div>
      </Modal>

      {/* ── Confirm or reopen ────────────────────────────────────────────── */}
      <Modal
        open={isVerifyModalOpen && !!verifyComplaint}
        onClose={() => setIsVerifyModalOpen(false)}
        title={t('Has this been fixed?')}
        subtitle={verifyComplaint ? `${t('Complaint #{id}', { id: verifyComplaint.id })} — ${t(verifyComplaint.category_name)}` : undefined}
        footer={
          <div className="flex flex-col gap-2 sm:flex-row">
            <button onClick={() => handleVerifyResolution(true)} disabled={isVerifying} className={cx(btn.success, 'flex-1')}>
              <ThumbsUp className="h-4 w-4" /> {t('Yes, close it')}
            </button>
            <button onClick={() => handleVerifyResolution(false)} disabled={isVerifying} className={cx(btn.danger, 'flex-1')}>
              <ThumbsDown className="h-4 w-4" /> {t('No, reopen')}
            </button>
          </div>
        }
      >
        {verifyComplaint && (
          <div className="space-y-5">
            <BeforeAfter
              before={getReportingImages(verifyComplaint)[0]?.image_url}
              after={getResolutionImages(verifyComplaint)[0]?.image_url}
              onOpen={(img) => setPreviewImage({ ...img, subtitle: t('Complaint #{id}', { id: verifyComplaint.id }) })}
            />
            <div>
              <p className={labelClass}>{t('How well was it handled?')}</p>
              <StarPicker value={feedbackRating} onChange={setFeedbackRating} />
            </div>
            <div>
              <label htmlFor="remarks" className={labelClass}>{t('Comments')} <span className="font-normal text-slate-500">{t('(optional)')}</span></label>
              <textarea
                id="remarks"
                value={feedbackRemarks}
                onChange={(e) => setFeedbackRemarks(e.target.value)}
                placeholder={t('Anything the department should know')}
                className={cx(inputClass, 'resize-none')}
                rows={2}
              />
            </div>
          </div>
        )}
      </Modal>

      {/* ── Linked to an existing complaint ──────────────────────────────── */}
      <Modal
        open={!!duplicateResultModal}
        onClose={() => setDuplicateResultModal(null)}
        title={t('Your report was added to an existing complaint')}
        subtitle={t('Another citizen reported this issue first, so both reports are handled together.')}
        footer={
          <div className="flex gap-2">
            <button
              onClick={() => setDuplicateResultModal(null)}
              className={cx(btn.primary, 'flex-1')}
            >
              {t('View progress')}
            </button>
          </div>
        }
      >
        {duplicateResultModal && (
          <div className="space-y-5">
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Field label={t('Your reference')}>#{duplicateResultModal.child_report_id || duplicateResultModal.id}</Field>
              <Field label={t('Shared complaint')}>#{duplicateResultModal.parent_complaint_id || duplicateResultModal.duplicate_of_complaint_id}</Field>
              <Field label={t('Status')}><StatusBadge status={duplicateResultModal.parent_status || duplicateResultModal.status} /></Field>
              <Field label={t('Category')}>{t(duplicateResultModal.category_name)}</Field>
              <Field label={t('Location')}>{duplicateResultModal.location_address || t('Nearby')}</Field>
              <Field label={t('Total reports')}>{duplicateResultModal.impact_count || 1}</Field>
            </dl>
            <ProgressSteps
              status={duplicateResultModal.parent_status || duplicateResultModal.status}
              evidenceCheck={duplicateResultModal.evidence_check}
            />
          </div>
        )}
      </Modal>

      <Lightbox image={previewImage} onClose={() => setPreviewImage(null)} />
    </div>
  );
}
