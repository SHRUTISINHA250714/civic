/**
 * Backend origin. Set NEXT_PUBLIC_API_URL in the hosting environment
 * (e.g. https://api.example.com). Falls back to the local FastAPI dev server.
 */
export const API_ORIGIN = (process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
const API_BASE = `${API_ORIGIN}/api/v1`;

const isAbsolute = (url: string) => url.startsWith("http://") || url.startsWith("https://");

/** Media URL served through the range-enabled streaming endpoint (images, audio). */
export function getMediaUrl(url: string | null | undefined): string {
  if (!url) return "";
  if (isAbsolute(url)) return url;
  const cleanPath = url.startsWith("/") ? url.slice(1) : url;
  return `${API_ORIGIN}/api/v1/complaints/media-stream/${cleanPath}`;
}

/** Direct static-file URL, used as a fallback when the streaming endpoint fails. */
export function getDirectStaticUrl(url: string | null | undefined): string {
  if (!url) return "";
  if (isAbsolute(url)) return url;
  const cleanPath = url.startsWith("/") ? url.slice(1) : url;
  return `${API_ORIGIN}/${cleanPath.startsWith("static/") ? cleanPath : "static/" + cleanPath}`;
}

// Token storage helpers with localStorage & sessionStorage redundancy
export const tokenStorage = {
  setToken: (token: string) => {
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("civic_token", token);
        sessionStorage.setItem("civic_token", token);
      } catch (e) {
        console.warn("Storage write error", e);
      }
    }
  },
  getToken: () => {
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem("civic_token") || sessionStorage.getItem("civic_token");
      } catch {
        return null;
      }
    }
    return null;
  },
  clearToken: () => {
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem("civic_token");
        localStorage.removeItem("civic_user");
        sessionStorage.removeItem("civic_token");
        sessionStorage.removeItem("civic_user");
      } catch (e) {}
    }
  },
  setUserInfo: (user: any) => {
    if (typeof window !== "undefined" && user) {
      try {
        const str = JSON.stringify(user);
        localStorage.setItem("civic_user", str);
        sessionStorage.setItem("civic_user", str);
      } catch (e) {
        console.warn("User info storage error", e);
      }
    }
  },
  getUserInfo: () => {
    if (typeof window !== "undefined") {
      try {
        const user = localStorage.getItem("civic_user") || sessionStorage.getItem("civic_user");
        return user ? JSON.parse(user) : null;
      } catch {
        return null;
      }
    }
    return null;
  },
  ensureSession: async (expectedRole?: string) => {
    const token = tokenStorage.getToken();
    if (!token) return null;
    
    const user = tokenStorage.getUserInfo();
    if (user && (!expectedRole || user.role?.toLowerCase() === expectedRole.toLowerCase())) {
      return user;
    }
    
    // If user info is missing from storage or role needs confirmation, re-validate with backend
    try {
      const me = await api.getMe();
      if (me) {
        const userInfo = {
          id: me.id,
          name: me.name,
          email: me.email,
          role: me.role?.name || me.role || (typeof me.role_id === 'number' && me.role_id === 1 ? 'Citizen' : 'Officer')
        };
        tokenStorage.setUserInfo(userInfo);
        if (!expectedRole || userInfo.role?.toLowerCase() === expectedRole.toLowerCase()) {
          return userInfo;
        }
      }
    } catch (err) {
      console.warn("Session re-validation failed:", err);
      tokenStorage.clearToken();
      return null;
    }
    return null;
  }
};

async function errorMessage(response: Response): Promise<string> {
  if (response.status === 413) return "The files are too large. Please use a smaller photo or a shorter recording.";
  const { detail } = await response.json().catch(() => ({ detail: null }));
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail[0]?.msg) {
    const field = String(detail[0].loc?.at(-1) ?? "").replace(/_/g, " ");
    return `${field ? field[0].toUpperCase() + field.slice(1) + ": " : ""}${detail[0].msg}`;
  }
  return `Something went wrong on the server (${response.status}). Please try again.`;
}

// Generic fetch wrapper with auth header
async function apiFetch(endpoint: string, options: RequestInit = {}) {
  const token = tokenStorage.getToken();
  
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  
  const config = {
    ...options,
    headers
  };
  
  try {
    const response = await fetch(`${API_BASE}${endpoint}`, config);
    
    if (response.status === 401 && token) {
      // The session has ended: sign in again rather than showing errors everywhere.
      tokenStorage.clearToken();
      window.location.assign("/login?expired=1");
      throw new Error("Your session has ended. Please sign in again.");
    }
    if (!response.ok) {
      throw new Error(await errorMessage(response));
    }

    return await response.json();
  } catch (err: any) {
    if (err.name === "TypeError" || err.message === "Failed to fetch") {
      throw new Error("Unable to reach the server. Please check your connection and try again.");
    }
    throw err;
  }
}

const postJson = (endpoint: string, data: object) => apiFetch(endpoint, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(data),
});

let statusRequest: Promise<{ email?: boolean }> | null = null;

export const api = {
  /**
   * Which optional features the server has. Called as soon as a public page opens, because it
   * also wakes the server: the free plan puts it to sleep when nobody is using the site.
   */
  status: () => {
    statusRequest ??= fetch(`${API_ORIGIN}/health`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("not ready"))))
      .catch(() => { statusRequest = null; return {}; });
    return statusRequest;
  },

  // Auth APIs
  register: async (data: any) => {
    return apiFetch("/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
  },
  
  login: async (form: FormData) => {
    try {
      const response = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        body: form // URL encoded / form data for OAuth2 request
      });
      
      if (!response.ok) {
        throw new Error(await errorMessage(response));
      }
      
      const data = await response.json();
      tokenStorage.setToken(data.access_token);
      tokenStorage.setUserInfo({
        id: data.user_id,
        name: data.name,
        email: data.email,
        role: data.role
      });
      return data;
    } catch (err: any) {
      if (err.name === "TypeError" || err.message === "Failed to fetch") {
        throw new Error("Unable to reach the server. Please check your connection and try again.");
      }
      throw err;
    }
  },
  
  forgotPassword: async (email: string) => postJson("/auth/forgot-password", { email }),
  resetPassword: async (token: string, password: string) => postJson("/auth/reset-password", { token, password }),
  confirmEmail: async (token: string) => postJson("/auth/confirm-email", { token }),
  sendConfirmation: async () => postJson("/auth/send-confirmation", {}),

  getMe: async () => {
    return apiFetch("/auth/me");
  },
  
  updateProfile: async (data: any) => {
    return apiFetch("/auth/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
  },

  // Complaints APIs
  getDepartmentsAndCategories: async () => {
    return apiFetch("/complaints/departments-categories");
  },

  previewAI: async (description: string) => {
    const fd = new FormData();
    fd.append("description", description);
    return apiFetch("/complaints/preview-ai", {
      method: "POST",
      body: fd
    });
  },

  checkDuplicate: async (formData: FormData) => {
    return apiFetch("/complaints/check-duplicate", {
      method: "POST",
      body: formData
    });
  },

  verifyEvidence: async (formData: FormData) => {
    return apiFetch("/complaints/verify-evidence", {
      method: "POST",
      body: formData
    });
  },
  
  raiseComplaint: async (formData: FormData) => {
    return apiFetch("/complaints", {
      method: "POST",
      body: formData
    });
  },
  
  /** Speech to text. Returns { text, ok, message }. */
  transcribe: async (audio: File) => {
    const fd = new FormData();
    fd.append("audio_file", audio);
    return apiFetch("/complaints/transcribe", { method: "POST", body: fd });
  },

  /** One page of light rows plus the number of complaints under each tab. */
  getComplaints: async (params: { tab?: string; search?: string; page?: number; page_size?: number } = {}) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value) query.set(key, String(value));
    return apiFetch(`/complaints?${query}`);
  },

  getNearbyComplaints: async (lat: number, lon: number, radius = 1000) => {
    return apiFetch(`/complaints/nearby?latitude=${lat}&longitude=${lon}&radius_meters=${radius}`);
  },
  
  getComplaintById: async (id: number) => {
    return apiFetch(`/complaints/${id}`);
  },
  
  updateComplaintStatus: async (id: number, status: string, remarks?: string) => {
    return apiFetch(`/complaints/${id}/status`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, remarks })
    });
  },
  
  resolveComplaint: async (id: number, formData: FormData) => {
    return apiFetch(`/complaints/${id}/resolve`, {
      method: "POST",
      body: formData
    });
  },

  /** Citizen verifies or rejects an officer's resolution */
  verifyResolution: async (id: number, data: {
    approve: boolean;
    feedback_rating?: number;
    feedback_remarks?: string;
  }) => {
    return apiFetch(`/complaints/${id}/verify-resolution`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
  },

  // Dashboard stats
  getDashboardStats: async (role: "citizen" | "officer" | "admin") => {
    return apiFetch(`/dashboard/${role}`);
  },

  /** Admin: manually trigger SLA status update across all active complaints */
  runSlaCheck: async () => {
    return apiFetch("/dashboard/admin/run-sla-check", { method: "POST" });
  },

  // Admin APIs
  getAdminDepartments: async () => {
    return apiFetch("/admin-control/departments");
  },
  
  getAdminCategories: async () => {
    return apiFetch("/admin-control/categories");
  },
  
  updateRoutingRule: async (id: number, data: { department_id: number; default_priority?: string }) => {
    return apiFetch(`/admin-control/categories/${id}/routing`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
  },
  
  getAdminOfficers: async () => {
    return apiFetch("/admin-control/officers");
  },
  
  getAdminCitizens: async () => {
    return apiFetch("/admin-control/citizens");
  },
  
  createOfficer: async (data: { name: string; email: string; password: string; phone?: string; department_id: number }) => {
    return apiFetch("/admin-control/officers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
  },

  updateOfficerStatus: async (id: number, status: string) => {
    return apiFetch(`/admin-control/officers/${id}/status`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status })
    });
  },
  
  updateCitizenStatus: async (id: number, status: string) => {
    return apiFetch(`/admin-control/citizens/${id}/status`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status })
    });
  },

  // Notifications APIs
  getNotifications: async () => {
    return apiFetch("/notifications");
  },
  
  markNotificationRead: async (id: number) => {
    return apiFetch(`/notifications/${id}/read`, { method: "PUT" });
  },
  
  markAllNotificationsRead: async () => {
    return apiFetch("/notifications/read-all", { method: "PUT" });
  },

  // Predictive Analytics APIs (Phase 16)
  getPredictiveOverview: async () => {
    return apiFetch("/predictive/overview");
  },

  estimateResolutionRisk: async (data: {
    category: string;
    ward?: string;
    priority?: string;
  }) => {
    return apiFetch("/predictive/estimate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
  },

};
export default api;
