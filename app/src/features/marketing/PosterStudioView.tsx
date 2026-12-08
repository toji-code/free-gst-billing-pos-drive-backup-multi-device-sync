import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  ExternalLink,
  History,
  Image as ImageIcon,
  Layers,
  Loader2,
  Megaphone,
  Palette,
  Save,
  Search,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { usePartyStore } from '../../store/party.store';
import { useItemStore } from '../../store/item.store';
import { useUIStore } from '../../store/ui.store';
import { useMarketingSharedStore } from '../../store/marketing.store';
import {
  MarketingSavedDesign,
  OfferFormulaType,
  PosterAspectRatio,
  PosterBadgeShape,
  PosterCategory,
  PosterDesignState,
  PosterFeaturedItem,
  PosterFontStyle,
  PosterGraphicOverlay,
  PosterLogoPosition,
  PosterPreset,
} from '../../types/marketing';
import {
  buildOfferFormulaSummary,
  DESIGNER_PALETTES,
  POSTER_CATEGORIES,
  POSTER_PRESETS,
  renderTemplateVariables,
} from './poster-presets';
import {
  PosterStudioCanvas,
  renderPosterToPngBase64,
} from './PosterStudioCanvas';
import {
  MarketingPageHeader,
  ScopedHistoryLogsPanel,
  useBusinessBranding,
  useMarketingToast,
  useWhatsAppLiveStatus,
} from './marketing-shared';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

type StudioTab = 'studio' | 'history';
type QuickSendMode = 'single' | 'groups' | 'custom';
type PartyGroupFilter = 'ALL' | 'CUSTOMERS' | 'SUPPLIERS' | 'WITH_DUES';

const getFormulaOptions = (sym: string): { value: OfferFormulaType; label: string }[] => [
  { value: 'NONE', label: 'Standard Announcement (No Formula)' },
  { value: 'B1G1', label: 'Buy 1 Get 1 Free (B1G1)' },
  { value: 'B2G1', label: 'Buy 2 Get 1 Free (B2G1)' },
  { value: 'BUY_A_GET_B', label: 'Buy Item A & Get Item B FREE' },
  { value: 'FLAT_OFF', label: `Flat ${sym} OFF Selected Items` },
  { value: 'PERCENT_OFF', label: 'Up to % OFF (MRP vs Offer Price)' },
  { value: 'COMBO_DEAL', label: 'Multi-Item Combo Deal' },
  { value: 'CASHBACK_SLAB', label: `Spend ${sym}X & Get ${sym}Y Cashback` },
  { value: 'FREE_DELIVERY', label: `Free Home Delivery Above ${sym}X` },
  { value: 'WHOLESALE_PACK', label: 'Wholesale Bulk Carton Offer' },
];

export const PosterStudioView: React.FC = () => {
  const activeCurrencySymbol = useActiveCurrencySymbol();
  const formulaOptions = React.useMemo(() => getFormulaOptions(activeCurrencySymbol), [activeCurrencySymbol]);
  const initialSnap = React.useMemo(() => getInitialRouteSnapshot('marketing-poster-studio'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [activeTab, setActiveTab] = useState<StudioTab>(() =>
    initialSnap?.subTab === 'history' ? 'history' : 'studio'
  );
  const waState = useWhatsAppLiveStatus();
  const { toast, showToast } = useMarketingToast();
  const branding = useBusinessBranding();
  const { parties, loadParties } = usePartyStore();
  const { items: catalogItems, loadItems } = useItemStore();
  const setCurrentRoute = useUIStore((s) => s.setCurrentRoute);
  const setActivePosterExport = useMarketingSharedStore((s) => s.setActivePosterExport);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgUploadRef = useRef<HTMLInputElement | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<PosterCategory>(
    () => (initialSnapFilters?.selectedCategory as PosterCategory) || 'All'
  );
  const [presetSearch, setPresetSearch] = useState(
    () => (typeof initialSnapFilters?.presetSearch === 'string' ? initialSnapFilters.presetSearch : '')
  );
  const [itemSearch, setItemSearch] = useState(
    () => (typeof initialSnapFilters?.itemSearch === 'string' ? initialSnapFilters.itemSearch : '')
  );
  const [designNameToSave, setDesignNameToSave] = useState('');
  const [savedDesigns, setSavedDesigns] = useState<MarketingSavedDesign[]>([]);
  const [storeShareUrl, setStoreShareUrl] = useState('');

  // Quick Direct Send state inside Studio
  const [quickMode, setQuickMode] = useState<QuickSendMode>(() => {
    const qm = initialSnapFilters?.quickMode;
    return qm === 'groups' || qm === 'custom' ? qm : 'single';
  });
  const [partyGroupFilter, setPartyGroupFilter] = useState<PartyGroupFilter>(() => {
    const pgf = initialSnapFilters?.partyGroupFilter;
    return pgf === 'CUSTOMERS' || pgf === 'SUPPLIERS' || pgf === 'WITH_DUES' ? pgf : 'ALL';
  });
  const [recipientSearch, setRecipientSearch] = useState(
    () => (typeof initialSnapFilters?.recipientSearch === 'string' ? initialSnapFilters.recipientSearch : '')
  );

  useRouteNavigationState({
    subTab: activeTab,
    filters: {
      selectedCategory,
      presetSearch,
      itemSearch,
      quickMode,
      partyGroupFilter,
      recipientSearch,
    },
    onRestore: (snap) => {
      if (snap.subTab === 'studio' || snap.subTab === 'history') setActiveTab(snap.subTab);
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (f.selectedCategory) setSelectedCategory(f.selectedCategory as PosterCategory);
      if (typeof f.presetSearch === 'string') setPresetSearch(f.presetSearch);
      if (typeof f.itemSearch === 'string') setItemSearch(f.itemSearch);
      if (f.quickMode === 'single' || f.quickMode === 'groups' || f.quickMode === 'custom') setQuickMode(f.quickMode);
      if (f.partyGroupFilter) setPartyGroupFilter(f.partyGroupFilter as PartyGroupFilter);
      if (typeof f.recipientSearch === 'string') setRecipientSearch(f.recipientSearch);
    },
  });
  const [previewZoom, setPreviewZoom] = useState<'fit' | '85' | '100'>('fit');
  const [selectedPartyId, setSelectedPartyId] = useState<number | ''>('');
  const [customRecipientName, setCustomRecipientName] = useState('');
  const [customRecipientPhone, setCustomRecipientPhone] = useState('');
  const [quickCaption, setQuickCaption] = useState(
    'Hello {{party_name}},\n\n*{{offer_headline}}*\nCheck out our special offer from *{{company_name}}*! Coupon: {{coupon_code}}.\nReply or call {{phone}} to order.'
  );
  const [bulkPartyIds, setBulkPartyIds] = useState<number[]>([]);
  const [sendingNow, setSendingNow] = useState(false);

  const [posterDesign, setPosterDesign] = useState<PosterDesignState>(() => {
    const first = POSTER_PRESETS[0];
    return {
      presetId: first.id,
      category: first.category,
      aspectRatio: '1080x1080',
      paletteId: first.paletteId,
      fontStyle: first.fontStyle,
      badgeShape: first.badgeShape,
      badgeText: first.badgeText,
      headline: first.headline,
      subHeadline: first.subHeadline,
      offerBannerText: '',
      formulaType: first.formulaType,
      couponCode: first.couponCode || '',
      validityText: 'Limited Time Offer',
      ctaText: first.ctaText,
      customBgDataUrl: null,
      bgOpacity: 0.72,
      graphicOverlay: 'corners',
      featuredItems: [],
      giftItem: null,
      minSpendAmount: first.minSpendAmount || 1000,
      cashbackAmount: first.cashbackAmount || 100,
      flatDiscountAmount: first.flatDiscountAmount || 100,
      percentOff: first.percentOff || 20,
      showLogo: true,
      logoScale: 1,
      logoPosition: 'footer-left',
      showBusinessName: true,
      showPhone: true,
      showAddress: true,
      showGstin: false,
      showUpiQr: true,
      showStoreQr: false,
      businessNameOverride: 'My Business Enterprise',
      phoneOverride: '',
      addressOverride: '',
      gstinOverride: '',
      upiIdOverride: '',
      storeUrlOverride: '',
      logoDataUrl: null,
    };
  });

  const loadSavedDesigns = useCallback(async () => {
    try {
      const rows = await window.api.listMarketingSavedDesigns();
      setSavedDesigns(Array.isArray(rows) ? rows : []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadParties();
    void loadItems();
    void loadSavedDesigns();
    void window.api
      .getOnlineStoreShareUrls()
      .then((res) => {
        if (res?.success) {
          const url = res.hostedUrl || res.compactLinkUrl || res.previewUrl || '';
          setStoreShareUrl(url);
        }
      })
      .catch(() => {});
  }, [loadParties, loadItems, loadSavedDesigns]);

  // Sync company profile + UPI + Online Store link into footer overrides cleanly
  useEffect(() => {
    setPosterDesign((prev) => ({
      ...prev,
      businessNameOverride: branding.businessName,
      phoneOverride: branding.businessPhone,
      addressOverride: branding.businessAddress,
      gstinOverride: branding.businessGstin,
      upiIdOverride: branding.effectiveUpi.upiId || prev.upiIdOverride,
      storeUrlOverride: storeShareUrl || prev.storeUrlOverride,
      logoDataUrl: branding.logoDataUrl,
    }));
  }, [
    branding.businessName,
    branding.businessPhone,
    branding.businessAddress,
    branding.businessGstin,
    branding.effectiveUpi.upiId,
    branding.logoDataUrl,
    storeShareUrl,
  ]);

  const applyPreset = (preset: PosterPreset) => {
    setPosterDesign((prev) => ({
      ...prev,
      presetId: preset.id,
      category: preset.category,
      paletteId: preset.paletteId,
      fontStyle: preset.fontStyle,
      badgeShape: preset.badgeShape,
      badgeText: preset.badgeText,
      headline: preset.headline,
      subHeadline: preset.subHeadline,
      ctaText: preset.ctaText,
      formulaType: preset.formulaType,
      couponCode: preset.couponCode || '',
      minSpendAmount: preset.minSpendAmount ?? prev.minSpendAmount,
      cashbackAmount: preset.cashbackAmount ?? prev.cashbackAmount,
      flatDiscountAmount: preset.flatDiscountAmount ?? prev.flatDiscountAmount,
      percentOff: preset.percentOff ?? prev.percentOff,
      offerBannerText: '',
    }));
    showToast('info', `Loaded "${preset.title}" preset`);
  };

  const handleUploadBackgroundImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPosterDesign((prev) => ({ ...prev, customBgDataUrl: reader.result as string }));
        showToast('success', 'Custom background overlay applied.');
      }
    };
    reader.readAsDataURL(file);
  };

  const toggleFeaturedCatalogItem = (item: any) => {
    const mapped: PosterFeaturedItem = {
      item_id: Number(item.item_id),
      item_name: String(item.item_name || ''),
      mrp: Number(item.item_mrp || 0),
      sale_price: Number(item.item_sale_unit_price || 0),
      unit_short_name: String(item.base_unit_short_name || item.base_unit_name || 'PCS'),
    };
    setPosterDesign((prev) => {
      const exists = prev.featuredItems.some((f) => f.item_id === mapped.item_id);
      if (exists) {
        return {
          ...prev,
          featuredItems: prev.featuredItems.filter((f) => f.item_id !== mapped.item_id),
        };
      }
      if (prev.featuredItems.length >= 4) {
        showToast('info', 'Maximum 4 featured items fit cleanly per poster.');
        return prev;
      }
      return { ...prev, featuredItems: [...prev.featuredItems, mapped] };
    });
  };

  const filteredPresets = useMemo(() => {
    const q = presetSearch.trim().toLowerCase();
    return POSTER_PRESETS.filter((p) => {
      if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.headline.toLowerCase().includes(q) ||
        p.badgeText.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [selectedCategory, presetSearch]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { All: POSTER_PRESETS.length };
    for (const p of POSTER_PRESETS) {
      counts[p.category] = (counts[p.category] || 0) + 1;
    }
    return counts;
  }, []);

  const filteredCatalogItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return catalogItems
      .filter(
        (it) =>
          !q ||
          it.item_name.toLowerCase().includes(q) ||
          (it.item_code || '').toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [catalogItems, itemSearch]);

  const partiesWithPhone = useMemo(
    () => parties.filter((p) => String(p.phone_number || '').replace(/\D/g, '').length >= 10),
    [parties]
  );

  const renderPosterCaption = (partyName: string) =>
    renderTemplateVariables(quickCaption, {
      partyName: partyName || 'Customer',
      companyName: posterDesign.businessNameOverride,
      phone: posterDesign.phoneOverride,
      offerHeadline: buildOfferFormulaSummary(posterDesign) || posterDesign.headline,
      couponCode: posterDesign.couponCode,
    });

  const handleDownloadPosterPng = async () => {
    const dataUrl = await renderPosterToPngBase64(posterDesign);
    const filename = `${posterDesign.category.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${Date.now()}.png`;
    const link = document.createElement('a');
    link.download = filename;
    link.href = dataUrl;
    link.click();
    await window.api.recordMarketingPosterExport({
      action: 'Download PNG',
      attachmentName: filename,
      headline: posterDesign.headline,
    });
    showToast('success', 'High-resolution PNG poster downloaded & logged.');
  };

  const handleCopyPosterImage = async () => {
    try {
      const dataUrl = await renderPosterToPngBase64(posterDesign);
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      await window.api.recordMarketingPosterExport({
        action: 'Clipboard Copy',
        attachmentName: 'poster-clipboard.png',
        headline: posterDesign.headline,
      });
      showToast('success', 'Poster PNG copied to clipboard.');
    } catch {
      showToast('error', 'Clipboard image write not permitted; use Download PNG instead.');
    }
  };

  const handleSaveStudioDesign = async () => {
    const name =
      designNameToSave.trim() || posterDesign.headline.slice(0, 40) || 'Saved Offer Design';
    const thumb = await renderPosterToPngBase64(posterDesign);
    const res = await window.api.saveMarketingDesign({
      name,
      category: posterDesign.category,
      designJson: JSON.stringify(posterDesign),
      thumbnailDataUrl: thumb,
    });
    if (res.success) {
      setDesignNameToSave('');
      void loadSavedDesigns();
      showToast('success', `Template "${name}" saved to SQLite.`);
    } else {
      showToast('error', res.error || 'Failed to save design.');
    }
  };

  const handleQuickSendSingle = async () => {
    const pickedParty =
      quickMode === 'single' && selectedPartyId
        ? parties.find((p) => p.name_id === Number(selectedPartyId))
        : null;
    const phone = quickMode === 'custom' ? customRecipientPhone : pickedParty?.phone_number || '';
    const name = quickMode === 'custom' ? customRecipientName || 'Customer' : pickedParty?.full_name || 'Customer';

    if (!phone || phone.replace(/\D/g, '').length < 10) {
      showToast('error', 'Select a customer or enter a valid 10-digit WhatsApp phone.');
      return;
    }

    setSendingNow(true);
    try {
      const caption = renderPosterCaption(name);
      if (waState.status === 'CONNECTED') {
        const pngDataUrl = await renderPosterToPngBase64(posterDesign);
        const res = await window.api.sendWhatsAppMessage({
          partyId: pickedParty?.name_id ?? null,
          partyName: name,
          phoneNumber: phone,
          message: caption,
          messageType: 'PROMO_POSTER',
          refNumber: posterDesign.couponCode || posterDesign.badgeText,
          media: {
            base64Data: pngDataUrl,
            mimeType: 'image/png',
            filename: `${posterDesign.presetId || 'offer-poster'}.png`,
          },
        });
        if (res.success) {
          showToast('success', `Poster + caption delivered on WhatsApp to ${name}!`);
        } else {
          showToast('error', res.error || 'Failed to send poster.');
        }
      } else {
        const res = await window.api.openWhatsAppFallback({
          partyId: pickedParty?.name_id ?? null,
          partyName: name,
          phoneNumber: phone,
          message: `${caption}\n\n[Tip: Connect WhatsApp QR on the WhatsApp Connect page for direct image attachment]`,
          messageType: 'PROMO_POSTER',
          refNumber: posterDesign.couponCode || 'POSTER',
        });
        if (res.success) {
          showToast('info', `Opened WhatsApp Web (wa.me) for ${name}. Download PNG to attach.`);
        } else {
          showToast('error', res.error || 'Invalid phone number.');
        }
      }
    } finally {
      setSendingNow(false);
    }
  };

  const handleQuickBulkSend = async () => {
    const targets = partiesWithPhone.filter((p) => bulkPartyIds.includes(Number(p.name_id)));
    if (targets.length === 0) {
      showToast('error', 'Select at least 1 customer in the bulk checklist.');
      return;
    }
    if (waState.status !== 'CONNECTED') {
      showToast('error', 'Connect WhatsApp via QR on WhatsApp Connect before bulk sending images.');
      return;
    }

    setSendingNow(true);
    try {
      const pngDataUrl = await renderPosterToPngBase64(posterDesign);
      const res = await window.api.sendWhatsAppBulk({
        campaignTitle: `Poster: ${posterDesign.headline.slice(0, 40)}`,
        category: 'PROMO_POSTER',
        messageType: 'PROMO_POSTER',
        messageTemplate: quickCaption,
        posterConfigJson: JSON.stringify({ presetId: posterDesign.presetId }),
        recipients: targets.map((p) => ({
          partyId: p.name_id,
          partyName: p.full_name,
          phoneNumber: p.phone_number,
          balance: p.amount,
          renderedMessage: renderPosterCaption(p.full_name),
        })),
        media: {
          base64Data: pngDataUrl,
          mimeType: 'image/png',
          filename: `${posterDesign.presetId || 'poster'}.png`,
        },
      });
      if (res.success) {
        showToast(
          'success',
          `Bulk poster campaign started for ${targets.length} parties (Anti-ban queued)!`
        );
      } else {
        showToast('error', res.error || 'Could not start bulk job.');
      }
    } finally {
      setSendingNow(false);
    }
  };

  const handleOpenInBroadcaster = async () => {
    const pngDataUrl = await renderPosterToPngBase64(posterDesign);
    setActivePosterExport({
      pngDataUrl,
      caption: quickCaption,
      design: posterDesign,
    });
    setCurrentRoute('marketing-broadcast');
  };

  return (
    <div className="space-y-5">
      <MarketingPageHeader
        title="Poster Studio"
        subtitle="Design festival flyers, B1G1 offers, and Online Store QR posters synced with your live item catalog, then send straight on WhatsApp."
        icon={<Palette className="w-5 h-5" />}
        waState={waState}
        toast={toast}
        tabs={[]}
      />

      {activeTab === 'studio' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* LEFT / MAIN WORKSPACE (~58–62% width): Live Canvas Stage + Customizer Controls */}
          <div className="xl:col-span-7 space-y-4">
            {/* High-Contrast Live Poster Stage */}
            <div className="bg-card border border-border rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
                <div>
                  <h2 className="text-sm font-extrabold text-foreground flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-primary" /> Live Poster Preview Stage
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Instant HD preview — export PNG or dispatch straight via WhatsApp.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
                    {(
                      [
                        ['fit', 'Fit'],
                        ['85', '85%'],
                        ['100', '100%'],
                      ] as const
                    ).map(([z, label]) => (
                      <button
                        key={z}
                        type="button"
                        onClick={() => setPreviewZoom(z)}
                        className={`px-2.5 py-1 rounded-md font-bold transition-colors ${
                          previewZoom === z
                            ? 'bg-primary text-primary-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <ModernSelect
                    value={posterDesign.aspectRatio}
                    onChange={(e) =>
                      setPosterDesign((p) => ({
                        ...p,
                        aspectRatio: e.target.value as PosterAspectRatio,
                      }))
                    }
                    className="h-8 px-2.5 text-xs font-semibold bg-background border border-input rounded-lg"
                  >
                    <option value="1080x1080">1080×1080 Square</option>
                    <option value="1080x1350">1080×1350 Portrait</option>
                    <option value="1080x1920">1080×1920 Status / Story</option>
                  </ModernSelect>
                </div>
              </div>

              <div className="rounded-xl border border-border/80 bg-slate-950/90 p-5 flex items-center justify-center overflow-auto">
                <div
                  className="transition-all duration-200 mx-auto"
                  style={{
                    width:
                      previewZoom === 'fit'
                        ? 'min(100%, 420px)'
                        : previewZoom === '85'
                          ? 'min(100%, 360px)'
                          : 'min(100%, 480px)',
                  }}
                >
                  <PosterStudioCanvas design={posterDesign} canvasRef={canvasRef} />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => void handleDownloadPosterPng()}>
                    <Download className="w-4 h-4 mr-1.5" /> Download PNG
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => void handleCopyPosterImage()}>
                    <Copy className="w-4 h-4 mr-1.5" /> Copy Image
                  </Button>
                </div>
                <div className="flex items-center gap-2 flex-1 max-w-xs justify-end">
                  <input
                    type="text"
                    value={designNameToSave}
                    onChange={(e) => setDesignNameToSave(e.target.value)}
                    placeholder="Save design as template..."
                    className="flex-1 h-8 px-3 text-xs bg-background border border-input rounded-lg"
                  />
                  <Button variant="outline" size="sm" onClick={() => void handleSaveStudioDesign()}>
                    <Save className="w-3.5 h-3.5 mr-1" /> Save
                  </Button>
                </div>
              </div>
            </div>

            {/* Preset Browser Card */}
            <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-primary" />
                  Template Library ({filteredPresets.length} / {POSTER_PRESETS.length} Presets)
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={presetSearch}
                    onChange={(e) => setPresetSearch(e.target.value)}
                    placeholder="Search Diwali, B1G1, notice, cashback..."
                    className="pl-8 pr-3 py-1.5 text-xs bg-background border border-input rounded-lg focus:outline-none focus:border-primary w-64"
                  />
                </div>
              </div>

              {/* Category Filter Chips */}
              <div className="flex flex-wrap gap-1.5">
                {POSTER_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${
                      selectedCategory === cat
                        ? 'bg-primary text-white shadow-sm'
                        : 'bg-background border border-input text-slate-600 dark:text-slate-300 hover:text-foreground'
                    }`}
                  >
                    {cat} ({categoryCounts[cat] || 0})
                  </button>
                ))}
              </div>

              {/* Visual Preset Swatch Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-56 overflow-y-auto pr-1">
                {filteredPresets.map((preset) => {
                  const pal =
                    DESIGNER_PALETTES.find((p) => p.id === preset.paletteId) ||
                    DESIGNER_PALETTES[0];
                  const selected = posterDesign.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className={`text-left p-2.5 rounded-xl border transition-all ${
                        selected
                          ? 'border-primary ring-2 ring-primary/30 bg-primary/5'
                          : 'border-border bg-muted/30 hover:border-primary/40'
                      }`}
                    >
                      <div
                        className="h-7 rounded-lg mb-2 flex items-center px-2 text-[9px] font-black uppercase tracking-wider truncate"
                        style={{
                          background: `linear-gradient(135deg, ${pal.bgFrom}, ${pal.bgTo})`,
                          color: pal.accent,
                        }}
                      >
                        {preset.badgeText}
                      </div>
                      <div className="text-[11px] font-bold text-foreground line-clamp-1">
                        {preset.title}
                      </div>
                      <div className="text-[10px] text-muted-foreground truncate">{preset.category}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Canvas Typography, Palette & Overlays */}
            <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Dimensions
                  </label>
                  <ModernSelect
                    value={posterDesign.aspectRatio}
                    onChange={(e) =>
                      setPosterDesign((p) => ({
                        ...p,
                        aspectRatio: e.target.value as PosterAspectRatio,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-background border border-input rounded-lg"
                  >
                    <option value="1080x1080">1080×1080 Square</option>
                    <option value="1080x1350">1080×1350 Portrait</option>
                    <option value="1080x1920">1080×1920 Story/Status</option>
                  </ModernSelect>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Font Style
                  </label>
                  <ModernSelect
                    value={posterDesign.fontStyle}
                    onChange={(e) =>
                      setPosterDesign((p) => ({
                        ...p,
                        fontStyle: e.target.value as PosterFontStyle,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-background border border-input rounded-lg"
                  >
                    <option value="modern-sans">Modern Sans</option>
                    <option value="editorial-serif">Editorial Serif</option>
                    <option value="bold-display">Bold Display</option>
                    <option value="impact-promo">Impact Promo</option>
                    <option value="script-festive">Festive Script</option>
                  </ModernSelect>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Badge Shape
                  </label>
                  <ModernSelect
                    value={posterDesign.badgeShape}
                    onChange={(e) =>
                      setPosterDesign((p) => ({
                        ...p,
                        badgeShape: e.target.value as PosterBadgeShape,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-background border border-input rounded-lg"
                  >
                    <option value="pill">Pill</option>
                    <option value="starburst">Starburst ★</option>
                    <option value="ribbon">Festive Ribbon</option>
                    <option value="stamp">Dashed Stamp</option>
                    <option value="shield">Crest Shield</option>
                  </ModernSelect>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Vector Overlay
                  </label>
                  <ModernSelect
                    value={posterDesign.graphicOverlay || 'corners'}
                    onChange={(e) =>
                      setPosterDesign((p) => ({
                        ...p,
                        graphicOverlay: e.target.value as PosterGraphicOverlay,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-background border border-input rounded-lg"
                  >
                    <option value="none">Clean Minimal</option>
                    <option value="corners">Art Deco Corners</option>
                    <option value="diwali-diyas">Festive Diyas</option>
                    <option value="confetti">Celebration Confetti</option>
                    <option value="sunburst">Sunburst Rays</option>
                    <option value="geometric-grid">Geometric Grid</option>
                  </ModernSelect>
                </div>
              </div>

              {/* 20 Color Palettes + Custom Photo BG */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    Designer Color Palettes ({DESIGNER_PALETTES.length})
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      ref={bgUploadRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleUploadBackgroundImage}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => bgUploadRef.current?.click()}
                    >
                      <Upload className="w-3.5 h-3.5 mr-1.5" /> BG Photo
                    </Button>
                    {posterDesign.customBgDataUrl && (
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-muted-foreground">Scrim:</span>
                        <input
                          type="range"
                          min={0.15}
                          max={0.9}
                          step={0.05}
                          value={posterDesign.bgOpacity ?? 0.72}
                          onChange={(e) =>
                            setPosterDesign((p) => ({
                              ...p,
                              bgOpacity: Number(e.target.value),
                            }))
                          }
                          className="w-20 accent-primary"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setPosterDesign((p) => ({ ...p, customBgDataUrl: null }))
                          }
                          className="text-xs text-rose-500 hover:underline flex items-center gap-0.5"
                        >
                          <X className="w-3.5 h-3.5" /> Clear
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {DESIGNER_PALETTES.map((pal) => (
                    <button
                      key={pal.id}
                      type="button"
                      title={pal.name}
                      onClick={() => setPosterDesign((p) => ({ ...p, paletteId: pal.id }))}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${
                        posterDesign.paletteId === pal.id
                          ? 'scale-110 border-primary ring-2 ring-primary/30'
                          : 'border-border hover:scale-105'
                      }`}
                      style={{
                        background: `linear-gradient(135deg, ${pal.bgFrom} 55%, ${pal.accent} 45%)`,
                      }}
                    />
                  ))}
                </div>
              </div>

              {/* Text & Offer Formula Inputs */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Main Headline
                  </label>
                  <input
                    type="text"
                    value={posterDesign.headline}
                    onChange={(e) =>
                      setPosterDesign((p) => ({ ...p, headline: e.target.value }))
                    }
                    className="w-full px-3 py-1.5 text-xs bg-background border border-input rounded-lg"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Top Badge Label
                  </label>
                  <input
                    type="text"
                    value={posterDesign.badgeText}
                    onChange={(e) =>
                      setPosterDesign((p) => ({ ...p, badgeText: e.target.value }))
                    }
                    className="w-full px-3 py-1.5 text-xs bg-background border border-input rounded-lg"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Supporting Slogan / Description
                  </label>
                  <textarea
                    rows={2}
                    value={posterDesign.subHeadline}
                    onChange={(e) =>
                      setPosterDesign((p) => ({ ...p, subHeadline: e.target.value }))
                    }
                    className="w-full px-3 py-1.5 text-xs bg-background border border-input rounded-lg"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Offer Formula Type
                  </label>
                  <ModernSelect
                    value={posterDesign.formulaType}
                    onChange={(e) =>
                      setPosterDesign((p) => ({
                        ...p,
                        formulaType: e.target.value as OfferFormulaType,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-background border border-input rounded-lg"
                  >
                    {formulaOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </ModernSelect>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                      Coupon Code
                    </label>
                    <input
                      type="text"
                      value={posterDesign.couponCode}
                      onChange={(e) =>
                        setPosterDesign((p) => ({ ...p, couponCode: e.target.value }))
                      }
                      placeholder="DIWALI30"
                      className="w-full px-2.5 py-1.5 text-xs bg-background border border-input rounded-lg font-mono uppercase"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                      % / {getActiveCurrencySymbol()} Value
                    </label>
                    <input
                      type="number"
                      value={
                        posterDesign.formulaType === 'PERCENT_OFF'
                          ? posterDesign.percentOff
                          : posterDesign.formulaType === 'FLAT_OFF'
                            ? posterDesign.flatDiscountAmount
                            : posterDesign.formulaType === 'CASHBACK_SLAB'
                              ? posterDesign.cashbackAmount
                              : posterDesign.minSpendAmount
                      }
                      onChange={(e) => {
                        const val = Number(e.target.value) || 0;
                        setPosterDesign((p) => {
                          if (p.formulaType === 'PERCENT_OFF') return { ...p, percentOff: val };
                          if (p.formulaType === 'FLAT_OFF')
                            return { ...p, flatDiscountAmount: val };
                          if (p.formulaType === 'CASHBACK_SLAB')
                            return { ...p, cashbackAmount: val };
                          return { ...p, minSpendAmount: val };
                        });
                      }}
                      className="w-full px-2.5 py-1.5 text-xs bg-background border border-input rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    CTA Button Label
                  </label>
                  <input
                    type="text"
                    value={posterDesign.ctaText}
                    onChange={(e) =>
                      setPosterDesign((p) => ({ ...p, ctaText: e.target.value }))
                    }
                    className="w-full px-3 py-1.5 text-xs bg-background border border-input rounded-lg"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Validity Text
                  </label>
                  <input
                    type="text"
                    value={posterDesign.validityText}
                    onChange={(e) =>
                      setPosterDesign((p) => ({ ...p, validityText: e.target.value }))
                    }
                    className="w-full px-3 py-1.5 text-xs bg-background border border-input rounded-lg"
                  />
                </div>
              </div>
            </div>

            {/* Live kb_items Linker & Business Footer Controls */}
            <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-extrabold text-foreground flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-primary" />
                  Link Live Catalog Items (`kb_items` — {posterDesign.featuredItems.length}/4
                  selected)
                </div>
                <input
                  type="text"
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  placeholder="Filter catalog items..."
                  className="px-3 py-1 text-xs bg-background border border-input rounded-lg w-52"
                />
              </div>

              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                {filteredCatalogItems.length === 0 ? (
                  <span className="text-xs text-muted-foreground">No matching items in kb_items.</span>
                ) : (
                  filteredCatalogItems.map((it) => {
                    const active = posterDesign.featuredItems.some(
                      (f) => f.item_id === Number(it.item_id)
                    );
                    return (
                      <button
                        key={it.item_id}
                        type="button"
                        onClick={() => toggleFeaturedCatalogItem(it)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all ${
                          active
                            ? 'bg-primary text-white border-primary'
                            : 'bg-muted/30 border-border text-slate-600 dark:text-slate-300 hover:border-primary/40'
                        }`}
                      >
                        {it.item_name} ({getActiveCurrencySymbol()}{Number(it.item_sale_unit_price || 0).toLocaleString(getBaseCurrencyMeta().locale)})
                      </button>
                    );
                  })
                )}
              </div>

              <div className="border-t border-border pt-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    Auto-Branded Business Footer & QR Overlays
                  </span>
                  <div className="flex flex-wrap items-center gap-3 text-[11px]">
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={posterDesign.showLogo}
                        onChange={(e) =>
                          setPosterDesign((p) => ({ ...p, showLogo: e.target.checked }))
                        }
                      />
                      Logo
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={posterDesign.showBusinessName}
                        onChange={(e) =>
                          setPosterDesign((p) => ({ ...p, showBusinessName: e.target.checked }))
                        }
                      />
                      Name
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={posterDesign.showPhone}
                        onChange={(e) =>
                          setPosterDesign((p) => ({ ...p, showPhone: e.target.checked }))
                        }
                      />
                      Phone
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={posterDesign.showAddress}
                        onChange={(e) =>
                          setPosterDesign((p) => ({ ...p, showAddress: e.target.checked }))
                        }
                      />
                      Address
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={posterDesign.showGstin}
                        onChange={(e) =>
                          setPosterDesign((p) => ({ ...p, showGstin: e.target.checked }))
                        }
                      />
                      GSTIN
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer font-bold text-primary">
                      <input
                        type="checkbox"
                        checked={posterDesign.showUpiQr}
                        onChange={(e) =>
                          setPosterDesign((p) => ({ ...p, showUpiQr: e.target.checked }))
                        }
                      />
                      UPI QR
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer font-bold text-indigo-500">
                      <input
                        type="checkbox"
                        checked={Boolean(posterDesign.showStoreQr)}
                        onChange={(e) =>
                          setPosterDesign((p) => ({ ...p, showStoreQr: e.target.checked }))
                        }
                      />
                      Store QR
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={posterDesign.businessNameOverride}
                    onChange={(e) =>
                      setPosterDesign((p) => ({ ...p, businessNameOverride: e.target.value }))
                    }
                    placeholder="Business Name"
                    className="px-2.5 py-1.5 text-xs bg-background border border-input rounded-lg"
                  />
                  <input
                    type="text"
                    value={posterDesign.phoneOverride}
                    onChange={(e) =>
                      setPosterDesign((p) => ({ ...p, phoneOverride: e.target.value }))
                    }
                    placeholder="Phone / WhatsApp"
                    className="px-2.5 py-1.5 text-xs bg-background border border-input rounded-lg"
                  />
                  <input
                    type="text"
                    value={posterDesign.upiIdOverride}
                    onChange={(e) =>
                      setPosterDesign((p) => ({ ...p, upiIdOverride: e.target.value }))
                    }
                    placeholder="UPI ID (e.g. name@ybl)"
                    className="px-2.5 py-1.5 text-xs bg-background border border-input rounded-lg"
                  />
                  <ModernSelect
                    value={posterDesign.logoPosition || 'footer-left'}
                    onChange={(e) =>
                      setPosterDesign((p) => ({
                        ...p,
                        logoPosition: e.target.value as PosterLogoPosition,
                      }))
                    }
                    className="px-2.5 py-1.5 text-xs bg-background border border-input rounded-lg"
                  >
                    <option value="footer-left">Logo: Footer Left</option>
                    <option value="top-left">Logo: Header Left</option>
                    <option value="top-center">Logo: Header Center</option>
                  </ModernSelect>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT PANEL (~40% width): Spacious Modern Direct WhatsApp Dispatcher */}
          <div className="xl:col-span-5 xl:sticky xl:top-4">
            <div className="bg-card border border-border rounded-2xl p-6 shadow-sm space-y-5">
              {/* Dispatcher Header + Connection Pill */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
                <div>
                  <h2 className="text-base font-black text-foreground flex items-center gap-2">
                    <Send className="w-4 h-4 text-emerald-500" />
                    Direct WhatsApp Dispatcher
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Target individual customers, party groups, or any phone number.
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                    waState.status === 'CONNECTED'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      waState.status === 'CONNECTED' ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                    }`}
                  />
                  {waState.status === 'CONNECTED' ? 'WhatsApp Connected' : 'WhatsApp Offline (wa.me)'}
                </span>
              </div>

              {/* 3-Mode Recipient Switcher */}
              <div className="grid grid-cols-3 gap-1.5 bg-muted/40 p-1 rounded-xl border border-border">
                <button
                  type="button"
                  onClick={() => setQuickMode('single')}
                  className={`px-3 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    quickMode === 'single'
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-foreground'
                  }`}
                >
                  Individual
                </button>
                <button
                  type="button"
                  onClick={() => setQuickMode('groups')}
                  className={`px-3 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    quickMode === 'groups'
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-foreground'
                  }`}
                >
                  Party Groups ({bulkPartyIds.length})
                </button>
                <button
                  type="button"
                  onClick={() => setQuickMode('custom')}
                  className={`px-3 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    quickMode === 'custom'
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-foreground'
                  }`}
                >
                  Custom Phone
                </button>
              </div>

              {/* Recipient Selector Area */}
              {quickMode === 'single' && (
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={recipientSearch}
                      onChange={(e) => setRecipientSearch(e.target.value)}
                      placeholder="Filter customers by name or mobile..."
                      className="w-full h-9 pl-9 pr-3 text-xs bg-background border border-input rounded-lg"
                    />
                  </div>
                  <div className="border border-border rounded-xl bg-muted/20 max-h-56 overflow-y-auto divide-y divide-border/60">
                    {partiesWithPhone
                      .filter((p) => {
                        const q = recipientSearch.trim().toLowerCase();
                        return (
                          !q ||
                          p.full_name.toLowerCase().includes(q) ||
                          (p.phone_number || '').includes(q)
                        );
                      })
                      .map((p) => {
                        const pid = Number(p.name_id || 0);
                        const selected = Number(selectedPartyId) === pid;
                        return (
                          <button
                            key={pid}
                            type="button"
                            onClick={() => setSelectedPartyId(pid)}
                            className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors ${
                              selected ? 'bg-primary/10 text-primary' : 'hover:bg-muted/40 text-foreground'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-bold truncate">{p.full_name}</div>
                              <div className="text-xs font-mono text-muted-foreground">{p.phone_number}</div>
                            </div>
                            {selected && (
                              <span className="text-xs font-extrabold px-2 py-0.5 rounded-full bg-primary text-primary-foreground shrink-0">
                                Selected
                              </span>
                            )}
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}

              {quickMode === 'groups' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['ALL', 'All Contacts'],
                        ['CUSTOMERS', 'Customers'],
                        ['SUPPLIERS', 'Suppliers'],
                        ['WITH_DUES', 'Receivables Due'],
                      ] as const
                    ).map(([gk, glabel]) => (
                      <button
                        key={gk}
                        type="button"
                        onClick={() => setPartyGroupFilter(gk)}
                        className={`px-3 py-1 rounded-full text-xs font-bold border ${
                          partyGroupFilter === gk
                            ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900 border-transparent'
                            : 'bg-background border-border text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {glabel}
                      </button>
                    ))}
                  </div>

                  <div className="relative">
                    <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={recipientSearch}
                      onChange={(e) => setRecipientSearch(e.target.value)}
                      placeholder="Search recipients in group..."
                      className="w-full h-9 pl-9 pr-3 text-xs bg-background border border-input rounded-lg"
                    />
                  </div>

                  {(() => {
                    const groupMatches = partiesWithPhone.filter((p) => {
                      if (partyGroupFilter === 'CUSTOMERS' && p.name_type !== 1 && p.name_type !== 3) return false;
                      if (partyGroupFilter === 'SUPPLIERS' && p.name_type !== 2 && p.name_type !== 3) return false;
                      if (partyGroupFilter === 'WITH_DUES' && Number(p.amount || 0) <= 0.01) return false;
                      const q = recipientSearch.trim().toLowerCase();
                      if (!q) return true;
                      return p.full_name.toLowerCase().includes(q) || (p.phone_number || '').includes(q);
                    });
                    return (
                      <div className="border border-border rounded-xl bg-muted/20 p-3 space-y-2">
                        <div className="flex items-center justify-between text-xs px-1">
                          <span className="font-bold text-foreground flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5 text-primary" /> {groupMatches.length} matching contacts
                          </span>
                          <div className="flex gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                setBulkPartyIds((prev) =>
                                  Array.from(new Set([...prev, ...groupMatches.map((p) => Number(p.name_id))]))
                                )
                              }
                              className="text-primary font-bold hover:underline"
                            >
                              Select Group
                            </button>
                            <button
                              type="button"
                              onClick={() => setBulkPartyIds([])}
                              className="text-muted-foreground font-semibold hover:underline"
                            >
                              Clear All
                            </button>
                          </div>
                        </div>

                        <div className="max-h-48 overflow-y-auto divide-y divide-border/60">
                          {groupMatches.map((p) => {
                            const pid = Number(p.name_id || 0);
                            const checked = bulkPartyIds.includes(pid);
                            return (
                              <label
                                key={pid}
                                className="flex items-center justify-between py-2 px-2 cursor-pointer hover:bg-muted/40 rounded-lg"
                              >
                                <span className="flex items-center gap-2.5 truncate">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setBulkPartyIds((prev) =>
                                        checked
                                          ? prev.filter((id) => id !== pid)
                                          : [...prev, pid]
                                      )
                                    }
                                  />
                                  <span className="truncate text-sm font-medium text-foreground">{p.full_name}</span>
                                </span>
                                <span className="font-mono text-xs text-muted-foreground shrink-0 ml-2">
                                  {p.phone_number}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  {bulkPartyIds.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {partiesWithPhone
                        .filter((p) => bulkPartyIds.includes(Number(p.name_id)))
                        .slice(0, 6)
                        .map((p) => (
                          <span
                            key={p.name_id}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-xs font-bold"
                          >
                            {p.full_name}
                            <button
                              type="button"
                              onClick={() =>
                                setBulkPartyIds((prev) => prev.filter((id) => id !== Number(p.name_id)))
                              }
                              aria-label={`Remove ${p.full_name}`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      {bulkPartyIds.length > 6 && (
                        <span className="px-2.5 py-1 rounded-full bg-muted text-xs font-bold text-muted-foreground">
                          +{bulkPartyIds.length - 6} more selected
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {quickMode === 'custom' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-foreground block mb-1">Recipient Name</label>
                    <input
                      type="text"
                      value={customRecipientName}
                      onChange={(e) => setCustomRecipientName(e.target.value)}
                      placeholder="e.g., Rahul Sharma"
                      className="w-full h-10 px-3 text-sm bg-background border border-input rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-foreground block mb-1">10-Digit WhatsApp Phone *</label>
                    <input
                      type="text"
                      value={customRecipientPhone}
                      onChange={(e) => setCustomRecipientPhone(e.target.value)}
                      placeholder="e.g., 9876543210"
                      className="w-full h-10 px-3 text-sm bg-background border border-input rounded-xl font-mono"
                    />
                  </div>
                </div>
              )}

              {/* Roomy Caption / Message Editor */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                    WhatsApp Message / Caption
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {['{{party_name}}', '{{company_name}}', '{{offer_headline}}', '{{coupon_code}}'].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setQuickCaption((c) => c + (c.endsWith(' ') ? '' : ' ') + v)}
                        className="px-2 py-0.5 rounded bg-muted hover:bg-muted/80 text-[11px] font-mono font-bold text-foreground"
                      >
                        +{v.replace(/[{}]/g, '')}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={5}
                  value={quickCaption}
                  onChange={(e) => setQuickCaption(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-background border border-input rounded-xl leading-relaxed"
                  placeholder="Write your WhatsApp caption..."
                />
              </div>

              {/* Full-Width Primary CTA + Broadcaster Handoff */}
              <div className="space-y-2.5 pt-1">
                {quickMode === 'groups' ? (
                  <Button
                    className="w-full h-12 text-sm font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md"
                    onClick={() => void handleQuickBulkSend()}
                    disabled={sendingNow || bulkPartyIds.length === 0}
                  >
                    {sendingNow ? (
                      <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    ) : (
                      <Send className="w-4 h-4 mr-2" />
                    )}
                    Send Poster via WhatsApp ({bulkPartyIds.length} Selected)
                  </Button>
                ) : (
                  <Button
                    className="w-full h-12 text-sm font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md"
                    onClick={() => void handleQuickSendSingle()}
                    disabled={sendingNow}
                  >
                    {sendingNow ? (
                      <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    ) : (
                      <Send className="w-4 h-4 mr-2" />
                    )}
                    {waState.status === 'CONNECTED'
                      ? 'Send Poster via WhatsApp'
                      : 'Open WhatsApp Web (wa.me)'}
                  </Button>
                )}

                <Button
                  variant="outline"
                  className="w-full h-10 text-xs font-bold"
                  onClick={() => void handleOpenInBroadcaster()}
                >
                  <Megaphone className="w-4 h-4 mr-1.5" />
                  Load Poster into Full Custom &amp; Bulk Broadcaster →
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Saved Templates Drawer */}
          {savedDesigns.length > 0 && (
            <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
              <div className="text-xs font-extrabold text-foreground flex items-center gap-2">
                <Layers className="w-4 h-4 text-primary" /> Saved Custom Poster Designs (
                {savedDesigns.length})
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
                {savedDesigns.map((sd) => (
                  <div
                    key={sd.design_id}
                    className="rounded-xl border border-border bg-muted/30 p-2 space-y-2"
                  >
                    {sd.thumbnail_data_url && (
                      <img
                        src={sd.thumbnail_data_url}
                        alt={sd.name}
                        className="w-full h-24 object-cover rounded-lg border border-border"
                      />
                    )}
                    <div className="text-[11px] font-bold truncate text-foreground">
                      {sd.name}
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            const parsed = JSON.parse(sd.design_json);
                            setPosterDesign((p) => ({ ...p, ...parsed }));
                            setActiveTab('studio');
                            showToast('info', `Loaded "${sd.name}"`);
                          } catch {
                            showToast('error', 'Corrupted saved template JSON');
                          }
                        }}
                        className="text-[11px] font-bold text-primary hover:underline flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" /> Load
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await window.api.deleteMarketingSavedDesign(sd.design_id);
                          void loadSavedDesigns();
                        }}
                        className="text-rose-500 hover:text-rose-600 p-1"
                        title="Delete saved design"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Scoped Poster Sent & Export History */}
          <ScopedHistoryLogsPanel
            title="Poster Studio Send & Export History"
            subtitle="Scoped strictly to Promotional Posters dispatched on WhatsApp & PNG/Clipboard exports."
            messageTypes={['PROMO_POSTER', 'POSTER_EXPORT']}
            typeLabels={{
              PROMO_POSTER: 'WhatsApp Poster',
              POSTER_EXPORT: 'PNG / Clipboard Export',
            }}
          />
        </div>
      )}
    </div>
  );
};
