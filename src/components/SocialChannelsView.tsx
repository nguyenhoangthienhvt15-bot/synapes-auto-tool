import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Share2, ShieldCheck, CheckCircle2, ExternalLink, RefreshCw, Key, ArrowLeft,
  LogIn, LogOut, UploadCloud, Check, AlertCircle, X, Copy, HardDrive
} from 'lucide-react';
import { ConnectedChannelAccount, UserAccount } from '../types';
import {
  getAuthHeaders,
  ServerChannelRecord,
  mergeServerChannelRecord,
  sanitizeDisconnectedChannels,
  fetchLiveChannelsAndDriveForUser,
} from '../services/userProfileService';

interface SocialChannelsViewProps {
  currentUser?: UserAccount | null;
  channels?: ConnectedChannelAccount[];
  onUpdateChannels?: (channels: ConnectedChannelAccount[], silent?: boolean) => void;
  onUpdateDrive?: (email: string, connected: boolean, silent?: boolean) => void;
  onOpenLogin?: () => void;
  onBack?: () => void;
  initialPlatform?: 'all' | 'youtube' | 'tiktok' | 'facebook' | 'drive';
}

const STORAGE_KEY = 'synapes_connected_social_channels';

const DEFAULT_CHANNELS: ConnectedChannelAccount[] = [
  {
    id: 'yt',
    platform: 'youtube',
    name: 'YouTube Channel',
    handle: 'Chưa liên kết kênh',
    avatarUrl: '',
    status: 'disconnected',
    apiScope: 'youtube.upload, youtube.readonly (YouTube Data API v3)',
    tokenExpiry: 'Chưa cấp OAuth Token',
    connectedAt: '',
    stats: {
      metricLabel: 'Người đăng ký',
      metricValue: '0',
      totalPublishedVideos: 0,
      lastPublishedTime: 'Chưa có',
    },
  },
  {
    id: 'tt',
    platform: 'tiktok',
    name: 'TikTok Creator',
    handle: 'Chưa liên kết kênh',
    avatarUrl: '',
    status: 'disconnected',
    apiScope: 'video.upload, video.publish, link.anchor (TikTok Shop Affiliate)',
    tokenExpiry: 'Chưa cấp OAuth Token',
    connectedAt: '',
    stats: {
      metricLabel: 'Lượt theo dõi',
      metricValue: '0',
      totalPublishedVideos: 0,
      lastPublishedTime: 'Chưa có',
    },
  },
  {
    id: 'fb',
    platform: 'facebook',
    name: 'Facebook Fanpage',
    handle: 'Chưa liên kết Fanpage',
    avatarUrl: '',
    status: 'disconnected',
    apiScope: 'pages_manage_posts, pages_read_engagement, reels_upload',
    tokenExpiry: 'Chưa cấp Page Access Token',
    connectedAt: '',
    stats: {
      metricLabel: 'Lượt thích trang',
      metricValue: '0',
      totalPublishedVideos: 0,
      lastPublishedTime: 'Chưa có',
    },
  },
  {
    id: 'gd',
    platform: 'drive',
    name: 'Google Drive Storage',
    handle: 'Chưa liên kết Google Drive',
    avatarUrl: '',
    status: 'disconnected',
    apiScope: 'drive.file (Chỉ truy cập thư mục do ứng dụng tạo)',
    tokenExpiry: 'Chưa cấp OAuth 2.0 Token',
    connectedAt: '',
    stats: {
      metricLabel: 'Dung lượng đã dùng',
      metricValue: 'Chưa đồng bộ',
      totalPublishedVideos: 0,
      lastPublishedTime: 'Chưa có',
    },
  },
];

const PlatformGlyph: React.FC<{ platform: ConnectedChannelAccount['platform'] }> = ({ platform }) => {
  if (platform === 'youtube') {
    return (
      <div className="w-9 h-9 rounded-full bg-red-50 border border-red-200 flex items-center justify-center flex-shrink-0">
        <svg className="w-4 h-4 text-red-600" viewBox="0 0 24 24" fill="currentColor">
          <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
        </svg>
      </div>
    );
  }
  if (platform === 'tiktok') {
    return (
      <div className="w-9 h-9 rounded-full bg-zinc-100 border border-zinc-200 flex items-center justify-center flex-shrink-0">
        <svg className="w-4 h-4 text-zinc-900" viewBox="0 0 24 24" fill="currentColor">
          <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64c.29 0 .58.04.86.12V9.4a6.33 6.33 0 0 0-.86-.06A6.34 6.34 0 0 0 3.1 15.68a6.34 6.34 0 0 0 10.74 4.54 6.29 6.29 0 0 0 1.93-4.55V8.87a8.28 8.28 0 0 0 4.82 1.54V6.96a4.85 4.85 0 0 1-1-.27z" />
        </svg>
      </div>
    );
  }
  if (platform === 'facebook') {
    return (
      <div className="w-9 h-9 rounded-full bg-blue-50 border border-blue-200 flex items-center justify-center flex-shrink-0">
        <svg className="w-4 h-4 text-[#0866FF]" viewBox="0 0 24 24" fill="currentColor">
          <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
        </svg>
      </div>
    );
  }
  return (
    <div className="w-9 h-9 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center flex-shrink-0">
      <HardDrive className="w-4 h-4 text-emerald-700" />
    </div>
  );
};

export const SocialChannelsView: React.FC<SocialChannelsViewProps> = ({
  currentUser,
  channels: propsChannels,
  onUpdateChannels,
  onUpdateDrive,
  onOpenLogin,
  onBack,
  initialPlatform = 'all',
}) => {
  const [storedChannelsFallback] = useState<ConnectedChannelAccount[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return sanitizeDisconnectedChannels(parsed, DEFAULT_CHANNELS);
      }
    } catch {
      // fallback
    }
    return DEFAULT_CHANNELS;
  });

  const activeUserCode = String(currentUser?.code || '').trim().toUpperCase();
  const [channelOverride, setChannelOverride] = useState<{
    userCode: string;
    baseRef: ConnectedChannelAccount[] | undefined;
    list: ConnectedChannelAccount[];
  } | null>(null);
  const channels =
    channelOverride &&
    channelOverride.userCode === activeUserCode &&
    channelOverride.baseRef === propsChannels
      ? channelOverride.list
      : propsChannels && propsChannels.length > 0
        ? sanitizeDisconnectedChannels(propsChannels, DEFAULT_CHANNELS)
        : activeUserCode
          ? DEFAULT_CHANNELS
          : storedChannelsFallback;
  const propsChannelsRef = useRef(propsChannels);
  const activeUserCodeRef = useRef(activeUserCode);
  const setChannels = useCallback((next: ConnectedChannelAccount[]) => {
    setChannelOverride({
      userCode: activeUserCodeRef.current,
      baseRef: propsChannelsRef.current,
      list: next,
    });
  }, []);

  const [filterOverride, setFilterOverride] = useState<{
    base: 'all' | 'youtube' | 'tiktok' | 'facebook' | 'drive';
    val: 'all' | 'youtube' | 'tiktok' | 'facebook' | 'drive';
  } | null>(null);
  const activeFilter =
    filterOverride && filterOverride.base === initialPlatform ? filterOverride.val : initialPlatform;
  const setActiveFilter = (val: 'all' | 'youtube' | 'tiktok' | 'facebook' | 'drive') => {
    setFilterOverride({ base: initialPlatform, val });
  };

  const [activeGuide, setActiveGuide] = useState<'google' | 'tiktok' | 'meta'>('google');
  const [loginModalPlatform, setLoginModalPlatform] = useState<'youtube' | 'tiktok' | 'facebook' | 'drive' | null>(null);
  const [loginTab, setLoginTab] = useState<'oauth_popup' | 'manual_token'>('oauth_popup');
  const [oauthConfig, setOauthConfig] = useState<{ serverConfigured: boolean; redirectUri: string } | null>(null);
  const [providersConfig, setProvidersConfig] = useState<{
    google: { serverConfigured: boolean; redirectUri: string };
    facebook: {
      serverConfigured: boolean;
      redirectUri: string;
      hasPagePublishScopes?: boolean;
      hasBusinessConfigId?: boolean;
      hasBasicBusinessConfigId?: boolean;
      appReviewApproved?: boolean;
      recommendedDefaultScopeMode?: 'standard' | 'pages';
      scopes?: string[];
    };
    tiktok: {
      serverConfigured: boolean;
      redirectUri: string;
      hasVideoPublishScopes?: boolean;
      hasExplicitScopes?: boolean;
      clientKeyLength?: number;
      isSandboxKey?: boolean;
      clientKeyWarning?: string;
      scopes?: string[];
    };
  } | null>(null);
  const [facebookScopeOverride, setFacebookScopeOverride] = useState<'standard' | 'pages' | null>(null);
  const [tiktokScopeOverride, setTiktokScopeOverride] = useState<'basic' | 'upload' | 'full' | null>(null);
  const [showDevOverridePanel, setShowDevOverridePanel] = useState(false);
  const [inputMetaConfigId, setInputMetaConfigId] = useState('');
  const [blockedAuthUrl, setBlockedAuthUrl] = useState<string | null>(null);
  const [oauthStatusHint, setOauthStatusHint] = useState<string | null>(null);
  const [inputLoginHint, setInputLoginHint] = useState('');
  const [inputTikTokUsername, setInputTikTokUsername] = useState('');
  const [inputOAuthClientId, setInputOAuthClientId] = useState('');
  const [inputOAuthClientSecret, setInputOAuthClientSecret] = useState('');
  const [copiedKey, setCopiedKey] = useState<'redirect' | 'scopes' | null>(null);

  // Form đăng nhập kênh (luôn để trống khi mở, hỗ trợ auto-fill từ YouTube Data API v3)
  const [inputChannelName, setInputChannelName] = useState('');
  const [inputHandle, setInputHandle] = useState('');
  const [inputEmailOrId, setInputEmailOrId] = useState('');
  const [inputOAuthToken, setInputOAuthToken] = useState('');
  const [inputRefreshToken, setInputRefreshToken] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSubmittingLogin, setIsSubmittingLogin] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isTestingUpload, setIsTestingUpload] = useState<string | null>(null);
  const [isSwitchingFbPage, setIsSwitchingFbPage] = useState(false);
  const [avatarBrokenIds, setAvatarBrokenIds] = useState<Record<string, boolean>>({});

  const channelsRef = useRef<ConnectedChannelAccount[]>(channels);
  const onUpdateChannelsRef = useRef(onUpdateChannels);
  const onUpdateDriveRef = useRef(onUpdateDrive);
  const oauthPollTimerRef = useRef<number | null>(null);
  const oauthFocusCleanupRef = useRef<(() => void) | null>(null);
  const handledFlowIdsRef = useRef<Set<string>>(new Set());
  const activeOAuthFlowRef = useRef<{ flowId: string; platform: string } | null>(null);

  useEffect(() => {
    channelsRef.current = channels;
    onUpdateChannelsRef.current = onUpdateChannels;
    onUpdateDriveRef.current = onUpdateDrive;
    propsChannelsRef.current = propsChannels;
    activeUserCodeRef.current = activeUserCode;
  });

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4500);
  }, []);

  const stopOAuthPoll = useCallback(() => {
    if (oauthPollTimerRef.current !== null) {
      window.clearInterval(oauthPollTimerRef.current);
      oauthPollTimerRef.current = null;
    }
    if (oauthFocusCleanupRef.current) {
      oauthFocusCleanupRef.current();
      oauthFocusCleanupRef.current = null;
    }
    activeOAuthFlowRef.current = null;
  }, []);

  useEffect(() => () => stopOAuthPoll(), [stopOAuthPoll]);

  const fetchProvidersConfigData = useCallback(async () => {
    const originFallback = typeof window !== 'undefined' ? window.location.origin : '';
    try {
      const r = await fetch('/api/oauth/providers/config-status');
      const d = r.ok ? await r.json().catch(() => null) : null;
      if (d?.success && d.google) {
        const gCfg = {
          serverConfigured: Boolean(d.google.serverConfigured),
          redirectUri: String(d.google.redirectUri || `${originFallback}/api/oauth/google/callback`),
        };
        const nextProviders = {
          google: gCfg,
          facebook: {
            serverConfigured: Boolean(d.facebook?.serverConfigured),
            redirectUri: String(d.facebook?.redirectUri || `${originFallback}/api/oauth/facebook/callback`),
            hasPagePublishScopes: Boolean(d.facebook?.hasPagePublishScopes),
            hasBusinessConfigId: Boolean(d.facebook?.hasBusinessConfigId),
            hasBasicBusinessConfigId: Boolean(d.facebook?.hasBasicBusinessConfigId),
            appReviewApproved: Boolean(d.facebook?.appReviewApproved),
            recommendedDefaultScopeMode: (
              d.facebook?.recommendedDefaultScopeMode === 'pages' ? 'pages' : 'standard'
            ) as 'standard' | 'pages',
            scopes: Array.isArray(d.facebook?.scopes) ? d.facebook.scopes : [],
          },
          tiktok: {
            serverConfigured: Boolean(d.tiktok?.serverConfigured),
            redirectUri: String(d.tiktok?.redirectUri || `${originFallback}/api/oauth/tiktok/callback`),
            hasVideoPublishScopes: Boolean(d.tiktok?.hasVideoPublishScopes ?? true),
            hasExplicitScopes: Boolean(d.tiktok?.hasExplicitScopes),
            clientKeyLength: Number(d.tiktok?.clientKeyLength || 0),
            isSandboxKey: Boolean(d.tiktok?.isSandboxKey),
            clientKeyWarning: String(d.tiktok?.clientKeyWarning || ''),
            scopes: Array.isArray(d.tiktok?.scopes) ? d.tiktok.scopes : [],
          },
        };
        return { gCfg, nextProviders };
      }
      const gr = await fetch('/api/oauth/google/config-status');
      const gd = gr.ok ? await gr.json().catch(() => null) : null;
      if (gd?.success) {
        return {
          gCfg: {
            serverConfigured: Boolean(gd.serverConfigured),
            redirectUri: String(gd.redirectUri || `${originFallback}/api/oauth/google/callback`),
          },
          nextProviders: null,
        };
      }
    } catch {
      // ignore transient config probe failure
    }
    return null;
  }, []);

  const loadProvidersConfig = useCallback(async () => {
    const res = await fetchProvidersConfigData();
    if (!res) return null;
    setOauthConfig(res.gCfg);
    if (res.nextProviders) {
      setProvidersConfig(res.nextProviders);
      return res.nextProviders;
    }
    return null;
  }, [fetchProvidersConfigData]);

  // Tải cấu hình OAuth 2.0 đa nền tảng & đồng bộ trạng thái kênh xác thực thực trên máy chủ (atomic)
  useEffect(() => {
    let cancelled = false;
    void fetchProvidersConfigData().then((res) => {
      if (cancelled || !res) return;
      setOauthConfig(res.gCfg);
      if (res.nextProviders) setProvidersConfig(res.nextProviders);
    });

    if (!currentUser?.isLoggedIn || !currentUser?.code) {
      return () => {
        cancelled = true;
      };
    }

    void fetchLiveChannelsAndDriveForUser(currentUser.code, channelsRef.current, DEFAULT_CHANNELS).then((res) => {
      if (cancelled) return;
      if (res.hasAuthoritativeChannels || res.hasAuthoritativeDrive) {
        const prevSerialized = JSON.stringify(channelsRef.current);
        const nextSerialized = JSON.stringify(res.channels);
        if (nextSerialized !== prevSerialized) {
          setChannels(res.channels);
          onUpdateChannelsRef.current?.(res.channels, true);
        }
        if (res.hasAuthoritativeDrive) {
          onUpdateDriveRef.current?.(res.driveEmail, res.driveConnected, true);
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [currentUser?.isLoggedIn, currentUser?.code, setChannels, fetchProvidersConfigData]);

  const applyOAuthOutcome = useCallback(
    (msg: {
      type?: string;
      success?: boolean;
      platform?: string;
      flowId?: string;
      message?: string;
      channel?: ServerChannelRecord | null;
    }) => {
      if (!msg || (msg.type !== 'SYNAPES_GOOGLE_OAUTH_RESULT' && msg.type !== 'SYNAPES_OAUTH_RESULT')) {
        return;
      }
      const fId = String(msg.flowId || '').trim();
      if (fId) {
        if (handledFlowIdsRef.current.has(fId)) return;
        handledFlowIdsRef.current.add(fId);
        if (handledFlowIdsRef.current.size > 100) {
          const oldest = handledFlowIdsRef.current.values().next().value;
          if (oldest) handledFlowIdsRef.current.delete(oldest);
        }
      }

      stopOAuthPoll();
      setIsSubmittingLogin(false);
      setOauthStatusHint(null);
      setBlockedAuthUrl(null);

      if (msg.success && msg.channel) {
        const rec = msg.channel as ServerChannelRecord;
        const updated = mergeServerChannelRecord(channelsRef.current, rec, DEFAULT_CHANNELS);
        setChannels(updated);
        onUpdateChannelsRef.current?.(updated);
        if (msg.platform === 'drive') {
          try {
            if (rec.emailOrId) localStorage.setItem('synapes_drive_email', rec.emailOrId);
            localStorage.setItem('synapes_drive_connected', 'true');
          } catch {
            // ignore storage error
          }
          onUpdateDriveRef.current?.(rec.emailOrId || '', true, true);
        }
        setLoginModalPlatform(null);
        setAuthError(null);
        showToast(msg.message || `Đã xác thực OAuth và liên kết kênh "${rec.channelName}" thành công!`);
      } else {
        setAuthError(msg.message || 'Xác thực OAuth 2.0 thất bại.');
      }
    },
    [showToast, setChannels, stopOAuthPoll]
  );

  // Lắng nghe kết quả OAuth 2.0 callback đa kênh (postMessage + BroadcastChannel + localStorage storage event — miễn nhiễm COOP)
  useEffect(() => {
    const handleOAuthMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      applyOAuthOutcome(event.data);
    };
    window.addEventListener('message', handleOAuthMessage);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel === 'function') {
        bc = new BroadcastChannel('synapes_oauth_channel');
        bc.onmessage = (ev) => applyOAuthOutcome(ev.data);
      }
    } catch {
      bc = null;
    }

    const handleStorageBridge = (event: StorageEvent) => {
      if (event.key !== 'synapes_oauth_bridge' || !event.newValue) return;
      try {
        const parsed = JSON.parse(event.newValue);
        if (parsed?.payload) {
          applyOAuthOutcome(parsed.payload);
        }
      } catch {
        // ignore malformed storage bridge
      }
    };
    window.addEventListener('storage', handleStorageBridge);

    return () => {
      window.removeEventListener('message', handleOAuthMessage);
      window.removeEventListener('storage', handleStorageBridge);
      if (bc) {
        try {
          bc.close();
        } catch {
          // ignore
        }
      }
    };
  }, [applyOAuthOutcome]);

  const handleCopyText = async (key: 'redirect' | 'scopes', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      showToast('⚠️ Không thể tự động sao chép, vui lòng bôi đen để copy thủ công.');
    }
  };

  const handleOpenLoginModal = (platform: 'youtube' | 'tiktok' | 'facebook' | 'drive') => {
    if (!currentUser || !currentUser.isLoggedIn) {
      showToast('⚠️ Vui lòng đăng nhập tài khoản Studio của bạn trước khi liên kết kênh.');
      if (onOpenLogin) onOpenLogin();
      return;
    }
    stopOAuthPoll();
    const userEmail = String(currentUser?.email || '').trim();
    const gmailHint = userEmail.includes('@') && !userEmail.endsWith('.example.com') ? userEmail : '';

    setLoginModalPlatform(platform);
    setLoginTab('oauth_popup');
    setFacebookScopeOverride(null);
    setTiktokScopeOverride(null);
    setShowDevOverridePanel(false);
    setInputMetaConfigId('');
    setBlockedAuthUrl(null);
    setOauthStatusHint(null);
    setInputLoginHint(gmailHint);
    setInputTikTokUsername('');
    setInputOAuthClientId('');
    setInputOAuthClientSecret('');
    setInputChannelName('');
    setInputHandle('');
    setInputEmailOrId(platform === 'youtube' || platform === 'drive' ? gmailHint : '');
    setInputOAuthToken('');
    setInputRefreshToken('');
    setAuthError(null);
    setIsSubmittingLogin(false);
    if (!providersConfig) {
      void loadProvidersConfig();
    }
  };

  // Khi máy chủ có META_LOGIN_CONFIG_ID (Facebook Login for Business) hoặc đã qua App Review,
  // mặc định chọn 'pages' (dùng config_id) để không bị Meta từ chối thiếu config_id;
  // ngược lại mặc định dùng 'standard' (public_profile).
  const effectiveFacebookScopeMode: 'standard' | 'pages' =
    facebookScopeOverride ??
    (providersConfig?.facebook?.recommendedDefaultScopeMode ||
      (providersConfig?.facebook?.appReviewApproved ||
      providersConfig?.facebook?.hasBusinessConfigId ||
      inputMetaConfigId.trim()
        ? 'pages'
        : 'standard'));
  const effectiveTiktokScopeMode: 'basic' | 'upload' | 'full' =
    tiktokScopeOverride ??
    (providersConfig?.tiktok?.hasVideoPublishScopes === false
      ? providersConfig?.tiktok?.scopes?.includes('video.upload')
        ? 'upload'
        : 'basic'
      : 'full');

  const handleStartOAuthPopup = async (overrideScopeMode?: string, overrideRerequest = false) => {
    if (!loginModalPlatform || isSubmittingLogin) return;
    const plat = loginModalPlatform;
    const isGoogle = plat === 'youtube' || plat === 'drive';
    const providerKey = isGoogle ? 'google' : plat;
    const latestProviders = providersConfig ?? (await loadProvidersConfig());
    const serverReady = isGoogle
      ? Boolean(latestProviders?.google?.serverConfigured ?? oauthConfig?.serverConfigured)
      : Boolean(latestProviders?.[providerKey]?.serverConfigured);

    const rawClientIdClean = inputOAuthClientId.trim();
    const rawClientSecretClean = inputOAuthClientSecret.trim();
    const isAutofilledUserCode =
      Boolean(currentUser?.code) &&
      rawClientIdClean.toUpperCase() === String(currentUser?.code || '').trim().toUpperCase();
    const allowOverrideValues = !serverReady || showDevOverridePanel;
    const clientIdClean = allowOverrideValues && !isAutofilledUserCode ? rawClientIdClean : '';
    const clientSecretClean = allowOverrideValues && !isAutofilledUserCode ? rawClientSecretClean : '';

    if (!serverReady) {
      if (isGoogle && !clientIdClean) {
        setAuthError(
          'Máy chủ chưa cấu hình sẵn Google OAuth Client ID. Vui lòng nhập OAuth Client ID (*.apps.googleusercontent.com) bên trên, hoặc chuyển sang Tab 2 để dán Access Token (ya29.a0...) từ Google OAuth Playground.'
        );
        return;
      }
      if (plat === 'facebook' && (!clientIdClean || !clientSecretClean)) {
        setAuthError(
          'Máy chủ chưa cấu hình META_APP_ID / META_APP_SECRET. Vui lòng nhập Meta App ID & App Secret bên trên, hoặc chuyển sang Tab 2 để dán Page Access Token (EAA...) từ Graph API Explorer.'
        );
        return;
      }
      if (plat === 'tiktok' && (!clientIdClean || !clientSecretClean)) {
        setAuthError(
          'Máy chủ chưa cấu hình TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET. Vui lòng nhập TikTok Client Key & Client Secret bên trên, hoặc chuyển sang Tab 2 để dán Access Token (act...).'
        );
        return;
      }
    }

    setAuthError(null);
    setBlockedAuthUrl(null);
    setOauthStatusHint('Đang khởi tạo phiên OAuth 2.0...');
    setIsSubmittingLogin(true);
    const popup = window.open(
      'about:blank',
      `synapes_${providerKey}_oauth`,
      'width=560,height=720,menubar=no,toolbar=no,status=no,resizable=yes,scrollbars=yes'
    );
    if (popup && !popup.closed) {
      try {
        popup.document.write(
          '<!doctype html><html><body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;color:#3f3f46;background:#fafafa"><div style="text-align:center"><div style="font-weight:600;font-size:14px">Đang kết nối cổng đăng nhập OAuth 2.0...</div><div style="font-size:12px;color:#71717a;margin-top:6px">Vui lòng chờ trong giây lát</div></div></body></html>'
        );
        popup.document.close();
      } catch {
        // ignore cross-origin write restrictions
      }
    }

    const startEndpoint = isGoogle
      ? '/api/oauth/google/start'
      : plat === 'facebook'
        ? '/api/oauth/facebook/start'
        : '/api/oauth/tiktok/start';

    const fbScopeToSend =
      plat === 'facebook' && (overrideScopeMode === 'standard' || overrideScopeMode === 'pages')
        ? overrideScopeMode
        : effectiveFacebookScopeMode;
    const ttScopeToSend =
      plat === 'tiktok' && (overrideScopeMode === 'basic' || overrideScopeMode === 'upload' || overrideScopeMode === 'full')
        ? overrideScopeMode
        : effectiveTiktokScopeMode;

    const payloadBody = isGoogle
      ? {
          userCode: currentUser?.code || '',
          platform: plat,
          loginHint: inputLoginHint.trim(),
          clientId: clientIdClean,
          clientSecret: clientSecretClean,
        }
      : plat === 'facebook'
        ? {
            userCode: currentUser?.code || '',
            appId: clientIdClean,
            appSecret: clientSecretClean,
            configId: inputMetaConfigId.trim(),
            scopeMode: fbScopeToSend,
            ...(overrideRerequest ? { rerequest: true } : {}),
          }
        : {
            userCode: currentUser?.code || '',
            clientKey: clientIdClean,
            clientSecret: clientSecretClean,
            scopeMode: ttScopeToSend,
            ...(inputTikTokUsername.trim() ? { tiktokUsername: inputTikTokUsername.trim() } : {}),
          };

    try {
      const resp = await fetch(startEndpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(currentUser?.code),
        },
        body: JSON.stringify(payloadBody),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.success || !data?.authUrl) {
        if (popup && !popup.closed) popup.close();
        setIsSubmittingLogin(false);
        setOauthStatusHint(null);
        if (resp.status === 401 || resp.status === 403) {
          setAuthError(
            'Phiên đăng nhập tài khoản Studio đã hết hạn hoặc máy chủ vừa cập nhật. Vui lòng đăng xuất và đăng nhập lại tài khoản Studio của bạn rồi thử lại.'
          );
          return;
        }
        setAuthError(data?.error || `Không thể khởi tạo phiên đăng nhập OAuth 2.0 cho ${plat.toUpperCase()}.`);
        return;
      }

      let activePopup: Window | null = popup;
      let popupWasBlocked = false;
      if (activePopup && !activePopup.closed) {
        activePopup.location.href = data.authUrl;
        activePopup.focus();
      } else {
        activePopup = window.open(data.authUrl, `synapes_${providerKey}_oauth`, 'width=560,height=720');
        if (!activePopup) {
          popupWasBlocked = true;
          setBlockedAuthUrl(String(data.authUrl));
          setAuthError(
            'Trình duyệt đã chặn cửa sổ popup OAuth. Vui lòng bấm liên kết "Mở trang đăng nhập ngay" bên dưới — hệ thống vẫn đang tự động lắng nghe kết quả.'
          );
        }
      }

      stopOAuthPoll();
      const startedAt = Date.now();
      const flowId = String(data.flowId || '').trim();
      activeOAuthFlowRef.current = { flowId, platform: plat };
      if (popupWasBlocked) {
        setIsSubmittingLogin(false);
        setOauthStatusHint(null);
      } else {
        setOauthStatusHint(
          `Đang chờ bạn xác nhận đăng nhập trên ${providerKey === 'facebook' ? 'Facebook' : providerKey === 'tiktok' ? 'TikTok' : 'Google'}...`
        );
      }
      const activeCodeForSync = currentUser?.code || '';
      const prevChan = channelsRef.current.find((c) => c.platform === plat);
      const prevStatus = prevChan?.status || 'disconnected';
      const prevTokenHint = prevChan?.tokenExpiry || '';
      let pollInFlight = false;

      const pollOnce = () => {
        if (Date.now() - startedAt > 180000) {
          stopOAuthPoll();
          setIsSubmittingLogin(false);
          setOauthStatusHint(null);
          if (!popupWasBlocked) {
            setAuthError('Hết thời gian chờ xác thực OAuth (3 phút). Vui lòng bấm thử lại.');
          }
          return;
        }

        try {
          if (activePopup && activePopup.closed && !popupWasBlocked) {
            setOauthStatusHint(
              'Cửa sổ đăng nhập đang mở hoặc đang đồng bộ kết quả... Hoàn tất xác nhận bên cửa sổ kia, hoặc bấm "Hủy chờ" để thử lại.'
            );
          }
        } catch {
          // ignore COOP cross-origin property access
        }

        if (pollInFlight || !activeCodeForSync) return;
        pollInFlight = true;

        const checkFlowPromise = flowId
          ? fetch(`/api/oauth/flow-status?flowId=${encodeURIComponent(flowId)}`, {
              credentials: 'include',
              headers: getAuthHeaders(activeCodeForSync),
            })
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
          : Promise.resolve(null);

        void checkFlowPromise
          .then(async (flowData) => {
            if (!activeOAuthFlowRef.current || activeOAuthFlowRef.current.flowId !== flowId) return;
            if (flowData?.success && flowData.status === 'success' && flowData.channel) {
              applyOAuthOutcome({
                type: isGoogle ? 'SYNAPES_GOOGLE_OAUTH_RESULT' : 'SYNAPES_OAUTH_RESULT',
                success: true,
                platform: plat,
                flowId,
                message: flowData.message,
                channel: flowData.channel,
              });
              return;
            }
            if (flowData?.success && flowData.status === 'error') {
              applyOAuthOutcome({
                type: isGoogle ? 'SYNAPES_GOOGLE_OAUTH_RESULT' : 'SYNAPES_OAUTH_RESULT',
                success: false,
                platform: plat,
                flowId,
                message: flowData.message || 'Xác thực OAuth 2.0 thất bại.',
              });
              return;
            }
            // Fallback khi server restart làm mất map in-memory flowId nhưng registry file/PG đã lưu kết nối mới
            if (flowData?.status === 'unknown' || !flowId) {
              const liveRes = await fetchLiveChannelsAndDriveForUser(
                activeCodeForSync,
                channelsRef.current,
                DEFAULT_CHANNELS
              );
              const rec = liveRes.serverChannelsMap[plat];
              const nextChan = liveRes.channels.find((c) => c.platform === plat);
              const changedSinceStart =
                rec?.status === 'connected' &&
                (prevStatus !== 'connected' || (nextChan?.tokenExpiry && nextChan.tokenExpiry !== prevTokenHint));
              if (changedSinceStart && rec) {
                applyOAuthOutcome({
                  type: isGoogle ? 'SYNAPES_GOOGLE_OAUTH_RESULT' : 'SYNAPES_OAUTH_RESULT',
                  success: true,
                  platform: plat,
                  flowId,
                  message: `Đã liên kết ${rec.channelName || plat.toUpperCase()} thành công!`,
                  channel: rec,
                });
              }
            }
          })
          .finally(() => {
            pollInFlight = false;
          });
      };

      // KHÔNG hủy polling khi activePopup.closed === true vì COOP (same-origin) của Facebook/TikTok
      // làm browser tách browsing context và báo popup.closed === true ngay khi vừa mở trang đăng nhập!
      oauthPollTimerRef.current = window.setInterval(pollOnce, 1500);
      const onReturnFocus = () => {
        if (document.visibilityState !== 'hidden') {
          pollOnce();
        }
      };
      window.addEventListener('focus', onReturnFocus);
      document.addEventListener('visibilitychange', onReturnFocus);
      oauthFocusCleanupRef.current = () => {
        window.removeEventListener('focus', onReturnFocus);
        document.removeEventListener('visibilitychange', onReturnFocus);
      };
    } catch (err) {
      if (popup && !popup.closed) popup.close();
      setIsSubmittingLogin(false);
      setOauthStatusHint(null);
      setAuthError('Lỗi kết nối máy chủ khi tạo OAuth URL: ' + String((err as Error)?.message || err));
    }
  };

  const handleConfirmLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginModalPlatform || isSubmittingLogin) return;

    const plat = loginModalPlatform;
    const channelNameClean = inputChannelName.trim();
    const handleClean = inputHandle.trim();
    const emailOrIdClean = inputEmailOrId.trim();
    const tokenClean = inputOAuthToken.trim();

    if (tokenClean.length < 16) {
      setAuthError('OAuth Access Token / API Key phải có ít nhất 16 ký tự hợp lệ.');
      return;
    }

    setAuthError(null);
    setIsSubmittingLogin(true);
    try {
      const resp = await fetch('/api/channels/connect', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(currentUser?.code),
        },
        body: JSON.stringify({
          userCode: currentUser?.code || '',
          platform: plat,
          channelName: channelNameClean,
          handleOrUrl: handleClean,
          emailOrId: emailOrIdClean,
          oauthToken: tokenClean,
          ...(plat === 'tiktok' && inputRefreshToken.trim() ? { refreshToken: inputRefreshToken.trim() } : {}),
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.success) {
        setAuthError(data?.error || 'Xác thực OAuth Access Token thất bại. Vui lòng kiểm tra lại.');
        return;
      }

      if (plat === 'drive' && (data.emailOrId || emailOrIdClean)) {
        try {
          localStorage.setItem('synapes_drive_email', data.emailOrId || emailOrIdClean);
          localStorage.setItem('synapes_drive_connected', 'true');
        } catch (err) {
          console.warn('Could not save drive login', err);
        }
      }

      const updated = mergeServerChannelRecord(
        channelsRef.current,
        {
          platform: plat,
          channelName: data.channelName || channelNameClean,
          handleOrUrl: data.handleOrUrl || handleClean,
          emailOrId: data.emailOrId || emailOrIdClean,
          avatarUrl: data.avatarUrl || '',
          channelId: data.channelId || '',
          maskedToken: data.maskedToken,
          status: 'connected',
          verificationMode: data.verificationMode,
          grantedScopes: data.grantedScopes,
          hasRefreshToken: data.hasRefreshToken,
          isPageToken: data.isPageToken,
          managedPages: data.managedPages,
          connectedAt: data.connectedAt || new Date().toISOString(),
          stats: data.stats,
        },
        DEFAULT_CHANNELS
      );

      setChannels(updated);
      onUpdateChannels?.(updated);
      if (plat === 'drive') {
        onUpdateDrive?.(data.emailOrId || emailOrIdClean, true, true);
      }
      showToast(data.message || `Đã xác thực và liên kết tài khoản ${data.channelName || channelNameClean} thành công!`);
      setLoginModalPlatform(null);
    } catch (err) {
      setAuthError('Không thể kết nối máy chủ xác thực OAuth: ' + String((err as Error)?.message || err));
    } finally {
      setIsSubmittingLogin(false);
    }
  };

  const handleDisconnect = async (channelId: string, name: string) => {
    if (!currentUser || !currentUser.isLoggedIn) {
      showToast('⚠️ Vui lòng đăng nhập tài khoản Studio của bạn.');
      if (onOpenLogin) onOpenLogin();
      return;
    }

    if (!confirm(`Bạn có chắc chắn muốn ngắt kết nối tài khoản [${name}]? Bạn sẽ cần xác thực lại Token khi xuất bản video.`)) {
      return;
    }

    const platformMap: Record<string, string> = { yt: 'youtube', tt: 'tiktok', fb: 'facebook', gd: 'drive' };
    const resolvedPlatform = platformMap[channelId] || channelId;
    try {
      await fetch('/api/channels/disconnect', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(currentUser?.code),
        },
        body: JSON.stringify({
          userCode: currentUser?.code || '',
          platform: resolvedPlatform,
        }),
      });
    } catch {
      // ignore network error on disconnect cleanup
    }
    if (resolvedPlatform === 'drive') {
      try {
        localStorage.removeItem('synapes_drive_email');
        localStorage.removeItem('synapes_drive_connected');
      } catch {
        // ignore storage error
      }
    }

    const defaultCard = DEFAULT_CHANNELS.find((d) => d.id === channelId);
    const updated = channels.map((c) => {
      if (c.id === channelId) {
        return defaultCard ? { ...defaultCard } : {
          ...c,
          avatarUrl: '',
          handle: c.platform === 'facebook' ? 'Chưa liên kết Fanpage' : 'Chưa liên kết kênh',
          status: 'disconnected' as const,
          tokenExpiry: 'Chưa cấp OAuth Token',
          connectedAt: '',
        };
      }
      return c;
    });

    setChannels(updated);
    onUpdateChannels?.(updated);
    if (resolvedPlatform === 'drive') {
      onUpdateDrive?.('', false, true);
    }
    showToast(`Đã ngắt kết nối tài khoản ${name}.`);
  };

  const handleSelectFacebookPage = async (pageId: string) => {
    if (!pageId || isSwitchingFbPage || !currentUser?.code) return;
    setIsSwitchingFbPage(true);
    try {
      const resp = await fetch('/api/channels/facebook/select-page', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(currentUser.code),
        },
        body: JSON.stringify({
          userCode: currentUser.code,
          pageId,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.success && data?.channel) {
        const updated = mergeServerChannelRecord(channelsRef.current, data.channel as ServerChannelRecord, DEFAULT_CHANNELS);
        setChannels(updated);
        onUpdateChannelsRef.current?.(updated);
        showToast(data.message || `Đã chuyển Fanpage xuất bản sang "${data.channel.channelName}".`);
      } else {
        showToast(`⚠️ ${data?.error || 'Không thể chuyển Fanpage xuất bản.'}`);
      }
    } catch {
      showToast('⚠️ Lỗi kết nối máy chủ khi chuyển Fanpage Facebook.');
    } finally {
      setIsSwitchingFbPage(false);
    }
  };

  const handleTestUpload = async (channel: ConnectedChannelAccount) => {
    setIsTestingUpload(channel.id);
    try {
      const resp = await fetch('/api/channels/verify-publish', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(currentUser?.code),
        },
        body: JSON.stringify({
          userCode: currentUser?.code || '',
          platform: channel.platform,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.success) {
        const updated = mergeServerChannelRecord(
          channelsRef.current,
          {
            platform: channel.platform,
            ...data,
            status: 'connected',
          },
          DEFAULT_CHANNELS
        );
        setChannels(updated);
        onUpdateChannels?.(updated);
        showToast(
          `✅ [${data.liveVerified ? 'Live API Verified' : 'Server Verified'}]: Kênh "${data.channelName || channel.name}" (${data.handleOrUrl || channel.handle}) sẵn sàng (${data.maskedToken}${data.expiresIn ? ` • còn ${Math.round(Number(data.expiresIn) / 60)} phút` : ''}).`
        );
      } else {
        if (resp.status === 401 || data?.status === 'reauth_needed') {
          const updated = mergeServerChannelRecord(
            channelsRef.current,
            {
              platform: channel.platform,
              status: 'reauth_needed',
            },
            DEFAULT_CHANNELS
          );
          setChannels(updated);
          onUpdateChannels?.(updated);
        }
        showToast(`⚠️ ${data?.error || `Kênh [${channel.name}] chưa xác thực OAuth Access Token thực trên máy chủ.`}`);
      }
    } catch {
      showToast(`⚠️ Không thể kiểm tra trạng thái OAuth trên máy chủ.`);
    } finally {
      setIsTestingUpload(null);
    }
  };

  const filteredChannels = channels.filter((c) => {
    if (activeFilter === 'all') return true;
    return c.platform === activeFilter;
  });

  return (
    <div className="space-y-4 animate-fade-in select-none">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-5 right-5 z-50 bg-zinc-900 text-white px-4 py-2.5 rounded-lg shadow-xl flex items-center gap-2 text-xs font-medium animate-slide-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Cảnh báo khi chưa đăng nhập */}
      {(!currentUser || !currentUser.isLoggedIn) && (
        <div className="p-4 rounded-xl bg-amber-50/90 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-950 shadow-2xs animate-in fade-in">
          <div className="flex items-start sm:items-center gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5 sm:mt-0" />
            <div>
              <div className="text-xs font-bold">Chưa Đăng Nhập Tài Khoản Studio</div>
              <div className="text-[11px] text-amber-800 mt-0.5">
                Các kênh mạng xã hội đang ở trạng thái chưa liên kết. Vui lòng đăng nhập tài khoản được cấp để xem và đồng bộ dữ liệu kênh của riêng bạn.
              </div>
            </div>
          </div>
          {onOpenLogin && (
            <button
              onClick={onOpenLogin}
              className="btn-primary flex items-center gap-1.5 px-3.5 py-1.5 text-xs flex-shrink-0 cursor-pointer self-start sm:self-auto"
            >
              <LogIn className="w-3.5 h-3.5 text-emerald-400" />
              <span>Đăng Nhập Ngay</span>
            </button>
          )}
        </div>
      )}

      {/* Header */}
      <div className="studio-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              onClick={onBack}
              className="btn-secondary flex items-center gap-1.5"
              title="Quay lại bàn duyệt"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Quay lại</span>
            </button>
          )}

          <div className="w-9 h-9 rounded-lg bg-zinc-900 text-white flex items-center justify-center flex-shrink-0">
            <Share2 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-900 tracking-tight">Trung Tâm Đăng Nhập & Liên Kết Kênh (OAuth 2.0)</h2>
            <p className="text-zinc-500 text-xs mt-0.5">
              Đăng nhập tài khoản YouTube, TikTok và Facebook để cấp quyền cho công cụ tự động đăng video
            </p>
          </div>
        </div>

        <span className="text-[11px] font-mono px-2.5 py-1 rounded bg-zinc-100 text-zinc-700 border border-zinc-200 flex items-center gap-1.5 self-start sm:self-auto">
          <ShieldCheck className="w-3.5 h-3.5 text-zinc-700" />
          <span>OAuth Verified • AES-256-GCM Server Encryption</span>
        </span>
      </div>

      {/* Filter Tabs by Platform */}
      <div className="studio-card p-2 flex items-center gap-1.5 overflow-x-auto scrollbar-none">
        <button
          onClick={() => setActiveFilter('all')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${activeFilter === 'all'
              ? 'bg-zinc-900 text-white'
              : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
        >
          Tất Cả Kênh ({channels.length})
        </button>

        <button
          onClick={() => setActiveFilter('youtube')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${activeFilter === 'youtube'
              ? 'bg-zinc-900 text-white'
              : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
        >
          <svg className="w-3.5 h-3.5 text-red-600" viewBox="0 0 24 24" fill="currentColor">
            <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
          </svg>
          <span>YouTube Channel</span>
        </button>

        <button
          onClick={() => setActiveFilter('tiktok')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${activeFilter === 'tiktok'
              ? 'bg-zinc-900 text-white'
              : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
        >
          <svg className="w-3.5 h-3.5 text-black" viewBox="0 0 24 24" fill="currentColor">
            <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64c.29 0 .58.04.86.12V9.4a6.33 6.33 0 0 0-.86-.06A6.34 6.34 0 0 0 3.1 15.68a6.34 6.34 0 0 0 10.74 4.54 6.29 6.29 0 0 0 1.93-4.55V8.87a8.28 8.28 0 0 0 4.82 1.54V6.96a4.85 4.85 0 0 1-1-.27z" />
          </svg>
          <span>TikTok Creator</span>
        </button>

        <button
          onClick={() => setActiveFilter('facebook')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${activeFilter === 'facebook'
              ? 'bg-zinc-900 text-white'
              : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
        >
          <svg className="w-3.5 h-3.5 text-[#0866FF]" viewBox="0 0 24 24" fill="currentColor">
            <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
          </svg>
          <span>Facebook Fanpage</span>
        </button>

        <button
          onClick={() => setActiveFilter('drive')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${activeFilter === 'drive'
              ? 'bg-zinc-900 text-white'
              : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
        >
          <HardDrive className="w-3.5 h-3.5 text-emerald-600" />
          <span>Google Drive</span>
        </button>
      </div>

      {/* Grid Danh Sách Kênh & Thẻ Đăng Nhập */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {filteredChannels.map((chan) => {
          const isConnected = chan.status === 'connected';
          const needsReauth = chan.status === 'reauth_needed';
          const showAvatarImg = Boolean(chan.avatarUrl) && !avatarBrokenIds[chan.id];

          return (
            <div key={chan.id} className="studio-card p-4 space-y-3.5 flex flex-col justify-between" data-testid={`channel-card-${chan.platform}`}>
              <div className="space-y-3">
                {/* Header Kênh */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {showAvatarImg ? (
                      <img
                        src={chan.avatarUrl}
                        alt={chan.name}
                        onError={() => setAvatarBrokenIds((prev) => ({ ...prev, [chan.id]: true }))}
                        className="w-9 h-9 rounded-full object-cover border border-black/10 flex-shrink-0"
                      />
                    ) : (
                      <PlatformGlyph platform={chan.platform} />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h3 className="font-semibold text-zinc-900 text-xs truncate">{chan.name}</h3>
                        {isConnected && (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 flex-shrink-0" title="Đang hoạt động"></span>
                        )}
                      </div>
                      <div className="text-[11px] text-zinc-500 font-mono truncate">{chan.handle}</div>
                      {chan.email && (isConnected || needsReauth) && (
                        <div className="text-[10px] text-zinc-400 truncate">{chan.email}</div>
                      )}
                    </div>
                  </div>

                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono border flex-shrink-0 flex items-center gap-1 ${
                      isConnected
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : needsReauth
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : 'bg-red-50 text-red-600 border-red-200'
                    }`}
                  >
                    {isConnected ? (
                      <>
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        <span>ĐÃ LIÊN KẾT</span>
                      </>
                    ) : needsReauth ? (
                      <>
                        <AlertCircle className="w-3 h-3 text-amber-600" />
                        <span>CẦN ĐĂNG NHẬP LẠI</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-3 h-3 text-red-500" />
                        <span>CHƯA KẾT NỐI</span>
                      </>
                    )}
                  </span>
                </div>

                {/* Chi tiết Quyền hạn & Thống kê */}
                <div className="p-3 rounded-lg bg-zinc-50/70 border border-black/5 text-xs space-y-1.5">
                  <div className="flex justify-between items-center text-[11px]">
                    <span className="text-zinc-500">{chan.stats.metricLabel}:</span>
                    <strong className="text-zinc-900 font-numeric">{chan.stats.metricValue}</strong>
                  </div>
                  <div className="flex justify-between items-center text-[11px]">
                    <span className="text-zinc-500">Video đã xuất bản:</span>
                    <strong className="text-zinc-900 font-numeric">{chan.stats.totalPublishedVideos} video</strong>
                  </div>
                  <div className="text-[10px] text-zinc-400 font-mono pt-1 border-t border-black/5 truncate" title={chan.tokenExpiry}>
                    {isConnected || needsReauth ? chan.tokenExpiry : `Quyền API: ${chan.apiScope}`}
                  </div>
                </div>

                {/* Bộ chọn Fanpage Facebook khi tài khoản quản lý nhiều Trang */}
                {chan.platform === 'facebook' && isConnected && Array.isArray(chan.managedPages) && chan.managedPages.length > 1 && (
                  <div className="p-2.5 rounded-lg bg-blue-50/70 border border-blue-200/80 space-y-1">
                    <label className="text-[10px] font-semibold text-blue-900 block">
                      Chọn Fanpage xuất bản ({chan.managedPages.length} Trang đã đồng bộ):
                    </label>
                    <select
                      aria-label="Chọn Fanpage Facebook xuất bản"
                      value={chan.channelId || ''}
                      disabled={isSwitchingFbPage}
                      onChange={(e) => void handleSelectFacebookPage(e.target.value)}
                      className="w-full bg-white border border-blue-200 rounded-md px-2 py-1 text-[11px] text-zinc-900 font-medium focus:outline-none focus:border-blue-600"
                    >
                      {chan.managedPages.map((pg) => (
                        <option key={pg.id} value={pg.id}>
                          {pg.name} (ID: {pg.id})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {chan.platform === 'facebook' && isConnected && Array.isArray(chan.managedPages) && chan.managedPages.length === 1 && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-blue-50/60 border border-blue-200/70 text-[10px] text-blue-900 flex items-center justify-between gap-2">
                    <span className="font-semibold truncate">Fanpage đang gắn: {chan.managedPages[0].name}</span>
                    <span className="font-mono text-[9px] text-blue-700 flex-shrink-0">ID: {chan.managedPages[0].id}</span>
                  </div>
                )}

                {/* Gợi ý nâng cấp Page Access Token khi Facebook chỉ đang ở chế độ Đăng nhập cơ bản */}
                {chan.platform === 'facebook' && isConnected && chan.isPageToken === false && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-[10px] space-y-1.5">
                    <div className="leading-snug">
                      Đang kết nối ở chế độ <strong>cơ bản</strong> (chưa có Page Token để tải video API lên Fanpage). Bạn có thể tạo Fanpage hoặc dán <strong>Smart BYO Token</strong> từ Graph Explorer.
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          handleOpenLoginModal('facebook');
                          setFacebookScopeOverride('pages');
                        }}
                        className="px-2 py-1 rounded bg-amber-700 text-white font-semibold hover:bg-amber-800 cursor-pointer"
                      >
                        Cấp quyền Fanpage
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleOpenLoginModal('facebook');
                          setLoginTab('manual_token');
                        }}
                        className="px-2 py-1 rounded bg-white border border-amber-300 text-amber-950 font-semibold hover:bg-amber-100 cursor-pointer"
                      >
                        Dán Smart BYO Token
                      </button>
                    </div>
                  </div>
                )}

                {/* Cầu nối 1-Click TikTok Studio (Hoạt động cho 100% tài khoản trong lúc chờ TikTok duyệt Production) */}
                {chan.platform === 'tiktok' && (
                  <div className="p-2.5 rounded-lg bg-zinc-50 border border-black/10 text-[10px] space-y-1.5">
                    <div className="font-semibold text-zinc-800 flex items-center justify-between">
                      <span>Đăng nhanh TikTok Studio (Không phụ thuộc Sandbox)</span>
                      <span className="text-[9px] font-mono text-emerald-700">100% Tài khoản</span>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5">
                      <a
                        href="https://www.tiktok.com/tiktokstudio/upload"
                        target="_blank"
                        rel="noreferrer"
                        className="px-2 py-1 rounded bg-white border border-black/10 text-zinc-800 hover:bg-zinc-100 font-medium inline-flex items-center justify-center gap-1 transition"
                      >
                        <span>Mở TikTok Studio Upload</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    </div>
                  </div>
                )}

                {/* Cầu nối 1-Click Facebook Reels / Business Suite (Hoạt động cho 100% tài khoản Cá nhân & Fanpage, không cần Meta App Review) */}
                {chan.platform === 'facebook' && (
                  <div className="p-2.5 rounded-lg bg-zinc-50 border border-black/10 text-[10px] space-y-1.5">
                    <div className="font-semibold text-zinc-800 flex items-center justify-between">
                      <span>Đăng nhanh Facebook (Không cần duyệt API)</span>
                      <span className="text-[9px] font-mono text-emerald-700">100% Tài khoản</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <a
                        href="https://www.facebook.com/reels/create"
                        target="_blank"
                        rel="noreferrer"
                        className="px-2 py-1 rounded bg-white border border-black/10 text-zinc-800 hover:bg-zinc-100 font-medium inline-flex items-center justify-center gap-1 transition"
                      >
                        <span>Facebook Reels</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                      <a
                        href="https://business.facebook.com/latest/composer"
                        target="_blank"
                        rel="noreferrer"
                        className="px-2 py-1 rounded bg-white border border-black/10 text-zinc-800 hover:bg-zinc-100 font-medium inline-flex items-center justify-center gap-1 transition"
                      >
                        <span>Meta Business Suite</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    </div>
                  </div>
                )}
              </div>

              {/* Các nút thao tác đăng nhập & quản lý */}
              <div className="pt-2 border-t border-black/5 flex items-center justify-between gap-2 text-xs">
                {isConnected || needsReauth ? (
                  <>
                    <div className="flex items-center gap-1.5">
                      {/* Nút Kiểm Tra Token Thực hoặc Test Backup */}
                      <button
                        onClick={() => handleTestUpload(chan)}
                        disabled={isTestingUpload === chan.id}
                        className="btn-secondary py-1 px-2.5 text-[11px] inline-flex items-center gap-1"
                        title={chan.platform === 'drive' ? 'Kiểm tra kết nối lưu trữ Google Drive thực' : 'Kiểm tra quyền OAuth Token xuất bản video trên máy chủ'}
                      >
                        <UploadCloud className={`w-3 h-3 ${isTestingUpload === chan.id ? 'animate-bounce text-zinc-900' : 'text-zinc-500'}`} />
                        <span>
                          {isTestingUpload === chan.id
                            ? 'Đang xác thực...'
                            : chan.platform === 'drive'
                              ? 'Kiểm tra Drive'
                              : 'Kiểm tra Token'}
                        </span>
                      </button>

                      {/* Cập nhật lại OAuth Token */}
                      <button
                        onClick={() => handleOpenLoginModal(chan.platform)}
                        className="p-1.5 rounded hover:bg-zinc-100 text-zinc-500 transition"
                        title="Cập nhật lại OAuth Token"
                      >
                        <RefreshCw className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {/* Đổi tài khoản / Đăng nhập lại */}
                      <button
                        onClick={() => handleOpenLoginModal(chan.platform)}
                        className="btn-secondary py-1 px-2.5 text-[11px]"
                        title={needsReauth ? 'Đăng nhập lại để cấp mới OAuth Token' : 'Đổi sang tài khoản khác'}
                      >
                        {needsReauth ? 'Đăng Nhập Lại' : 'Đổi tài khoản'}
                      </button>

                      {/* Ngắt kết nối */}
                      <button
                        onClick={() => handleDisconnect(chan.id, chan.name)}
                        className="p-1 rounded text-zinc-400 hover:text-red-600 transition"
                        title="Đăng xuất / Ngắt kết nối tài khoản"
                      >
                        <LogOut className="w-3 h-3" />
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="w-full flex items-center justify-between">
                    <span className="text-[11px] text-zinc-400">Tài khoản chưa được ủy quyền</span>
                    <button
                      onClick={() => handleOpenLoginModal(chan.platform)}
                      className="btn-primary py-1 px-3 text-xs inline-flex items-center gap-1.5"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>Đăng Nhập Tài Khoản</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Guide Card */}
      <div className="studio-card p-4 sm:p-5 space-y-3.5 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-black/5 pb-3">
          <div className="flex items-center gap-2">
            <Key className="w-4 h-4 text-zinc-700" />
            <span className="text-xs font-semibold text-zinc-900 uppercase tracking-wider font-mono">
              Quy Trình Cấp Token & Kết Nối API Phân Phối
            </span>
          </div>

          <div className="studio-segmented-container">
            <button
              onClick={() => setActiveGuide('google')}
              className={`studio-segmented-item ${activeGuide === 'google' ? 'active' : ''}`}
            >
              1. YouTube API v3
            </button>
            <button
              onClick={() => setActiveGuide('tiktok')}
              className={`studio-segmented-item ${activeGuide === 'tiktok' ? 'active' : ''}`}
            >
              2. TikTok Posting
            </button>
            <button
              onClick={() => setActiveGuide('meta')}
              className={`studio-segmented-item ${activeGuide === 'meta' ? 'active' : ''}`}
            >
              3. Facebook Reels
            </button>
          </div>
        </div>

        {activeGuide === 'google' && (
          <ol className="list-decimal list-inside space-y-2 text-zinc-600 leading-relaxed text-xs">
            <li><strong>Cách 1 (Đăng nhập 1-Click OAuth 2.0):</strong> Tạo Web Application Client tại <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer" className="text-zinc-900 font-medium underline">Google Cloud Credentials</a>, bật <strong>YouTube Data API v3</strong> &amp; <strong>Google Drive API</strong> và thêm Authorized Redirect URI <code className="px-1.5 py-0.5 rounded bg-zinc-100 font-mono text-[11px]">{providersConfig?.google?.redirectUri || oauthConfig?.redirectUri || '/api/oauth/google/callback'}</code>.</li>
            <li><strong>Cách 2 (Nhanh qua OAuth 2.0 Playground):</strong> Truy cập <a href="https://developers.google.com/oauthplayground/" target="_blank" rel="noreferrer" className="text-zinc-900 font-medium underline">OAuth 2.0 Playground</a>, cấp quyền <code className="px-1.5 py-0.5 rounded bg-zinc-100 font-mono text-[11px]">youtube.readonly</code> + <code className="px-1.5 py-0.5 rounded bg-zinc-100 font-mono text-[11px]">youtube.upload</code> (hoặc <code className="px-1.5 py-0.5 rounded bg-zinc-100 font-mono text-[11px]">drive.file</code>) rồi dán Access Token (<code className="font-mono">ya29.a0...</code>).</li>
            <li>Hệ thống tự động gọi <code className="font-mono">tokeninfo</code> &amp; <code className="font-mono">youtube/v3/channels?mine=true</code> để xác thực tài khoản Google và đồng bộ Tên Kênh, <code className="font-mono">@handle</code>, Avatar &amp; Subscriber thật.</li>
          </ol>
        )}

        {activeGuide === 'tiktok' && (
          <div className="space-y-2.5 text-zinc-600 leading-relaxed text-xs">
            <ol className="list-decimal list-inside space-y-2">
              <li><strong>Cách 1 (Đăng nhập 1-Click OAuth 2.0 — Không cần mật khẩu cho Admin):</strong> Nhập <code className="font-mono">@username</code> công khai trên hộp thoại kết nối rồi tự đăng nhập mật khẩu/2FA trực tiếp trên popup chính chủ TikTok. Hệ thống tự nhận <strong>Access Token + Refresh Token</strong>, mã hóa <strong>AES-256-GCM</strong> và gắn cứng vào tài khoản web của bạn.</li>
              <li><strong>Cách 2 (Dán Access Token thủ công):</strong> Dán TikTok Access Token (<code className="font-mono">act.xxx...</code>) có quyền <code className="px-1.5 py-0.5 rounded bg-zinc-100 font-mono text-[11px]">user.info.basic</code>, <code className="px-1.5 py-0.5 rounded bg-zinc-100 font-mono text-[11px]">video.upload</code>, <code className="px-1.5 py-0.5 rounded bg-zinc-100 font-mono text-[11px]">video.publish</code> (kèm Refresh Token nếu muốn tự gia hạn 24h).</li>
            </ol>
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-[11px]">
              <strong>Lưu ý TikTok Sandbox:</strong> Video đăng qua API sẽ vào mục <strong>Riêng tư (Private / Only Me)</strong> hoặc <strong>Hộp thư nháp (Inbox/Drafts)</strong> trên app TikTok của khách để họ bấm chuyển sang Công khai (đây là quy định bắt buộc của TikTok Sandbox cho đến khi App được duyệt Production).
            </div>
          </div>
        )}

        {activeGuide === 'meta' && (
          <div className="space-y-2.5 text-zinc-600 leading-relaxed text-xs">
            <ol className="list-decimal list-inside space-y-2">
              <li><strong>Cách 1 (Đăng nhập 1-Click OAuth 2.0 — Tự chọn Fanpage):</strong> Bấm đăng nhập Facebook, tự nhập mật khẩu/2FA trực tiếp trên popup chính chủ Meta và tích chọn Fanpage muốn liên kết. Hệ thống tự gọi <code className="font-mono">graph.facebook.com/v21.0/me/accounts</code> để đồng bộ Fanpage, nâng cấp Long-Lived Token (60 ngày) và mã hóa <strong>AES-256-GCM</strong> gắn cứng vào tài khoản web của bạn.</li>
              <li><strong>Cách 2 (Graph API Explorer):</strong> Mở <a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noreferrer" className="text-zinc-900 font-medium underline">Graph API Explorer</a>, cấp quyền <code className="px-1.5 py-0.5 rounded bg-zinc-100 font-mono text-[11px]">pages_show_list</code>, <code className="px-1.5 py-0.5 rounded bg-zinc-100 font-mono text-[11px]">pages_manage_posts</code>, <code className="px-1.5 py-0.5 rounded bg-zinc-100 font-mono text-[11px]">pages_read_engagement</code> và dán Token (<code className="font-mono">EAA...</code>).</li>
            </ol>
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-[11px]">
              <strong>Lưu ý Facebook:</strong> Khách cần là <strong>Quản trị viên (Admin)</strong> của Fanpage muốn đăng bài. Ngoài ra nếu App Meta đang ở chế độ <em>Development</em>, bài đăng qua API chỉ hiển thị với người có vai trò trong App; để bài hiện công khai với mọi người, App Meta cần bật chế độ <strong>Live</strong> (hoặc khách dùng nút <strong>Đăng nhanh Facebook Reels / Meta Business Suite</strong> đã có sẵn trên thẻ kênh).
            </div>
          </div>
        )}

        <div className="pt-3 border-t border-black/5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
          <div className="lg:col-span-7 text-[11px] text-zinc-600 leading-relaxed space-y-1">
            <div className="font-semibold text-zinc-900">Lưu ý bảo mật OAuth 2.0 Đa Kênh:</div>
            <p>
              Sau khi sao chép OAuth Access Token (YouTube <code className="font-mono">ya29.a0...</code>, TikTok <code className="font-mono">act.xxx...</code>, Meta Page Token <code className="font-mono">EAABsb...</code>), bấm nút <strong>Đăng Nhập / Đổi Tài Khoản</strong> trên từng thẻ kênh bên trên để xác thực và thử xuất bản video mẫu.
            </p>
          </div>
          <div className="lg:col-span-5 rounded-lg border border-black/10 overflow-hidden bg-zinc-100 shadow-2xs">
            <img
              src="/guide-screenshots/social-oauth-guide.png"
              alt="Minh họa cấu hình OAuth YouTube, TikTok và Facebook"
              className="w-full h-auto object-cover block"
            />
          </div>
        </div>
      </div>

      {/* POPUP ĐĂNG NHẬP & ỦY QUYỀN TÀI KHOẢN KÊNH MỚI */}
      {loginModalPlatform && (() => {
        const isGooglePlatform = loginModalPlatform === 'youtube' || loginModalPlatform === 'drive';
        const isFacebook = loginModalPlatform === 'facebook';
        const isTikTok = loginModalPlatform === 'tiktok';
        const originFallback = typeof window !== 'undefined' ? window.location.origin : '';
        const providerServerConfigured = isGooglePlatform
          ? Boolean(providersConfig?.google?.serverConfigured ?? oauthConfig?.serverConfigured)
          : isFacebook
            ? Boolean(providersConfig?.facebook?.serverConfigured)
            : Boolean(providersConfig?.tiktok?.serverConfigured);
        const effectiveRedirectUri = isGooglePlatform
          ? providersConfig?.google?.redirectUri || oauthConfig?.redirectUri || `${originFallback}/api/oauth/google/callback`
          : isFacebook
            ? providersConfig?.facebook?.redirectUri || `${originFallback}/api/oauth/facebook/callback`
            : providersConfig?.tiktok?.redirectUri || `${originFallback}/api/oauth/tiktok/callback`;
        const playgroundScopes =
          loginModalPlatform === 'drive'
            ? 'https://www.googleapis.com/auth/drive.file\nhttps://www.googleapis.com/auth/userinfo.email'
            : 'https://www.googleapis.com/auth/youtube.readonly\nhttps://www.googleapis.com/auth/youtube.upload\nhttps://www.googleapis.com/auth/userinfo.email';
        const providerDisplayName =
          loginModalPlatform === 'youtube'
            ? 'Google (YouTube)'
            : loginModalPlatform === 'drive'
              ? 'Google (Drive)'
              : isFacebook
                ? 'Facebook (Meta)'
                : 'TikTok';

        return (
          <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-xl border border-black/10 max-w-lg w-full p-5 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-black/5">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-zinc-900 text-white flex items-center justify-center">
                    <LogIn className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-zinc-900 font-semibold text-xs uppercase tracking-wider font-mono">
                      Đăng Nhập Tài Khoản {loginModalPlatform === 'youtube' ? 'YouTube' : isTikTok ? 'TikTok' : isFacebook ? 'Facebook' : 'Google Drive'}
                    </h3>
                    <p className="text-zinc-500 text-xs">
                      {loginModalPlatform === 'drive'
                        ? 'Ủy quyền Google Drive API (drive.file) qua OAuth 2.0 thực tế'
                        : isTikTok
                          ? 'Ủy quyền TikTok Content Posting API v2 (video.upload, video.publish)'
                          : isFacebook
                            ? 'Ủy quyền Meta Graph API v21.0 (pages_manage_posts, pages_show_list)'
                            : 'Ủy quyền OAuth 2.0 & YouTube Data API v3 để đồng bộ kênh thật'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Đóng hộp thoại"
                  onClick={() => {
                    stopOAuthPoll();
                    setLoginModalPlatform(null);
                  }}
                  className="text-zinc-400 hover:text-zinc-700 p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-zinc-100 border border-black/5 text-[11px] font-medium">
                <button
                  type="button"
                  data-testid="yt-oauth-tab-popup"
                  onClick={() => {
                    setLoginTab('oauth_popup');
                    setAuthError(null);
                  }}
                  className={`py-1.5 px-2.5 rounded-md transition cursor-pointer ${
                    loginTab === 'oauth_popup'
                      ? 'bg-white text-zinc-900 shadow-2xs font-semibold'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  1. Đăng nhập {isGooglePlatform ? 'Google' : isFacebook ? 'Facebook' : 'TikTok'} (OAuth 2.0)
                </button>
                <button
                  type="button"
                  data-testid="yt-oauth-tab-token"
                  onClick={() => {
                    setLoginTab('manual_token');
                    setAuthError(null);
                  }}
                  className={`py-1.5 px-2.5 rounded-md transition cursor-pointer ${
                    loginTab === 'manual_token'
                      ? 'bg-white text-zinc-900 shadow-2xs font-semibold'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  2. Access Token ({isGooglePlatform ? 'OAuth Playground' : isFacebook ? 'Graph Explorer' : 'Thủ công'})
                </button>
              </div>

              {authError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[11px] space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-3.5 h-3.5 text-red-600 flex-shrink-0 mt-0.5" />
                    <span>{authError}</span>
                  </div>
                  {blockedAuthUrl && (
                    <div className="pl-5">
                      <a
                        href={blockedAuthUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-900 text-white text-[10px] font-semibold"
                      >
                        <span>Mở trang đăng nhập ngay</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}
                  {isFacebook && (
                    <div className="pl-5 pt-1 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setFacebookScopeOverride('standard');
                          void handleStartOAuthPopup('standard', true);
                        }}
                        className="px-2.5 py-1 rounded bg-zinc-900 text-white text-[10px] font-semibold cursor-pointer hover:bg-black"
                      >
                        Thử Đăng nhập cơ bản (public_profile)
                      </button>
                      {(providersConfig?.facebook?.hasBusinessConfigId || inputMetaConfigId.trim()) && (
                        <button
                          type="button"
                          onClick={() => {
                            setFacebookScopeOverride('pages');
                            void handleStartOAuthPopup('pages', true);
                          }}
                          className="px-2.5 py-1 rounded bg-blue-700 text-white text-[10px] font-semibold cursor-pointer hover:bg-blue-800"
                        >
                          Thử với Business config_id
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setLoginTab('manual_token');
                          setAuthError(null);
                        }}
                        className="px-2.5 py-1 rounded bg-white border border-red-300 text-red-900 text-[10px] font-semibold cursor-pointer hover:bg-red-100"
                      >
                        Dùng Tab 2 (Smart BYO Page Token) →
                      </button>
                    </div>
                  )}
                  {isTikTok && (
                    <div className="pl-5 pt-1 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setTiktokScopeOverride('basic');
                          void handleStartOAuthPopup('basic');
                        }}
                        className="px-2.5 py-1 rounded bg-red-700 text-white text-[10px] font-semibold cursor-pointer hover:bg-red-800"
                      >
                        Thử Cơ bản (user.info.basic)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTiktokScopeOverride('upload');
                          void handleStartOAuthPopup('upload');
                        }}
                        className="px-2.5 py-1 rounded bg-zinc-800 text-white text-[10px] font-semibold cursor-pointer hover:bg-black"
                      >
                        Thử Tải Nháp (video.upload)
                      </button>
                      <a
                        href="https://www.tiktok.com/tiktokstudio/upload?from=webapp"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-900 text-white text-[10px] font-semibold hover:bg-black"
                      >
                        <span>Mở TikTok Studio Upload (Mọi tài khoản)</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          setLoginTab('manual_token');
                          setAuthError(null);
                        }}
                        className="px-2.5 py-1 rounded bg-white border border-red-300 text-red-900 text-[10px] font-semibold cursor-pointer hover:bg-red-100"
                      >
                        Dùng Tab 2 (Access Token) →
                      </button>
                    </div>
                  )}
                </div>
              )}

              {oauthStatusHint && isSubmittingLogin && (
                <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 text-[11px] flex items-center justify-between gap-2">
                  <span>{oauthStatusHint}</span>
                  <button
                    type="button"
                    onClick={() => {
                      stopOAuthPoll();
                      setIsSubmittingLogin(false);
                      setOauthStatusHint(null);
                    }}
                    className="px-2 py-0.5 rounded bg-blue-900 text-white text-[10px] font-semibold flex-shrink-0 cursor-pointer"
                  >
                    Hủy chờ
                  </button>
                </div>
              )}

              {loginTab === 'oauth_popup' ? (
                <div className="space-y-3.5 text-xs">
                  {isGooglePlatform && (
                    <div>
                      <label className="text-zinc-700 font-medium block mb-1">
                        Tài khoản Google dự kiến đăng nhập (login_hint)
                      </label>
                      <input
                        type="email"
                        data-testid="google-oauth-login-hint"
                        placeholder="tai-khoan-google-cua-ban@gmail.com"
                        value={inputLoginHint}
                        onChange={(e) => setInputLoginHint(e.target.value)}
                        className="w-full bg-zinc-50 border border-black/10 rounded-lg px-3 py-1.5 text-xs text-zinc-900 font-mono focus:outline-none focus:bg-white focus:border-zinc-900"
                      />
                    </div>
                  )}

                  {isTikTok && (
                    <div className="space-y-1.5">
                      <label className="text-zinc-700 font-medium block">
                        Tên người dùng TikTok công khai (<code className="font-mono">@username</code> — không cần mật khẩu)
                      </label>
                      <input
                        type="text"
                        data-testid="tiktok-oauth-username-input"
                        autoComplete="off"
                        placeholder="@username_cua_ban (Ví dụ: @synapes_creator)"
                        value={inputTikTokUsername}
                        onChange={(e) => setInputTikTokUsername(e.target.value)}
                        className="w-full bg-zinc-50 border border-black/10 rounded-lg px-3 py-1.5 text-xs text-zinc-900 font-mono focus:outline-none focus:bg-white focus:border-zinc-900"
                      />
                      <p className="text-[10px] text-zinc-500 leading-relaxed">
                        Chỉ cần nhập <strong>@username công khai</strong> để hệ thống đối chiếu &amp; gắn đúng kênh vào tài khoản web của bạn (<code className="font-mono">{currentUser?.code || 'Studio'}</code>). Mật khẩu &amp; mã 2FA bạn tự nhập trực tiếp trên cửa sổ chính chủ của TikTok — SYNAPES tự nhận OAuth Token + Refresh Token, mã hóa <strong>AES-256-GCM</strong>.
                      </p>
                    </div>
                  )}

                  {isFacebook && (
                    <div className="p-2.5 rounded-lg bg-blue-50/70 border border-blue-200 text-blue-950 text-[11px] space-y-1.5 leading-relaxed">
                      <div>
                        <strong>Quy trình kết nối riêng tư 100% trên web:</strong> Nhấn nút bên dưới để mở popup chính chủ của Facebook, tự nhập mật khẩu/2FA và tích chọn <strong>Fanpage</strong> của bạn. Hệ thống tự nhận OAuth Token + Page Access Token, mã hóa <strong>AES-256-GCM</strong> và gắn cứng vào tài khoản web <code className="font-mono font-semibold">{currentUser?.code || 'Studio'}</code>.
                      </div>
                      {!providersConfig?.facebook?.appReviewApproved && (
                        <div className="pt-1 border-t border-blue-200/70 flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                          <span>
                            <strong>Tài khoản mới (Khách/Test):</strong> Cần được Admin mời làm <em>Tester</em> và bấm <strong>Chấp nhận</strong> trước khi đăng nhập (nếu chưa, Facebook sẽ báo <em>&quot;Hiện không dùng được tính năng này&quot;</em>).
                          </span>
                          <a
                            href="https://developers.facebook.com/settings/developer/requests/"
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-700 text-white font-semibold hover:bg-blue-800 flex-shrink-0"
                          >
                            <span>Chấp nhận lời mời Tester</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        </div>
                      )}
                    </div>
                  )}

                  {providerServerConfigured ? (
                    <div className="space-y-2">
                      <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] space-y-2">
                        <div className="flex items-start gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                          <span>
                            Máy chủ đã cấu hình sẵn <strong>{providerDisplayName} OAuth 2.0</strong>. Nhấn nút bên dưới để mở trang đăng nhập chính thức và tự động đồng bộ kênh + gia hạn Token an toàn.
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 bg-white/80 border border-emerald-200 rounded px-2 py-1">
                          <span className="text-[10px] text-emerald-800 font-semibold flex-shrink-0">Redirect URI:</span>
                          <code className="text-[10px] font-mono text-zinc-800 truncate flex-1 select-all">
                            {effectiveRedirectUri}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopyText('redirect', effectiveRedirectUri)}
                            className="px-1.5 py-0.5 rounded bg-zinc-900 text-white text-[10px] inline-flex items-center gap-1 flex-shrink-0 cursor-pointer"
                          >
                            <Copy className="w-2.5 h-2.5" />
                            <span>{copiedKey === 'redirect' ? 'Đã chép' : 'Copy'}</span>
                          </button>
                        </div>
                      </div>
                      {isTikTok && providersConfig?.tiktok?.clientKeyWarning && (
                        <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-900 text-[11px] flex items-start gap-2">
                          <AlertCircle className="w-3.5 h-3.5 text-red-600 flex-shrink-0 mt-0.5" />
                          <span>
                            <strong>Cảnh báo cấu hình máy chủ:</strong> {providersConfig.tiktok.clientKeyWarning} Hãy cập nhật đúng <strong>Client Key</strong> trên Render Environment hoặc nhập <strong>Sandbox Client Key (sbaw...)</strong> tại mục <em>Tùy chọn Nhà phát triển</em> bên dưới để đăng nhập ngay.
                          </span>
                        </div>
                      )}
                      {isTikTok && providersConfig?.tiktok?.isSandboxKey && !providersConfig?.tiktok?.clientKeyWarning && (
                        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-[11px] space-y-2">
                          <div className="flex items-start gap-2">
                            <AlertCircle className="w-3.5 h-3.5 text-amber-600 flex-shrink-0 mt-0.5" />
                            <span>
                              <strong>TikTok Sandbox Mode (<code className="font-mono">sbaw...</code>):</strong> TikTok chỉ cho phép tối đa 10 tài khoản trong danh sách <em>Target Users</em> đăng nhập OAuth (tài khoản ngoài sẽ bị TikTok báo <code className="font-mono">non_sandbox_target</code>). <strong>Mẹo không lộ mật khẩu:</strong> Admin bấm <em>Add account</em> trong TikTok Sandbox và gửi mã QR để khách tự quét bằng app TikTok trên điện thoại (đồng bộ sau 5–60 phút). Hoặc dùng <strong>TikTok Studio 1-Click</strong> ngay:
                            </span>
                          </div>
                          <div className="pl-5 flex flex-wrap items-center gap-1.5">
                            <a
                              href="https://www.tiktok.com/tiktokstudio/upload?from=webapp"
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-900 text-white text-[10px] font-semibold hover:bg-black"
                            >
                              <span>Mở TikTok Studio 1-Click (Mọi tài khoản)</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                            <button
                              type="button"
                              onClick={() => {
                                setLoginTab('manual_token');
                                setAuthError(null);
                              }}
                              className="px-2.5 py-1 rounded bg-white border border-amber-300 text-amber-950 text-[10px] font-semibold cursor-pointer hover:bg-amber-100"
                            >
                              Dán Token riêng (Tab 2) →
                            </button>
                          </div>
                        </div>
                      )}
                      {isFacebook && effectiveFacebookScopeMode === 'pages' && !providersConfig?.facebook?.hasBusinessConfigId && !inputMetaConfigId.trim() && (
                        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-[11px] flex items-start gap-2">
                          <AlertCircle className="w-3.5 h-3.5 text-amber-600 flex-shrink-0 mt-0.5" />
                          <span>
                            Chế độ <strong>Đầy đủ Đăng Video</strong> yêu cầu Meta App đã bật Use Case <em>Manage everything on your Page</em> (hoặc có <strong>Facebook Login for Business `config_id`</strong>). Nếu gặp lỗi <code>Invalid Scopes</code>, hãy chọn <strong>Đăng nhập cơ bản (public_profile)</strong> bên dưới hoặc nhập <code>config_id</code> trong mục Tùy chọn Nhà phát triển.
                          </span>
                        </div>
                      )}
                      {(isFacebook || isTikTok) && (
                        <div className="rounded-lg border border-black/10 bg-zinc-50/80 p-2.5 space-y-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setShowDevOverridePanel((v) => !v)}
                            className="w-full flex items-center justify-between text-left font-semibold text-zinc-800 cursor-pointer"
                          >
                            <span>
                              {isFacebook
                                ? 'Tùy chọn Nhà phát triển (Meta Business config_id / Ghi đè App Dev)'
                                : 'Tùy chọn Nhà phát triển (Ghi đè TikTok Sandbox Key / Secret)'}
                            </span>
                            <span className="text-[10px] font-mono text-zinc-500">
                              {showDevOverridePanel ? 'Thu gọn ▲' : 'Mở rộng ▼'}
                            </span>
                          </button>
                          {showDevOverridePanel && (
                            <div className="space-y-2 pt-1 border-t border-black/5">
                              {isFacebook && (
                                <div>
                                  <label className="text-zinc-700 font-medium block mb-1">
                                    Meta Login for Business Configuration ID (tùy chọn — dùng cho chế độ Đầy đủ Đăng Video)
                                  </label>
                                  <input
                                    type="text"
                                    name="meta_business_config_id"
                                    autoComplete="off"
                                    data-lpignore="true"
                                    placeholder="Ví dụ: 1234567890123456 (từ Facebook Login for Business → Configurations)"
                                    value={inputMetaConfigId}
                                    onChange={(e) => setInputMetaConfigId(e.target.value)}
                                    className="w-full bg-white border border-black/15 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-zinc-900 focus:outline-none focus:border-zinc-900"
                                  />
                                </div>
                              )}
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div>
                                  <label className="text-zinc-700 font-medium block mb-1">
                                    {isFacebook ? 'Ghi đè Meta App ID (tùy chọn)' : 'Ghi đè TikTok Client Key / Sandbox (sbaw...)'}
                                  </label>
                                  <input
                                    type="text"
                                    name="oauth_dev_override_client_key"
                                    autoComplete="off"
                                    data-lpignore="true"
                                    placeholder={isFacebook ? 'Để trống = dùng mặc định máy chủ' : 'sbawxxxxxxxxxxxxxx (16-18 ký tự)'}
                                    value={inputOAuthClientId}
                                    onChange={(e) => setInputOAuthClientId(e.target.value)}
                                    className="w-full bg-white border border-black/15 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-zinc-900 focus:outline-none focus:border-zinc-900"
                                  />
                                </div>
                                <div>
                                  <label className="text-zinc-700 font-medium block mb-1">
                                    {isFacebook ? 'Ghi đè Meta App Secret (tùy chọn)' : 'Ghi đè TikTok Client Secret'}
                                  </label>
                                  <input
                                    type="password"
                                    name="oauth_dev_override_client_secret"
                                    autoComplete="new-password"
                                    data-lpignore="true"
                                    placeholder="Nhập cùng Key khi ghi đè"
                                    value={inputOAuthClientSecret}
                                    onChange={(e) => setInputOAuthClientSecret(e.target.value)}
                                    className="w-full bg-white border border-black/15 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-zinc-900 focus:outline-none focus:border-zinc-900"
                                  />
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-[11px] space-y-2.5">
                      <div className="font-semibold flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" />
                        <span>
                          {isGooglePlatform
                            ? 'Cấu hình Google OAuth Client ID (hoặc dùng Tab 2 nếu có Token Playground)'
                            : isFacebook
                              ? 'Cấu hình Meta App ID & Secret (hoặc dùng Tab 2 nếu có Page Token)'
                              : 'Cấu hình TikTok Client Key & Secret (hoặc dùng Tab 2 nếu có Access Token)'}
                        </span>
                      </div>
                      <p className="text-amber-900 leading-relaxed">
                        {isGooglePlatform ? (
                          <>
                            Biến <code className="font-mono">GOOGLE_CLIENT_ID</code> trên máy chủ chưa được nạp. Thêm đúng Redirect URI sau vào Google Cloud Console rồi dán Client ID bên dưới:
                          </>
                        ) : isFacebook ? (
                          <>
                            Biến <code className="font-mono">META_APP_ID</code> / <code className="font-mono">META_APP_SECRET</code> chưa được nạp trên máy chủ. Thêm đúng Valid OAuth Redirect URI sau vào Meta App (Facebook Login) rồi nhập thông số:
                          </>
                        ) : (
                          <>
                            Biến <code className="font-mono">TIKTOK_CLIENT_KEY</code> / <code className="font-mono">TIKTOK_CLIENT_SECRET</code> chưa được nạp trên máy chủ. Thêm đúng Redirect URI sau vào TikTok Login Kit rồi nhập thông số:
                          </>
                        )}
                      </p>
                      <div className="flex items-center gap-1.5 bg-white border border-amber-200 rounded px-2 py-1.5">
                        <code
                          data-testid="google-oauth-redirect-uri"
                          className="text-[10px] font-mono text-zinc-800 truncate flex-1 select-all"
                        >
                          {effectiveRedirectUri}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopyText('redirect', effectiveRedirectUri)}
                          className="px-2 py-0.5 rounded bg-zinc-900 text-white text-[10px] inline-flex items-center gap-1 flex-shrink-0 cursor-pointer"
                        >
                          <Copy className="w-2.5 h-2.5" />
                          <span>{copiedKey === 'redirect' ? 'Đã chép' : 'Copy'}</span>
                        </button>
                      </div>

                      <div className="space-y-2 pt-1">
                        <div>
                          <label className="text-amber-950 font-medium block mb-1">
                            {isGooglePlatform
                              ? 'Google OAuth Client ID *'
                              : isFacebook
                                ? 'Meta App ID *'
                                : 'TikTok Client Key *'}
                          </label>
                          <input
                            type="text"
                            name="oauth_fallback_client_id"
                            autoComplete="off"
                            data-lpignore="true"
                            data-testid="google-oauth-client-id"
                            placeholder={
                              isGooglePlatform
                                ? '123456789-xxxx.apps.googleusercontent.com'
                                : isFacebook
                                  ? '1234567890123456'
                                  : 'awxxxxxxxxxxxxxx'
                            }
                            value={inputOAuthClientId}
                            onChange={(e) => setInputOAuthClientId(e.target.value)}
                            className="w-full bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-zinc-900 focus:outline-none focus:border-zinc-900"
                          />
                        </div>
                        <div>
                          <label className="text-amber-950 font-medium block mb-1">
                            {isGooglePlatform
                              ? 'Google OAuth Client Secret (khuyên dùng cho Offline Refresh Token)'
                              : isFacebook
                                ? 'Meta App Secret * (tự động nâng cấp Long-Lived Page Token)'
                                : 'TikTok Client Secret * (tự động cấp Refresh Token 365 ngày)'}
                          </label>
                          <input
                            type="password"
                            name="oauth_fallback_client_secret"
                            autoComplete="new-password"
                            data-lpignore="true"
                            data-testid="google-oauth-client-secret"
                            placeholder={isGooglePlatform ? 'GOCSPX-...' : 'Nhập Secret từ Developer Portal'}
                            value={inputOAuthClientSecret}
                            onChange={(e) => setInputOAuthClientSecret(e.target.value)}
                            className="w-full bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-zinc-900 focus:outline-none focus:border-zinc-900"
                          />
                        </div>
                      </div>

                      <div className="pt-1 flex items-center justify-between">
                        <a
                          href={
                            isGooglePlatform
                              ? 'https://console.cloud.google.com/apis/credentials'
                              : isFacebook
                                ? 'https://developers.facebook.com/apps/'
                                : 'https://developers.tiktok.com/apps/'
                          }
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11px] font-medium text-amber-950 underline inline-flex items-center gap-1"
                        >
                          <span>
                            {isGooglePlatform
                              ? 'Mở Google Cloud Credentials'
                              : isFacebook
                                ? 'Mở Meta for Developers'
                                : 'Mở TikTok for Developers'}
                          </span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            setLoginTab('manual_token');
                            setAuthError(null);
                          }}
                          className="text-[11px] font-semibold text-zinc-900 underline cursor-pointer"
                        >
                          Dùng Token nhanh (Tab 2) →
                        </button>
                      </div>
                    </div>
                  )}

                  {(isFacebook || isTikTok) && (
                    <div className="p-2.5 rounded-lg bg-zinc-50 border border-black/10 space-y-1.5 text-[11px]">
                      <div className="font-semibold text-zinc-800">
                        Chế độ phạm vi quyền ({isFacebook ? 'Meta Scopes' : 'TikTok Scopes'}):
                      </div>
                      {isFacebook ? (
                        providersConfig?.facebook?.hasBusinessConfigId && !providersConfig?.facebook?.hasBasicBusinessConfigId ? (
                          <div className="p-2 rounded bg-white border border-zinc-900 text-zinc-900 space-y-0.5">
                            <div className="font-semibold flex items-center justify-between">
                              <span>Business Login / Fanpage (Bắt buộc dùng config_id)</span>
                              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-zinc-900 text-white">AUTO</span>
                            </div>
                            <div className="text-[10px] text-zinc-600 font-mono">
                              META_LOGIN_CONFIG_ID + Pages (Meta cấm gọi public_profile đơn lẻ trên App Business)
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => setFacebookScopeOverride('standard')}
                              className={`px-2.5 py-1.5 rounded border text-left transition cursor-pointer ${
                                effectiveFacebookScopeMode === 'standard'
                                  ? 'bg-zinc-900 text-white border-zinc-900'
                                  : 'bg-white text-zinc-700 border-black/10 hover:bg-zinc-100'
                              }`}
                            >
                              <div className="font-semibold">Đăng nhập cơ bản (Classic)</div>
                              <div className="text-[10px] opacity-80 font-mono">
                                {providersConfig?.facebook?.hasBasicBusinessConfigId
                                  ? 'Business Basic config_id'
                                  : 'public_profile (không config_id)'}
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => setFacebookScopeOverride('pages')}
                              className={`px-2.5 py-1.5 rounded border text-left transition cursor-pointer ${
                                effectiveFacebookScopeMode === 'pages'
                                  ? 'bg-zinc-900 text-white border-zinc-900'
                                  : 'bg-white text-zinc-700 border-black/10 hover:bg-zinc-100'
                              }`}
                            >
                              <div className="font-semibold">
                                {providersConfig?.facebook?.hasBusinessConfigId
                                  ? 'Business Login / Fanpage (config_id)'
                                  : 'Đầy đủ Đăng Video (Admin/App Review)'}
                              </div>
                              <div className="text-[10px] opacity-80 font-mono">
                                {providersConfig?.facebook?.hasBusinessConfigId
                                  ? 'META_LOGIN_CONFIG_ID + Pages'
                                  : 'pages_show_list, pages_manage_posts'}
                              </div>
                            </button>
                          </div>
                        )
                      ) : (
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setTiktokScopeOverride('basic')}
                            className={`px-2 py-1.5 rounded border text-left transition cursor-pointer ${
                              effectiveTiktokScopeMode === 'basic'
                                ? 'bg-zinc-900 text-white border-zinc-900'
                                : 'bg-white text-zinc-700 border-black/10 hover:bg-zinc-100'
                            }`}
                          >
                            <div className="font-semibold">Cơ bản</div>
                            <div className="text-[10px] opacity-80 font-mono truncate">user.info.basic</div>
                          </button>
                          <button
                            type="button"
                            onClick={() => setTiktokScopeOverride('upload')}
                            className={`px-2 py-1.5 rounded border text-left transition cursor-pointer ${
                              effectiveTiktokScopeMode === 'upload'
                                ? 'bg-zinc-900 text-white border-zinc-900'
                                : 'bg-white text-zinc-700 border-black/10 hover:bg-zinc-100'
                            }`}
                          >
                            <div className="font-semibold">Tải Nháp</div>
                            <div className="text-[10px] opacity-80 font-mono truncate">video.upload</div>
                          </button>
                          <button
                            type="button"
                            onClick={() => setTiktokScopeOverride('full')}
                            className={`px-2 py-1.5 rounded border text-left transition cursor-pointer ${
                              effectiveTiktokScopeMode === 'full'
                                ? 'bg-zinc-900 text-white border-zinc-900'
                                : 'bg-white text-zinc-700 border-black/10 hover:bg-zinc-100'
                            }`}
                          >
                            <div className="font-semibold">Đầy đủ</div>
                            <div className="text-[10px] opacity-80 font-mono truncate">video.publish</div>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="p-2.5 rounded-lg bg-zinc-50 border border-black/5 text-zinc-600 text-[11px] flex items-start gap-2">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0 mt-0.5" />
                    <span>
                      {loginModalPlatform === 'drive' ? (
                        <>
                          Sau khi bạn đăng nhập tài khoản Google và bấm Cho phép, hệ thống tự động xác thực <strong>Google Drive API v3 (drive.file)</strong> và lưu mã hóa AES-256-GCM kèm Refresh Token.
                        </>
                      ) : isFacebook ? (
                        <>
                          Mọi người dùng đều có thể chọn <strong>Đăng nhập cơ bản (<code className="font-mono">public_profile</code>)</strong> để xác thực Facebook ngay. Với chế độ <strong>Đầy đủ Đăng Video</strong>, hệ thống tự động đổi <strong>Long-Lived Token (60 ngày)</strong> &amp; quét <code className="font-mono">/me/accounts</code>. Nếu bạn là người dùng ngoài nhóm Quản trị App, hãy chuyển sang{' '}
                          <button
                            type="button"
                            onClick={() => {
                              setLoginTab('manual_token');
                              setAuthError(null);
                            }}
                            className="underline font-semibold text-zinc-900 cursor-pointer"
                          >
                            Tab 2 (Smart BYO Token)
                          </button>{' '}
                          để tự động đồng bộ Fanpage riêng mà không cần Business Verification.
                        </>
                      ) : isTikTok ? (
                        <>
                          Sau khi xác nhận trên TikTok, hệ thống tự động lưu <strong>Access Token + Refresh Token</strong> mã hóa AES-256-GCM và đồng bộ hồ sơ TikTok Creator thật qua Open API v2.
                        </>
                      ) : (
                        <>
                          Sau khi bạn đăng nhập tài khoản Google (<strong className="font-mono">{inputLoginHint || 'tai-khoan-google-cua-ban@gmail.com'}</strong>) và bấm Cho phép, hệ thống tự động gọi <strong>YouTube Data API v3</strong> để đồng bộ Tên Kênh, <code className="font-mono">@handle</code>, Avatar, Số Subscriber &amp; Số video thật.
                        </>
                      )}
                    </span>
                  </div>

                  <div className="pt-2 flex justify-end gap-2 border-t border-black/5">
                    <button
                      type="button"
                      onClick={() => {
                        stopOAuthPoll();
                        setIsSubmittingLogin(false);
                        setOauthStatusHint(null);
                        setLoginModalPlatform(null);
                      }}
                      className="btn-secondary"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      data-testid="google-oauth-start-btn"
                      onClick={() => void handleStartOAuthPopup()}
                      disabled={isSubmittingLogin}
                      className="btn-primary disabled:opacity-60 inline-flex items-center gap-1.5"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>
                        {isSubmittingLogin
                          ? `Đang chờ ${providerDisplayName} OAuth...`
                          : `Đăng nhập bằng ${isGooglePlatform ? 'Google' : isFacebook ? 'Facebook' : 'TikTok'} (OAuth 2.0)`}
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleConfirmLogin} className="space-y-3 text-xs">
                  {isGooglePlatform && (
                    <div className="p-3 rounded-lg bg-zinc-50 border border-black/10 text-[11px] text-zinc-700 space-y-2">
                      <div className="font-semibold text-zinc-900 flex items-center justify-between gap-2">
                        <span>Hướng dẫn lấy Token nhanh trong 30 giây (không cần tạo Client ID):</span>
                        <a
                          href="https://developers.google.com/oauthplayground/"
                          target="_blank"
                          rel="noreferrer"
                          data-testid="oauth-playground-link"
                          className="text-zinc-900 underline inline-flex items-center gap-1 font-medium flex-shrink-0"
                        >
                          <span>OAuth Playground</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                      <ol className="list-decimal list-inside space-y-1 text-zinc-600">
                        <li>Mở <strong>Google OAuth 2.0 Playground</strong>, chép các scope dưới đây vào ô <em>Input your own scopes</em> rồi bấm <strong>Authorize APIs</strong> và đăng nhập bằng <strong>{inputLoginHint || 'tai-khoan-google-cua-ban@gmail.com'}</strong>.</li>
                        <li>Bấm <strong>Exchange authorization code for tokens</strong> để nhận <code className="font-mono">Access token (ya29.a0...)</code> và dán vào ô bên dưới.</li>
                      </ol>
                      <div className="flex items-start gap-1.5 bg-white border border-black/10 rounded px-2 py-1.5">
                        <pre className="text-[10px] font-mono text-zinc-700 flex-1 whitespace-pre-wrap select-all m-0">{playgroundScopes}</pre>
                        <button
                          type="button"
                          onClick={() => handleCopyText('scopes', playgroundScopes.replace(/\n/g, ' '))}
                          className="px-2 py-0.5 rounded bg-zinc-900 text-white text-[10px] inline-flex items-center gap-1 flex-shrink-0 cursor-pointer"
                        >
                          <Copy className="w-2.5 h-2.5" />
                          <span>{copiedKey === 'scopes' ? 'Đã chép' : 'Copy Scopes'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {isFacebook && (
                    <div className="p-3 rounded-lg bg-zinc-50 border border-black/10 text-[11px] text-zinc-700 space-y-1.5">
                      <div className="font-semibold text-zinc-900 flex items-center justify-between gap-2">
                        <span>Smart BYO Token — Tự động nhận diện Fanpage (Không cần duyệt App):</span>
                        <a
                          href="https://developers.facebook.com/tools/explorer/"
                          target="_blank"
                          rel="noreferrer"
                          className="text-zinc-900 underline inline-flex items-center gap-1 font-medium flex-shrink-0"
                        >
                          <span>Graph Explorer</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                      <ol className="list-decimal list-inside space-y-1 text-zinc-600">
                        <li>Mở <strong>Meta Graph API Explorer</strong> → chọn quyền <code className="font-mono">pages_show_list, pages_read_engagement, pages_manage_posts</code> → bấm <strong>Generate Access Token</strong>.</li>
                        <li>Dán <strong>User Access Token</strong> hoặc <strong>Page Access Token</strong> vào ô bên dưới — máy chủ tự động gọi <code className="font-mono">/v21.0/me/accounts</code> để nâng cấp sang <strong>Page Access Token</strong> và đồng bộ toàn bộ danh sách Fanpage của bạn!</li>
                      </ol>
                    </div>
                  )}

                  {isTikTok && (
                    <div className="p-3 rounded-lg bg-zinc-50 border border-black/10 text-[11px] text-zinc-700 space-y-1.5">
                      <div className="font-semibold text-zinc-900 flex items-center justify-between gap-2">
                        <span>Kết nối bằng TikTok Open API v2 Access Token:</span>
                        <a
                          href="https://developers.tiktok.com/apps/"
                          target="_blank"
                          rel="noreferrer"
                          className="text-zinc-900 underline inline-flex items-center gap-1 font-medium flex-shrink-0"
                        >
                          <span>TikTok Portal</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                      <p className="text-zinc-600">
                        Dán Access Token (<code className="font-mono">act.xxx...</code>) có quyền <code className="font-mono">user.info.basic, video.upload, video.publish</code>. Tên hiển thị &amp; Avatar sẽ tự động đọc từ TikTok Open API v2.
                      </p>
                    </div>
                  )}

                  <div>
                    <label className="text-zinc-700 font-medium block mb-1">
                      OAuth 2.0 Access Token * (tối thiểu 16 ký tự)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={16}
                      data-testid="social-oauth-token-input"
                      placeholder={
                        loginModalPlatform === 'youtube'
                          ? 'ya29.a0... (Dán Access Token từ Google OAuth Playground)'
                          : isTikTok
                            ? 'act.xxx... (TikTok Creator Content Posting Token)'
                            : isFacebook
                              ? 'EAABsb... (Meta Graph Page Access Token)'
                              : 'ya29.a0... (Google Drive OAuth Token)'
                      }
                      value={inputOAuthToken}
                      onChange={(e) => setInputOAuthToken(e.target.value)}
                      className="w-full bg-zinc-50 border border-black/10 rounded-lg px-3 py-1.5 text-xs text-zinc-900 font-mono focus:outline-none focus:bg-white focus:border-zinc-900"
                    />
                  </div>

                  {isTikTok && (
                    <div>
                      <label className="text-zinc-700 font-medium block mb-1">
                        TikTok Refresh Token (tùy chọn — bật tự động gia hạn Token 24h)
                      </label>
                      <input
                        type="password"
                        placeholder="rft.xxx... (Để trống nếu chỉ dùng Access Token thủ công)"
                        value={inputRefreshToken}
                        onChange={(e) => setInputRefreshToken(e.target.value)}
                        className="w-full bg-zinc-50 border border-black/10 rounded-lg px-3 py-1.5 text-xs text-zinc-900 font-mono focus:outline-none focus:bg-white focus:border-zinc-900"
                      />
                    </div>
                  )}

                  <div>
                    <label className="text-zinc-700 font-medium block mb-1">
                      {loginModalPlatform === 'drive'
                        ? 'Email Google Drive (tự động nhận diện nếu để trống)'
                        : isGooglePlatform
                          ? 'Email Quản Trị / Gmail (tùy chọn — tự động đọc từ Google)'
                          : 'Email Quản Trị / Page ID / Open ID (tùy chọn — tự động đọc từ API)'}
                    </label>
                    <input
                      type="text"
                      placeholder={isGooglePlatform ? 'tai-khoan-google-cua-ban@gmail.com' : 'Để trống để tự động đồng bộ từ API'}
                      value={inputEmailOrId}
                      onChange={(e) => setInputEmailOrId(e.target.value)}
                      className="w-full bg-zinc-50 border border-black/10 rounded-lg px-3 py-1.5 text-xs text-zinc-900 font-mono focus:outline-none focus:bg-white focus:border-zinc-900"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-zinc-700 font-medium block mb-1">
                        Tên Kênh / Fanpage (tự động lấy từ API)
                      </label>
                      <input
                        type="text"
                        placeholder="Tự động đồng bộ từ API"
                        value={inputChannelName}
                        onChange={(e) => setInputChannelName(e.target.value)}
                        className="w-full bg-zinc-50 border border-black/10 rounded-lg px-3 py-1.5 text-xs text-zinc-900 focus:outline-none focus:bg-white focus:border-zinc-900"
                      />
                    </div>
                    <div>
                      <label className="text-zinc-700 font-medium block mb-1">
                        @Handle / URL Kênh (tự động lấy từ API)
                      </label>
                      <input
                        type="text"
                        placeholder="@tu_dong_dong_bo"
                        value={inputHandle}
                        onChange={(e) => setInputHandle(e.target.value)}
                        className="w-full bg-zinc-50 border border-black/10 rounded-lg px-3 py-1.5 text-xs text-zinc-900 font-mono focus:outline-none focus:bg-white focus:border-zinc-900"
                      />
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg bg-zinc-50 border border-black/5 text-zinc-500 text-[11px] flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                    <span>
                      {loginModalPlatform === 'drive'
                        ? 'Máy chủ xác thực trực tuyến qua oauth2.googleapis.com/tokeninfo và kiểm tra phạm vi drive.file.'
                        : isGooglePlatform
                          ? 'Máy chủ kiểm tra tokeninfo + truy vấn YouTube Data API v3 (channels?mine=true) để đồng bộ kênh thật.'
                          : isFacebook
                            ? 'Máy chủ xác thực trực tuyến với Meta Graph API v21.0 (/me), tự nâng cấp Long-Lived Token và mã hóa AES-256-GCM.'
                            : 'Máy chủ xác thực trực tuyến với TikTok Open API v2 (/v2/user/info/) và mã hóa AES-256-GCM.'}
                    </span>
                  </div>

                  <div className="pt-2 flex justify-end gap-2 border-t border-black/5">
                    <button
                      type="button"
                      onClick={() => setLoginModalPlatform(null)}
                      className="btn-secondary"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmittingLogin}
                      className="btn-primary disabled:opacity-60"
                    >
                      {isSubmittingLogin
                        ? `Đang xác thực với ${isTikTok ? 'TikTok' : isFacebook ? 'Meta Graph' : 'Google'}...`
                        : loginModalPlatform === 'drive'
                          ? 'Xác Nhận & Cấp Quyền Google Drive'
                          : 'Xác Thực & Liên Kết Kênh'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
};
