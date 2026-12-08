import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Link2,
  LogOut,
  MapPin,
  MessageCircle,
  Package,
  QrCode,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  Star,
  Store,
  Upload,
  Users,
  Video,
  X,
} from 'lucide-react';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { InteractiveQrCode } from '../../components/shared/InteractiveQrCode';
import { useQrLightboxStore } from '../../store/qr-lightbox.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import {
  SocialChannelRecord,
  SocialPlatformId,
  SocialPostRecord,
} from '../../types/company-hub';
import { MarketingSavedDesign } from '../../types/marketing';
import { Item } from '../../types/item';
import { Party } from '../../types/party';
import { useUIStore } from '../../store/ui.store';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';

const formatINR = (amount: number): string => {
  const meta = getBaseCurrencyMeta();
  return `${meta.symbol}${(Number(amount) || 0).toLocaleString(meta.locale, {
    maximumFractionDigits: 2,
  })}`;
};

const YoutubeIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31.2 31.2 0 0 0 0 12a31.2 31.2 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31.2 31.2 0 0 0 24 12a31.2 31.2 0 0 0-.5-5.8zM9.6 15.6V8.4L15.8 12l-6.2 3.6z" />
  </svg>
);

const InstagramIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
    <rect x="2" y="2" width="20" height="20" rx="5" />
    <circle cx="12" cy="12" r="4" />
    <circle cx="17.5" cy="6.5" r="1" fill="currentColor" />
  </svg>
);

const XBrandIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

const FacebookIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M13.5 9H16l-.5 3h-2v9h-3v-9H8V9h2.5V7c0-2.1 1.3-4 3.8-4H16v3h-1.4c-.7 0-1.1.4-1.1 1.1V9z" />
  </svg>
);

interface CompanySocialHubProps {
  companyName: string;
  onNotify?: (msg: string, isError?: boolean) => void;
}

interface PlatformMeta {
  id: SocialPlatformId;
  name: string;
  subtitle: string;
  accentBg: string;
  accentText: string;
  icon: React.FC<{ className?: string }>;
  placeholderUrl: string;
  tokenHelp: string;
}

const PLATFORMS: PlatformMeta[] = [
  {
    id: 'whatsapp',
    name: 'WhatsApp Business',
    subtitle: 'Real Multi-Device QR Broadcast & Offers',
    accentBg: 'bg-emerald-500/10 border-emerald-500/30',
    accentText: 'text-emerald-600 dark:text-emerald-400',
    icon: MessageCircle,
    placeholderUrl: '+91 9876543210',
    tokenHelp: 'Uses your live WhatsApp Multi-Device QR session from Marketing & Store.',
  },
  {
    id: 'youtube',
    name: 'YouTube Channel',
    subtitle: 'Product Demos, Shorts & Studio Upload',
    accentBg: 'bg-red-500/10 border-red-500/30',
    accentText: 'text-red-600 dark:text-red-400',
    icon: YoutubeIcon,
    placeholderUrl: 'https://youtube.com/@yourbusiness',
    tokenHelp: 'Connect via YouTube Studio browser session or Google OAuth access token.',
  },
  {
    id: 'instagram',
    name: 'Instagram Business',
    subtitle: 'Reels, Product Posters & Offer Stories',
    accentBg: 'bg-pink-500/10 border-pink-500/30',
    accentText: 'text-pink-600 dark:text-pink-400',
    icon: InstagramIcon,
    placeholderUrl: 'https://instagram.com/yourbusiness',
    tokenHelp: 'Sign in with persistent browser session or enter Graph API page token.',
  },
  {
    id: 'twitter',
    name: 'X (Twitter)',
    subtitle: 'Flash Deals, Stock Alerts & Instant Posts',
    accentBg: 'bg-sky-500/10 border-sky-500/30',
    accentText: 'text-sky-600 dark:text-sky-400',
    icon: XBrandIcon,
    placeholderUrl: 'https://x.com/yourbusiness',
    tokenHelp: 'Enter X API v2 OAuth2 User Bearer Token for direct API posting, or use in-app session.',
  },
  {
    id: 'facebook',
    name: 'Facebook Page',
    subtitle: 'Meta Business Suite & Community Posts',
    accentBg: 'bg-blue-600/10 border-blue-600/30',
    accentText: 'text-blue-600 dark:text-blue-400',
    icon: FacebookIcon,
    placeholderUrl: 'https://facebook.com/yourbusiness',
    tokenHelp: 'Sign in via Meta Business Suite session or store your Page Access Token.',
  },
  {
    id: 'google_business',
    name: 'Google Business Profile',
    subtitle: 'Google Maps Storefront Updates & Offers',
    accentBg: 'bg-amber-500/10 border-amber-500/30',
    accentText: 'text-amber-600 dark:text-amber-400',
    icon: MapPin,
    placeholderUrl: 'https://maps.google.com/?cid=...',
    tokenHelp: 'Open Google Business Profile Manager session to post store updates.',
  },
];

export const CompanySocialHub: React.FC<CompanySocialHubProps> = ({
  companyName,
  onNotify,
}) => {
  useActiveCurrencySymbol();
  const { setCurrentRoute } = useUIStore();
  const openQrLightbox = useQrLightboxStore((s) => s.openQrLightbox);
  const openWhatsAppShare = useWhatsAppShareStore((s) => s.openWhatsAppShare);
  const [channels, setChannels] = useState<SocialChannelRecord[]>([]);
  const [posts, setPosts] = useState<SocialPostRecord[]>([]);
  const [savedDesigns, setSavedDesigns] = useState<MarketingSavedDesign[]>([]);
  const [catalogItems, setCatalogItems] = useState<Item[]>([]);
  const [customers, setCustomers] = useState<Party[]>([]);
  const [waStatus, setWaStatus] = useState<any>(null);
  const [waAccountsCount, setWaAccountsCount] = useState<number>(0);
  const [storeUrls, setStoreUrls] = useState<{
    liveUrl: string;
    qrDataUrl: string;
    isPublished: boolean;
    storeName: string;
  }>({ liveUrl: '', qrDataUrl: '', isPublished: false, storeName: companyName });
  const [socialLinks, setSocialLinks] = useState({
    instagram: '',
    facebook: '',
    youtube: '',
    googleReview: '',
    website: '',
  });
  const [savingSocialLinks, setSavingSocialLinks] = useState(false);
  const [copiedLinkKey, setCopiedLinkKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Composer state
  const [postTitle, setPostTitle] = useState('');
  const [postMessage, setPostMessage] = useState('');
  const [selectedPlatforms, setSelectedPlatforms] = useState<SocialPlatformId[]>(['whatsapp']);
  const [mediaDataUrl, setMediaDataUrl] = useState<string>('');
  const [mediaName, setMediaName] = useState<string>('');
  const [mediaType, setMediaType] = useState<'NONE' | 'IMAGE' | 'VIDEO' | 'POSTER'>('NONE');
  const [waBroadcastAll, setWaBroadcastAll] = useState(false);
  const [waSelectedPartyIds, setWaSelectedPartyIds] = useState<number[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [lastResults, setLastResults] = useState<Record<string, any> | null>(null);

  // Token/config modal
  const [editingPlatform, setEditingPlatform] = useState<PlatformMeta | null>(null);
  const [editHandle, setEditHandle] = useState('');
  const [editAccountName, setEditAccountName] = useState('');
  const [editFollowers, setEditFollowers] = useState('');
  const [editToken, setEditToken] = useState('');
  const [savingChannel, setSavingChannel] = useState(false);

  // Promo Item Modal/Picker
  const [selectedItemId, setSelectedItemId] = useState<string>('');

  const loadHubData = useCallback(async () => {
    setLoading(true);
    try {
      const [chRes, postRes, waRes, waAccs, storeRes, cfgRes, settingsMap, designsRes, itemsRes, partiesRes] =
        await Promise.all([
          window.api?.listSocialChannels?.(),
          window.api?.listSocialPosts?.(25),
          window.api?.getWhatsAppStatus?.(),
          window.api?.listWhatsAppAccounts?.(),
          window.api?.getOnlineStoreShareUrls?.(),
          window.api?.getOnlineStoreConfig?.(),
          window.api?.getAllSettings?.(),
          window.api?.listMarketingSavedDesigns?.(),
          window.api?.listItems?.(),
          window.api?.listParties?.(),
        ]);
      if (chRes?.success) setChannels(chRes.channels || []);
      if (postRes?.success) setPosts(postRes.posts || []);
      if (waRes) setWaStatus(waRes);
      if (Array.isArray(waAccs)) setWaAccountsCount(waAccs.length);
      if (storeRes?.success || cfgRes?.success) {
        const liveUrl =
          storeRes?.hostedUrl ||
          storeRes?.compactLinkUrl ||
          storeRes?.defaultPagesBaseUrl ||
          'https://bgsbilling.pages.dev/store/';
        setStoreUrls({
          liveUrl,
          qrDataUrl: storeRes?.qrDataUrl || '',
          isPublished: Boolean(cfgRes?.config?.is_live ?? true),
          storeName: cfgRes?.config?.store_name || companyName,
        });
      }
      if (settingsMap) {
        setSocialLinks({
          instagram: settingsMap['social_instagram_url'] || '',
          facebook: settingsMap['social_facebook_url'] || '',
          youtube: settingsMap['social_youtube_url'] || '',
          googleReview: settingsMap['social_google_review_url'] || '',
          website: settingsMap['social_website_url'] || '',
        });
      }
      if (Array.isArray(designsRes)) setSavedDesigns(designsRes);
      if (Array.isArray(itemsRes)) setCatalogItems(itemsRes.slice(0, 80));
      if (Array.isArray(partiesRes)) {
        setCustomers(
          partiesRes.filter((p: Party) => (p.phone_number || '').replace(/\D/g, '').length >= 10)
        );
      }
    } catch (err) {
      console.error('[CompanySocialHub] load error:', err);
    } finally {
      setLoading(false);
    }
  }, [companyName]);

  useEffect(() => {
    void loadHubData();
    const unsub = window.api?.onCompanySocialUpdated?.(() => {
      void loadHubData();
    });
    return () => {
      unsub?.();
    };
  }, [loadHubData]);

  const channelById = (id: SocialPlatformId): SocialChannelRecord | undefined =>
    channels.find((c) => c.platform === id);

  const openEditChannelModal = (meta: PlatformMeta) => {
    const existing = channelById(meta.id);
    setEditingPlatform(meta);
    setEditHandle(existing?.handle_or_url || '');
    setEditAccountName(existing?.account_name || companyName);
    setEditFollowers(existing?.followers_label || '');
    setEditToken('');
  };

  const handleSaveChannelModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlatform) return;
    setSavingChannel(true);
    try {
      const res = await window.api?.saveSocialChannel?.({
        platform: editingPlatform.id,
        is_connected: Boolean(editHandle.trim() || editToken.trim() || editAccountName.trim()),
        handle_or_url: editHandle.trim(),
        account_name: editAccountName.trim(),
        followers_label: editFollowers.trim(),
        api_token: editToken.trim() || undefined,
        auth_mode: editToken.trim() ? 'API_TOKEN' : undefined,
      });
      if (res?.success) {
        onNotify?.(`${editingPlatform.name} connection saved & encrypted!`);
        setEditingPlatform(null);
        await loadHubData();
      } else {
        onNotify?.(res?.error || 'Could not save channel', true);
      }
    } finally {
      setSavingChannel(false);
    }
  };

  const handleDisconnectChannel = async (platform: SocialPlatformId, label: string) => {
    await window.api?.saveSocialChannel?.({
      platform,
      is_connected: false,
      auth_mode: 'NONE',
      clear_token: true,
    });
    onNotify?.(`${label} disconnected.`);
    await loadHubData();
  };

  const handleOpenInAppLogin = async (meta: PlatformMeta) => {
    if (meta.id === 'whatsapp') {
      setCurrentRoute('marketing');
      return;
    }
    const res = await window.api?.openSocialAuthWindow?.(meta.id);
    if (res?.success) {
      onNotify?.(`Opened persistent ${meta.name} login window. Sign in to keep session active.`);
      await loadHubData();
    } else {
      onNotify?.(res?.error || `Failed to open ${meta.name}`, true);
    }
  };

  const toggleTargetPlatform = (id: SocialPlatformId) => {
    setSelectedPlatforms((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]
    );
  };

  const handleUploadMedia = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isVideo = file.type.startsWith('video/');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setMediaDataUrl(reader.result);
        setMediaName(file.name);
        setMediaType(isVideo ? 'VIDEO' : 'IMAGE');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUseSavedPoster = (design: MarketingSavedDesign) => {
    if (!design.thumbnail_data_url) {
      onNotify?.('This saved poster does not have a rendered PNG image yet.', true);
      return;
    }
    setMediaDataUrl(design.thumbnail_data_url);
    setMediaName(`${design.name || 'offer_poster'}.png`);
    setMediaType('POSTER');
    if (!postTitle.trim()) setPostTitle(design.name || 'Special Offer');
    if (!postMessage.trim()) {
      setPostMessage(`New offer from ${companyName}: ${design.name}! Contact us today.`);
    }
    onNotify?.(`Attached Canva Studio poster "${design.name}"!`);
  };

  const handleGenerateItemPromo = () => {
    const item = catalogItems.find((i) => String(i.item_id) === selectedItemId);
    if (!item) return;
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 540;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 960, 540);
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(1, '#1d4ed8');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 960, 540);

      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(48, 48, 864, 444);

      ctx.fillStyle = '#93c5fd';
      ctx.font = 'bold 24px sans-serif';
      ctx.fillText(companyName.toUpperCase(), 88, 110);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 52px sans-serif';
      ctx.fillText(item.item_name.slice(0, 28), 88, 220);

      ctx.fillStyle = '#34d399';
      ctx.font = 'bold 64px sans-serif';
      ctx.fillText(`Only ${formatINR(item.item_sale_unit_price)}`, 88, 325);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '24px sans-serif';
      ctx.fillText(
        `HSN: ${item.item_hsn_sac_code || 'Standard'} • Available Stock: ${item.item_stock_quantity}`,
        88,
        395
      );
      ctx.fillText('Order via WhatsApp or visit our store today!', 88, 442);

      setMediaDataUrl(canvas.toDataURL('image/png'));
      setMediaName(`${item.item_name.replace(/[^a-zA-Z0-9]/g, '_')}_promo.png`);
      setMediaType('POSTER');
    }
    setPostTitle(`${item.item_name} — Special Price ${formatINR(item.item_sale_unit_price)}`);
    setPostMessage(
      `Check out *${item.item_name}* at ${companyName} for just ${formatINR(
        item.item_sale_unit_price
      )}! Limited stock available (${item.item_stock_quantity} left). Reply here to order!`
    );
  };

  const handlePublishAll = async () => {
    if (!postMessage.trim()) {
      onNotify?.('Write your announcement caption before publishing.', true);
      return;
    }
    if (selectedPlatforms.length === 0) {
      onNotify?.('Select at least one platform to publish.', true);
      return;
    }
    if (
      selectedPlatforms.includes('whatsapp') &&
      !waBroadcastAll &&
      waSelectedPartyIds.length === 0
    ) {
      onNotify?.('Select WhatsApp customers or toggle "All Customers" before sending.', true);
      return;
    }

    setPublishing(true);
    try {
      const res = await window.api?.publishSocialPost?.({
        title: postTitle,
        message: postMessage,
        mediaDataUrl: mediaDataUrl || undefined,
        mediaName: mediaName || undefined,
        mediaType,
        targetPlatforms: selectedPlatforms,
        whatsappBroadcastAllCustomers: waBroadcastAll,
        whatsappPartyIds: waSelectedPartyIds,
      });
      if (res?.success) {
        setLastResults(res.results);
        onNotify?.('Announcement dispatched and logged to Social Broadcast History!');
        await loadHubData();
      } else {
        onNotify?.(res?.error || 'Publish failed', true);
      }
    } catch (err: any) {
      onNotify?.(err?.message || 'Publish error', true);
    } finally {
      setPublishing(false);
    }
  };

  const toggleWaParty = (id: number) => {
    setWaSelectedPartyIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSaveSocialLinks = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSocialLinks(true);
    try {
      await Promise.all([
        window.api?.setSetting?.('social_instagram_url', socialLinks.instagram.trim()),
        window.api?.setSetting?.('social_facebook_url', socialLinks.facebook.trim()),
        window.api?.setSetting?.('social_youtube_url', socialLinks.youtube.trim()),
        window.api?.setSetting?.('social_google_review_url', socialLinks.googleReview.trim()),
        window.api?.setSetting?.('social_website_url', socialLinks.website.trim()),
      ]);
      onNotify?.('Business social & Google Review links saved cleanly!');
    } finally {
      setSavingSocialLinks(false);
    }
  };

  const handleCopyText = (key: string, text: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text);
    setCopiedLinkKey(key);
    setTimeout(() => setCopiedLinkKey((prev) => (prev === key ? null : prev)), 1800);
  };

  const maskedWaPhone = (raw?: string | null) => {
    const clean = (raw || '').replace(/\D/g, '');
    if (!clean) return 'Not Linked';
    if (clean.length <= 4) return `+${clean}`;
    return `+${clean.slice(0, 2)} •••••${clean.slice(-4)}`;
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card border border-border rounded-xl p-4 shadow-xs">
        <div>
          <h2 className="text-[15px] font-semibold text-foreground flex items-center gap-2">
            <Share2 className="w-4 h-4 text-blue-600" />
            <span>Social Channels, WhatsApp Business &amp; D2C Storefront Hub</span>
          </h2>
          <p className="text-[12px] text-muted-foreground mt-0.5">
            Live WhatsApp failover engine, scannable Online Storefront QR, saved social/review URLs &amp; omnichannel publishing.
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => loadHubData()}
          className="h-9 px-3.5 rounded-lg text-[13px] font-semibold gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Channels</span>
        </Button>
      </div>

      {/* HERO ROW: WHATSAPP BUSINESS + LIVE ONLINE D2C STOREFRONT */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* WhatsApp Business Hero Card */}
        <Card className="p-5 rounded-xl bg-card border-border shadow-xs flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                  <svg viewBox="0 0 32 32" className="w-5 h-5 text-emerald-600 fill-current">
                    <path d="M16.01 2.75A13.2 13.2 0 0 0 4.62 22.6L2.75 29.25l6.83-1.79A13.2 13.2 0 1 0 16.01 2.75zm0 24.16a10.9 10.9 0 0 1-5.56-1.52l-.4-.24-4.05 1.06 1.08-3.95-.26-.41a10.94 10.94 0 1 1 9.19 5.06zm6.01-8.2c-.33-.16-1.94-.96-2.24-1.07s-.52-.16-.74.17-.85 1.07-1.04 1.29-.38.25-.71.08a9 9 0 0 1-2.64-1.63 9.8 9.8 0 0 1-1.83-2.27c-.19-.33 0-.51.14-.67s.33-.38.49-.58.22-.33.33-.55a.6.6 0 0 0-.03-.58c-.08-.17-.74-1.78-1.01-2.44s-.54-.55-.74-.56h-.63a1.2 1.2 0 0 0-.88.41 3.7 3.7 0 0 0-1.15 2.74 6.4 6.4 0 0 0 1.34 3.41 14.7 14.7 0 0 0 5.62 4.97 18.8 18.8 0 0 0 1.88.69 4.5 4.5 0 0 0 2.08.13 3.4 3.4 0 0 0 2.23-1.57 2.8 2.8 0 0 0 .19-1.57c-.08-.14-.3-.22-.63-.38z" />
                  </svg>
                </div>
                <div>
                  <div className="text-[15px] font-semibold text-foreground">WhatsApp Business Engine</div>
                  <div className="text-[11px] text-muted-foreground">
                    Multi-device failover queue • {waAccountsCount || (waStatus?.status === 'CONNECTED' ? 1 : 0)} Linked Session(s)
                  </div>
                </div>
              </div>
              <Badge
                variant="outline"
                className={`text-[10px] font-bold ${
                  waStatus?.status === 'CONNECTED'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-rose-500/10 text-rose-600 border-rose-500/30'
                }`}
              >
                {waStatus?.status === 'CONNECTED' ? 'CONNECTED' : 'DISCONNECTED'}
              </Badge>
            </div>

            <div className="p-3 rounded-xl bg-secondary/35 border border-border flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <div className="font-bold text-foreground truncate">
                  {waStatus?.status === 'CONNECTED'
                    ? waStatus.pushName || `${companyName} WhatsApp`
                    : 'Scan QR in WhatsApp Connect to enable 1-click PDFs & reminders'}
                </div>
                <div className="font-mono text-[11px] text-muted-foreground mt-0.5">
                  Phone: {maskedWaPhone(waStatus?.phoneNumber)}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => setCurrentRoute('marketing-whatsapp')}
              className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold h-8 gap-1.5"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Open WhatsApp Connect</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                openWhatsAppShare({
                  documentType: 'PARTY_REMINDER',
                  title: 'Send Test WhatsApp Message',
                  defaultPhone: waStatus?.phoneNumber || '',
                  defaultMessage: `Hello! This is a test dispatch from *${companyName}* WhatsApp Business Hub.`,
                })
              }
              className="text-xs h-8 gap-1.5"
            >
              <Send className="w-3.5 h-3.5 text-emerald-600" />
              <span>Send Test Message</span>
            </Button>
            {waStatus?.status === 'CONNECTED' && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={async () => {
                  await window.api?.logoutWhatsApp?.();
                  onNotify?.('WhatsApp disconnected cleanly.');
                  await loadHubData();
                }}
                className="text-xs h-8 gap-1 text-rose-600 border-rose-500/30 ml-auto"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Disconnect</span>
              </Button>
            )}
          </div>
        </Card>

        {/* Live Online D2C Storefront Card */}
        <Card className="p-5 rounded-xl bg-card border-border shadow-xs flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2.5 flex-1 min-w-0">
              <div className="flex items-center justify-between border-b border-border pb-2.5">
                <div className="flex items-center gap-2">
                  <Store className="w-4 h-4 text-blue-600" />
                  <span className="text-[15px] font-semibold text-foreground">Live Online D2C Storefront</span>
                </div>
                <Badge className="bg-blue-600 text-white text-[10px]">
                  {storeUrls.isPublished ? 'STORE LIVE' : 'READY'}
                </Badge>
              </div>
              <div className="text-xs font-semibold text-foreground truncate">
                {storeUrls.storeName}
              </div>
              <div className="p-2 rounded-lg bg-secondary/40 border border-border text-[11px] font-mono text-primary truncate">
                {storeUrls.liveUrl}
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleCopyText('store', storeUrls.liveUrl)}
                  className="h-8 px-2.5 rounded-lg text-xs font-semibold gap-1.5"
                >
                  {copiedLinkKey === 'store' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLinkKey === 'store' ? 'Copied' : 'Copy Link'}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => window.open(storeUrls.liveUrl, '_blank', 'noopener,noreferrer')}
                  className="h-8 px-2.5 rounded-lg text-xs font-semibold gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Store</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    openWhatsAppShare({
                      documentType: 'PARTY_REMINDER',
                      title: `Share Online Store — ${storeUrls.storeName}`,
                      defaultMessage: `Shop online 24x7 with *${storeUrls.storeName}*!\n\nBrowse live stock & place instant orders:\n${storeUrls.liveUrl}`,
                    })
                  }
                  className="h-8 px-2.5 rounded-lg text-xs font-semibold gap-1.5 text-emerald-700 border-emerald-500/30"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Share WhatsApp</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setCurrentRoute('marketing-online-store')}
                  className="h-8 px-2.5 rounded-lg text-xs font-semibold text-primary"
                >
                  Manage Store →
                </Button>
              </div>
            </div>

            {storeUrls.liveUrl && (
              <div className="p-2 rounded-xl bg-secondary/30 border border-border flex flex-col items-center shrink-0">
                <InteractiveQrCode
                  value={storeUrls.liveUrl}
                  src={storeUrls.qrDataUrl || undefined}
                  title={`${storeUrls.storeName} — Online Storefront QR`}
                  subtitle="Scan to browse catalog and place orders online"
                  captionText={storeUrls.liveUrl}
                  shareMessage={`Shop at ${storeUrls.storeName}: ${storeUrls.liveUrl}`}
                  fileName="online-store-qr.png"
                  size={108}
                />
                <span className="text-[9px] font-semibold text-primary mt-1">Click QR</span>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* BUSINESS SOCIAL PROFILES, REVIEW LINKS & QUICK ACTION BLASTS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 p-5 bg-card border-border shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-2.5">
            <div>
              <h3 className="text-[15px] font-semibold text-foreground">
                Saved Business Social Profiles &amp; Google Review Link
              </h3>
              <p className="text-[12px] text-muted-foreground">
                Generate scannable QR codes or share all profiles in 1 click on WhatsApp
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const lines = [
                  `*${companyName} — Connect With Us Online!*`,
                  socialLinks.website ? `Website: ${socialLinks.website}` : '',
                  socialLinks.googleReview ? `Google Reviews: ${socialLinks.googleReview}` : '',
                  socialLinks.instagram ? `Instagram: ${socialLinks.instagram}` : '',
                  socialLinks.facebook ? `Facebook: ${socialLinks.facebook}` : '',
                  socialLinks.youtube ? `YouTube: ${socialLinks.youtube}` : '',
                ]
                  .filter(Boolean)
                  .join('\n');
                openWhatsAppShare({
                  documentType: 'PARTY_REMINDER',
                  title: `Share Business Profile Links`,
                  defaultMessage: lines,
                });
              }}
              className="h-8 px-3 rounded-lg text-xs font-semibold gap-1.5 text-emerald-700 border-emerald-500/30"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share All on WhatsApp</span>
            </Button>
          </div>

          <form onSubmit={handleSaveSocialLinks} className="space-y-2.5 text-xs">
            {(
              [
                ['instagram', 'Instagram Handle / URL', 'https://instagram.com/yourbusiness'],
                ['facebook', 'Facebook Business Page', 'https://facebook.com/yourbusiness'],
                ['youtube', 'YouTube Channel', 'https://youtube.com/@yourbusiness'],
                ['googleReview', 'Google Maps / Review Link', 'https://g.page/r/.../review'],
                ['website', 'Official Website / Catalog', 'https://yourbusiness.com'],
              ] as const
            ).map(([field, label, ph]) => {
              const val = socialLinks[field];
              return (
                <div key={field} className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <span className="w-44 font-semibold text-foreground shrink-0">{label}</span>
                  <input
                    type="text"
                    placeholder={ph}
                    value={val}
                    onChange={(e) => setSocialLinks({ ...socialLinks, [field]: e.target.value })}
                    className="flex-1 bg-secondary/40 border border-border rounded-lg px-2.5 py-1.5 text-xs focus:outline-none"
                  />
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!val.trim()}
                      onClick={() => handleCopyText(field, val.trim())}
                      className="h-8 px-2.5 rounded-lg text-xs"
                      title="Copy URL"
                    >
                      {copiedLinkKey === field ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!val.trim()}
                      onClick={() => window.open(val.trim(), '_blank', 'noopener,noreferrer')}
                      className="h-8 px-2.5 rounded-lg text-xs"
                      title="Open URL"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!val.trim()}
                      onClick={() =>
                        openQrLightbox({
                          title: `${companyName} — ${label}`,
                          subtitle: 'Print on counter standees, packaging, or receipts',
                          value: val.trim(),
                          captionText: val.trim(),
                          shareMessage: `${companyName} — ${label}: ${val.trim()}`,
                          fileName: `${field}-qr.png`,
                        })
                      }
                      className="h-8 px-2.5 rounded-lg text-xs font-semibold gap-1"
                      title="Generate Scannable QR Lightbox"
                    >
                      <QrCode className="w-3.5 h-3.5 text-primary" />
                      <span>QR</span>
                    </Button>
                  </div>
                </div>
              );
            })}

            <div className="flex justify-end pt-1">
              <Button type="submit" size="sm" disabled={savingSocialLinks} className="bg-blue-600 text-white text-xs font-bold h-8">
                {savingSocialLinks ? 'Saving...' : 'Save Social & Review Links'}
              </Button>
            </div>
          </form>
        </Card>

        {/* Quick Social Poster, Catalog Blast & Review Request Card */}
        <Card className="p-5 bg-card border-border shadow-xs flex flex-col justify-between gap-3">
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2.5 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-500" />
              <span>Quick Growth Actions</span>
            </h3>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Launch festive offer posters, send bulk party broadcasts, or collect 5-star Google Reviews via WhatsApp.
            </p>
          </div>

          <div className="space-y-2 text-xs">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCurrentRoute('marketing-poster-studio')}
              className="w-full justify-start gap-2 h-9"
            >
              <ImageIcon className="w-4 h-4 text-purple-600" />
              <span>Create Festival Poster in Studio Pro →</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setCurrentRoute('marketing-broadcast')}
              className="w-full justify-start gap-2 h-9"
            >
              <Send className="w-4 h-4 text-blue-600" />
              <span>Launch Bulk WhatsApp Offer Blast →</span>
            </Button>
            <Button
              type="button"
              onClick={() =>
                openWhatsAppShare({
                  documentType: 'PARTY_REMINDER',
                  title: `Request 5-Star Google Review`,
                  defaultMessage: `Thank you for shopping with *${companyName}*! We would love your 10-second feedback & Google Review here:\n${socialLinks.googleReview || socialLinks.website || storeUrls.liveUrl}\n\nThank you for supporting our business!`,
                })
              }
              className="w-full justify-start gap-2 h-9 bg-amber-500 hover:bg-amber-600 text-white font-bold"
            >
              <Star className="w-4 h-4 fill-current" />
              <span>Share Google Review Request</span>
            </Button>
          </div>
        </Card>
      </div>

      {/* Section A: Omnichannel Direct API / Studio Connections */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {PLATFORMS.map((meta) => {
          const rec = channelById(meta.id);
          const Icon = meta.icon;
          const isWhatsApp = meta.id === 'whatsapp';
          const waReady = isWhatsApp && waStatus?.status === 'CONNECTED';
          const connected = isWhatsApp ? waReady || Boolean(rec?.is_connected) : Boolean(rec?.is_connected);

          return (
            <Card
              key={meta.id}
              className="p-4 bg-card border-border shadow-xs flex flex-col justify-between gap-3"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`p-2.5 rounded-xl border ${meta.accentBg}`}>
                      <Icon className={`w-5 h-5 ${meta.accentText}`} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-foreground truncate">{meta.name}</div>
                      <div className="text-[10px] text-muted-foreground truncate">{meta.subtitle}</div>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className={`text-[10px] shrink-0 font-bold ${
                      connected
                        ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30'
                        : 'bg-secondary text-muted-foreground'
                    }`}
                  >
                    {isWhatsApp && waReady
                      ? 'LIVE QR'
                      : connected
                        ? 'Connected'
                        : 'Not Connected'}
                  </Badge>
                </div>

                <div className="p-2.5 rounded-lg bg-secondary/40 border border-border text-[11px] space-y-1">
                  <div className="font-semibold text-foreground truncate">
                    {isWhatsApp && waReady
                      ? `${waStatus.pushName || 'Business WhatsApp'} (+${waStatus.phoneNumber})`
                      : rec?.account_name || 'No business account configured'}
                  </div>
                  <div className="text-[10px] text-muted-foreground truncate flex items-center justify-between gap-2">
                    <span className="truncate">{rec?.handle_or_url || meta.placeholderUrl}</span>
                    {rec?.followers_label && (
                      <span className="font-semibold text-foreground shrink-0">
                        {rec.followers_label}
                      </span>
                    )}
                  </div>
                  {rec?.has_token && (
                    <div className="text-[10px] text-emerald-600 font-semibold flex items-center gap-1">
                      <KeyRound className="w-3 h-3" /> Encrypted API token stored in Vault
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleOpenInAppLogin(meta)}
                  className="flex-1 h-8 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{isWhatsApp ? 'Open WhatsApp QR' : connected ? 'Open Studio' : 'Connect Account'}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => openEditChannelModal(meta)}
                  className="h-8 rounded-lg text-xs px-2.5"
                >
                  <Link2 className="w-3.5 h-3.5" />
                </Button>
                {connected && !isWhatsApp && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => handleDisconnectChannel(meta.id, meta.name)}
                    className="h-8 rounded-lg text-xs px-2 text-rose-600 hover:text-rose-700"
                    title="Disconnect"
                  >
                    <X className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Section B: Omnichannel Announcement & Media Composer */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 p-5 bg-card border-border shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-2.5">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-600" />
              <span>Compose Once, Publish Everywhere</span>
            </h3>
            <span className="text-[11px] text-muted-foreground">
              Posting from {companyName}
            </span>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold mb-1">Announcement Headline / Title</label>
              <input
                type="text"
                placeholder="e.g. Weekend Mega Clearance Sale — Up to 25% Off!"
                value={postTitle}
                onChange={(e) => setPostTitle(e.target.value)}
                className="w-full bg-secondary/40 border border-border rounded-lg p-2.5 text-foreground focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">Caption / Post Message *</label>
              <textarea
                rows={4}
                placeholder="Write your announcement, festive offer, or new product launch message..."
                value={postMessage}
                onChange={(e) => setPostMessage(e.target.value)}
                className="w-full bg-secondary/40 border border-border rounded-lg p-2.5 text-foreground focus:outline-none"
              />
            </div>

            {/* Quick Attachment Builders */}
            <div className="p-3 rounded-xl bg-secondary/30 border border-border space-y-3">
              <div className="font-bold text-foreground flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-purple-600" />
                <span>Attach Media (Canva Studio Poster, Catalog Product Promo, or Image/Video)</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-background border border-border text-xs font-semibold cursor-pointer hover:border-blue-400">
                  <Upload className="w-3.5 h-3.5 text-blue-600" />
                  <span>Upload Image / Video</span>
                  <input
                    type="file"
                    accept="image/*,video/*"
                    onChange={handleUploadMedia}
                    className="hidden"
                  />
                </label>

                <div className="flex items-center gap-1.5">
                  <ModernSelect
                    value={selectedItemId}
                    onChange={(e) => setSelectedItemId(e.target.value)}
                    className="bg-background border border-border rounded-lg px-2.5 py-1.5 text-xs max-w-[200px]"
                  >
                    <option value="">Select Product from Catalog...</option>
                    {catalogItems.map((it) => (
                      <option key={it.item_id} value={it.item_id}>
                        {it.item_name} ({formatINR(it.item_sale_unit_price)})
                      </option>
                    ))}
                  </ModernSelect>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!selectedItemId}
                    onClick={handleGenerateItemPromo}
                    className="h-8 text-xs gap-1"
                  >
                    <Package className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Build Item Card</span>
                  </Button>
                </div>

                {savedDesigns.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 w-full pt-1">
                    <span className="text-[10px] font-semibold text-muted-foreground self-center">
                      Saved Posters:
                    </span>
                    {savedDesigns.slice(0, 4).map((d) => (
                      <button
                        key={d.design_id}
                        type="button"
                        onClick={() => handleUseSavedPoster(d)}
                        className="px-2 py-1 rounded-md bg-blue-500/10 text-blue-600 hover:bg-blue-500/20 text-[10px] font-semibold"
                      >
                        + {d.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {mediaDataUrl && (
                <div className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-background border border-border">
                  <div className="flex items-center gap-3 min-w-0">
                    {mediaType === 'VIDEO' ? (
                      <Video className="w-8 h-8 text-purple-600 shrink-0" />
                    ) : (
                      <img
                        src={mediaDataUrl}
                        alt="Attachment Preview"
                        className="w-16 h-12 object-cover rounded border border-border shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground truncate">{mediaName}</div>
                      <div className="text-[10px] text-muted-foreground">{mediaType} attachment ready</div>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setMediaDataUrl('');
                      setMediaName('');
                      setMediaType('NONE');
                    }}
                    className="text-rose-600 h-8 px-2.5 rounded-lg text-xs font-semibold"
                  >
                    Remove
                  </Button>
                </div>
              )}
            </div>

            {/* Target Platforms Selector */}
            <div className="space-y-2">
              <label className="block font-semibold">Target Channels</label>
              <div className="flex flex-wrap gap-2">
                {PLATFORMS.map((p) => {
                  const active = selectedPlatforms.includes(p.id);
                  const Icon = p.icon;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleTargetPlatform(p.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all ${
                        active
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-secondary/40 text-muted-foreground border-border hover:text-foreground'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{p.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* WhatsApp Audience Sub-picker when WhatsApp checked */}
            {selectedPlatforms.includes('whatsapp') && (
              <div className="p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/30 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" /> WhatsApp Audience ({customers.length} parties with valid mobile)
                  </span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                    <input
                      type="checkbox"
                      checked={waBroadcastAll}
                      onChange={(e) => setWaBroadcastAll(e.target.checked)}
                    />
                    <span>Broadcast All Active Customers</span>
                  </label>
                </div>

                {!waBroadcastAll && (
                  <div className="max-h-28 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                    {customers.slice(0, 30).map((c) => {
                      if (c.name_id == null) return null;
                      const pid = c.name_id;
                      const checked = waSelectedPartyIds.includes(pid);
                      return (
                        <label
                          key={pid}
                          className={`flex items-center justify-between px-2 py-1 rounded border text-[11px] cursor-pointer ${
                            checked
                              ? 'bg-emerald-500/15 border-emerald-500/40 font-semibold'
                              : 'bg-background border-border'
                          }`}
                        >
                          <span className="truncate">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleWaParty(pid)}
                              className="mr-1.5"
                            />
                            {c.full_name}
                          </span>
                          <span className="text-[10px] font-mono text-muted-foreground shrink-0 ml-1">
                            {c.phone_number}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              <span className="text-[11px] text-muted-foreground">
                Caption is also auto-copied to your clipboard for fast paste into social studios.
              </span>
              <Button
                type="button"
                disabled={publishing}
                onClick={handlePublishAll}
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs gap-1.5 px-5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{publishing ? 'Publishing...' : 'Publish to Selected Channels'}</span>
              </Button>
            </div>

            {lastResults && (
              <div className="p-3 rounded-xl bg-secondary/40 border border-border space-y-1.5">
                <div className="font-bold text-foreground text-xs">Latest Dispatch Results</div>
                {Object.entries(lastResults).map(([plat, res]: [string, any]) => (
                  <div key={plat} className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold uppercase">{plat}</span>
                    <span
                      className={
                        res.status === 'FAILED'
                          ? 'text-rose-600 font-semibold'
                          : 'text-emerald-600 font-semibold'
                      }
                    >
                      [{res.status}] {res.detail}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>

        {/* Section C: Real Broadcast & Publish History */}
        <Card className="p-5 bg-card border-border shadow-xs space-y-3">
          <h3 className="text-sm font-bold text-foreground border-b border-border pb-2.5 flex items-center gap-2">
            <Globe className="w-4 h-4 text-indigo-600" />
            <span>Broadcast History ({posts.length})</span>
          </h3>

          {posts.length === 0 ? (
            <div className="text-xs text-muted-foreground py-12 text-center">
              No social posts or broadcasts recorded yet. Your published announcements will appear here.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
              {posts.map((p) => (
                <div
                  key={p.post_id}
                  className="p-3 rounded-xl bg-secondary/30 border border-border space-y-1.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-bold text-foreground truncate">
                      {p.title || 'Announcement'}
                    </span>
                    <span className="text-[10px] text-muted-foreground shrink-0">
                      {new Date(p.created_at).toLocaleDateString('en-IN')}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground line-clamp-2">{p.message}</p>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {p.target_platforms.map((tp) => {
                      const r = p.results[tp];
                      return (
                        <Badge
                          key={tp}
                          variant="outline"
                          className={`text-[9px] font-bold uppercase ${
                            r?.status === 'FAILED'
                              ? 'border-rose-400/40 text-rose-600'
                              : 'border-emerald-400/40 text-emerald-600'
                          }`}
                        >
                          {tp}: {r?.status || 'LOGGED'}
                        </Badge>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Edit Channel Handle / API Token Modal */}
      {editingPlatform && (
        <div
          onClick={() => setEditingPlatform(null)}
          className="fixed inset-0 z-[75] bg-black/60 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-border rounded-xl shadow-2xl max-w-md w-full p-5 space-y-4 text-foreground"
          >
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h3 className="font-bold text-sm">{editingPlatform.name} — Link &amp; Credentials</h3>
              <button type="button" onClick={() => setEditingPlatform(null)} className="text-muted-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveChannelModal} className="space-y-3 text-xs">
              <p className="text-[11px] text-muted-foreground">{editingPlatform.tokenHelp}</p>
              <div>
                <label className="block font-semibold mb-1">Display Account Name</label>
                <input
                  type="text"
                  value={editAccountName}
                  onChange={(e) => setEditAccountName(e.target.value)}
                  className="w-full bg-secondary/40 border border-border rounded-lg p-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Profile Handle / Page URL</label>
                <input
                  type="text"
                  placeholder={editingPlatform.placeholderUrl}
                  value={editHandle}
                  onChange={(e) => setEditHandle(e.target.value)}
                  className="w-full bg-secondary/40 border border-border rounded-lg p-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Followers / Audience Label (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. 1.4K Subscribers"
                  value={editFollowers}
                  onChange={(e) => setEditFollowers(e.target.value)}
                  className="w-full bg-secondary/40 border border-border rounded-lg p-2"
                />
              </div>
              {editingPlatform.id !== 'whatsapp' && (
                <div>
                  <label className="block font-semibold mb-1">
                    API Access Token (Stored Encrypted in OS Vault)
                  </label>
                  <input
                    type="password"
                    placeholder="Leave blank to keep existing or use Browser Session"
                    value={editToken}
                    onChange={(e) => setEditToken(e.target.value)}
                    className="w-full bg-secondary/40 border border-border rounded-lg p-2 font-mono"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <Button type="button" variant="outline" size="sm" onClick={() => setEditingPlatform(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingChannel}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-bold gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{savingChannel ? 'Saving...' : 'Save Channel'}</span>
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
