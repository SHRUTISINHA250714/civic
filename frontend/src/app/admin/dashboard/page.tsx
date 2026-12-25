'use client';

import { useState, useEffect, ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { Loader2, Plus, RefreshCw, Search } from 'lucide-react';
import { api, tokenStorage } from '@/lib/api';
import { toast } from 'sonner';
import {
  AppHeader, Badge, Card, EmptyState, Field, Modal,
  PriorityBadge, SectionTitle, StatCard, Tabs, btn, cx,
  inputClass, labelClass, parseDate,
} from '@/components/ui';
import type { Tone } from '@/components/ui';

const MapComponent = dynamic(() => import('@/components/MapComponent'), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-slate-100 text-sm text-slate-500 dark:bg-slate-800 dark:text-slate-400">
      Loading map…
    </div>
  )
});

// Only wards listed here can be drawn on the map; the others still appear in the lists.
const BENGALURU_WARD_COORDS: Record<string, [number, number]> = {
  "Banaswadi": [13.0142, 77.6519],
  "Kammanahalli": [13.0094, 77.6378],
  "Vijanapura": [13.0035, 77.6698],
  "Jogupalya": [12.9734, 77.6277],
  "Shanthi Nagar": [12.9567, 77.5997],
  "Kavalbyrasandra": [13.0232, 77.6041],
  "Doddanekkundi": [12.9719, 77.7011],
  "Thanisandra": [13.0543, 77.6329],
  "HBR Layout": [13.0359, 77.6318],
  "Marathahalli": [12.9591, 77.6974],
  "Gandhi Nagar": [12.9792, 77.5794],
  "Jagajeevanram Nagar": [12.9547, 77.5501],
  "Shankaramata": [12.9934, 77.5512],
  "Basaveshwara Nagar": [12.9866, 77.5414],
  "Rajajinagar": [12.9915, 77.5524],
  "Malleshwaram": [13.0031, 77.5643],
  "Mahalakshmi Layout": [13.0144, 77.5422],
  "Govindaraja Nagar": [12.9691, 77.5284],
  "Uttarahalli": [12.9063, 77.5425],
  "Kumaraswamy Layout": [12.9056, 77.5587],
  "Giri Nagar": [12.9419, 77.5385],
  "Anjanapur": [12.8617, 77.5694],
  "Begur": [12.8803, 77.6256],
  "Singasandra": [12.8797, 77.6534],
  "Jayanagar": [12.9308, 77.5838],
  "JP Nagar": [12.9077, 77.5857],
  "Padmanabhanagar": [12.9181, 77.5577],
  "Koramangala": [12.9352, 77.6245],
  "Whitefield": [12.9698, 77.7499],
  "Varthur": [12.9406, 77.7471],
  "Bellandur": [12.9260, 77.6762],
  "Hoodi": [12.9918, 77.7161],
  "Garudacharpalya": [12.9882, 77.7032],
  "Hagadur": [12.9611, 77.7456],
  "HSR Layout": [12.9121, 77.6446],
  "Bommanahalli": [12.9029, 77.6242],
  "Hongasandra": [12.8988, 77.6289],
  "Madivala": [12.9216, 77.6186],
  "Jaraganahalli": [12.8994, 77.5759],
  "Arakere": [12.8845, 77.5974],
  "Byatarayanapura": [13.0617, 77.5938],
  "Vishwanathnagenahalli": [13.0302, 77.5925],
  "Yelahanka Satellite Town": [13.1007, 77.5963],
  "Chowdeshwari": [13.1124, 77.6015],
  "Atturu": [13.1251, 77.5762],
  "Kengeri": [12.9177, 77.4838],
  "Rajarajeshwari Nagar": [12.9260, 77.5186],
  "Jnana Bharathi": [12.9419, 77.5029],
  "Hemmigepura": [12.8797, 77.5065],
  "Yeshwanthpur": [13.0238, 77.5529],
  "Chokkasandra": [13.0428, 77.5082],
  "T Dasarahalli": [13.0456, 77.5147],
  "Bagalakunte": [13.0567, 77.5034],
  "Peenya Industrial Area": [13.0285, 77.5197],
  "Heggere": [13.0478, 77.5284]
};

type SubTab = 'gis' | 'predictive' | 'categories' | 'officers' | 'citizens';

const SUB_TABS: Array<{ id: SubTab; label: string }> = [
  { id: 'gis', label: 'Map' },
  { id: 'predictive', label: 'Forecasts' },
  { id: 'categories', label: 'Routing rules' },
  { id: 'officers', label: 'Officers' },
  { id: 'citizens', label: 'Citizens' },
];

const selectClass =
  'cursor-pointer rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

const linkClass =
  'cursor-pointer text-sm font-medium text-blue-600 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-50 dark:text-blue-400 dark:hover:text-blue-300';

const thClass = 'px-4 py-2.5 text-left text-xs font-medium text-slate-500 dark:text-slate-400';
const tdClass = 'px-4 py-3 text-slate-700 dark:text-slate-300';

/** Shows a value, or a dash when the backend has not supplied one. */
function show(value: any, suffix = '', prefix = '') {
  if (value === undefined || value === null || value === '') return '—';
  return `${prefix}${typeof value === 'number' ? value.toLocaleString() : value}${suffix}`;
}

function riskTone(level?: string): Tone {
  if (level === 'Critical' || level === 'High') return 'red';
  if (level === 'Medium') return 'amber';
  return 'neutral';
}

/** Horizontal bar list: one blue series, values and share on the right. */
function BarList({ entries }: { entries: Array<[string, number]> }) {
  if (entries.length === 0) {
    return <p className="text-sm text-slate-500 dark:text-slate-400">No data yet.</p>;
  }
  const sorted = [...entries].sort((a, b) => b[1] - a[1]);
  const max = Math.max(...sorted.map(([, v]) => v), 1);
  const total = sorted.reduce((acc, [, v]) => acc + v, 0) || 1;
  return (
    <ul className="space-y-2.5">
      {sorted.map(([label, value]) => (
        <li key={label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate text-slate-700 dark:text-slate-300">{label}</span>
            <span className="shrink-0 tabular-nums text-slate-900 dark:text-white">
              {value}
              <span className="ml-1.5 text-xs text-slate-500 dark:text-slate-400">{((value / total) * 100).toFixed(0)}%</span>
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div className="h-full rounded-full bg-blue-600" style={{ width: `${(value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function LegendDot({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
      {children}
    </span>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative w-full sm:w-64">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className={cx(inputClass, 'pl-9')}
      />
    </div>
  );
}

export default function AdminDashboard() {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);

  // Dashboard states
  const [stats, setStats] = useState<any>({
    users: { total: 0, citizens: 0, officers: 0 },
    complaints: { total: 0, registered: 0, accepted: 0, in_progress: 0, resolved: 0, closed: 0 },
    category_distribution: {},
    department_distribution: {},
    officer_statistics: [],
    ai_monitoring: { total_predictions: 0, average_category_confidence: 0, average_priority_confidence: 0 },
    gis_hotspots: [],
    current_hotspots: []
  });

  // Map filters & layers
  const [gisAgencyFilter, setGisAgencyFilter] = useState<string>('all');
  const [gisCategoryFilter, setGisCategoryFilter] = useState<string>('all');
  const [gisPriorityFilter, setGisPriorityFilter] = useState<string>('all');
  const [gisStatusFilter, setGisStatusFilter] = useState<string>('all');
  const [gisDateFilter, setGisDateFilter] = useState<string>('all');
  const [gisLayer, setGisLayer] = useState<'all' | 'complaints' | 'current_hotspots' | 'wards'>('all');

  // Forecast states
  const [predictiveData, setPredictiveData] = useState<any>(null);
  const [estimateParams, setEstimateParams] = useState({ category: '', ward: '', priority: 'High' });
  const [estimateResult, setEstimateResult] = useState<any>(null);
  const [isEstimating, setIsEstimating] = useState(false);

  const [openedAt] = useState(() => Date.now());

  // Lists
  const [departments, setDepartments] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [citizens, setCitizens] = useState<any[]>([]);

  // Modals / Selection states
  const [selectedCategory, setSelectedCategory] = useState<any>(null);
  const [newDepartmentId, setNewDepartmentId] = useState<number>(0);
  const [newPriority, setNewPriority] = useState<string>('Medium');
  const [isAddingOfficer, setIsAddingOfficer] = useState(false);
  const [isSavingOfficer, setIsSavingOfficer] = useState(false);

  const [activeSubTab, setActiveSubTab] = useState<SubTab>('gis');
  const [isLoading, setIsLoading] = useState(false);
  const [isRunningSla, setIsRunningSla] = useState(false);

  // Client-side table search (presentation only)
  const [officerQuery, setOfficerQuery] = useState('');
  const [citizenQuery, setCitizenQuery] = useState('');

  // Each part appears as soon as it arrives; one failing does not hide the others.
  async function loadDashboardData() {
    setIsLoading(true);
    const results = await Promise.allSettled([
      api.getDashboardStats('admin').then(setStats),
      api.getAdminDepartments().then(setDepartments),
      api.getAdminCategories().then(setCategories),
      api.getAdminCitizens().then(setCitizens),
      api.getPredictiveOverview().then(setPredictiveData),
    ]);
    if (results.some((r) => r.status === 'rejected')) toast.error('Some of the dashboard could not be loaded. Try refreshing.');
    setIsLoading(false);
  }

  // Load user session
  useEffect(() => {
    let cancelled = false;
    tokenStorage.ensureSession("Admin").then((userInfo) => {
      if (cancelled) return;
      if (!userInfo) {
        toast.error("Please sign in as an administrator to continue.");
        router.push("/login");
      } else {
        setUser(userInfo);
        loadDashboardData();
      }
    });
    return () => { cancelled = true; };
  }, []);

  const handleLogout = () => {
    tokenStorage.clearToken();
    toast.success("Logged out successfully");
    router.push("/login");
  };

  const handleRunSlaCheck = async () => {
    setIsRunningSla(true);
    try {
      const res = await api.runSlaCheck();
      toast.success(res?.message || "SLA check complete.");
      loadDashboardData();
    } catch (err: any) {
      toast.error(err.message || "SLA check failed.");
    } finally {
      setIsRunningSla(false);
    }
  };

  const handleUpdateRouting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCategory) return;

    try {
      await api.updateRoutingRule(selectedCategory.id, {
        department_id: newDepartmentId,
        default_priority: newPriority
      });
      toast.success(`Routing rules for '${selectedCategory.name}' updated!`);
      setSelectedCategory(null);
      loadDashboardData();
    } catch (err: any) {
      toast.error(err.message || "Failed to update routing rules");
    }
  };

  const handleToggleOfficerStatus = async (id: number, currentStatus: string) => {
    const nextStatus = currentStatus === "On Duty" ? "Inactive" : "On Duty";
    try {
      const { message } = await api.updateOfficerStatus(id, nextStatus);
      toast.success(message, { duration: 7000 });
      loadDashboardData();
    } catch (err: any) {
      toast.error(err.message || "Failed to update officer status.");
    }
  };

  const handleToggleCitizenStatus = async (id: number, currentStatus: string) => {
    const nextStatus = currentStatus === "Active" ? "Suspended" : "Active";
    try {
      await api.updateCitizenStatus(id, nextStatus);
      toast.success("Citizen status updated successfully!");
      loadDashboardData();
    } catch (err: any) {
      toast.error(err.message || "Failed to update citizen status.");
    }
  };

  const handleAddOfficer = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setIsSavingOfficer(true);
    try {
      await api.createOfficer({
        name: form.name, email: form.email, password: form.password,
        phone: form.phone || undefined, department_id: Number(form.department_id),
      });
      toast.success(`${form.name} can now sign in as an officer.`);
      setIsAddingOfficer(false);
      loadDashboardData();
    } catch (err: any) {
      toast.error(err.message || 'The officer could not be added.');
    } finally {
      setIsSavingOfficer(false);
    }
  };

  const handleEstimateRisk = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsEstimating(true);
    try {
      const res = await api.estimateResolutionRisk(estimateParams);
      setEstimateResult(res);
    } catch (err: any) {
      toast.error(err.message || "Estimation failed");
    } finally {
      setIsEstimating(false);
    }
  };

  const resetGisFilters = () => {
    setGisAgencyFilter('all');
    setGisCategoryFilter('all');
    setGisPriorityFilter('all');
    setGisStatusFilter('all');
    setGisDateFilter('all');
    setGisLayer('all');
  };

  // 14-day intake forecast (inline SVG line chart)
  const renderTimeSeriesChart = () => {
    const forecast: any[] = predictiveData?.forecast || [];
    if (forecast.length === 0) {
      return <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">{isLoading ? 'Loading' : 'No forecast available.'}</p>;
    }

    const maxVal = Math.ceil(Math.max(...forecast.map((f) => f.high)) / 200) * 200;
    const x = (i: number) => 40 + i * 32;
    const y = (value: number) => 140 - (value / maxVal) * 110;
    const points = forecast.map((f, i) => `${x(i)},${y(f.total)}`).join(' ');
    const band = [
      ...forecast.map((f, i) => `${x(i)},${y(f.high)}`),
      ...forecast.map((f, i) => `${x(i)},${y(f.low)}`).reverse(),
    ].join(' ');

    return (
      <div className="w-full overflow-x-auto">
        <svg
          viewBox="0 0 500 172"
          className="h-auto w-full min-w-[480px]"
          role="img"
          aria-label="Expected new complaints per day for the next 14 days"
        >
          {/* Grid lines with value axis */}
          {[0, 0.5, 1].map((p, i) => (
            <g key={i}>
              <line
                x1="34"
                y1={30 + p * 110}
                x2="480"
                y2={30 + p * 110}
                strokeWidth="1"
                className="stroke-slate-200 dark:stroke-slate-800"
              />
              <text
                x="28"
                y={30 + p * 110 + 4}
                textAnchor="end"
                fontSize="11"
                className="fill-slate-400 dark:fill-slate-500"
              >
                {Math.round(maxVal * (1 - p))}
              </text>
            </g>
          ))}

          {/* Likely range */}
          <polygon points={band} fill="#2563EB" fillOpacity="0.1" />

          {/* Trend line */}
          <polyline
            points={points}
            fill="none"
            stroke="#2563EB"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Data points */}
          {forecast.map((f, i) => (
            <g key={f.date}>
              <circle cx={x(i)} cy={y(f.total)} r="3" fill="#2563EB" className="stroke-white dark:stroke-slate-900" strokeWidth="1.5">
                <title>{`${f.date}: about ${f.total} (${f.low} to ${f.high})`}</title>
              </circle>
              {i % 2 === 0 && (
                <text x={x(i)} y="158" textAnchor="middle" fontSize="11" className="fill-slate-500 dark:fill-slate-400">{f.date}</text>
              )}
            </g>
          ))}
        </svg>
      </div>
    );
  };

  const wards: any[] = predictiveData?.wards || [];
  const issueShares = Object.entries(predictiveData?.forecast_by_issue || {}) as Array<[string, number]>;
  const delayByKind = (Object.entries(predictiveData?.delay_by_kind || {}) as Array<[string, number]>).sort((x, y) => y[1] - x[1]);

  // ── Map filtering ───────────────────────────────────────────────────────────
  const rawComplaints = stats.gis_hotspots || [];
  const filteredComplaints = rawComplaints.filter((c: any) => {
    if (gisAgencyFilter !== 'all') {
      const matchAgency = (c.agency || c.department || '').toLowerCase() === gisAgencyFilter.toLowerCase();
      if (!matchAgency) return false;
    }
    if (gisCategoryFilter !== 'all') {
      if ((c.category || '').toLowerCase() !== gisCategoryFilter.toLowerCase()) return false;
    }
    if (gisPriorityFilter !== 'all') {
      if ((c.priority || '').toLowerCase() !== gisPriorityFilter.toLowerCase()) return false;
    }
    if (gisStatusFilter !== 'all') {
      if ((c.status || '').toLowerCase() !== gisStatusFilter.toLowerCase()) return false;
    }
    if (gisDateFilter !== 'all' && c.created_at) {
      const created = parseDate(c.created_at).getTime();
      const diffDays = (openedAt - created) / (1000 * 60 * 60 * 24);
      if (gisDateFilter === 'today' && diffDays > 1) return false;
      if (gisDateFilter === '7d' && diffDays > 7) return false;
      if (gisDateFilter === '30d' && diffDays > 30) return false;
    }
    return true;
  });

  const totalFilteredImpact = filteredComplaints.reduce((acc: number, c: any) => acc + (c.impact_count || 1), 0);

  const mapMarkers = (gisLayer === 'all' || gisLayer === 'complaints')
    ? filteredComplaints.map((c: any) => ({
        id: c.id,
        latitude: c.lat,
        longitude: c.lon,
        title: c.title || `Complaint #${c.id}`,
        status: c.status,
        category: c.category,
        impact_count: c.impact_count || 1,
        priority: c.priority,
        agency: c.agency || c.department,
        department: c.department,
        location_address: c.location_address
      }))
    : [];

  const currentHotspotsList = (gisLayer === 'all' || gisLayer === 'current_hotspots')
    ? (stats.current_hotspots || []).map((h: any) => ({
        name: h.name,
        latitude: h.lat,
        longitude: h.lon,
        type: 'current' as const,
        intensity_score: h.intensity_score,
        active_complaint_count: h.active_complaint_count,
        total_impact_count: h.total_impact_count,
        top_category: h.top_category,
        department: h.department
      }))
    : [];

  const wardMarkers = (gisLayer === 'all' || gisLayer === 'wards')
    ? wards.filter((w) => BENGALURU_WARD_COORDS[w.ward]).map((w) => ({
        name: w.ward,
        latitude: BENGALURU_WARD_COORDS[w.ward][0],
        longitude: BENGALURU_WARD_COORDS[w.ward][1],
        type: 'predicted' as const,
        top_category: w.top_issue,
        change_pct: Math.round(w.change_pct),
      }))
    : [];

  const allHotspotMarkers = [...currentHotspotsList, ...wardMarkers];

  const filtersActive =
    gisAgencyFilter !== 'all' || gisCategoryFilter !== 'all' || gisPriorityFilter !== 'all' ||
    gisStatusFilter !== 'all' || gisDateFilter !== 'all' || gisLayer !== 'all';

  // ── Derived display values ──────────────────────────────────────────────────
  const complaints = stats.complaints || {};
  const sla = stats.sla_monitoring || {};
  const openCount = (complaints.registered || 0) + (complaints.accepted || 0) + (complaints.in_progress || 0) + (complaints.reopened || 0);

  const statusEntries: Array<[string, number]> = ([
    ['Registered', complaints.registered],
    ['Accepted', complaints.accepted],
    ['In progress', complaints.in_progress],
    ['Resolved', complaints.resolved],
    ['Closed', complaints.closed],
    ['Reopened', complaints.reopened],
  ] as Array<[string, number | undefined]>)
    .filter(([, v]) => typeof v === 'number')
    .map(([k, v]) => [k, v as number]);

  const categoryEntries = Object.entries(stats.category_distribution || {}) as Array<[string, number]>;
  const departmentEntries = Object.entries(stats.department_distribution || {}) as Array<[string, number]>;

  const officerRows: any[] = (stats.officer_statistics || []).filter((off: any) => {
    const q = officerQuery.trim().toLowerCase();
    if (!q) return true;
    return `${off.name || ''} ${off.department || ''}`.toLowerCase().includes(q);
  });

  const citizenRows = citizens.filter((cit) => {
    const q = citizenQuery.trim().toLowerCase();
    if (!q) return true;
    return `${cit.name || ''} ${cit.email || ''} ${cit.phone || ''}`.toLowerCase().includes(q);
  });

  const tabs = SUB_TABS.map((t) => ({
    ...t,
    count:
      t.id === 'categories' ? categories.length
      : t.id === 'officers' ? (stats.officer_statistics || []).length
      : t.id === 'citizens' ? citizens.length
      : undefined,
  }));

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 font-sans dark:bg-slate-950">
      <AppHeader portal="Administration" userName={user?.name} onLogout={handleLogout}>
        <button
          onClick={loadDashboardData}
          disabled={isLoading}
          aria-label="Refresh data"
          title="Refresh data"
          className={cx(btn.ghost, 'px-2.5')}
        >
          <RefreshCw className={cx('h-4 w-4', isLoading && 'animate-spin')} />
        </button>
        <button onClick={handleRunSlaCheck} disabled={isRunningSla} className={cx(btn.secondary, 'hidden py-1.5 md:inline-flex')}>
          {isRunningSla && <Loader2 className="h-4 w-4 animate-spin" />}
          Check deadlines now
        </button>
      </AppHeader>

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 md:px-6">
        {/* Headline numbers */}
        <section className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <StatCard label="Total complaints" value={show(complaints.total)} />
          <StatCard label="Open" value={show(openCount)} tone="blue" />
          <StatCard label="Resolved" value={show(complaints.resolved)} tone="green" />
          <StatCard
            label="Past SLA deadline"
            value={show(sla.sla_breached)}
            tone={sla.sla_breached > 0 ? 'red' : 'neutral'}
            hint={typeof sla.sla_warning === 'number' ? `${sla.sla_warning} at risk` : undefined}
          />
          <StatCard label="SLA compliance" value={show(sla.compliance_percent, '%')} />
          <StatCard
            label="Hotspots"
            value={show(stats.current_hotspots?.length)}
            tone={stats.current_hotspots?.length > 0 ? 'amber' : 'neutral'}
            hint="2 or more open in 1 km"
          />
        </section>

        <Tabs tabs={tabs} value={activeSubTab} onChange={setActiveSubTab} />

        {/* ── Map ─────────────────────────────────────────────────────────── */}
        {activeSubTab === 'gis' && (
          <div className="space-y-6">
            <Card className="overflow-hidden">
              {/* Filter bar */}
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                <select aria-label="Agency" value={gisAgencyFilter} onChange={(e) => setGisAgencyFilter(e.target.value)} className={selectClass}>
                  <option value="all">All agencies</option>
                  {Object.keys(stats.department_distribution || {}).sort().map((code) => <option key={code} value={code}>{code}</option>)}
                </select>

                <select aria-label="Category" value={gisCategoryFilter} onChange={(e) => setGisCategoryFilter(e.target.value)} className={selectClass}>
                  <option value="all">All categories</option>
                  {[...new Set<string>(rawComplaints.map((c: any) => c.category))].sort().map((name) => <option key={name} value={name}>{name}</option>)}
                </select>

                <select aria-label="Priority" value={gisPriorityFilter} onChange={(e) => setGisPriorityFilter(e.target.value)} className={selectClass}>
                  <option value="all">All priorities</option>
                  <option value="Critical">Critical (24h)</option>
                  <option value="High">High (48h)</option>
                  <option value="Medium">Medium (72h)</option>
                  <option value="Low">Low (120h)</option>
                </select>

                <select aria-label="Status" value={gisStatusFilter} onChange={(e) => setGisStatusFilter(e.target.value)} className={selectClass}>
                  <option value="all">All statuses</option>
                  <option value="Registered">Registered</option>
                  <option value="Accepted">Accepted</option>
                  <option value="In Progress">In progress</option>
                  <option value="Reopened">Reopened</option>
                  <option value="Resolved">Resolved</option>
                </select>

                <select aria-label="Date range" value={gisDateFilter} onChange={(e) => setGisDateFilter(e.target.value)} className={selectClass}>
                  <option value="all">Any time</option>
                  <option value="today">Last 24 hours</option>
                  <option value="7d">Last 7 days</option>
                  <option value="30d">Last 30 days</option>
                </select>

                <span className="mx-1 hidden h-5 w-px bg-slate-200 dark:bg-slate-700 sm:block" />

                <select aria-label="Map layers" value={gisLayer} onChange={(e: any) => setGisLayer(e.target.value)} className={selectClass}>
                  <option value="all">Show everything</option>
                  <option value="complaints">Complaints only</option>
                  <option value="current_hotspots">Current hotspots only</option>
                  <option value="wards">Wards to watch only</option>
                </select>

                {filtersActive && (
                  <button onClick={resetGisFilters} className={cx(linkClass, 'ml-1')}>Reset</button>
                )}

                <p className="ml-auto text-sm text-slate-500 dark:text-slate-400">
                  <span className="font-medium text-slate-900 dark:text-white">{filteredComplaints.length}</span>{' '}
                  {filteredComplaints.length === 1 ? 'complaint' : 'complaints'}, reported by{' '}
                  <span className="font-medium text-slate-900 dark:text-white">{totalFilteredImpact}</span>{' '}
                  {totalFilteredImpact === 1 ? 'person' : 'people'}
                </p>
              </div>

              {/* Map */}
              <div className="h-[560px] w-full">
                <MapComponent
                  center={[12.9716, 77.5946]}
                  zoom={12}
                  markers={mapMarkers}
                  hotspots={allHotspotMarkers}
                  interactive={true}
                />
              </div>

              {/* Legend */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-200 px-4 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                <LegendDot color="#3B82F6">Registered</LegendDot>
                <LegendDot color="#F59E0B">Accepted</LegendDot>
                <LegendDot color="#8B5CF6">In progress</LegendDot>
                <LegendDot color="#DB2777">Reopened</LegendDot>
                <LegendDot color="#10B981">Resolved</LegendDot>
                <span className="hidden h-3 w-px bg-slate-200 dark:bg-slate-700 sm:block" />
                <LegendDot color="#EF4444">Hotspot ({currentHotspotsList.length})</LegendDot>
                <LegendDot color="#6366F1">Ward to watch ({wardMarkers.length})</LegendDot>
                <span className="ml-auto text-slate-500 dark:text-slate-400">Select a marker for details.</span>
              </div>
            </Card>

            {/* Hotspot lists */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card className="p-5">
                <SectionTitle hint="Areas with the most open complaints right now.">
                  Current hotspots
                </SectionTitle>
                {(stats.current_hotspots && stats.current_hotspots.length > 0) ? (
                  <ul className="mt-3 max-h-[380px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                    {stats.current_hotspots.map((h: any, idx: number) => (
                      <li key={idx} className="flex items-start justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-white">{h.name}</p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {h.top_category} · {h.department} · {h.active_complaint_count} open · reported by {h.total_impact_count} people
                          </p>
                        </div>
                        <span className="shrink-0 text-sm tabular-nums text-slate-700 dark:text-slate-300" title="Intensity score out of 100">
                          {h.intensity_score}<span className="text-xs text-slate-400">/100</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState title="No hotspots right now" hint="Clusters appear here when open complaints concentrate in one area." />
                )}
              </Card>

              <Card className="p-5">
                <SectionTitle hint="Biggest rise in BBMP complaints against the same three months a year earlier.">
                  Wards to watch
                </SectionTitle>
                {wards.length > 0 ? (
                  <ul className="mt-3 max-h-[380px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                    {wards.map((w) => (
                      <li key={w.ward} className="flex items-start justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-white">
                            {w.ward}
                            <span className="ml-1.5 text-xs font-normal text-slate-500 dark:text-slate-400">{w.zone} zone</span>
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {w.last_90_days.toLocaleString()} complaints, up from {w.same_period_last_year.toLocaleString()} · mostly {w.top_issue.toLowerCase()}
                          </p>
                        </div>
                        <span className="shrink-0 text-sm font-medium tabular-nums text-amber-700 dark:text-amber-400">+{Math.round(w.change_pct)}%</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState title={isLoading ? 'Loading' : 'No ward stands out'} />
                )}
              </Card>
            </div>

            {/* Breakdown */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <Card className="space-y-4 p-5">
                <SectionTitle>By status</SectionTitle>
                <BarList entries={statusEntries} />
              </Card>
              <Card className="space-y-4 p-5">
                <SectionTitle>By department</SectionTitle>
                <BarList entries={departmentEntries} />
              </Card>
              <Card className="space-y-4 p-5">
                <SectionTitle>By category</SectionTitle>
                <BarList entries={categoryEntries} />
              </Card>
            </div>
          </div>
        )}

        {/* ── Forecasts ───────────────────────────────────────────────────── */}
        {activeSubTab === 'predictive' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              {/* 14-day forecast */}
              <Card className="space-y-4 p-5 lg:col-span-2">
                <SectionTitle
                  hint="Expected BBMP complaints per day across the city. The shaded band is the usual margin of error."
                  action={predictiveData ? (
                    <p className="shrink-0 text-right text-sm text-slate-500 dark:text-slate-400">
                      <span className="block text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
                        {predictiveData.forecast_total.toLocaleString()}
                      </span>
                      expected in total
                    </p>
                  ) : undefined}
                >
                  Next 14 days
                </SectionTitle>
                {renderTimeSeriesChart()}
              </Card>
              <Card className="space-y-4 p-5">
                <SectionTitle hint="Share of the next 14 days.">By kind of issue</SectionTitle>
                <BarList entries={issueShares} />
              </Card>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              {/* Slow kinds of issue */}
              <Card className="space-y-4 p-5 lg:col-span-2">
                <SectionTitle hint="Share of past complaints still open 30 days or more after being filed.">What tends to get stuck</SectionTitle>
                <ul className="space-y-2.5">
                  {delayByKind.map(([kind, pct]) => (
                    <li key={kind}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="text-slate-700 dark:text-slate-300">{kind}</span>
                        <span className="tabular-nums text-slate-900 dark:text-white">{pct}%</span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className="h-full rounded-full bg-blue-600" style={{ width: `${pct}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>

              {/* Estimator */}
              <Card className="space-y-4 p-5">
                <SectionTitle hint="For one category in one ward.">Check the risk of a long delay</SectionTitle>
                <form onSubmit={handleEstimateRisk} className="space-y-3">
                  <div>
                    <label htmlFor="est-category" className={labelClass}>Category</label>
                    <select id="est-category" required value={estimateParams.category} onChange={(e) => setEstimateParams({ ...estimateParams, category: e.target.value })} className={inputClass}>
                      <option value="" disabled>Choose</option>
                      {categories.map((cat) => <option key={cat.id} value={cat.name}>{cat.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="est-ward" className={labelClass}>Ward</label>
                    <select id="est-ward" value={estimateParams.ward} onChange={(e) => setEstimateParams({ ...estimateParams, ward: e.target.value })} className={inputClass}>
                      <option value="">Whole city</option>
                      {(predictiveData?.ward_names || []).map((name: string) => <option key={name} value={name}>{name}</option>)}
                    </select>
                  </div>
                  <button type="submit" disabled={isEstimating} className={cx(btn.primary, 'w-full')}>
                    {isEstimating && <Loader2 className="h-4 w-4 animate-spin" />}
                    Check
                  </button>
                </form>

                {estimateResult && (
                  <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                    <Field label="Still open after 30 days">
                      <span className="mr-2 tabular-nums">{estimateResult.long_delay_pct}%</span>
                      <Badge tone={estimateResult.risk_level === 'Low' ? 'green' : riskTone(estimateResult.risk_level)}>{estimateResult.risk_level}</Badge>
                    </Field>
                    <ul className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
                      {estimateResult.reasons.map((reason: string) => <li key={reason}>{reason}</li>)}
                    </ul>
                  </div>
                )}
              </Card>
            </div>

            {predictiveData && (
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Based on {predictiveData.source.records.toLocaleString()} public BBMP complaints from {predictiveData.source.from.slice(0, 4)} to{' '}
                {parseDate(predictiveData.source.to).toLocaleDateString([], { month: 'long', year: 'numeric' })}, so power (BESCOM) and water (BWSSB) are not covered.
                Checked on past data the figures were not built from: two-week totals were off by {predictiveData.volume_check.error_pct}% on average,
                and delay risk ranked a slow complaint above a fast one {Math.round(predictiveData.delay_check.auc * 100)}% of the time.
              </p>
            )}
          </div>
        )}

        {/* ── Routing rules ───────────────────────────────────────────────── */}
        {activeSubTab === 'categories' && (
          <Card className="overflow-hidden">
            <div className="px-5 pb-3 pt-5">
              <SectionTitle hint="Which department receives each complaint category, and its default priority. Changes apply to new complaints.">
                Routing rules
              </SectionTitle>
            </div>
            {categories.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y border-slate-200 dark:border-slate-800">
                      <th className={thClass}>Category</th>
                      <th className={thClass}>Department</th>
                      <th className={thClass}>Default priority</th>
                      <th className={cx(thClass, 'text-right')}><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {categories.map((cat) => (
                      <tr key={cat.id}>
                        <td className={cx(tdClass, 'font-medium text-slate-900 dark:text-white')}>{cat.name}</td>
                        <td className={tdClass}>{cat.department_name}</td>
                        <td className={tdClass}>
                          {cat.default_priority ? <PriorityBadge priority={cat.default_priority} /> : '—'}
                        </td>
                        <td className={cx(tdClass, 'text-right')}>
                          <button
                            onClick={() => {
                              setSelectedCategory(cat);
                              setNewDepartmentId(cat.department_id);
                              setNewPriority(cat.default_priority);
                            }}
                            className={linkClass}
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="No categories found" />
            )}
          </Card>
        )}

        {/* ── Officers ────────────────────────────────────────────────────── */}
        {activeSubTab === 'officers' && (
          <Card className="overflow-hidden">
            <div className="px-5 pb-3 pt-5">
              <SectionTitle
                hint="Workload and duty status for each field officer."
                action={
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <SearchBox value={officerQuery} onChange={setOfficerQuery} placeholder="Search officers" />
                    <button onClick={() => setIsAddingOfficer(true)} className={btn.primary}><Plus className="h-4 w-4" /> Add officer</button>
                  </div>
                }
              >
                Officers
              </SectionTitle>
            </div>
            {officerRows.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y border-slate-200 dark:border-slate-800">
                      <th className={thClass}>Name</th>
                      <th className={thClass}>Department</th>
                      <th className={cx(thClass, 'text-right')}>Open</th>
                      <th className={cx(thClass, 'text-right')}>Resolved</th>
                      <th className={cx(thClass, 'text-right')}>Past SLA</th>
                      <th className={thClass}>Status</th>
                      <th className={cx(thClass, 'text-right')}><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {officerRows.map((off: any) => (
                      <tr key={off.id}>
                        <td className={cx(tdClass, 'font-medium text-slate-900 dark:text-white')}>{off.name}</td>
                        <td className={tdClass}>{off.department}</td>
                        <td className={cx(tdClass, 'text-right tabular-nums')}>{show(off.active_load)}</td>
                        <td className={cx(tdClass, 'text-right tabular-nums')}>{show(off.completed)}</td>
                        <td className={cx(tdClass, 'text-right tabular-nums', off.sla_breached > 0 && 'text-red-600 dark:text-red-400')}>
                          {show(off.sla_breached)}
                        </td>
                        <td className={tdClass}>
                          <Badge tone={off.status === 'On Duty' ? 'green' : 'neutral'}>{off.status}</Badge>
                        </td>
                        <td className={cx(tdClass, 'text-right')}>
                          <button onClick={() => handleToggleOfficerStatus(off.id, off.status)} className={linkClass}>
                            {off.status === 'On Duty' ? 'Set inactive' : 'Set on duty'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                title={officerQuery ? 'No officers match your search' : 'No officers found'}
              />
            )}
          </Card>
        )}

        {/* ── Citizens ────────────────────────────────────────────────────── */}
        {activeSubTab === 'citizens' && (
          <Card className="overflow-hidden">
            <div className="px-5 pb-3 pt-5">
              <SectionTitle
                hint="Registered citizen accounts. Suspended accounts cannot sign in."
                action={<SearchBox value={citizenQuery} onChange={setCitizenQuery} placeholder="Search citizens" />}
              >
                Citizens
              </SectionTitle>
            </div>
            {citizenRows.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y border-slate-200 dark:border-slate-800">
                      <th className={thClass}>Name</th>
                      <th className={thClass}>Email</th>
                      <th className={thClass}>Phone</th>
                      <th className={thClass}>Status</th>
                      <th className={cx(thClass, 'text-right')}><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {citizenRows.map((cit) => (
                      <tr key={cit.id}>
                        <td className={cx(tdClass, 'font-medium text-slate-900 dark:text-white')}>{cit.name}</td>
                        <td className={tdClass}>{cit.email}</td>
                        <td className={tdClass}>{cit.phone || '—'}</td>
                        <td className={tdClass}>
                          <Badge tone={cit.status === 'Active' ? 'green' : 'red'}>{cit.status}</Badge>
                        </td>
                        <td className={cx(tdClass, 'text-right')}>
                          <button onClick={() => handleToggleCitizenStatus(cit.id, cit.status)} className={linkClass}>
                            {cit.status === 'Active' ? 'Suspend' : 'Activate'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                title={citizenQuery ? 'No citizens match your search' : 'No citizens found'}
              />
            )}
          </Card>
        )}
      </main>

      {/* Add officer */}
      <Modal
        open={isAddingOfficer}
        onClose={() => setIsAddingOfficer(false)}
        title="Add an officer"
        subtitle="They sign in with this email and password, and new complaints for the department are shared with them."
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setIsAddingOfficer(false)} className={btn.secondary}>Cancel</button>
            <button type="submit" form="officer-form" disabled={isSavingOfficer} className={btn.primary}>
              {isSavingOfficer && <Loader2 className="h-4 w-4 animate-spin" />} Add officer
            </button>
          </div>
        }
      >
        <form id="officer-form" onSubmit={handleAddOfficer} className="space-y-4">
          <div>
            <label htmlFor="officer-name" className={labelClass}>Name</label>
            <input id="officer-name" name="name" required className={inputClass} />
          </div>
          <div>
            <label htmlFor="officer-email" className={labelClass}>Email</label>
            <input id="officer-email" name="email" type="email" required className={inputClass} />
          </div>
          <div>
            <label htmlFor="officer-phone" className={labelClass}>Phone <span className="font-normal text-slate-500">(optional)</span></label>
            <input id="officer-phone" name="phone" type="tel" className={inputClass} />
          </div>
          <div>
            <label htmlFor="officer-department" className={labelClass}>Department</label>
            <select id="officer-department" name="department_id" required className={inputClass}>
              {departments.map((dept) => <option key={dept.id} value={dept.id}>{dept.code} – {dept.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="officer-password" className={labelClass}>Password</label>
            <input id="officer-password" name="password" type="password" autoComplete="new-password" minLength={8} required className={inputClass} />
          </div>
        </form>
      </Modal>

      {/* Edit routing rule */}
      <Modal
        open={!!selectedCategory}
        onClose={() => setSelectedCategory(null)}
        title={`Edit routing: ${selectedCategory?.name ?? ''}`}
        subtitle="Applies to complaints filed from now on."
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSelectedCategory(null)} className={btn.secondary}>Cancel</button>
            <button type="submit" form="routing-rule-form" className={btn.primary}>Save</button>
          </div>
        }
      >
        <form id="routing-rule-form" onSubmit={handleUpdateRouting} className="space-y-4">
          <div>
            <label htmlFor="routing-department" className={labelClass}>Department</label>
            <select
              id="routing-department"
              value={newDepartmentId}
              onChange={(e) => setNewDepartmentId(parseInt(e.target.value))}
              className={inputClass}
            >
              {departments.map((dept) => (
                <option key={dept.id} value={dept.id}>{dept.code} – {dept.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="routing-priority" className={labelClass}>Default priority</label>
            <select
              id="routing-priority"
              value={newPriority}
              onChange={(e) => setNewPriority(e.target.value)}
              className={inputClass}
            >
              <option value="Low">Low</option>
              <option value="Medium">Medium</option>
              <option value="High">High</option>
              <option value="Critical">Critical</option>
            </select>
          </div>
        </form>
      </Modal>
    </div>
  );
}
