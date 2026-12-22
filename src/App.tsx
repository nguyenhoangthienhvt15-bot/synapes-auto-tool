import { useState, useEffect, useRef, Suspense } from 'react';
import {
  Project, UserAccount, EngineerSheetRow, Skill, AIProviderConfig, AIProviderId, ConnectedChannelAccount
} from './types';
import {
  INITIAL_SHEET_ROWS, INITIAL_SKILLS
} from './data/mockData';
import {
  fetchGoogleSheetLive, getCachedSheetRows, cacheSheetRows,
  changePasswordSecureWithQuota, getStoredRegistrations, verifyAccountLogin,
  verifyLoginViaAppsScriptWebhook, resolveUserPlanTier, isPlaceholderCredential
} from './services/googleSheetService';
import {
  getActiveSession, setActiveSession, clearActiveSession,
  getUserProfile, saveUserProfile, EMPTY_AI_CONFIG, getDisconnectedChannels,
  syncUserProfileToServer, restoreUserProfileFromServer, exportUserProfileBackupFile,
  fetchLiveChannelsAndDriveForUser, persistLiveSocialSnapshotLocally,
  hydrateFullAccountProfileFromLocalVault, mergeProjectsServerFirst, UserProfileData
} from './services/userProfileService';
import { deleteProjectVideoBlobFromIdb } from './services/localAccountVaultIdb';

// Core Critical Components (Static for Instant First Paint)
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { Footer } from './components/Footer';
import { UnauthenticatedWorkspace } from './components/UnauthenticatedWorkspace';
import { ViewLoadingSkeleton } from './components/ViewLoadingSkeleton';
import { StudioErrorBoundary } from './components/StudioErrorBoundary';
import { SynapesIntroOverlay } from './components/SynapesIntroOverlay';
import { lazyWithRetry } from './utils/lazyWithRetry';

// Icons
import { CheckCircle2, Plus } from 'lucide-react';

// Lazy-Loaded Workspaces, Secondary Views & Heavy Modals (Code-Split + Auto-Retry)
const ProjectsListView = lazyWithRetry(() =>
  import('./components/ProjectsListView').then((m) => ({ default: m.ProjectsListView }))
);
const ProjectReviewWorkspace = lazyWithRetry(() =>
  import('./components/ProjectReviewWorkspace').then((m) => ({ default: m.ProjectReviewWorkspace }))
);
const RegisterModal = lazyWithRetry(() =>
  import('./components/RegisterModal').then((m) => ({ default: m.RegisterModal }))
);
const AuthModal = lazyWithRetry(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const CreateProjectModal = lazyWithRetry(() =>
  import('./components/CreateProjectModal').then((m) => ({ default: m.CreateProjectModal }))
);
const VideoClonerView = lazyWithRetry(() =>
  import('./components/VideoClonerView').then((m) => ({ default: m.VideoClonerView }))
);
const CalendarView = lazyWithRetry(() =>
  import('./components/CalendarView').then((m) => ({ default: m.CalendarView }))
);
const SkillsManagerView = lazyWithRetry(() =>
  import('./components/SkillsManagerView').then((m) => ({ default: m.SkillsManagerView }))
);
const SocialChannelsView = lazyWithRetry(() =>
  import('./components/SocialChannelsView').then((m) => ({ default: m.SocialChannelsView }))
);
const DriveBackupView = lazyWithRetry(() =>
  import('./components/DriveBackupView').then((m) => ({ default: m.DriveBackupView }))
);
const VoiceStudioLabsView = lazyWithRetry(() =>
  import('./components/VoiceStudioLabsView').then((m) => ({ default: m.VoiceStudioLabsView }))
);
const UserGuideView = lazyWithRetry(() =>
  import('./components/UserGuideView').then((m) => ({ default: m.UserGuideView }))
);
const AiEngineSettingsView = lazyWithRetry(() =>
  import('./components/AiEngineSettingsView').then((m) => ({ default: m.AiEngineSettingsView }))
);
const PolicyModal = lazyWithRetry(() =>
  import('./components/PolicyModal').then((m) => ({ default: m.PolicyModal }))
);
const MultiClipStitcherStudio = lazyWithRetry(() =>
  import('./components/MultiClipStitcherStudio').then((m) => ({ default: m.MultiClipStitcherStudio }))
);

const VALID_STUDIO_VIEWS = new Set([
  'pending-approval',
  'review',
  'in-progress',
  'completed',
  'video-cloner',
  'calendar',
  'skills',
  'channels',
  'connect-youtube',
  'connect-tiktok',
  'connect-facebook',
  'drive-backup',
  'voice-studio-labs',
  'user-guide',
  'ai-engine',
]);

function normalizeViewTarget(rawView: string): string {
  const clean = String(rawView || '').trim();
  if (clean === 'social-channels') return 'channels';
  if (clean === 'voice-studio') return 'voice-studio-labs';
  return VALID_STUDIO_VIEWS.has(clean) ? clean : 'pending-approval';
}

function pickPendingProject(list: Project[]): Project | null {
  return (
    list.find((p) => p.status === 'pending_approval' || (p.status as string) === 'pending') || null
  );
}

export function App() {
  // State: User authentication (MẶC ĐỊNH LÀ CHƯA ĐĂNG NHẬP, KHÔNG CÒN VIP-001)
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() => {
    return getActiveSession();
  });

  // State: Collapsible Sidebar (Sliding/Hiding Dock with LocalStorage persistence)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('synapes_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);

  const handleToggleSidebar = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('synapes_sidebar_collapsed', String(next));
      } catch {
      /* ignore */
    }
      return next;
    });
  };

  // State: Google Sheet for Devs (ưu tiên cache hoặc mặc định từ Sheet)
  const [sheetRows, setSheetRows] = useState<EngineerSheetRow[]>(() => {
    const cached = getCachedSheetRows();
    return cached && cached.length > 0 ? cached : INITIAL_SHEET_ROWS;
  });
  // Syncing state removed (unused in UI)
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isChangePasswordModalOpen, setIsChangePasswordModalOpen] = useState(false);
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [introOverlayState, setIntroOverlayState] = useState<{
    visible: boolean;
    readyForReveal: boolean;
    triggerKey: number;
    variant: 'entry' | 'login';
    userCode?: string;
    userName?: string;
  }>({
    visible: true,
    readyForReveal: false,
    triggerKey: 1,
    variant: 'entry',
  });
  const hasSyncedSheetOnBootRef = useRef(false);
  const hasRegisteredSwRef = useRef(false);

  // State: Projects & Skills & AI Config & Kênh (Khởi tạo theo tài khoản thực tế)
  const [projects, setProjects] = useState<Project[]>([]);
  const [skills, setSkills] = useState<Skill[]>(INITIAL_SKILLS);
  const [aiConfig, setAiConfig] = useState<AIProviderConfig>(EMPTY_AI_CONFIG);
  const [selectedAiProvider, setSelectedAiProvider] = useState<string>('gemini');
  const [channels, setChannels] = useState<ConnectedChannelAccount[]>(getDisconnectedChannels());
  const [driveEmail, setDriveEmail] = useState<string>('');
  const [isDriveConnected, setIsDriveConnected] = useState<boolean>(false);
  const [loginAnimTrigger, setLoginAnimTrigger] = useState<number>(0);

  // Navigation & Workspace Views (Persist across browser refresh / tab discard)
  const [activeView, setActiveView] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem('synapes_active_view') || 'pending-approval';
      return normalizeViewTarget(saved);
    } catch {
      return 'pending-approval';
    }
  });
  const [hasMountedCloner, setHasMountedCloner] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('synapes_active_view') === 'video-cloner';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('synapes_active_view', activeView);
    } catch {
      /* ignore */
    }
  }, [activeView]);

  const [selectedProject, setSelectedProject] = useState<Project | null>(null);

  // Cửa sổ 2: Stitcher Studio
  const [stitcherProject, setStitcherProject] = useState<Project | null>(null);

  // Modals
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [preselectedSkillId, setPreselectedSkillId] = useState<string | null>(null);
  const [policyModalType, setPolicyModalType] = useState<string | null>(null);
  const [toastNotification, setToastNotification] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastNotification(msg);
    setTimeout(() => setToastNotification(null), 4000);
  };

  const handleNavigateView = (targetView: string) => {
    setIsMobileMenuOpen(false);
    const cleanTarget = String(targetView || '').trim();
    if (cleanTarget === 'auth-modal') {
      if (currentUser?.isLoggedIn) {
        setIsChangePasswordModalOpen(true);
      } else {
        setIsAuthModalOpen(true);
      }
      return;
    }
    const normalized = normalizeViewTarget(cleanTarget);
    if (normalized === 'video-cloner') {
      setHasMountedCloner(true);
    }
    setActiveView(normalized);
    if (normalized === 'pending-approval') {
      setSelectedProject(pickPendingProject(projects));
    }
  };

  const currentUserRef = useRef(currentUser);
  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  // Nạp nhanh hồ sơ từ bộ nhớ cục bộ ngay lập tức (0ms), trì hoãn đồng bộ máy chủ tới sau hiệu ứng mở đầu
  useEffect(() => {
    let cancelled = false;
    const rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      const user = currentUserRef.current;
      if (user && user.isLoggedIn && user.code) {
        const profile = getUserProfile(user.code, user.name, user.email);
        setAiConfig(profile.aiConfig);
        setSelectedAiProvider(profile.aiConfig.activeProvider || profile.aiConfig.mode || 'gemini');
        setProjects(profile.projects);
        setChannels(profile.channels);
        setDriveEmail(profile.driveEmail);
        setIsDriveConnected(profile.driveConnected);
        setSelectedProject(pickPendingProject(profile.projects));
      } else {
        setAiConfig(EMPTY_AI_CONFIG);
        setProjects([]);
        setChannels(getDisconnectedChannels());
        setDriveEmail('');
        setIsDriveConnected(false);
        setSelectedProject(null);
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [currentUser?.code, currentUser?.isLoggedIn]);

  // Đồng bộ hồ sơ từ máy chủ + trạng thái OAuth/Drive thực tế chỉ sau khi intro kết thúc
  useEffect(() => {
    if (introOverlayState.visible) return;
    const user = currentUserRef.current;
    if (!user || !user.isLoggedIn || !user.code) return;
    let isCancelled = false;
    const activeCode = user.code;

    void Promise.all([
      restoreUserProfileFromServer(activeCode),
      fetchLiveChannelsAndDriveForUser(activeCode, getDisconnectedChannels()),
      hydrateFullAccountProfileFromLocalVault(activeCode, user.name, user.email),
    ]).then(([res, liveSocial, localIdb]) => {
      if (isCancelled) return;
      const synced = res.success && res.profile ? res.profile : null;
      const mergedProjects = mergeProjectsServerFirst(
        synced?.projects || [],
        localIdb?.projects || []
      );

      if (synced || localIdb) {
        const effectiveAiConfig = synced?.aiConfig || localIdb?.aiConfig || EMPTY_AI_CONFIG;
        setAiConfig(effectiveAiConfig);
        setSelectedAiProvider(effectiveAiConfig.activeProvider || effectiveAiConfig.mode || 'gemini');
        setProjects(mergedProjects);
        setSelectedProject((prev) => {
          if (prev) {
            const matched = mergedProjects.find((p) => p.id === prev.id);
            if (matched && (matched.status === 'pending_approval' || (matched.status as string) === 'pending')) {
              return matched;
            }
          }
          return pickPendingProject(mergedProjects);
        });

        // If server had no backup yet (e.g. fresh ephemeral deploy) or was missing local projects, re-hydrate server from local vault
        if (localIdb && (!synced || mergedProjects.length > (synced.projects || []).length)) {
          void syncUserProfileToServer(activeCode, {
            ...localIdb,
            aiConfig: effectiveAiConfig,
            projects: mergedProjects,
          });
        }
      }

      const authoritativeChannels = liveSocial.hasAuthoritativeChannels
        ? liveSocial.channels
        : synced?.channels;
      const authoritativeDriveEmail = liveSocial.hasAuthoritativeDrive
        ? liveSocial.driveEmail
        : synced?.driveEmail;
      const authoritativeDriveConnected = liveSocial.hasAuthoritativeDrive
        ? liveSocial.driveConnected
        : synced?.driveConnected;

      if (authoritativeChannels) {
        setChannels(authoritativeChannels);
      }
      if (authoritativeDriveEmail !== undefined) {
        setDriveEmail(authoritativeDriveEmail);
      }
      if (authoritativeDriveConnected !== undefined) {
        setIsDriveConnected(authoritativeDriveConnected);
      }
      if (liveSocial.hasAuthoritativeChannels || liveSocial.hasAuthoritativeDrive) {
        persistLiveSocialSnapshotLocally(activeCode, {
          ...(liveSocial.hasAuthoritativeChannels ? { channels: liveSocial.channels } : {}),
          ...(liveSocial.hasAuthoritativeDrive
            ? { driveEmail: liveSocial.driveEmail, driveConnected: liveSocial.driveConnected }
            : {}),
        });
      }
    });

    return () => {
      isCancelled = true;
    };
  }, [currentUser?.code, currentUser?.isLoggedIn, introOverlayState.visible]);

  // Đồng bộ thời gian thực từ Google Sheet
  const handleSyncSheet = async (silent: boolean = false) => {
    try {
      const rows = await fetchGoogleSheetLive();
      if (rows && rows.length > 0) {
        setSheetRows(rows);
        if (!silent) {
          showToast(`Đã đồng bộ ${rows.length} tài khoản từ Google Sheet thành công!`);
        }
      } else if (!silent) {
        showToast('Không lấy được dữ liệu mới từ Sheet, giữ nguyên danh sách hiện tại.');
      }
    } catch (e) {
      console.warn('Sync sheet error:', e);
      if (!silent) {
        showToast('Lỗi khi đồng bộ Google Sheet.');
      }
    }
  };

  // Đăng ký Service Worker & nạp Google Fonts stylesheet sau khi hiệu ứng mở đầu hoàn tất (tránh giật style-recalc giữa Act 2)
  useEffect(() => {
    if (introOverlayState.visible) return;

    if (typeof document !== 'undefined' && !document.getElementById('synapes-google-fonts')) {
      const link = document.createElement('link');
      link.id = 'synapes-google-fonts';
      link.rel = 'stylesheet';
      link.href =
        'https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:ital,wght@0,400;0,500;0,600;0,700;0,800;1,400&family=Lora:ital,wght@0,500;0,600;0,700;1,500&family=JetBrains+Mono:wght@400;500;600;700&display=swap';
      document.head.appendChild(link);
    }

    if (!hasRegisteredSwRef.current) {
      hasRegisteredSwRef.current = true;
      if (typeof window !== 'undefined' && 'serviceWorker' in navigator && import.meta.env.PROD) {
        navigator.serviceWorker.register('/sw.js').catch(() => {});
      }
    }
  }, [introOverlayState.visible]);

  const handleSyncSheetRef = useRef(handleSyncSheet);
  useEffect(() => {
    handleSyncSheetRef.current = handleSyncSheet;
  });

  // Tự động đồng bộ Google Sheet sau khi hiệu ứng mở đầu hoàn tất (tránh cạnh tranh luồng chính lúc boot)
  useEffect(() => {
    if (introOverlayState.visible || hasSyncedSheetOnBootRef.current) return;
    hasSyncedSheetOnBootRef.current = true;

    const win = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(() => handleSyncSheetRef.current(true), { timeout: 1200 });
      return () => win.cancelIdleCallback?.(idleId);
    }
    const timer = window.setTimeout(() => handleSyncSheetRef.current(true), 200);
    return () => window.clearTimeout(timer);
  }, [introOverlayState.visible]);

  const pendingCount = projects.filter((p) => p.status === 'pending_approval').length;

  const handleLogin = async (code: string, pass: string): Promise<boolean> => {
    const codeClean = code.trim().toUpperCase();
    const passClean = pass.trim();

    if (!codeClean || !passClean || isPlaceholderCredential(codeClean) || isPlaceholderCredential(passClean)) {
      return false;
    }

    // 0. Xác thực bảo mật phía máy chủ qua Server API (Zero-Exposure Authentication)
    try {
      const serverAuthRes = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: codeClean, password: passClean }),
      });
      if (serverAuthRes.ok) {
        const authData = await serverAuthRes.json();
        if (authData.success && authData.user) {
          const baseUser: UserAccount = {
            code: authData.user.code,
            name: authData.user.name,
            email: authData.user.email,
            isLoggedIn: true,
            isDefaultPassword: Boolean(authData.user.isDefaultPassword),
            planTier: authData.user.planTier,
          };
          const userAccount: UserAccount = {
            ...baseUser,
            planTier: authData.user.planTier || resolveUserPlanTier(baseUser, sheetRows),
          };
          try {
            localStorage.setItem(`synapes_explicit_login_${userAccount.code}`, 'true');
            if (authData.authToken) {
              sessionStorage.setItem(`synapes_auth_token_${userAccount.code.toUpperCase()}`, authData.authToken);
              sessionStorage.setItem('synapes_auth_token', authData.authToken);
            }
          } catch {
      /* ignore */
    }

          setCurrentUser(userAccount);
          setActiveSession(userAccount);
          setIsChangePasswordModalOpen(false);
          setIntroOverlayState((prev) => ({
            visible: true,
            readyForReveal: false,
            triggerKey: prev.triggerKey + 1,
            variant: 'login',
            userCode: userAccount.code,
            userName: userAccount.name,
          }));

          setIsAuthModalOpen(false);
          return true;
        }
      } else if (
        serverAuthRes.status === 400 ||
        serverAuthRes.status === 401 ||
        serverAuthRes.status === 403 ||
        serverAuthRes.status === 429
      ) {
        if (serverAuthRes.status === 429) {
          showToast('Bạn thử đăng nhập quá nhiều lần. Vui lòng đợi 1 phút rồi thử lại.');
        }
        return false;
      }
    } catch {
      // Không fallback sang mật khẩu cục bộ ở môi trường production
      if (import.meta.env.PROD) {
        return false;
      }
    }

    // 1. Đồng bộ nếu máy chủ chưa cung cấp auth endpoint
    let currentRows = sheetRows;
    try {
      const liveRows = await fetchGoogleSheetLive();
      if (liveRows && liveRows.length > 0) {
        setSheetRows(liveRows);
        currentRows = liveRows;
      }
    } catch (err) {
      console.warn('Auto live sync error during login', err);
    }

    // 2. Tìm hàng tài khoản trong danh sách Sheet hiện tại, khởi tạo, hoặc hồ sơ đăng ký đã duyệt
    let row = currentRows.find((r) => r.code.toUpperCase() === codeClean);
    if (!row) {
      row = INITIAL_SHEET_ROWS.find((r) => r.code.toUpperCase() === codeClean);
    }
    if (!row) {
      const approved = getStoredRegistrations().find(
        (r) =>
          r.isApproved &&
          r.assignedCode &&
          r.assignedCode.toUpperCase() === codeClean &&
          !isPlaceholderCredential(r.assignedCode) &&
          !isPlaceholderCredential(r.assignedPassword)
      );
      if (approved && approved.assignedCode) {
        row = {
          code: approved.assignedCode,
          clientName: approved.fullName,
          registeredGmail: approved.email,
          currentTempPassword: approved.assignedPassword || '',
          lastIssuedTime: approved.registeredAt,
          accountStatus: 'never_changed',
          engineerNotes: 'Hồ sơ duyệt từ hệ thống',
        };
      }
    }

    let resolvedUserAccount: UserAccount | null = null;
    if (row) {
      const authCheck = verifyAccountLogin(codeClean, passClean, row);
      if (authCheck.valid) {
        const sheetBaseUser: UserAccount = {
          code: row.code,
          name: row.clientName,
          email: row.registeredGmail,
          isLoggedIn: true,
          isDefaultPassword: authCheck.isDefaultPassword,
        };
        resolvedUserAccount = {
          ...sheetBaseUser,
          planTier: resolveUserPlanTier(sheetBaseUser, currentRows),
        };
      }
    }

    // 3. Fallback trực tiếp tới Apps Script Web App (/exec) nếu GViz bị hạn chế quyền
    if (!resolvedUserAccount) {
      try {
        const gasAuth = await verifyLoginViaAppsScriptWebhook(codeClean, passClean);
        if (gasAuth && gasAuth.valid && gasAuth.user) {
          const gasBaseUser: UserAccount = {
            code: gasAuth.user.code || codeClean,
            name: gasAuth.user.name || 'Khách Hàng Studio',
            email: gasAuth.user.email || '',
            isLoggedIn: true,
            isDefaultPassword: Boolean(gasAuth.user.isDefaultPassword),
            planTier: gasAuth.user.planTier,
          };
          resolvedUserAccount = {
            ...gasBaseUser,
            planTier: gasAuth.user.planTier || resolveUserPlanTier(gasBaseUser, currentRows),
          };
        }
      } catch {
        // ignore
      }
    }

    if (!resolvedUserAccount) {
      return false;
    }

    const userAccount: UserAccount = resolvedUserAccount;

    try {
      localStorage.setItem(`synapes_explicit_login_${userAccount.code}`, 'true');
    } catch {
      /* ignore */
    }

    setCurrentUser(userAccount);
    setActiveSession(userAccount);
    setIsChangePasswordModalOpen(false);
    setIntroOverlayState((prev) => ({
      visible: true,
      readyForReveal: false,
      triggerKey: prev.triggerKey + 1,
      variant: 'login',
      userCode: userAccount.code,
      userName: userAccount.name,
    }));

    setIsAuthModalOpen(false);
    return true;
  };

  const handleLogout = () => {
    try {
      if (currentUser?.code) {
        sessionStorage.removeItem(`synapes_auth_token_${currentUser.code.toUpperCase()}`);
      }
      sessionStorage.removeItem('synapes_auth_token');
      localStorage.removeItem('synapes_drive_email');
      localStorage.removeItem('synapes_drive_connected');
      localStorage.removeItem('synapes_connected_social_channels');
    } catch {
      /* ignore */
    }
    clearActiveSession();
    setIsChangePasswordModalOpen(false);
    setCurrentUser(null);
    setAiConfig(EMPTY_AI_CONFIG);
    setProjects([]);
    setChannels(getDisconnectedChannels());
    setDriveEmail('');
    setIsDriveConnected(false);
    setSelectedProject(null);
    setActiveView('pending-approval');
    showToast('Đã đăng xuất khỏi tài khoản Studio.');
  };

  const handleForceChangePassword = async (
    newPass: string
  ): Promise<{ ok: boolean; error?: string; remaining?: number }> => {
    if (!currentUser) return { ok: false, error: 'Chưa đăng nhập tài khoản.' };
    const now = new Date();
    const timeString = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')} ${now.getDate().toString().padStart(2, '0')}/${(now.getMonth() + 1).toString().padStart(2, '0')}/${now.getFullYear()}`;

    let sessionAuthToken = '';
    try {
      sessionAuthToken = sessionStorage.getItem(`synapes_auth_token_${currentUser.code.toUpperCase()}`) || '';
    } catch {
      /* ignore */
    }

    const res = await changePasswordSecureWithQuota({
      code: currentUser.code,
      newPassword: newPass,
      email: currentUser.email,
      fullName: currentUser.name,
      authToken: sessionAuthToken,
    });

    if (!res.success || !res.passwordHash) {
      showToast(res.error || 'Đã đạt giới hạn đổi mật khẩu hôm nay (tối đa 3 lần/ngày).');
      return { ok: false, error: res.error, remaining: res.remainingChangesToday };
    }

    const passHash = res.passwordHash;
    let updatedFound = false;
    const updated = sheetRows.map((r) => {
      if (r.code.toUpperCase() === currentUser.code.toUpperCase()) {
        updatedFound = true;
        return {
          ...r,
          currentTempPassword: `Đã đổi mật khẩu [🔒 ${passHash}]`,
          lastIssuedTime: timeString,
          accountStatus: 'custom_password_active' as const,
          engineerNotes: `${r.engineerNotes} | 🟢 Đã đổi mật khẩu (${timeString})`,
        };
      }
      return r;
    });
    if (!updatedFound) {
      updated.push({
        code: currentUser.code,
        clientName: currentUser.name,
        registeredGmail: currentUser.email,
        currentTempPassword: `Đã đổi mật khẩu [🔒 ${passHash}]`,
        lastIssuedTime: timeString,
        accountStatus: 'custom_password_active',
        engineerNotes: `🟢 Đã đổi mật khẩu (${timeString})`,
      });
    }

    setSheetRows(updated);
    cacheSheetRows(updated);
    const updatedUser: UserAccount = { ...currentUser, isDefaultPassword: false };
    setCurrentUser(updatedUser);
    setActiveSession(updatedUser);
    setIsChangePasswordModalOpen(false);
    showToast(
      `🔒 Đã đổi mật khẩu thành công (còn ${res.remainingChangesToday}/${res.dailyLimit} lượt hôm nay). Mật khẩu cũ đã bị khóa ngay lập tức!`
    );
    return { ok: true, remaining: res.remainingChangesToday };
  };

  const handleCreateProject = (newProject: Project) => {
    const updated = [newProject, ...projects];
    setProjects(updated);
    setSelectedProject(newProject);
    setActiveView('review');
    setIsCreateModalOpen(false);

    if (currentUser?.code) {
      saveUserProfile(currentUser.code, {
        aiConfig,
        projects: updated,
        channels,
        driveEmail,
        driveConnected: isDriveConnected,
      });
    }

    showToast(`Đã tạo kịch bản [${newProject.title}] thành công!`);
  };

  const handleUpdateProject = (updatedProj: Project) => {
    const finalProj: Project = updatedProj;
    const prevProj = projects.find((p) => p.id === finalProj.id);
    const wasPending =
      !prevProj ||
      prevProj.status === 'pending_approval' ||
      (prevProj.status as string) === 'pending';
    const isNowApproved = finalProj.status === 'published' || finalProj.status === 'scheduled';

    const updated = projects.map((p) => (p.id === finalProj.id ? finalProj : p));
    setProjects(updated);

    if (wasPending && isNowApproved) {
      // Sau khi bấm Duyệt -> rút khỏi Trình duyệt dự án, chuyển sang "Tất cả dự án" để theo dõi
      const nextPending =
        updated.find(
          (p) =>
            p.id !== finalProj.id &&
            (p.status === 'pending_approval' || (p.status as string) === 'pending')
        ) || null;
      setSelectedProject(nextPending);
      setActiveView('in-progress');
      showToast(`✅ Đã duyệt dự án [${finalProj.title}] và chuyển sang mục "Tất cả dự án" để theo dõi.`);
    } else if (selectedProject?.id === finalProj.id) {
      setSelectedProject(finalProj);
    }

    if (currentUser?.code) {
      saveUserProfile(currentUser.code, {
        aiConfig,
        projects: updated,
        channels,
        driveEmail,
        driveConnected: isDriveConnected,
      });
    }
  };

  const handleDeleteProject = (projectId: string) => {
    const remaining = projects.filter((p) => p.id !== projectId);
    setProjects(remaining);
    if (selectedProject?.id === projectId) {
      setSelectedProject(pickPendingProject(remaining));
    }
    if (currentUser?.code) {
      void deleteProjectVideoBlobFromIdb(currentUser.code, projectId);
      saveUserProfile(currentUser.code, {
        aiConfig,
        projects: remaining,
        channels,
        driveEmail,
        driveConnected: isDriveConnected,
      });
    }
    showToast('🗑️ Đã xóa dự án video khỏi danh sách lưu trữ.');
  };

  const handleUpdateAiConfig = (newConfig: AIProviderConfig, silent = false) => {
    setAiConfig(newConfig);
    if (newConfig.activeProvider) {
      setSelectedAiProvider(newConfig.activeProvider);
    }
    if (currentUser?.code) {
      saveUserProfile(currentUser.code, {
        aiConfig: newConfig,
        projects,
        channels,
        driveEmail,
        driveConnected: isDriveConnected,
      });
    }
    if (!silent) {
      showToast('Cài đặt API Keys AI đã được lưu an toàn.');
    }
  };

  const handleUpdateChannels = (newChannels: ConnectedChannelAccount[], silent = false) => {
    setChannels(newChannels);
    if (currentUser?.code) {
      saveUserProfile(currentUser.code, { channels: newChannels });
    }
    if (!silent) {
      showToast('Danh sách kênh mạng xã hội đã được cập nhật.');
    }
  };

  const handleUpdateDrive = (email: string, connected: boolean, silent = false) => {
    setDriveEmail(email);
    setIsDriveConnected(connected);
    if (currentUser?.code) {
      saveUserProfile(currentUser.code, { driveEmail: email, driveConnected: connected });
    }
    if (!silent) {
      showToast(connected ? 'Đã liên kết Google Drive thành công!' : 'Đã ngắt kết nối Google Drive.');
    }
  };

  const handleSendTempPasswordEmail = (email: string, code: string, tempPass: string) => {
    const subject = encodeURIComponent(`[SYNAPES Studio] Cấp Lại Mật Khẩu Tạm Thời — Mã: ${code}`);
    const body = encodeURIComponent(
      `Chào bạn,\n\nHệ thống SYNAPES Studio đã thiết lập lại mật khẩu mặc định tạm thời cho tài khoản của bạn:\n\n` +
      `• Mã Code: ${code}\n` +
      `• Mật khẩu tạm: ${tempPass}\n` +
      `• Địa chỉ đăng nhập: https://synapes-auto-tool-web-service.onrender.com\n\n` +
      `Vui lòng đăng nhập và đổi sang mật khẩu riêng ngay trong phiên đầu tiên.\n\n` +
      `Trân trọng,\nBan Kỹ thuật SYNAPES Studio`
    );
    window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}&su=${subject}&body=${body}`, '_blank');
    showToast(`Đã mở giao diện gửi Gmail mật khẩu tạm đến ${email}`);
  };

  const handleFinishStitching = (
    finalDurationSec: number,
    newClipCount: number,
    updatedPatch?: { videoUrl?: string; storyboard?: Project['storyboard'] }
  ) => {
    if (!stitcherProject) return;
    const updated: Project = {
      ...stitcherProject,
      duration: finalDurationSec,
      ...(updatedPatch?.videoUrl ? { videoUrl: updatedPatch.videoUrl } : {}),
      ...(updatedPatch?.storyboard ? { storyboard: updatedPatch.storyboard } : {}),
    };
    handleUpdateProject(updated);
    setStitcherProject(null);
    showToast(`Đã ghép ${newClipCount} clip thành công (${Math.floor(finalDurationSec / 60)}m${finalDurationSec % 60}s).`);
  };

  const effectivePlanTier = resolveUserPlanTier(currentUser, sheetRows);

  const handleCloudBackup = async () => {
    if (!currentUser?.code) {
      showToast('⚠️ Vui lòng đăng nhập để sao lưu hồ sơ cá nhân.');
      return;
    }
    saveUserProfile(currentUser.code, {
      aiConfig,
      projects,
      channels,
      driveEmail,
      driveConnected: isDriveConnected,
    });
    const serverRes = await syncUserProfileToServer(currentUser.code);
    const downloaded = exportUserProfileBackupFile(currentUser.code);
    if (serverRes.success) {
      showToast(
        `☁️ Đã sao lưu đồng bộ Máy chủ (SHA-256: ${serverRes.sha256Checksum?.slice(0, 8)}) ${downloaded ? 'và tải file .JSON dự phòng' : ''}!`
      );
    } else if (downloaded) {
      showToast('💾 Đã xuất tệp sao lưu hồ sơ .JSON an toàn.');
    } else {
      showToast('⚠️ Không thể sao lưu hồ sơ lúc này.');
    }
  };

  const isIntroCurtainOpaque = introOverlayState.visible && !introOverlayState.readyForReveal;

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-[#141413] flex flex-col font-sans select-none">
      {/* Hiệu ứng Synapes Harmonic Forge khi mới vào trang / F5 / vừa đăng nhập */}
      {introOverlayState.visible && (
        <SynapesIntroOverlay
          key={introOverlayState.triggerKey}
          variant={introOverlayState.variant}
          userCode={introOverlayState.userCode}
          userName={introOverlayState.userName}
          onReadyForReveal={() =>
            setIntroOverlayState((prev) =>
              prev.readyForReveal ? prev : { ...prev, readyForReveal: true }
            )
          }
          onComplete={() => {
            if (introOverlayState.variant === 'login' && introOverlayState.userCode) {
              setLoginAnimTrigger((prev) => prev + 1);
              showToast(
                `Đăng nhập thành công với tài khoản ${introOverlayState.userCode}${
                  introOverlayState.userName ? ` (${introOverlayState.userName})` : ''
                }!`
              );
              if (currentUser?.isLoggedIn && currentUser?.isDefaultPassword) {
                setIsChangePasswordModalOpen(true);
              }
            }
            setIntroOverlayState((prev) => ({
              ...prev,
              readyForReveal: true,
              visible: false,
            }));
          }}
        />
      )}

      <div
        className="flex-1 flex flex-col"
        style={{ visibility: isIntroCurtainOpaque ? 'hidden' : 'visible' }}
      >
      {/* Toast Notification (Bottom-Right so it never overlaps the Header Navigation) */}
      {toastNotification && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#141413] text-[#FAF8F4] px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2.5 border border-black/15 animate-in fade-in slide-in-from-bottom-2 text-xs font-medium max-w-md">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
          <span className="truncate">{toastNotification}</span>
        </div>
      )}

      {/* Header with Sliding Sidebar Toggle & Cloud Backup */}
      <Header
        currentUser={currentUser}
        pendingCount={pendingCount}
        activeView={activeView}
        userPlanTier={effectivePlanTier}
        loginAnimTrigger={loginAnimTrigger}
        onSelectView={handleNavigateView}
        onLogout={handleLogout}
        onOpenChangePass={() => {
          if (currentUser?.isLoggedIn) {
            setIsChangePasswordModalOpen(true);
          }
        }}
        onOpenLogin={() => setIsAuthModalOpen(true)}
        onOpenRegister={() => setIsRegisterModalOpen(true)}
        onCloudBackup={() => {
          void handleCloudBackup();
        }}
        isSidebarCollapsed={isSidebarCollapsed}
        onToggleSidebar={handleToggleSidebar}
        isMobileMenuOpen={isMobileMenuOpen}
        onToggleMobileMenu={() => setIsMobileMenuOpen((prev) => !prev)}
      />

      {/* Main Studio Body with Collapsible Desktop Sidebar & Mobile Drawer */}
      <div className="flex-1 flex max-w-[1600px] w-full mx-auto min-w-0">
        {/* Mobile (<768px) Slide-over Sidebar Drawer */}
        {isMobileMenuOpen && (
          <div
            className="fixed inset-0 z-50 md:hidden flex"
            role="dialog"
            aria-modal="true"
            data-testid="mobile-sidebar-drawer"
          >
            <div
              className="fixed inset-0 bg-black/50 backdrop-blur-xs"
              onClick={() => setIsMobileMenuOpen(false)}
            />
            <div className="relative z-10 h-full flex">
              <Sidebar
                drawerMode
                activeView={activeView}
                pendingCount={pendingCount}
                userCode={currentUser?.code || ''}
                projects={projects}
                channels={channels}
                selectedAiProvider={selectedAiProvider}
                userPlanTier={effectivePlanTier}
                isCollapsed={false}
                onSelectAiProvider={(prov) => {
                  setSelectedAiProvider(prov);
                  handleUpdateAiConfig({ ...aiConfig, activeProvider: prov as AIProviderId }, true);
                }}
                onSelectView={handleNavigateView}
                onOpenCreateModal={() => {
                  setIsMobileMenuOpen(false);
                  if (!currentUser || !currentUser.isLoggedIn) {
                    showToast('⚠️ Vui lòng đăng nhập tài khoản để tạo và lưu dự án video.');
                    setIsAuthModalOpen(true);
                    return;
                  }
                  setIsCreateModalOpen(true);
                }}
              />
            </div>
          </div>
        )}

        {/* Sliding / Collapsible Sidebar (Desktop >=768px) */}
        <Sidebar
          activeView={activeView}
          pendingCount={pendingCount}
          userCode={currentUser?.code || ''}
          projects={projects}
          channels={channels}
          selectedAiProvider={selectedAiProvider}
          userPlanTier={effectivePlanTier}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={handleToggleSidebar}
          onSelectAiProvider={(prov) => {
            setSelectedAiProvider(prov);
            handleUpdateAiConfig({ ...aiConfig, activeProvider: prov as AIProviderId }, true);
          }}
          onSelectView={handleNavigateView}
          onOpenCreateModal={() => {
            if (!currentUser || !currentUser.isLoggedIn) {
              showToast('⚠️ Vui lòng đăng nhập tài khoản để tạo và lưu dự án video.');
              setIsAuthModalOpen(true);
              return;
            }
            setIsCreateModalOpen(true);
          }}
        />

        {/* Main Work Area with Suspense Lazy Loading & Error Boundary */}
        <main className="flex-1 min-w-0 p-3 sm:p-4 lg:p-6 overflow-y-auto overflow-x-hidden">
          {introOverlayState.visible && !introOverlayState.readyForReveal ? (
            <div className="min-h-[60vh]" aria-hidden="true" />
          ) : (
          <StudioErrorBoundary resetKey={activeView}>
            <Suspense fallback={<ViewLoadingSkeleton />}>
            {/* VIEW: CHỜ PHÊ DUYỆT (REVIEW WORKSPACE - CỬA SỔ 1) */}
            {(activeView === 'pending-approval' || activeView === 'review') && (
              !currentUser || !currentUser.isLoggedIn ? (
                <UnauthenticatedWorkspace
                  onOpenLogin={() => setIsAuthModalOpen(true)}
                  onOpenRegister={() => setIsRegisterModalOpen(true)}
                  onOpenGuide={() => setActiveView('user-guide')}
                />
              ) : selectedProject &&
                (selectedProject.status === 'pending_approval' ||
                  (selectedProject.status as string) === 'pending' ||
                  activeView === 'review') ? (
                <ProjectReviewWorkspace
                  project={selectedProject}
                  allProjects={projects}
                  aiConfig={aiConfig}
                  onUpdateAiConfig={handleUpdateAiConfig}
                  onUpdateProject={handleUpdateProject}
                  onCreateNextLinkedEpisode={handleCreateProject}
                  onDeleteProject={handleDeleteProject}
                  onOpenStitcherStudio={(p) => setStitcherProject(p)}
                  onBackToList={() => setActiveView('in-progress')}
                  onNavigateView={handleNavigateView}
                />
              ) : (
                <div className="p-10 text-center space-y-4 rounded-xl border border-zinc-200/80 bg-white">
                  <h3 className="text-sm font-semibold text-zinc-900">
                    {projects.length > 0
                      ? 'Không Có Dự Án Đang Chờ Duyệt Trong Hàng Đợi'
                      : 'Chưa Có Kịch Bản Video Nào Trong Tài Khoản'}
                  </h3>
                  <p className="text-xs text-zinc-500 max-w-md mx-auto">
                    {projects.length > 0
                      ? 'Các dự án đã duyệt nằm trong mục "Tất cả dự án". Bạn có thể bấm vào từng dự án tại đó để mở lại hoặc tạo dự án mới.'
                      : 'Tài khoản của bạn chưa có dự án video nào. Nhấn nút bên dưới để tạo kịch bản từ Prompt và bắt đầu sản xuất.'}
                  </p>
                  <div className="flex items-center justify-center gap-2.5 flex-wrap">
                    {projects.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveView('in-progress')}
                        className="btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>Mở Tất Cả Dự Án ({projects.length})</span>
                      </button>
                    )}
                    <button
                      onClick={() => {
                        if (!currentUser || !currentUser.isLoggedIn) {
                          showToast('⚠️ Vui lòng đăng nhập tài khoản để tạo và lưu dự án video.');
                          setIsAuthModalOpen(true);
                          return;
                        }
                        setIsCreateModalOpen(true);
                      }}
                      className="btn-primary inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tạo Dự Án Video Mới</span>
                    </button>
                  </div>
                </div>
              )
            )}

            {/* VIEW: TẤT CẢ DỰ ÁN */}
            {activeView === 'in-progress' && (
              !currentUser || !currentUser.isLoggedIn ? (
                <UnauthenticatedWorkspace
                  onOpenLogin={() => setIsAuthModalOpen(true)}
                  onOpenRegister={() => setIsRegisterModalOpen(true)}
                  onOpenGuide={() => setActiveView('user-guide')}
                />
              ) : (
                <ProjectsListView
                  currentUser={currentUser}
                  projects={projects}
                  onSelectProject={(p) => {
                    setSelectedProject(p);
                    setActiveView('review');
                  }}
                  onCreateNewProject={() => {
                    if (!currentUser || !currentUser.isLoggedIn) {
                      showToast('⚠️ Vui lòng đăng nhập tài khoản để tạo và lưu dự án video.');
                      setIsAuthModalOpen(true);
                      return;
                    }
                    setIsCreateModalOpen(true);
                  }}
                  onUpdateProject={handleUpdateProject}
                  onDeleteProject={handleDeleteProject}
                  onOpenSchedule={(p) => {
                    setSelectedProject(p);
                    setActiveView('calendar');
                  }}
                />
              )
            )}

            {/* VIEW: CẤU HÌNH API KEYS AI MODULE */}
            {activeView === 'ai-engine' && (
              <AiEngineSettingsView
                currentUser={currentUser}
                config={aiConfig}
                initialProvider={selectedAiProvider}
                onBack={() => setActiveView('pending-approval')}
                onOpenLogin={() => setIsAuthModalOpen(true)}
                onUpdateConfig={handleUpdateAiConfig}
              />
            )}

            {/* VIEW: QUẢN LÝ SKILLS */}
            {activeView === 'skills' && (
              <SkillsManagerView
                skills={skills}
                onBack={() => setActiveView('pending-approval')}
                onApplySkill={(skillId) => {
                  setPreselectedSkillId(skillId);
                  if (!currentUser || !currentUser.isLoggedIn) {
                    showToast('⚠️ Vui lòng đăng nhập tài khoản để tạo dự án video với Skill này.');
                    setIsAuthModalOpen(true);
                    return;
                  }
                  setIsCreateModalOpen(true);
                }}
                onAddSkill={(s) => {
                  setSkills([...skills, s]);
                  showToast(`Đã thêm skill [${s.name}].`);
                }}
                onDeleteSkill={(id) => {
                  setSkills(skills.filter((s) => s.id !== id));
                  showToast('Đã xóa skill.');
                }}
              />
            )}

            {/* VIEW: BÓC TÁCH & NHÂN BẢN VIDEO AI (BYOK POWERED - KEEP-ALIVE ACROSS TAB SWITCH) */}
            {(activeView === 'video-cloner' || hasMountedCloner) && (
              <div className={activeView === 'video-cloner' ? 'block' : 'hidden'}>
                <VideoClonerView
                  config={aiConfig}
                  currentUser={currentUser}
                  userPlanTier={effectivePlanTier}
                  onOpenSettings={() => setActiveView('ai-engine')}
                  onOpenLogin={() => setIsAuthModalOpen(true)}
                  onOpenRegister={() => setIsRegisterModalOpen(true)}
                  onProjectCreated={(newProj) => {
                    const updated = [newProj, ...projects];
                    setProjects(updated);
                    setSelectedProject(newProj);
                    if (currentUser?.code) {
                      saveUserProfile(currentUser.code, {
                        aiConfig,
                        projects: updated,
                        channels,
                        driveEmail,
                        driveConnected: isDriveConnected,
                      });
                    }
                    showToast(`Đã thêm dự án nhân bản [${newProj.title}] vào hàng đợi!`);
                  }}
                  onNavigateToReview={() => setActiveView('pending-approval')}
                />
              </div>
            )}

            {/* VIEW: LỊCH ĐĂNG & GIỜ VÀNG */}
            {activeView === 'calendar' && (
              <CalendarView
                projects={projects}
                onBack={() => setActiveView('pending-approval')}
                onSelectProject={(p) => {
                  setSelectedProject(p);
                  setActiveView('review');
                }}
                onUpdateProject={handleUpdateProject}
              />
            )}

            {/* VIEW: KÊNH LIÊN KẾT & ĐĂNG NHẬP OAUTH (YOUTUBE, TIKTOK, FACEBOOK) */}
            {(activeView === 'channels' ||
              activeView === 'connect-youtube' ||
              activeView === 'connect-tiktok' ||
              activeView === 'connect-facebook') && (
                <SocialChannelsView
                  currentUser={currentUser}
                  channels={channels}
                  onUpdateChannels={handleUpdateChannels}
                  onUpdateDrive={handleUpdateDrive}
                  onOpenLogin={() => setIsAuthModalOpen(true)}
                  initialPlatform={
                    activeView === 'connect-youtube'
                      ? 'youtube'
                      : activeView === 'connect-tiktok'
                        ? 'tiktok'
                        : activeView === 'connect-facebook'
                          ? 'facebook'
                          : 'all'
                  }
                  onBack={() => setActiveView('pending-approval')}
                />
              )}

            {/* VIEW: GOOGLE DRIVE BACKUP */}
            {activeView === 'drive-backup' && (
              <DriveBackupView
                currentUser={currentUser}
                projects={projects}
                driveEmail={driveEmail}
                isConnected={isDriveConnected}
                onUpdateDrive={handleUpdateDrive}
                onRestoreProfileBackup={(restored: UserProfileData) => {
                  setProjects(restored.projects || []);
                  setAiConfig(restored.aiConfig || EMPTY_AI_CONFIG);
                  setSelectedAiProvider(restored.aiConfig?.activeProvider || restored.aiConfig?.mode || 'gemini');
                  setSelectedProject(pickPendingProject(restored.projects || []));
                }}
                onOpenLogin={() => setIsAuthModalOpen(true)}
                onBack={() => setActiveView('pending-approval')}
              />
            )}

            {/* VIEW: VOICESTUDIO LABS */}
            {activeView === 'voice-studio-labs' && (
              <VoiceStudioLabsView
                currentUser={currentUser}
                projects={projects}
                aiConfig={aiConfig}
                onUpdateAiConfig={handleUpdateAiConfig}
                onUpdateProject={handleUpdateProject}
                onBack={() => setActiveView('pending-approval')}
              />
            )}

            {/* VIEW: HƯỚNG DẪN SỬ DỤNG TỪ A-Z */}
            {activeView === 'user-guide' && (
              <UserGuideView
                onBack={() => setActiveView('pending-approval')}
                onNavigateView={handleNavigateView}
                onOpenCreateModal={() => {
                  if (!currentUser || !currentUser.isLoggedIn) {
                    showToast('⚠️ Vui lòng đăng nhập tài khoản để tạo và lưu dự án video.');
                    setIsAuthModalOpen(true);
                    return;
                  }
                  setIsCreateModalOpen(true);
                }}
                onOpenPolicyModal={(type) => setPolicyModalType(type)}
              />
            )}

            {/* SAFE FALLBACK VIEW SO MAIN AREA NEVER BLANKS */}
            {!VALID_STUDIO_VIEWS.has(activeView) && (
              <UnauthenticatedWorkspace
                onOpenLogin={() => setIsAuthModalOpen(true)}
                onOpenRegister={() => setIsRegisterModalOpen(true)}
                onOpenGuide={() => setActiveView('user-guide')}
              />
            )}
            </Suspense>
          </StudioErrorBoundary>
          )}
        </main>
      </div>

      {/* FOOTER */}
      <Footer onOpenPolicyModal={(type) => setPolicyModalType(type)} />
      </div>

      {/* CỬA SỔ 2: MULTI-CLIP STITCHER STUDIO (Lazy Suspended) */}
      {stitcherProject && (
        <Suspense fallback={null}>
          <MultiClipStitcherStudio
            project={stitcherProject}
            allProjects={projects}
            onClose={() => setStitcherProject(null)}
            onFinishStitching={handleFinishStitching}
          />
        </Suspense>
      )}

      {/* MODAL TẠO DỰ ÁN MỚI (Lazy Suspended) */}
      {isCreateModalOpen && (
        <Suspense fallback={null}>
          <CreateProjectModal
            skills={skills}
            aiConfig={aiConfig}
            existingProjects={projects}
            initialSkillId={preselectedSkillId || undefined}
            userPlanTier={effectivePlanTier}
            onUpdateAiConfig={handleUpdateAiConfig}
            onClose={() => {
              setIsCreateModalOpen(false);
              setPreselectedSkillId(null);
            }}
            onCreateProject={handleCreateProject}
            onAddSkill={(newSkill) => {
              setSkills((prev) => [newSkill, ...prev.filter((item) => item.id !== newSkill.id)]);
              showToast(`Đã lưu phong cách biên tập: ${newSkill.name}`);
            }}
            onOpenAiSettings={(prov) => {
              setIsCreateModalOpen(false);
              if (prov) {
                setSelectedAiProvider(prov);
              }
              setActiveView('ai-engine');
            }}
          />
        </Suspense>
      )}

      {/* MODAL PHÁP LÝ & ĐIỀU KHOẢN (Lazy Suspended) */}
      {policyModalType && (
        <Suspense fallback={null}>
          <PolicyModal
            policyType={policyModalType}
            onClose={() => setPolicyModalType(null)}
          />
        </Suspense>
      )}

      {/* AUTH MODAL (Lazy Suspended) */}
      {(isAuthModalOpen || (Boolean(currentUser?.isLoggedIn) && isChangePasswordModalOpen)) && (
        <Suspense fallback={null}>
          <AuthModal
            currentUser={currentUser}
            sheetRows={sheetRows}
            isChangePasswordOpen={isChangePasswordModalOpen}
            onLogin={handleLogin}
            onLogout={handleLogout}
            onForceChangePassword={handleForceChangePassword}
            onClose={() => {
              setIsAuthModalOpen(false);
              setIsChangePasswordModalOpen(false);
            }}
            onCloseChangePass={() => {
              setIsChangePasswordModalOpen(false);
            }}
            onUpdateSheetRow={setSheetRows}
            onSendTempPasswordEmail={handleSendTempPasswordEmail}
          />
        </Suspense>
      )}

      {/* REGISTER MODAL (Lazy Suspended) */}
      {isRegisterModalOpen && (
        <Suspense fallback={null}>
          <RegisterModal
            isOpen={isRegisterModalOpen}
            onClose={() => setIsRegisterModalOpen(false)}
            onSwitchToLogin={() => {
              setIsRegisterModalOpen(false);
              setIsAuthModalOpen(true);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
