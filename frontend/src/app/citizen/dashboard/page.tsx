'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import {
  ShieldAlert, LogOut, Plus, MapPin,
  Image as ImageIcon, Loader2, Info, CheckCircle2,
  Clock, AlertTriangle, MessageSquare, Globe, Navigation,
  ArrowRight, Mic, MicOff, Star, ThumbsUp, ThumbsDown,
  Shield, TriangleAlert, RefreshCw, Volume2, Sparkles,
  Users, Layers, ExternalLink, Wrench, ZoomIn, Eye, X
} from 'lucide-react';
import { api, tokenStorage, getMediaUrl } from '@/lib/api';
import { toast } from 'sonner';

const MapComponent = dynamic(() => import('@/components/MapComponent'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full bg-slate-100 dark:bg-slate-800 animate-pulse flex items-center justify-center text-slate-400 font-semibold rounded-xl">
      Loading Map Engine...
    </div>
  )
});

// ── Helper: SLA progress bar ────────────────────────────────────────────────
function SLABar({ slaSummary, status }: { slaSummary: any; status?: string }) {
  if (!slaSummary) return null;

  const isResolved = status === 'Resolved' || status === 'Closed';
  const isBreached = slaSummary.is_breached || slaSummary.sla_status === 'Breached';
  const duration = slaSummary.sla_duration_str ? `${slaSummary.sla_duration_str} SLA` : null;
  const timeRemaining = slaSummary.time_remaining_str;
  const resolutionStatus = slaSummary.resolution_sla_status || (isBreached ? 'Breached SLA' : 'Resolved within SLA');

  if (isResolved) {
    const isResolvedWithinSLA = resolutionStatus === 'Resolved within SLA';
    return (
      <div className="mt-2 p-2 rounded-lg border bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/60 dark:border-slate-800 text-[10px]">
        <div className="flex items-center justify-between font-bold">
          <span className={`inline-flex items-center gap-1 ${isResolvedWithinSLA ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
            {isResolvedWithinSLA ? '✅ Resolved within SLA' : '🚨 Breached SLA Before Resolution'}
          </span>
          {duration && <span className="text-slate-400 font-mono text-[9px]">{duration}</span>}
        </div>
        {timeRemaining && (
          <div className="text-[9px] text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
            {timeRemaining}
          </div>
        )}
      </div>
    );
  }

  const pct = Math.min(slaSummary.pct_elapsed || 0, 100);
  const color =
    isBreached ? 'bg-red-500' :
    slaSummary.sla_status === 'Warning'  ? 'bg-amber-500' :
    'bg-emerald-500';

  const label =
    isBreached ? '🚨 SLA Breached' :
    slaSummary.sla_status === 'Warning'  ? '⚠️ Approaching SLA' : '✅ On Track';

  return (
    <div className="mt-2 space-y-1">
      <div className="flex items-center justify-between text-[10px] font-bold">
        <span className={isBreached ? 'text-red-600 dark:text-red-400 font-extrabold flex items-center gap-1' : slaSummary.sla_status === 'Warning' ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}>
          {label}
        </span>
        <div className="flex items-center gap-1.5 text-[9px] text-slate-500 font-mono">
          {duration && <span className="bg-slate-100 dark:bg-slate-800 px-1 rounded">{duration}</span>}
          <span>{pct.toFixed(0)}% elapsed</span>
        </div>
      </div>
      <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5">
        <div className={`h-1.5 rounded-full transition-all ${color}`} style={{ width: `${pct}%` }} />
      </div>
      {timeRemaining && (
        <div className="flex items-center justify-between text-[9px] text-slate-400">
          <span className="font-medium text-slate-500 dark:text-slate-400">{timeRemaining}</span>
          {slaSummary.sla_deadline && (
            <span className="text-[8px]">Target: {new Date(slaSummary.sla_deadline).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          )}
        </div>
      )}
      {slaSummary.response_sla_duration_str && !isResolved && (
        <div className="flex items-center justify-between text-[9px] text-slate-400 border-t border-slate-150 dark:border-slate-800/60 pt-1">
          <span className="text-slate-500 dark:text-slate-400">Response SLA ({slaSummary.response_sla_duration_str}):</span>
          <span className={slaSummary.response_is_breached ? 'text-red-500 font-bold' : 'text-slate-600 dark:text-slate-300 font-medium'}>
            {slaSummary.response_time_remaining_str || slaSummary.response_sla_status || 'Pending'}
          </span>
        </div>
      )}
    </div>
  );
}

// ── Helper: Evidence Trust badge ────────────────────────────────────────────
function TrustBadge({ level, score }: { level: string; score: number }) {
  const cfg: Record<string, { cls: string; icon: string }> = {
    High:       { cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300', icon: '✅' },
    Medium:     { cls: 'bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300',             icon: '🔵' },
    Low:        { cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',         icon: '⚠️' },
    Suspicious: { cls: 'bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-300',                icon: '🚩' },
  };
  const { cls, icon } = cfg[level] || cfg.Medium;
  return (
    <span className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-bold ${cls}`}>
      {icon} Trust: {level} ({score}%)
    </span>
  );
}

// ── Helper: Hard Gate Verification badge ────────────────────────────────────
function VerificationGateBadge({ decision }: { decision?: string }) {
  const dec = decision || 'MANUAL_REVIEW';
  const cfg: Record<string, { cls: string; label: string; icon: string }> = {
    VERIFIED:           { cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800', label: 'Gate: Verified', icon: '🛡️' },
    PARTIALLY_VERIFIED: { cls: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300 border-sky-200 dark:border-sky-800', label: 'Partially Verified', icon: '🔍' },
    MANUAL_REVIEW:      { cls: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border-amber-200 dark:border-amber-800', label: 'Manual Review', icon: '⏳' },
    SUSPICIOUS:         { cls: 'bg-orange-50 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300 border-orange-200 dark:border-orange-800', label: 'Suspicious', icon: '⚠️' },
    REJECTED:           { cls: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border-rose-200 dark:border-rose-800', label: 'Gate Rejected', icon: '⛔' },
  };
  const item = cfg[dec] || cfg.MANUAL_REVIEW;
  return (
    <span className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-bold border ${item.cls}`}>
      {item.icon} {item.label}
    </span>
  );
}

// ── Star rating picker ──────────────────────────────────────────────────────
function StarPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex space-x-1">
      {[1, 2, 3, 4, 5].map(n => (
        <button key={n} onClick={() => onChange(n)} type="button">
          <Star className={`h-5 w-5 ${n <= value ? 'text-amber-400 fill-amber-400' : 'text-slate-300'}`} />
        </button>
      ))}
    </div>
  );
}

// ── Status colour mapping ───────────────────────────────────────────────────
function statusClass(status: string) {
  const m: Record<string, string> = {
    'Resolved':   'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300',
    'Closed':     'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    'In Progress':'bg-purple-100 text-purple-800 dark:bg-purple-950/30 dark:text-purple-300',
    'Reopened':   'bg-rose-100 text-rose-800 dark:bg-rose-950/30 dark:text-rose-300',
    'Registered': 'bg-blue-100 text-blue-800 dark:bg-blue-950/30 dark:text-blue-300',
    'Accepted':   'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/30 dark:text-cyan-300',
  };
  return m[status] || 'bg-blue-100 text-blue-800';
}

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

// ── 6-Stage Parent Progress Stepper ─────────────────────────────────────────
function ParentProgressStepper({ status, evidenceCheck, isReopened }: { status: string; evidenceCheck?: any; isReopened?: boolean }) {
  const stages = [
    { key: 'Reported', label: 'Reported', desc: 'Received & Logged' },
    { key: 'Verified', label: 'Verified', desc: 'AI & Geo Checked' },
    { key: 'Assigned', label: 'Assigned', desc: 'Officer Dispatched' },
    { key: 'In Progress', label: 'In Progress', desc: 'Work Underway' },
    { key: 'Resolution Submitted', label: 'Resolution Submitted', desc: 'Proof Uploaded' },
    { key: 'Resolved', label: 'Resolved', desc: 'Fixed & Verified' },
  ];

  let currentLevel = 0;
  if (status === 'Registered') {
    currentLevel = (evidenceCheck?.verification_decision === 'VERIFIED' || evidenceCheck?.trust_score >= 50) ? 1 : 0;
  } else if (status === 'Accepted') {
    currentLevel = 2;
  } else if (status === 'In Progress') {
    currentLevel = 3;
  } else if (status === 'Resolved') {
    currentLevel = 4;
  } else if (status === 'Closed') {
    currentLevel = 5;
  } else if (status === 'Reopened') {
    currentLevel = 3;
  }

  return (
    <div className="w-full py-3">
      <div className="flex items-center justify-between relative">
        <div className="absolute top-3.5 left-4 right-4 h-0.5 bg-slate-200 dark:bg-slate-700 -z-0" />
        <div
          className="absolute top-3.5 left-4 h-0.5 bg-blue-600 transition-all duration-500 -z-0"
          style={{ width: `${Math.min(100, (currentLevel / (stages.length - 1)) * 100)}%` }}
        />

        {stages.map((stage, idx) => {
          const isPassed = idx <= currentLevel;
          const isCurrent = idx === currentLevel;
          return (
            <div key={stage.key} className="flex flex-col items-center relative z-10 text-center flex-1">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
                  isCurrent
                    ? 'bg-blue-600 text-white ring-4 ring-blue-100 dark:ring-blue-900/50 shadow-md scale-110'
                    : isPassed
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white dark:bg-slate-800 text-slate-400 border-2 border-slate-200 dark:border-slate-700'
                }`}
              >
                {isPassed && !isCurrent ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  <span>{idx + 1}</span>
                )}
              </div>
              <span className={`text-[10px] font-bold mt-1.5 leading-tight ${isCurrent ? 'text-blue-600 dark:text-blue-400 font-extrabold' : isPassed ? 'text-slate-800 dark:text-slate-200' : 'text-slate-400'}`}>
                {stage.label}
              </span>
              <span className="text-[9px] text-slate-400 hidden sm:block">
                {stage.desc}
              </span>
            </div>
          );
        })}
      </div>
      {isReopened && (
        <div className="mt-2 text-center text-xs text-rose-600 font-semibold flex items-center justify-center gap-1">
          <RefreshCw className="h-3 w-3 animate-spin" /> Issue was reopened and is being re-addressed by field team
        </div>
      )}
    </div>
  );
}

export default function CitizenDashboard() {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);

  const [stats, setStats] = useState<any>({
    total_complaints: 0, active_complaints: 0,
    resolved_complaints: 0, closed_complaints: 0,
    pending_complaints: 0, reopened_complaints: 0,
  });
  const [complaints, setComplaints] = useState<any[]>([]);
  const [nearbyComplaints, setNearbyComplaints] = useState<any[]>([]);
  const [selectedComplaint, setSelectedComplaint] = useState<any>(null);

  // Form
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [language, setLanguage] = useState('English');
  const [latitude, setLatitude] = useState(12.971598);
  const [longitude, setLongitude] = useState(77.594562);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [address, setAddress] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);

  // Department & Category Selection from User End
  const [departments, setDepartments] = useState<any[]>([]);
  const [selectedDeptCode, setSelectedDeptCode] = useState<string>('auto');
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
  const [evidenceMismatchError, setEvidenceMismatchError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // AI Multimodal Evidence Verification (Qwen2.5-VL / Gemini)
  const [isVerifyingEvidence, setIsVerifyingEvidence] = useState(false);
  const [evidenceVerificationResult, setEvidenceVerificationResult] = useState<{
    verdict: 'MATCH' | 'MISMATCH' | 'UNCERTAIN' | null;
    detected_issue?: string;
    explanation?: string;
    provider?: string;
    is_valid?: boolean;
  } | null>(null);
  const [allowManualReview, setAllowManualReview] = useState(false);

  // Citizen verification modal & photo inspection lightbox
  const [isVerifyModalOpen, setIsVerifyModalOpen] = useState(false);
  const [verifyComplaint, setVerifyComplaint] = useState<any>(null);
  const [feedbackRating, setFeedbackRating] = useState(5);
  const [feedbackRemarks, setFeedbackRemarks] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [previewImage, setPreviewImage] = useState<{ url: string; title: string; subtitle?: string } | null>(null);

  const getImageSrc = (url?: string) => {
    if (!url) return '';
    return getMediaUrl(url);
  };

  const getDirectUrl = (url?: string) => {
    if (!url) return '';
    if (url.startsWith('http://') || url.startsWith('https://')) return url;
    const clean = url.startsWith('/') ? url : '/' + url;
    return `http://127.0.0.1:8000${clean}`;
  };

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

  async function loadDashboardData() {
    try {
      // 1. Fetch complaints immediately for fastest interactive render
      api.getComplaints().then((complaintsData) => {
        setComplaints(complaintsData || []);
      }).catch((err) => console.error("Error loading complaints:", err));

      // 2. Fetch stats and department options in parallel
      api.getDashboardStats('citizen').then((statsData) => {
        setStats(statsData);
      }).catch((err) => console.error("Error loading stats:", err));

      api.getDepartmentsAndCategories().then((deptsData) => {
        if (deptsData && Array.isArray(deptsData)) {
          setDepartments(deptsData);
        }
      }).catch(() => []);

      // 3. Nearby complaints in background
      api.getNearbyComplaints(12.971598, 77.594562, 5000).then((nearby) => {
        setNearbyComplaints(nearby || []);
      }).catch((err) => console.error("Error loading nearby:", err));
    } catch (err) { console.error(err); }
  }

  useEffect(() => {
    const userInfo = tokenStorage.ensureSession('Citizen');
    if (!userInfo) {
      toast.error('Session expired or unauthorized. Redirecting...');
      router.push('/login');
    } else {
      setUser(userInfo);
      loadDashboardData();
    }
  }, []);

  const handleDescriptionChange = (val: string) => {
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
      }, 650);
    } else {
      setAiPreview(null);
    }
  };

  const handleLogout = () => {
    tokenStorage.clearToken();
    toast.success('Logged out successfully');
    router.push('/login');
  };

  const handleAutoLocate = () => {
    if (!navigator.geolocation) { toast.error('Geolocation not supported'); return; }
    const id = toast.loading('Detecting GPS location...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude);
        setLongitude(pos.coords.longitude);
        setGpsAccuracy(pos.coords.accuracy);
        setAddress(`GPS: (${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}) ±${Math.round(pos.coords.accuracy)}m`);
        toast.dismiss(id);
        toast.success(`Location locked (±${Math.round(pos.coords.accuracy)}m)`);
      },
      () => { toast.dismiss(id); toast.error('GPS failed. Pin location on map.'); },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // ── Voice recording helpers ─────────────────────────────────────────────
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      audioChunksRef.current = [];
      mr.ondataavailable = (e) => { if (e.data.size > 0) audioChunksRef.current.push(e.data); };
      mr.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const f = new File([blob], `voice_${Date.now()}.webm`, { type: 'audio/webm' });
        setAudioFile(f);
        stream.getTracks().forEach(t => t.stop());
        toast.success('Voice note recorded!');
      };
      mr.start();
      mediaRecorderRef.current = mr;
      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = setInterval(() => setRecordingSeconds(s => s + 1), 1000);
    } catch { toast.error('Microphone access denied.'); }
  };

  const stopRecording = () => {
    mediaRecorderRef.current?.stop();
    clearInterval(timerRef.current);
    setIsRecording(false);
  };

  const runDuplicateCheck = async () => {
    if (!description || description.length < 10) return;
    setIsDuplicateChecking(true);
    try {
      const fd = new FormData();
      fd.append('latitude', latitude.toString());
      fd.append('longitude', longitude.toString());
      fd.append('description', description);
      
      let catName = 'Others';
      if (selectedCategoryId !== 'auto') {
        for (const dept of departments) {
          const foundCat = dept.categories?.find((c: any) => c.id.toString() === selectedCategoryId);
          if (foundCat) { catName = foundCat.name; break; }
        }
      } else if (aiPreview?.category || aiPreview?.predicted_category_name) {
        catName = aiPreview.category || aiPreview.predicted_category_name;
      }
      fd.append('category_name', catName);
      const res = await api.checkDuplicate(fd);
      setDuplicateWarning(res.is_duplicate ? res : null);
    } catch { /* silent */ }
    finally { setIsDuplicateChecking(false); }
  };

  const runEvidenceVerification = async (f: File, descText: string, catId?: string) => {
    setIsVerifyingEvidence(true);
    setEvidenceMismatchError(null);
    setAllowManualReview(false);
    try {
      const fd = new FormData();
      fd.append('file', f);
      if (descText && descText.trim()) {
        fd.append('description', descText.trim());
      }
      if (catId && catId !== 'auto') {
        fd.append('category_id', catId);
      } else if (aiPreview?.predicted_category_id) {
        fd.append('category_id', aiPreview.predicted_category_id.toString());
      }

      const res = await api.verifyEvidence(fd);
      const verdict = (res.verdict || res.semantic_match_status || (res.is_valid ? 'MATCH' : 'MISMATCH')) as 'MATCH' | 'MISMATCH' | 'UNCERTAIN';
      const payload = {
        verdict,
        detected_issue: res.detected_issue || res.image_category,
        explanation: res.mismatch_message || res.details || (verdict === 'MATCH' ? 'Image visibly supports complaint description.' : 'Image does not match complaint.'),
        provider: res.provider || 'Qwen2.5-VL / Gemini Vision',
        is_valid: res.is_valid,
      };
      setEvidenceVerificationResult(payload);

      if (verdict === 'MISMATCH') {
        const msg = payload.explanation || 'Uploaded photo does not match the complaint description.';
        setEvidenceMismatchError(msg);
        toast.error(`Evidence Mismatch: ${msg}`, { duration: 6000 });
      } else if (verdict === 'UNCERTAIN') {
        toast.warning('Image appears ambiguous or unclear. You may provide a clearer photo or submit for manual review.');
      } else {
        toast.success(`AI Vision Verified: Photo matches '${payload.detected_issue || "complaint"}'`);
      }
      return payload;
    } catch (err: any) {
      console.warn("Evidence pre-verification error:", err);
      return null;
    } finally {
      setIsVerifyingEvidence(false);
    }
  };

  const handleSubmitGrievance = async (duplicateOfId?: number, bypassVerification = false) => {
    if (!imageFile) {
      toast.error('Evidence photo is mandatory. Please capture or upload a clear photo of the civic issue.');
      return;
    }

    // Step 1: Pre-submission Multimodal Verification Gate
    if (!bypassVerification) {
      let verification = evidenceVerificationResult;
      if (!verification) {
        verification = await runEvidenceVerification(imageFile, description, selectedCategoryId);
      }

      if (verification) {
        if (verification.verdict === 'MISMATCH') {
          setEvidenceMismatchError(verification.explanation || 'Uploaded photo does not match complaint description.');
          toast.error('Submission blocked: Evidence image does not match the reported issue.');
          return;
        }
        if (verification.verdict === 'UNCERTAIN' && !allowManualReview) {
          toast.warning('Image is ambiguous or unclear. Please upload a clearer photo or confirm submission for manual officer review.');
          return;
        }
      }
    }

    setEvidenceMismatchError(null);
    setIsSubmitting(true);
    const tid = toast.loading(duplicateOfId ? 'Linking to issue...' : 'Verifying evidence & routing complaint...');
    try {
      const fd = new FormData();
      fd.append('description', description || (audioFile ? 'Voice complaint' : 'Civic issue reported via photo evidence'));
      fd.append('language', audioFile ? 'Voice' : language);
      fd.append('location_latitude', latitude.toString());
      fd.append('location_longitude', longitude.toString());
      fd.append('location_address', address || 'Bengaluru, Karnataka');
      if (gpsAccuracy !== null) {
        fd.append('gps_accuracy', gpsAccuracy.toString());
      }
      
      // Pass category override if selected by citizen, or confirmed from AI preview
      if (selectedCategoryId !== 'auto') {
        fd.append('category_id', selectedCategoryId);
      } else if (aiPreview?.predicted_category_id) {
        fd.append('category_id', aiPreview.predicted_category_id.toString());
      }

      if (duplicateOfId) fd.append('duplicate_of_id', duplicateOfId.toString());
      if (imageFile) fd.append('file', imageFile);
      if (audioFile) fd.append('audio_file', audioFile);

      const res = await api.raiseComplaint(fd);
      toast.dismiss(tid);

      if (res.is_duplicate) {
        // Show explicit "Already Reported" result modal
        setDuplicateResultModal(res);
        toast.success(`Report #${res.child_report_id || res.id} created and linked to Complaint #${res.parent_complaint_id || res.duplicate_of_complaint_id}!`);
      } else {
        const trust = res.evidence_check;
        toast.success(
          `Complaint #${res.id} filed! Routed to ${res.department_name} (${res.priority} priority)` +
          (trust ? ` | Gate: ${trust.verification_decision || trust.trust_level}` : '')
        );
      }

      setDescription(''); setImageFile(null); setAudioFile(null); setGpsAccuracy(null);
      setAiPreview(null); setSelectedDeptCode('auto'); setSelectedCategoryId('auto');
      setDuplicateWarning(null); setEvidenceMismatchError(null); setIsFormOpen(false);
      setEvidenceVerificationResult(null); setAllowManualReview(false);
      await loadDashboardData();
      if (res.is_duplicate) {
        setSelectedComplaint(res);
      }
    } catch (err: any) {
      toast.dismiss(tid);
      const errMsg = err.message || 'Failed to register complaint.';
      toast.error(errMsg, { duration: 6000 });
      if (
        errMsg.toLowerCase().includes('evidence verification failed') ||
        errMsg.toLowerCase().includes('does not match') ||
        errMsg.toLowerCase().includes('mismatch')
      ) {
        setEvidenceMismatchError(errMsg);
      }
    } finally { setIsSubmitting(false); }
  };

  // ── Citizen verify / reopen ──────────────────────────────────────────────
  const openVerifyModal = (c: any) => {
    setVerifyComplaint(c);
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
      toast.success(approve ? 'Resolution verified & complaint closed! Thank you.' : 'Resolution rejected. Complaint reopened for officer.');
      setIsVerifyModalOpen(false);
      // Synchronize UI state immediately so verify button disappears and resolved state is confirmed
      setComplaints((prev) =>
        prev.map((c) =>
          c.id === verifyComplaint.id
            ? { ...c, status: approve ? 'Closed' : 'Reopened', citizen_verified: approve, citizen_feedback_rating: feedbackRating, citizen_feedback_remarks: feedbackRemarks }
            : c
        )
      );
      if (selectedComplaint?.id === verifyComplaint.id) {
        setSelectedComplaint((prev: any) =>
          prev
            ? { ...prev, status: approve ? 'Closed' : 'Reopened', citizen_verified: approve, citizen_feedback_rating: feedbackRating, citizen_feedback_remarks: feedbackRemarks }
            : null
        );
      }
      loadDashboardData();
    } catch (err: any) {
      toast.error(err.message || 'Action failed.');
    } finally { setIsVerifying(false); }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col font-sans">
      {/* Navbar */}
      <header className="h-16 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 md:px-8 flex items-center justify-between z-10 sticky top-0">
        <Link href="/" className="flex items-center space-x-2">
          <div className="bg-blue-600 text-white p-1.5 rounded-lg">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <span className="font-bold text-lg text-slate-900 dark:text-white">CivicAI Citizen Portal</span>
        </Link>
        <div className="flex items-center space-x-4">
          <span className="text-sm font-semibold text-slate-700 dark:text-slate-300 hidden sm:block">
            Welcome, {user?.name}
          </span>
          <button
            onClick={handleLogout}
            className="flex items-center space-x-1 text-xs font-bold text-red-600 hover:text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/20 px-3 py-1.5 rounded-lg cursor-pointer transition"
          >
            <LogOut className="h-3.5 w-3.5" /><span>Logout</span>
          </button>
        </div>
      </header>

      {/* Stats Bar */}
      <section className="grid grid-cols-3 md:grid-cols-6 gap-3 p-4 md:p-6 max-w-7xl mx-auto w-full">
        {[
          { label: 'Total',    val: stats.total_complaints,    color: 'text-slate-900 dark:text-white' },
          { label: 'Active',   val: stats.active_complaints,   color: 'text-blue-600' },
          { label: 'Resolved', val: stats.resolved_complaints, color: 'text-emerald-600' },
          { label: 'Closed',   val: stats.closed_complaints,   color: 'text-slate-500' },
          { label: 'Pending',  val: stats.pending_complaints,  color: 'text-amber-600' },
          { label: 'Reopened', val: stats.reopened_complaints || 0, color: 'text-rose-600' },
        ].map(({ label, val, color }) => (
          <div key={label} className="bg-white dark:bg-slate-900 p-3 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm">
            <span className="text-[10px] text-slate-500 font-semibold uppercase block">{label}</span>
            <span className={`text-xl font-bold mt-1 block ${color}`}>{val}</span>
          </div>
        ))}
      </section>

      {/* Main Grid */}
      <main className="flex-1 max-w-7xl mx-auto w-full px-4 md:px-6 pb-8 grid grid-cols-1 lg:grid-cols-5 gap-6">

        {/* ── Left: Complaints List ─────────────────────────────────────────── */}
        <div className="lg:col-span-2 flex flex-col space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-lg text-slate-900 dark:text-white">My Grievances</h3>
            <button
              onClick={() => setIsFormOpen(true)}
              className="bg-blue-600 hover:bg-blue-700 text-white rounded-lg px-3 py-1.5 text-xs font-bold shadow flex items-center space-x-1 cursor-pointer transition"
            >
              <Plus className="h-4 w-4" /><span>Report Issue</span>
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex-1 max-h-[640px] overflow-y-auto p-3 space-y-2">
            {complaints.length === 0 ? (
              <div className="text-center py-16 text-slate-400">
                <Clock className="h-10 w-10 mx-auto text-slate-300 dark:text-slate-700 mb-2" />
                <p className="text-xs font-semibold">No complaints reported yet.</p>
              </div>
            ) : (
              complaints.map((c) => (
                <div
                  key={c.id}
                  onClick={() => setSelectedComplaint(c)}
                  className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                    selectedComplaint?.id === c.id
                      ? 'border-blue-500 bg-blue-50/30 dark:bg-blue-900/10'
                      : 'border-slate-100 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold text-slate-400">#{c.id}</span>
                      {c.duplicate_of_complaint_id && (
                        <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                          <Layers className="h-2.5 w-2.5" /> Linked
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[9px] font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/30 px-1.5 py-0.5 rounded border border-purple-200 dark:border-purple-800 flex items-center gap-0.5">
                        <Users className="h-2.5 w-2.5" /> Reported by {c.impact_count || 1} {(c.impact_count || 1) === 1 ? 'person' : 'people'}
                      </span>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase ${statusClass(c.status)}`}>
                        {c.status}
                      </span>
                    </div>
                  </div>
                  <h4 className="font-bold text-sm text-slate-900 dark:text-white">{c.category_name}</h4>
                  {c.duplicate_of_complaint_id && (
                    <div className="text-[10px] text-purple-700 dark:text-purple-300 font-semibold my-0.5 flex items-center gap-1">
                      <span>🔗 Linked to Parent Ticket #C-{c.parent_complaint_id || c.duplicate_of_complaint_id}</span>
                    </div>
                  )}
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">{c.original_description || c.description}</p>
                  {c.audio_url && (
                    <span className="inline-flex items-center gap-1 mt-1 text-[10px] text-indigo-600 dark:text-indigo-400 font-semibold">
                      <Volume2 className="h-3 w-3" /> Voice Note
                    </span>
                  )}

                  {/* SLA bar on card */}
                  {c.sla_summary && (
                    <SLABar slaSummary={c.sla_summary} status={c.status} />
                  )}

                  {/* Evidence trust & gate badge */}
                  {c.evidence_check && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <TrustBadge level={c.evidence_check.trust_level} score={Math.round(c.evidence_check.trust_score)} />
                      {c.evidence_check.verification_decision && (
                        <VerificationGateBadge decision={c.evidence_check.verification_decision} />
                      )}
                      {c.evidence_check.image_verification_result && (
                        <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold border ${
                          c.evidence_check.image_verification_result === 'Image matches complaint'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                        }`}>
                          {c.evidence_check.image_verification_result === 'Image matches complaint' ? '📷 Match' : '📷 Mismatch'}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Pending verification banner with Officer Work Photo Preview */}
                  {c.status === 'Resolved' && c.citizen_verified === null && (
                    <div className="mt-2.5 bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/40 dark:to-orange-950/40 border border-amber-300 dark:border-amber-700/80 rounded-xl p-2.5 shadow-sm space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-black text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                          <span className="inline-block w-2 h-2 rounded-full bg-amber-500 animate-ping"></span>
                          <span>⏳ Awaiting your verification</span>
                        </span>
                        <button
                          onClick={(e) => { e.stopPropagation(); openVerifyModal(c); }}
                          className="text-[10px] bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1 rounded-lg font-bold shadow-sm transition flex items-center gap-1"
                        >
                          <ThumbsUp className="h-3 w-3" /> Verify
                        </button>
                      </div>

                      {getResolutionImages(c).length > 0 ? (
                        <div 
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedComplaint(c);
                          }}
                          className="flex items-center gap-2.5 bg-white/90 dark:bg-slate-900/90 p-1.5 rounded-lg border border-amber-200 dark:border-amber-800/60 hover:bg-amber-50/50 dark:hover:bg-slate-800 transition cursor-pointer"
                        >
                          <div className="relative w-12 h-12 rounded-lg overflow-hidden shrink-0 border border-amber-300 dark:border-amber-700 bg-slate-100 dark:bg-slate-800">
                            <img
                              src={getImageSrc(getResolutionImages(c)[0].image_url)}
                              alt="Officer Work Proof"
                              className="w-full h-full object-cover"
                              onError={(e: any) => {
                                const target = e.currentTarget;
                                if (!target.dataset.tried) {
                                  target.dataset.tried = '1';
                                  target.src = getDirectUrl(getResolutionImages(c)[0].image_url);
                                }
                              }}
                            />
                            <div className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity">
                              <ZoomIn className="h-3 w-3 text-white" />
                            </div>
                          </div>
                          <div className="flex-1 min-w-0 text-[10px]">
                            <span className="font-extrabold text-emerald-700 dark:text-emerald-400 block truncate">
                              📸 Officer Work Photo Attached
                            </span>
                            <span className="text-slate-500 dark:text-slate-400 block truncate">
                              Click to view proof & confirm fix
                            </span>
                          </div>
                        </div>
                      ) : (
                        <p className="text-[10px] text-amber-700 dark:text-amber-400 font-medium">
                          Officer has marked this resolved. Please verify if the issue was fixed.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Completed verification status banner */}
                  {c.citizen_verified !== null && (
                    <div className="mt-2 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 rounded-lg px-2 py-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center justify-between">
                      <span>{c.citizen_verified ? '✅ Resolution Verified by You' : '🔄 Verification Rejected — Reopened'}</span>
                      {c.citizen_feedback_rating && <span>{'⭐'.repeat(c.citizen_feedback_rating)}</span>}
                    </div>
                  )}

                  <div className="flex items-center justify-between mt-2 text-[10px] text-slate-400 font-semibold border-t border-slate-100 dark:border-slate-800/50 pt-1.5">
                    <span className="bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">{c.department_name}</span>
                    <span>{new Date(c.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* ── Right: Map + Details ──────────────────────────────────────────── */}
        <div className="lg:col-span-3 flex flex-col space-y-4">
          {/* Map */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden h-64">
            <MapComponent
              center={[latitude, longitude]}
              zoom={13}
              onLocationSelect={(lat, lng) => {
                setLatitude(lat);
                setLongitude(lng);
                setAddress(`Pin: (${lat.toFixed(5)}, ${lng.toFixed(5)})`);
              }}
              markers={nearbyComplaints.map((c) => ({
                id: c.id,
                latitude: c.location_latitude,
                longitude: c.location_longitude,
                title: c.category_name,
                status: c.status,
                category: c.category_name,
              }))}
              interactive={true}
            />
          </div>

          {/* Selected complaint detail */}
          {selectedComplaint ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex-1 overflow-y-auto space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-xs text-slate-400 font-bold">Complaint #{selectedComplaint.id}</span>
                  <h3 className="font-bold text-lg text-slate-900 dark:text-white mt-0.5">{selectedComplaint.category_name}</h3>
                  {selectedComplaint.location_address && (
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                      <span>{selectedComplaint.location_address}</span>
                    </p>
                  )}
                  <p className="text-xs text-slate-500 mt-1">{selectedComplaint.original_description || selectedComplaint.description}</p>
                  <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/30 px-2 py-0.5 rounded-full border border-purple-200 dark:border-purple-800">
                    <Users className="h-3 w-3" />
                    <span>Reported by {selectedComplaint.impact_count || 1} {(selectedComplaint.impact_count || 1) === 1 ? 'person' : 'people'}</span>
                  </div>
                </div>
                <span className={`text-xs px-3 py-1 rounded-full font-bold ${statusClass(selectedComplaint.status)}`}>
                  {selectedComplaint.status}
                </span>
              </div>

              {/* Linked duplicate notice banner */}
              {selectedComplaint.duplicate_of_complaint_id && (
                <div className="bg-gradient-to-r from-purple-50 to-indigo-50 dark:from-purple-950/30 dark:to-indigo-950/30 border border-purple-200 dark:border-purple-800 rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-purple-900 dark:text-purple-300 flex items-center gap-1.5">
                      <Layers className="h-4 w-4 text-purple-600" />
                      Linked to Parent Ticket #C-{selectedComplaint.parent_complaint_id || selectedComplaint.duplicate_of_complaint_id}
                    </span>
                    <span className="text-[10px] font-bold text-purple-800 dark:text-purple-200 bg-purple-100 dark:bg-purple-900/60 px-2 py-0.5 rounded-full flex items-center gap-1">
                      <Users className="h-3 w-3" />
                      Reported by {selectedComplaint.impact_count || 1} {(selectedComplaint.impact_count || 1) === 1 ? 'person' : 'people'}
                    </span>
                  </div>
                  <p className="text-[11px] text-purple-800 dark:text-purple-300 leading-relaxed">
                    This grievance is linked to an existing operational work order. Field officers are resolving this incident under Ticket #C-{selectedComplaint.parent_complaint_id || selectedComplaint.duplicate_of_complaint_id}. Real-time operational progress is shown below.
                  </p>
                </div>
              )}

              {/* 6-Stage Parent Progress Stepper */}
              <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3.5 border border-slate-100 dark:border-slate-700">
                <div className="flex items-center justify-between mb-1">
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                    <Navigation className="h-3.5 w-3.5 text-blue-500" /> Progress Lifecycle
                  </p>
                  <span className="text-[10px] text-slate-500 font-semibold">
                    Current: <span className="font-bold text-blue-600 dark:text-blue-400">{selectedComplaint.parent_status || selectedComplaint.status}</span>
                  </span>
                </div>
                <ParentProgressStepper
                  status={selectedComplaint.parent_status || selectedComplaint.status}
                  evidenceCheck={selectedComplaint.evidence_check}
                  isReopened={selectedComplaint.reopen_count > 0}
                />
              </div>

              {/* SLA summary */}
              {selectedComplaint.sla_summary && (
                <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 border border-slate-100 dark:border-slate-700">
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5 flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" /> SLA Status
                  </p>
                  <SLABar slaSummary={selectedComplaint.sla_summary} status={selectedComplaint.status} />
                  {selectedComplaint.sla_summary.hours_remaining !== null && (
                    <p className="text-[10px] text-slate-500 mt-1">
                      {selectedComplaint.sla_summary.hours_remaining > 0
                        ? `${selectedComplaint.sla_summary.hours_remaining.toFixed(1)}h remaining`
                        : `Overdue by ${Math.abs(selectedComplaint.sla_summary.hours_remaining).toFixed(1)}h`}
                    </p>
                  )}
                </div>
              )}

              {/* Evidence Trust & Hard Gates */}
              {selectedComplaint.evidence_check && (
                <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 border border-slate-100 dark:border-slate-700">
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5 flex items-center gap-1">
                    <Shield className="h-3.5 w-3.5" /> Evidence Verification & Trust
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="text-2xl font-extrabold text-slate-900 dark:text-white">
                      {Math.round(selectedComplaint.evidence_check.trust_score)}%
                    </div>
                    <TrustBadge level={selectedComplaint.evidence_check.trust_level} score={Math.round(selectedComplaint.evidence_check.trust_score)} />
                    <VerificationGateBadge decision={selectedComplaint.evidence_check.verification_decision} />
                  </div>

                  {/* Semantic mismatch warning banner */}
                  {selectedComplaint.evidence_check.semantic_match_status === 'MISMATCH' && (
                    <div className="mt-2 p-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-[11px] font-semibold flex items-center gap-1.5">
                      <span>⛔</span>
                      <span>Semantic Mismatch: Uploaded photo does not match reported category. Marked for officer audit.</span>
                    </div>
                  )}

                  {selectedComplaint.evidence_check.is_reused_image && (
                    <div className="mt-2 p-2 rounded-lg bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900 text-orange-700 dark:text-orange-300 text-[11px] font-semibold flex items-center gap-1.5">
                      <span>⚠️</span>
                      <span>Duplicate photo: This photo matches an earlier submission (#{selectedComplaint.evidence_check.reused_complaint_id}).</span>
                    </div>
                  )}

                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                    {cleanVerificationDetails(selectedComplaint.evidence_check.verification_details)}
                  </p>
                </div>
              )}

              {/* AI Prediction */}
              {selectedComplaint.ai_prediction && (
                <div className="bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-blue-950/20 dark:to-indigo-950/20 rounded-xl p-3 border border-blue-100 dark:border-blue-800">
                  <p className="text-xs font-bold text-blue-700 dark:text-blue-300 mb-2">⚡ AI Analysis</p>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div>
                      <p className="text-[10px] text-slate-500">Category</p>
                      <p className="text-xs font-bold text-slate-800 dark:text-white">{selectedComplaint.ai_prediction.predicted_category_name}</p>
                      <p className="text-[10px] text-blue-600">{(selectedComplaint.ai_prediction.category_confidence * 100).toFixed(0)}%</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-500">Priority</p>
                      <p className="text-xs font-bold text-slate-800 dark:text-white">{selectedComplaint.ai_prediction.predicted_priority}</p>
                      <p className="text-[10px] text-blue-600">{(selectedComplaint.ai_prediction.priority_confidence * 100).toFixed(0)}%</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-500">Input Mode</p>
                      <p className="text-xs font-bold text-slate-800 dark:text-white">
                        {selectedComplaint.ai_prediction.transcription_used ? '🎤 Voice' : '📝 Text'}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Reopen info */}
              {selectedComplaint.reopen_count > 0 && (
                <div className="flex items-center gap-2 text-xs text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/20 rounded-lg px-3 py-2 border border-rose-200 dark:border-rose-800">
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Reopened {selectedComplaint.reopen_count} time(s) — Officer is re-addressing the issue.</span>
                </div>
              )}

              {/* Audio playback */}
              {selectedComplaint.audio_url && (
                <div className="flex items-center gap-2 bg-indigo-50 dark:bg-indigo-950/20 rounded-lg px-3 py-2 border border-indigo-200 dark:border-indigo-800">
                  <Volume2 className="h-4 w-4 text-indigo-600" />
                  <audio controls className="flex-1 h-8" src={`http://127.0.0.1:8000${selectedComplaint.audio_url}`} />
                </div>
              )}

              {/* Status history / Timeline */}
              {((selectedComplaint.parent_status_history && selectedComplaint.parent_status_history.length > 0) || (selectedComplaint.status_history && selectedComplaint.status_history.length > 0)) && (
                <div>
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-2 flex items-center justify-between">
                    <span>{selectedComplaint.duplicate_of_complaint_id ? 'Parent Operational Progress Timeline' : 'Status Timeline'}</span>
                    {selectedComplaint.duplicate_of_complaint_id && (
                      <span className="text-[10px] text-purple-600 dark:text-purple-400 font-semibold">
                        Linked Parent #C-{selectedComplaint.parent_complaint_id || selectedComplaint.duplicate_of_complaint_id}
                      </span>
                    )}
                  </p>
                  <div className="space-y-1.5">
                    {(selectedComplaint.parent_status_history?.length > 0 ? selectedComplaint.parent_status_history : selectedComplaint.status_history).map((h: any) => (
                      <div key={h.id} className="flex items-start gap-2 text-[10px]">
                        <div className="w-1.5 h-1.5 rounded-full bg-blue-500 mt-1 shrink-0" />
                        <div>
                          <span className="font-bold text-slate-700 dark:text-slate-200">{h.status}</span>
                          <span className="text-slate-400 ml-1">— {h.changed_by_name}</span>
                          <p className="text-slate-500">{h.remarks}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ── Active Reporting Photos (When in progress or initial state) ── */}
              {selectedComplaint.status !== 'Resolved' && getReportingImages(selectedComplaint).length > 0 && (
                <div className="bg-slate-50 dark:bg-slate-800/40 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <ImageIcon className="h-4 w-4 text-blue-500" />
                      <span>Original Reported Photo</span>
                    </span>
                    <span className="text-[10px] text-slate-400">Citizen Evidence</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {getReportingImages(selectedComplaint).map((img: any) => (
                      <div 
                        key={img.id}
                        className="relative aspect-video rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 group cursor-pointer"
                        onClick={() => setPreviewImage({
                          url: getImageSrc(img.image_url),
                          title: "Original Reported Photo",
                          subtitle: `Complaint #${selectedComplaint.id} — ${selectedComplaint.category_name}`
                        })}
                      >
                        <img
                          src={getImageSrc(img.image_url)}
                          alt="Citizen Report Photo"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          onError={(e: any) => {
                            const target = e.currentTarget;
                            if (!target.dataset.tried) {
                              target.dataset.tried = '1';
                              target.src = getDirectUrl(img.image_url);
                            }
                          }}
                        />
                        <div className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <span className="bg-black/75 text-white text-[9px] px-1.5 py-0.5 rounded font-bold shadow flex items-center gap-0.5">
                            <ZoomIn className="h-2.5 w-2.5" /> View
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ── Work Done by Officer / Awaiting Your Verification Showcase ── */}
              {(selectedComplaint.status === 'Resolved' || getResolutionImages(selectedComplaint).length > 0) && (
                <div className="bg-gradient-to-br from-amber-50/80 via-white to-emerald-50/60 dark:from-slate-900 dark:via-slate-900 dark:to-slate-850 border-2 border-amber-300 dark:border-amber-700/80 rounded-2xl p-4 shadow-sm space-y-4">
                  {/* Card Header */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-200 dark:border-slate-800 pb-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-sm shrink-0">
                        <Wrench className="h-4 w-4" />
                      </div>
                      <div>
                        <h4 className="font-extrabold text-sm text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                          <span>Work Done by Officer</span>
                          {selectedComplaint.citizen_verified === null ? (
                            <span className="text-[10px] bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 px-2 py-0.5 rounded-full font-black uppercase tracking-wider animate-pulse">
                              ⏳ Awaiting your verification
                            </span>
                          ) : selectedComplaint.citizen_verified ? (
                            <span className="text-[10px] bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 px-2 py-0.5 rounded-full font-bold">
                              ✅ Verified by You
                            </span>
                          ) : (
                            <span className="text-[10px] bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 px-2 py-0.5 rounded-full font-bold">
                              🔄 Reopened
                            </span>
                          )}
                        </h4>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                          Inspect the officer's submitted work proof photo below to check if the issue is properly fixed.
                        </p>
                      </div>
                    </div>

                    {getResolutionImages(selectedComplaint).length > 0 && (
                      <span className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/60 px-2.5 py-1 rounded-full border border-emerald-300 dark:border-emerald-800 self-start sm:self-auto">
                        📸 {getResolutionImages(selectedComplaint).length} Resolution Proof Photo(s)
                      </span>
                    )}
                  </div>

                  {/* Officer Notes & Remarks */}
                  {(() => {
                    const resolvedHist = (selectedComplaint.status_history || [])
                      .slice()
                      .reverse()
                      .find((h: any) => h.status === 'Resolved');
                    const remarks = resolvedHist?.remarks || 'Work completed by field team.';
                    const officerName = resolvedHist?.changed_by_name || selectedComplaint.assigned_officer_name || 'Field Officer';
                    return (
                      <div className="bg-white/95 dark:bg-slate-950/80 p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-extrabold text-slate-700 dark:text-slate-300">Officer Remediation Report:</span>
                          <span className="text-slate-400 font-medium">Submitted by {officerName}</span>
                        </div>
                        <p className="italic text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-900 p-2 rounded-lg border border-slate-100 dark:border-slate-800/60 text-xs">
                          "{remarks}"
                        </p>
                      </div>
                    );
                  })()}

                  {/* Visual Evidence Showcase: Before (Citizen Report) vs After (Officer Repair) */}
                  <div className="space-y-2">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      Visual Proof Comparison (Before vs After)
                    </span>
                    {(() => {
                      const resImgs = getResolutionImages(selectedComplaint);
                      const repImgs = getReportingImages(selectedComplaint);

                      return (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                          {/* 1. Before: Original Citizen Report */}
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-extrabold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full bg-blue-500"></span>
                                <span>1. Reported Issue (Before)</span>
                              </span>
                              <span className="text-[10px] font-medium text-slate-400">Citizen Evidence</span>
                            </div>
                            {repImgs.length > 0 ? (
                              <div 
                                className="relative aspect-video rounded-xl overflow-hidden border-2 border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 group shadow-sm cursor-pointer"
                                onClick={() => setPreviewImage({
                                  url: getImageSrc(repImgs[0].image_url),
                                  title: "Original Citizen Report (Before Fix)",
                                  subtitle: `Complaint #${selectedComplaint.id} — ${selectedComplaint.category_name}`
                                })}
                              >
                                <img
                                  src={getImageSrc(repImgs[0].image_url)}
                                  alt="Reported Condition Before"
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                  onError={(e: any) => {
                                    const target = e.currentTarget;
                                    if (!target.dataset.tried) {
                                      target.dataset.tried = '1';
                                      target.src = getDirectUrl(repImgs[0].image_url);
                                    }
                                  }}
                                />
                                <div className="absolute top-2 right-2 opacity-90 group-hover:opacity-100 transition-opacity">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPreviewImage({
                                        url: getImageSrc(repImgs[0].image_url),
                                        title: "Original Citizen Report (Before Fix)",
                                        subtitle: `Complaint #${selectedComplaint.id} — ${selectedComplaint.category_name}`
                                      });
                                    }}
                                    className="bg-black/75 hover:bg-black text-white text-[10px] px-2 py-1 rounded-md font-bold shadow flex items-center gap-1"
                                  >
                                    <ZoomIn className="h-3 w-3" /> Zoom
                                  </button>
                                </div>
                                <div className="absolute bottom-0 inset-x-0 bg-slate-900/80 backdrop-blur-xs p-1 text-[10px] text-white font-semibold text-center">
                                  📸 Reported Condition
                                </div>
                              </div>
                            ) : (
                              <div className="flex flex-col items-center justify-center aspect-video rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-4 text-center">
                                <ImageIcon className="h-6 w-6 text-slate-400 mb-1" />
                                <span className="text-[11px] text-slate-400">No original photo submitted</span>
                              </div>
                            )}
                          </div>

                          {/* 2. After: Officer Completed Work */}
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-extrabold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping"></span>
                                <span>2. Completed Work (After)</span>
                              </span>
                              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 px-2 py-0.5 rounded-full">
                                Officer Proof
                              </span>
                            </div>
                            {resImgs.length > 0 ? (
                              <div 
                                className="relative aspect-video rounded-xl overflow-hidden border-2 border-emerald-400 dark:border-emerald-600 bg-slate-100 dark:bg-slate-800 group shadow-md ring-2 ring-emerald-500/20 cursor-pointer"
                                onClick={() => setPreviewImage({
                                  url: getImageSrc(resImgs[0].image_url),
                                  title: "Officer Completed Work Proof (After)",
                                  subtitle: `Resolution proof submitted for Complaint #${selectedComplaint.id}`
                                })}
                              >
                                <img
                                  src={getImageSrc(resImgs[0].image_url)}
                                  alt="Officer Resolution Work Proof"
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                  onError={(e: any) => {
                                    const target = e.currentTarget;
                                    if (!target.dataset.tried) {
                                      target.dataset.tried = '1';
                                      target.src = getDirectUrl(resImgs[0].image_url);
                                    }
                                  }}
                                />
                                <div className="absolute top-2 right-2 opacity-95 group-hover:opacity-100 transition-opacity">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPreviewImage({
                                        url: getImageSrc(resImgs[0].image_url),
                                        title: "Officer Completed Work Proof (After)",
                                        subtitle: `Resolution proof submitted for Complaint #${selectedComplaint.id}`
                                      });
                                    }}
                                    className="bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] px-2.5 py-1 rounded-md font-bold shadow flex items-center gap-1"
                                  >
                                    <ZoomIn className="h-3 w-3" /> Inspect Photo
                                  </button>
                                </div>
                                <div className="absolute bottom-0 inset-x-0 bg-emerald-950/85 backdrop-blur-xs p-1 text-[10px] text-white font-bold text-center flex items-center justify-center gap-1">
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />
                                  <span>Officer Submitted Work Photo</span>
                                </div>
                              </div>
                            ) : (
                              <div className="flex flex-col items-center justify-center aspect-video rounded-xl border-2 border-dashed border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/20 p-4 text-center">
                                <ImageIcon className="h-6 w-6 text-amber-500 mb-1" />
                                <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300">Photo Proof Not Attached</span>
                                <p className="text-[10px] text-slate-500">Officer marked as resolved without photo.</p>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Citizen Action Verification Callout */}
                  {selectedComplaint.status === 'Resolved' && selectedComplaint.citizen_verified === null && (
                    <div className="bg-amber-100/80 dark:bg-amber-950/50 p-4 rounded-xl border border-amber-300 dark:border-amber-800/80 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-black text-amber-900 dark:text-amber-200">
                        <Info className="h-4 w-4 text-amber-600 shrink-0" />
                        <span>Does the photo above confirm the work is completed to your satisfaction?</span>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2.5">
                        <button
                          onClick={() => openVerifyModal(selectedComplaint)}
                          className="flex-1 flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black py-2.5 px-4 rounded-xl shadow-md transition cursor-pointer"
                        >
                          <ThumbsUp className="h-4 w-4" /> Yes, Work Done (Approve & Close)
                        </button>
                        <button
                          onClick={() => openVerifyModal(selectedComplaint)}
                          className="flex-1 flex items-center justify-center gap-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-black py-2.5 px-4 rounded-xl shadow-md transition cursor-pointer"
                        >
                          <ThumbsDown className="h-4 w-4" /> No, Issue Persists (Reject & Reopen)
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Completed Feedback Banner */}
                  {selectedComplaint.citizen_verified !== null && (
                    <div className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-between ${
                      selectedComplaint.citizen_verified
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                        : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-300'
                    }`}>
                      <span className="flex items-center gap-1.5">
                        {selectedComplaint.citizen_verified 
                          ? `✅ Resolution verified by you. Rated ${selectedComplaint.citizen_feedback_rating || 5}/5 stars.` 
                          : '🔄 Resolution rejected by you. Complaint has been reopened.'}
                      </span>
                      {selectedComplaint.citizen_feedback_rating && (
                        <span className="text-amber-500">{'⭐'.repeat(selectedComplaint.citizen_feedback_rating)}</span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 flex-1 flex flex-col items-center justify-center text-slate-400">
              <Info className="h-8 w-8 mb-2 text-slate-300 dark:text-slate-700" />
              <p className="text-sm font-semibold">Select a complaint to view details</p>
              <p className="text-xs mt-1">Or pin a location on the map above</p>
            </div>
          )}
        </div>
      </main>

      {/* ── File New Grievance Modal ──────────────────────────────────────── */}
      {isFormOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-extrabold text-xl text-slate-900 dark:text-white">Report a Civic Issue</h2>
              <button onClick={() => setIsFormOpen(false)} className="text-slate-400 hover:text-slate-600 text-xl font-bold">✕</button>
            </div>
            <div className="space-y-4">
              {/* Description Input */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    Issue Description (Optional if voice note or photo provided)
                  </label>
                  {isAiPreviewLoading && (
                    <span className="flex items-center gap-1 text-[11px] text-blue-600 font-semibold animate-pulse">
                      <Loader2 className="h-3 w-3 animate-spin" /> Translating & Analyzing...
                    </span>
                  )}
                </div>
                <textarea
                  value={description}
                  onChange={(e) => handleDescriptionChange(e.target.value)}
                  onBlur={runDuplicateCheck}
                  placeholder="ಉದಾಹರಣೆ: 'ರಸ್ತೆಯಲ್ಲಿ ದೊಡ್ಡ ಗುಂಡಿ ಬಿದ್ದಿದೆ' or 'Garbage not collected for 3 days' or 'gundi biddide'..."
                  className="w-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white rounded-xl px-3 py-2.5 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                  rows={3}
                />
              </div>

              {/* Live AI Translation & Routing Preview Card */}
              {aiPreview && description.trim().length >= 3 && (
                <div className="bg-gradient-to-r from-blue-50 via-indigo-50 to-purple-50 dark:from-blue-950/40 dark:via-indigo-950/40 dark:to-purple-950/40 border border-blue-200 dark:border-blue-800 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-900 dark:text-blue-300">
                      <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                      Language: <span className="underline">{aiPreview.detected_language === 'kn' ? 'Kannada (ಕನ್ನಡ)' : aiPreview.detected_language === 'kn-en' ? 'Kanglish' : 'English'}</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300">
                        {((aiPreview.confidence || 0.85) * 100).toFixed(0)}% AI Confidence
                      </span>
                      {aiPreview.predicted_priority && (
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          aiPreview.predicted_priority === 'Critical' ? 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400' :
                          aiPreview.predicted_priority === 'High' ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400' :
                          'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}>
                          {aiPreview.predicted_priority} Priority
                        </span>
                      )}
                    </div>
                  </div>

                  {aiPreview.detected_language !== 'en' && aiPreview.translated_text && (
                    <div className="text-xs text-slate-700 dark:text-slate-300 bg-white/80 dark:bg-slate-900/80 p-2 rounded-lg border border-blue-100 dark:border-blue-900/50">
                      <p className="text-[10px] text-slate-500 font-bold mb-0.5">🔤 English Translation:</p>
                      <p className="italic">"{aiPreview.translated_text}"</p>
                    </div>
                  )}

                  {/* 4-Tier Jurisdiction Routing Breadcrumbs */}
                  <div className="bg-white/90 dark:bg-slate-900/90 rounded-lg p-2.5 border border-slate-200 dark:border-slate-800">
                    <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
                      🏛️ Department Routing Hierarchy
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                      <span className="px-2 py-0.5 rounded bg-blue-600 text-white text-[11px] font-bold">
                        {aiPreview.agency || aiPreview.predicted_department}
                      </span>
                      <span className="text-slate-400">➔</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-[11px]">
                        {aiPreview.category || 'Civic'}
                      </span>
                      {aiPreview.subcategory && (
                        <>
                          <span className="text-slate-400">➔</span>
                          <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold">
                            {aiPreview.subcategory}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Evidence Requirements & Action */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-blue-100 dark:border-blue-900/50">
                    <div className="flex items-center gap-1.5">
                      {aiPreview.requires_image && (
                        <span className="inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          📷 Image Required
                        </span>
                      )}
                      {aiPreview.requires_gps && (
                        <span className="inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                          📍 GPS Required
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Voice Recording */}
              <div className="border border-dashed border-indigo-200 dark:border-indigo-800 rounded-xl p-3 bg-indigo-50/50 dark:bg-indigo-950/20">
                <p className="text-xs font-bold text-indigo-700 dark:text-indigo-300 mb-2">🎤 Voice Complaint (Optional)</p>
                {!isRecording && !audioFile && (
                  <button
                    onClick={startRecording}
                    type="button"
                    className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-4 py-2 rounded-lg transition"
                  >
                    <Mic className="h-3.5 w-3.5" /> Start Recording
                  </button>
                )}
                {isRecording && (
                  <div className="flex items-center gap-3">
                    <div className="w-2.5 h-2.5 bg-red-500 rounded-full animate-pulse" />
                    <span className="text-xs font-bold text-red-600">Recording... {recordingSeconds}s</span>
                    <button onClick={stopRecording} className="ml-auto bg-red-600 hover:bg-red-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1 transition">
                      <MicOff className="h-3.5 w-3.5" /> Stop
                    </button>
                  </div>
                )}
                {audioFile && !isRecording && (
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{audioFile.name}</span>
                    <button onClick={() => setAudioFile(null)} className="ml-auto text-xs text-rose-500 hover:text-rose-700 font-bold">Remove</button>
                  </div>
                )}
              </div>

              {/* Language */}
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Language</label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="Kannada">ಕನ್ನಡ (Kannada)</option>
                  <option value="English">English</option>
                  <option value="Hinglish">Kanglish / Hinglish</option>
                </select>
              </div>

              {/* Location & Address */}
              <div className="space-y-2">
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Live GPS Coordinates
                  </label>
                  <div className="flex gap-2">
                    <input
                      readOnly
                      value={`Lat: ${latitude.toFixed(5)}, Lng: ${longitude.toFixed(5)}${gpsAccuracy ? ` (±${Math.round(gpsAccuracy)}m)` : ''}`}
                      className="flex-1 border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl px-3 py-2 text-xs font-mono"
                    />
                    <button onClick={handleAutoLocate} type="button" className="bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1 transition">
                      <Navigation className="h-3.5 w-3.5" /> GPS
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Street Address / Landmark (Additional Location Context)
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="e.g. 12th Main Road, Near Metro Pillar 140, Indiranagar"
                    className="w-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Image (Mandatory) */}
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Evidence Photo <span className="text-rose-500 font-extrabold">* (Compulsory)</span>
                </label>
                <label className={`flex flex-col items-center justify-center border-2 border-dashed ${evidenceMismatchError ? 'border-rose-400 dark:border-rose-600 bg-rose-50/50 dark:bg-rose-950/20' : !imageFile ? 'border-amber-300 dark:border-amber-600 bg-amber-50/40 dark:bg-amber-950/20' : 'border-emerald-300 dark:border-emerald-600 bg-emerald-50/30 dark:bg-emerald-950/20'} rounded-xl p-4 cursor-pointer hover:border-blue-400 dark:hover:border-blue-600 transition`}>
                  {imageFile ? (
                    <div className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400 font-semibold">
                      <CheckCircle2 className="h-4 w-4" /> {imageFile.name}
                    </div>
                  ) : (
                    <>
                      <ImageIcon className="h-6 w-6 text-amber-500 mb-1" />
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Click to capture / upload evidence photo *</span>
                      <span className="text-[10px] text-slate-500">Image is mandatory for multimodal evidence verification</span>
                    </>
                  )}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => {
                    if (e.target.files?.[0]) {
                      const f = e.target.files[0];
                      setImageFile(f);
                      setEvidenceMismatchError(null);
                      setEvidenceVerificationResult(null);
                      setAllowManualReview(false);
                      if (description.trim().length >= 3) {
                        runEvidenceVerification(f, description, selectedCategoryId);
                      }
                    }
                  }} />
                </label>

                {/* AI Vision Verification Loading State */}
                {isVerifyingEvidence && (
                  <div className="mt-2.5 bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl p-3 flex items-center gap-3 animate-pulse">
                    <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
                    <div className="text-xs text-blue-900 dark:text-blue-200">
                      <p className="font-bold">🤖 AI Vision Verifying Evidence...</p>
                      <p className="text-[11px] text-blue-700 dark:text-blue-300">Checking photo alignment with Qwen2.5-VL & Multimodal Vision models.</p>
                    </div>
                  </div>
                )}

                {/* Structured Verification Result */}
                {!isVerifyingEvidence && evidenceVerificationResult && (
                  <div className="mt-2.5 space-y-2">
                    {evidenceVerificationResult.verdict === 'MATCH' && (
                      <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl p-3 flex items-start gap-2.5">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <div className="text-xs text-emerald-900 dark:text-emerald-200">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold">AI Vision Match Confirmed</span>
                            <span className="text-[10px] bg-emerald-100 dark:bg-emerald-900 text-emerald-800 dark:text-emerald-300 font-mono px-1.5 py-0.5 rounded">
                              {evidenceVerificationResult.provider || 'Qwen2.5-VL'}
                            </span>
                          </div>
                          <p className="mt-0.5 text-emerald-800 dark:text-emerald-300">{evidenceVerificationResult.explanation}</p>
                        </div>
                      </div>
                    )}

                    {evidenceVerificationResult.verdict === 'MISMATCH' && (
                      <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl p-3 flex items-start gap-2.5">
                        <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                        <div className="text-xs text-rose-900 dark:text-rose-200">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold">⛔ Evidence Mismatch — Submission Blocked</span>
                            <span className="text-[10px] bg-rose-100 dark:bg-rose-900 text-rose-800 dark:text-rose-300 font-mono px-1.5 py-0.5 rounded">
                              {evidenceVerificationResult.provider || 'Qwen2.5-VL'}
                            </span>
                          </div>
                          <p className="mt-0.5 text-rose-800 dark:text-rose-300">{evidenceVerificationResult.explanation}</p>
                          <p className="mt-1 text-[11px] font-medium text-rose-700 dark:text-rose-400">Please choose or capture a photo showing the reported civic hazard to proceed.</p>
                        </div>
                      </div>
                    )}

                    {evidenceVerificationResult.verdict === 'UNCERTAIN' && (
                      <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-3 space-y-2">
                        <div className="flex items-start gap-2.5">
                          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                          <div className="text-xs text-amber-900 dark:text-amber-200">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold">⚠️ Ambiguous or Unclear Evidence Photo</span>
                              <span className="text-[10px] bg-amber-100 dark:bg-amber-900 text-amber-800 dark:text-amber-300 font-mono px-1.5 py-0.5 rounded">
                                {evidenceVerificationResult.provider || 'Qwen2.5-VL'}
                              </span>
                            </div>
                            <p className="mt-0.5 text-amber-800 dark:text-amber-300">{evidenceVerificationResult.explanation}</p>
                          </div>
                        </div>
                        <div className="flex gap-2 pt-1 border-t border-amber-200 dark:border-amber-800">
                          <label className="flex-1 bg-white dark:bg-slate-800 hover:bg-slate-100 text-slate-800 dark:text-slate-200 text-xs font-bold py-2 rounded-lg text-center cursor-pointer border border-amber-300 dark:border-amber-700 transition">
                            📸 Upload Clearer Photo
                            <input type="file" accept="image/*" className="hidden" onChange={(e) => {
                              if (e.target.files?.[0]) {
                                const f = e.target.files[0];
                                setImageFile(f);
                                setEvidenceVerificationResult(null);
                                runEvidenceVerification(f, description, selectedCategoryId);
                              }
                            }} />
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              setAllowManualReview(true);
                              handleSubmitGrievance(undefined, true);
                            }}
                            disabled={isSubmitting}
                            className="flex-1 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold py-2 rounded-lg shadow-sm transition"
                          >
                            🛡️ Flag for Manual Review & Submit
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {evidenceMismatchError && !evidenceVerificationResult && (
                  <div className="mt-2 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl p-3 flex items-start gap-2.5">
                    <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div className="text-xs text-rose-800 dark:text-rose-300">
                      <p className="font-bold">Evidence Verification Failed</p>
                      <p className="mt-0.5 leading-relaxed">{evidenceMismatchError}</p>
                      <p className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">Please choose or capture a photo matching your issue description to proceed.</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Duplicate Warning */}
              {isDuplicateChecking && (
                <div className="flex items-center gap-2 text-xs text-slate-500 bg-slate-50 dark:bg-slate-800 rounded-lg px-3 py-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" /> Checking for similar reports nearby...
                </div>
              )}
              {duplicateWarning?.is_duplicate && (
                <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                      <span className="text-xs font-bold text-amber-900 dark:text-amber-200">Similar Issue Found Nearby</span>
                    </div>
                    {duplicateWarning.impact_count && (
                      <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-900/60 px-2 py-0.5 rounded-full flex items-center gap-1">
                        <Users className="h-3 w-3" /> Reported by {duplicateWarning.impact_count} {duplicateWarning.impact_count === 1 ? 'person' : 'people'}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-amber-800 dark:text-amber-300/90 leading-relaxed">
                    This issue has already been reported nearby under <strong>Complaint #C-{duplicateWarning.parent_complaint_id || duplicateWarning.duplicate_of_id}</strong> (Status: <strong>{duplicateWarning.parent_status || 'In Progress'}</strong>). You will receive your own unique Report ID and can track live resolution progress.
                  </p>
                  <div className="flex gap-2 pt-1">
                    <button
                      onClick={() => handleSubmitGrievance(duplicateWarning.duplicate_of_id)}
                      disabled={isSubmitting || isVerifyingEvidence}
                      className="flex-1 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold py-2.5 rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition"
                    >
                      <ArrowRight className="h-3.5 w-3.5" /> Link Report (Get Report ID)
                    </button>
                    <button
                      onClick={() => handleSubmitGrievance()}
                      disabled={isSubmitting || isVerifyingEvidence}
                      className="flex-1 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-bold py-2.5 rounded-xl hover:bg-amber-100 dark:hover:bg-amber-900/30 transition"
                    >
                      File as Separate
                    </button>
                  </div>
                </div>
              )}

              {!duplicateWarning?.is_duplicate && (
                <button
                  onClick={() => handleSubmitGrievance()}
                  disabled={
                    isSubmitting ||
                    isVerifyingEvidence ||
                    !imageFile ||
                    evidenceVerificationResult?.verdict === 'MISMATCH' ||
                    (evidenceVerificationResult?.verdict === 'UNCERTAIN' && !allowManualReview)
                  }
                  className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white font-bold py-3 rounded-xl text-sm flex items-center justify-center gap-2 transition"
                >
                  {isSubmitting ? (
                    <><Loader2 className="h-4 w-4 animate-spin" /> Processing & Routing...</>
                  ) : isVerifyingEvidence ? (
                    <><Loader2 className="h-4 w-4 animate-spin" /> 🤖 Verifying Evidence with AI Vision...</>
                  ) : evidenceVerificationResult?.verdict === 'MISMATCH' ? (
                    <><AlertTriangle className="h-4 w-4" /> Submission Blocked (Photo Mismatch)</>
                  ) : (
                    <><MessageSquare className="h-4 w-4" /> Submit Complaint</>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Citizen Verify / Reopen Modal ─────────────────────────────────── */}
      {isVerifyModalOpen && verifyComplaint && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-md p-6 border border-slate-200 dark:border-slate-800">
            <h2 className="font-extrabold text-xl text-slate-900 dark:text-white mb-1">Verify Resolution</h2>
            <p className="text-xs text-slate-500 mb-4">Complaint #{verifyComplaint.id} — {verifyComplaint.category_name}</p>

            {/* Visual Resolution Proof in Modal */}
            {(() => {
              const resImgs = getResolutionImages(verifyComplaint);
              const repImgs = getReportingImages(verifyComplaint);
              if (resImgs.length === 0 && repImgs.length === 0) return null;

              return (
                <div className="mb-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Wrench className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Officer Submitted Work Photo:</span>
                    </span>
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold bg-emerald-50 dark:bg-emerald-950 px-2 py-0.5 rounded-full">
                      Inspect photo below
                    </span>
                  </div>

                  {resImgs.length > 0 ? (
                    <div className="space-y-2">
                      <div className="relative h-48 sm:h-52 w-full rounded-xl overflow-hidden border-2 border-emerald-400 dark:border-emerald-600 bg-slate-100 dark:bg-slate-800 shadow-sm group">
                        <img
                          src={getImageSrc(resImgs[0].image_url)}
                          alt="Resolution Proof"
                          className="w-full h-full object-cover"
                          onError={(e: any) => {
                            const target = e.currentTarget;
                            if (!target.dataset.tried) {
                              target.dataset.tried = '1';
                              target.src = getDirectUrl(resImgs[0].image_url);
                            }
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => setPreviewImage({
                            url: getImageSrc(resImgs[0].image_url),
                            title: "Officer Completed Work (After Repair)",
                            subtitle: `Resolution proof for Complaint #${verifyComplaint.id}`
                          })}
                          className="absolute top-2 right-2 bg-black/75 hover:bg-black text-white text-[10px] px-2 py-1 rounded-md font-bold shadow flex items-center gap-1 cursor-pointer"
                        >
                          <ZoomIn className="h-3 w-3" /> Zoom
                        </button>
                        <div className="absolute bottom-0 inset-x-0 bg-emerald-950/85 p-1 text-[10px] text-white text-center font-bold">
                          📸 Officer Repair Evidence Photo
                        </div>
                      </div>

                      {repImgs.length > 0 && (
                        <div className="flex items-center gap-2 p-2 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
                          <img
                            src={getImageSrc(repImgs[0].image_url)}
                            alt="Original Report"
                            className="w-10 h-10 rounded-lg object-cover border border-slate-300 dark:border-slate-600 shrink-0"
                            onError={(e: any) => {
                              const target = e.currentTarget;
                              if (!target.dataset.tried) {
                                target.dataset.tried = '1';
                                target.src = getDirectUrl(repImgs[0].image_url);
                              }
                            }}
                          />
                          <div className="text-[10px] flex-1">
                            <span className="font-bold text-slate-700 dark:text-slate-300 block">Original Issue (Before)</span>
                            <span className="text-slate-400">Compare with the repair photo above</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setPreviewImage({
                              url: getImageSrc(repImgs[0].image_url),
                              title: "Original Citizen Report (Before Fix)",
                              subtitle: `Complaint #${verifyComplaint.id}`
                            })}
                            className="text-[10px] text-blue-600 dark:text-blue-400 hover:underline font-bold px-2 py-1 cursor-pointer"
                          >
                            Compare
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-3 bg-amber-50 dark:bg-amber-950/20 rounded-xl border border-dashed border-amber-300 text-xs text-amber-700">
                      Officer marked as resolved without photo proof.
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1.5">Rate the resolution</label>
                <StarPicker value={feedbackRating} onChange={setFeedbackRating} />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">Remarks (Optional)</label>
                <textarea
                  value={feedbackRemarks}
                  onChange={(e) => setFeedbackRemarks(e.target.value)}
                  placeholder="Was the issue properly resolved? Any concerns?"
                  className="w-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white rounded-xl px-3 py-2 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                  rows={2}
                />
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => handleVerifyResolution(true)}
                  disabled={isVerifying}
                  className="flex-1 flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2.5 rounded-xl text-sm transition"
                >
                  <ThumbsUp className="h-4 w-4" /> Approve & Close
                </button>
                <button
                  onClick={() => handleVerifyResolution(false)}
                  disabled={isVerifying}
                  className="flex-1 flex items-center justify-center gap-2 bg-rose-600 hover:bg-rose-700 text-white font-bold py-2.5 rounded-xl text-sm transition"
                >
                  <ThumbsDown className="h-4 w-4" /> Reject & Reopen
                </button>
              </div>
              <button onClick={() => setIsVerifyModalOpen(false)} className="w-full text-xs text-slate-400 hover:text-slate-600 py-1 transition">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Already Reported (Duplicate Confirmation) Modal ─────────────────── */}
      {duplicateResultModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl w-full max-w-xl p-6 border border-slate-200 dark:border-slate-800 animate-in fade-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="flex items-start justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-amber-100 dark:bg-amber-950/50 flex items-center justify-center text-amber-600 dark:text-amber-400">
                  <Layers className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="font-extrabold text-xl text-slate-900 dark:text-white">Already Reported</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    This issue has already been reported by another citizen.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setDuplicateResultModal(null)}
                className="text-slate-400 hover:text-slate-600 text-xl font-bold transition p-1"
              >
                ✕
              </button>
            </div>

            {/* Modal Content */}
            <div className="py-4 space-y-4">
              <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 rounded-2xl p-4">
                <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed font-medium">
                  Your report has been linked to <strong className="font-bold text-amber-950 dark:text-amber-100">Complaint #C-{duplicateResultModal.parent_complaint_id || duplicateResultModal.duplicate_of_complaint_id}</strong>.
                  You can track live progress as the operational team resolves this issue.
                </p>
              </div>

              {/* Data Cards Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-3 border border-slate-100 dark:border-slate-700/60">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Your Report ID</span>
                  <span className="text-sm font-extrabold text-blue-600 dark:text-blue-400 mt-0.5 block">
                    #{duplicateResultModal.child_report_id || duplicateResultModal.id}
                  </span>
                </div>

                <div className="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-3 border border-slate-100 dark:border-slate-700/60">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Parent Complaint</span>
                  <span className="text-sm font-extrabold text-slate-900 dark:text-white mt-0.5 block">
                    #C-{duplicateResultModal.parent_complaint_id || duplicateResultModal.duplicate_of_complaint_id}
                  </span>
                </div>

                <div className="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-3 border border-slate-100 dark:border-slate-700/60">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Current Status</span>
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full mt-1 inline-block ${statusClass(duplicateResultModal.parent_status || duplicateResultModal.status)}`}>
                    {duplicateResultModal.parent_status || duplicateResultModal.status}
                  </span>
                </div>

                <div className="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-3 border border-slate-100 dark:border-slate-700/60">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Category</span>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 mt-0.5 block truncate">
                    {duplicateResultModal.category_name}
                  </span>
                </div>

                <div className="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-3 border border-slate-100 dark:border-slate-700/60">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Location</span>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 mt-0.5 block truncate" title={duplicateResultModal.location_address}>
                    {duplicateResultModal.location_address || 'Nearby'}
                  </span>
                </div>

                <div className="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-3 border border-slate-100 dark:border-slate-700/60">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Reports</span>
                  <span className="text-xs font-bold text-purple-700 dark:text-purple-300 mt-0.5 flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" />
                    <span>{duplicateResultModal.impact_count || 1} Citizens</span>
                  </span>
                </div>
              </div>

              {/* Progress Stepper Card */}
              <div className="bg-slate-50 dark:bg-slate-800/40 rounded-2xl p-4 border border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Parent Ticket Progress
                  </span>
                  <span className="text-[10px] text-slate-500 font-semibold">
                    Live Operational Stages
                  </span>
                </div>
                <ParentProgressStepper
                  status={duplicateResultModal.parent_status || duplicateResultModal.status}
                  evidenceCheck={duplicateResultModal.evidence_check}
                  isReopened={duplicateResultModal.reopen_count > 0}
                />
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
              <button
                onClick={() => {
                  const targetId = duplicateResultModal.child_report_id || duplicateResultModal.id;
                  const found = complaints.find(c => c.id === targetId) || duplicateResultModal;
                  setSelectedComplaint(found);
                  setDuplicateResultModal(null);
                }}
                className="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 px-4 rounded-xl text-sm flex items-center justify-center gap-2 shadow-lg shadow-blue-500/20 transition"
              >
                <ArrowRight className="h-4 w-4" /> View Progress
              </button>
              <button
                onClick={() => setDuplicateResultModal(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── High-Resolution Image Lightbox Modal ────────────────────────── */}
      {previewImage && (
        <div 
          className="fixed inset-0 bg-black/85 backdrop-blur-md z-[60] flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => setPreviewImage(null)}
        >
          <div 
            className="relative max-w-4xl w-full max-h-[92vh] flex flex-col bg-slate-900 border border-slate-700 rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 bg-slate-950 border-b border-slate-800 text-white">
              <div>
                <h3 className="font-bold text-sm text-white flex items-center gap-2">
                  <span>{previewImage.title}</span>
                </h3>
                {previewImage.subtitle && (
                  <p className="text-xs text-slate-400 mt-0.5">{previewImage.subtitle}</p>
                )}
              </div>
              <button 
                onClick={() => setPreviewImage(null)}
                className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center transition cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto flex items-center justify-center p-2 sm:p-4 bg-black/50">
              <img
                src={previewImage.url}
                alt={previewImage.title}
                className="max-h-[75vh] w-auto max-w-full object-contain rounded-lg shadow-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
