import React, { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  ChevronRight,
  Copy,
  DollarSign,
  Eye,
  Globe,
  Grid,
  Moon,
  Pencil,
  RotateCcw,
  ScanFace,
  Send,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import {
  useIsConnectionRestored,
  useTonAddress,
  useTonConnectModal,
  useTonConnectUI,
  useTonWallet,
} from '@tonconnect/ui-react';
import { CURRENCY_ORDER, CURRENCY_RATES } from '../data/assets';
import { WalletSettings } from '../types/wallet';
import { copyTextToClipboard, triggerHaptic } from '../utils/telegram';

interface ProfileScreenProps {
  username: string;
  handle: string;
  photoUrl?: string;
  isTelegramUser?: boolean;
  isTelegramSynced?: boolean;
  telegramBotUsername?: string;
  referralCode?: string;
  settings: WalletSettings;
  onUpdateSettings: (partial: Partial<WalletSettings>) => void;
  onUpdateProfile?: (username: string, handle: string) => void;
  onResetWallet: () => void;
  onOpenAdmin?: () => void;
}

const LANGUAGES = ['English', 'Spanish', 'Russian', 'Portuguese'];
const CURRENCIES = CURRENCY_ORDER;

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}> = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-[28px] w-[50px] shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2393F8] ${
      checked ? 'bg-[#2393F8]' : 'bg-[#D1D5DB] dark:bg-white/20'
    }`}
  >
    <span
      className={`pointer-events-none inline-block h-[24px] w-[24px] transform rounded-full bg-white shadow-sm transition duration-200 ease-in-out ${
        checked ? 'translate-x-[22px]' : 'translate-x-0'
      }`}
    />
  </button>
);

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  username,
  handle,
  photoUrl,
  isTelegramUser = false,
  isTelegramSynced = false,
  telegramBotUsername,
  referralCode,
  settings,
  onUpdateSettings,
  onUpdateProfile,
  onResetWallet,
  onOpenAdmin,
}) => {
  const [showCurrencyMenu, setShowCurrencyMenu] = useState(false);
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinDraft, setPinDraft] = useState(settings.pinCode || '1234');
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [nameDraft, setNameDraft] = useState(username);
  const [handleDraft, setHandleDraft] = useState(handle.replace(/^@/, ''));
  const [copiedTonAddress, setCopiedTonAddress] = useState(false);
  const [tonConnectError, setTonConnectError] = useState('');

  const [tonConnectUI, setTonConnectOptions] = useTonConnectUI();
  const { open: openTonConnectModal } = useTonConnectModal();
  const tonWallet = useTonWallet();
  const tonAddress = useTonAddress(true);
  const isTonRestored = useIsConnectionRestored();

  useEffect(() => {
    if (!isTelegramUser || !telegramBotUsername) return;
    const cleanBot = telegramBotUsername.replace(/^@/, '').trim();
    if (!cleanBot) return;
    setTonConnectOptions({
      actionsConfiguration: {
        twaReturnUrl: `https://t.me/${cleanBot}`,
      },
    });
  }, [isTelegramUser, setTonConnectOptions, telegramBotUsername]);

  const activeTheme: 'light' | 'dark' = settings.theme === 'dark' ? 'dark' : 'light';
  const displayName = username.trim() || 'Telegram User';
  const displayHandle = handle.trim()
    ? handle.trim().startsWith('@')
      ? handle.trim()
      : `@${handle.trim()}`
    : '@user';

  const handleTogglePin = (enabled: boolean) => {
    if (enabled) {
      setPinDraft(settings.pinCode || '1234');
      setShowPinModal(true);
    } else {
      onUpdateSettings({ transactionPin: false });
    }
  };

  const handleSelectTheme = (nextTheme: 'light' | 'dark') => {
    if (nextTheme === activeTheme) return;
    triggerHaptic('light');
    onUpdateSettings({ theme: nextTheme });
  };

  const handleOpenEditProfile = () => {
    setNameDraft(displayName);
    setHandleDraft(displayHandle.replace(/^@/, ''));
    setShowEditProfile(true);
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nameDraft.trim().slice(0, 64);
    const cleanHandle = handleDraft.trim().replace(/^@+/, '').replace(/\s+/g, '').slice(0, 62);
    if (!cleanName || !cleanHandle) return;
    onUpdateProfile?.(cleanName, `@${cleanHandle}`);
    setShowEditProfile(false);
  };

  const connectedWalletName = tonWallet
    ? ('name' in tonWallet && typeof tonWallet.name === 'string' && tonWallet.name) ||
      tonWallet.device?.appName ||
      'TON Wallet'
    : '';
  const connectedWalletIcon =
    tonWallet && 'imageUrl' in tonWallet && typeof tonWallet.imageUrl === 'string'
      ? tonWallet.imageUrl
      : '';
  const connectedChainLabel =
    tonWallet?.account.chain === '-3' ? 'Testnet' : 'Mainnet';
  const shortTonAddress =
    tonAddress && tonAddress.length > 14
      ? `${tonAddress.slice(0, 6)}...${tonAddress.slice(-4)}`
      : tonAddress;

  const handleOpenTonConnect = async () => {
    setTonConnectError('');
    triggerHaptic('light');
    try {
      await openTonConnectModal();
    } catch {
      setTonConnectError('Could not open wallet selector. Please try again.');
    }
  };

  const handleDisconnectTonWallet = async () => {
    setTonConnectError('');
    triggerHaptic('medium');
    try {
      await tonConnectUI.disconnect();
    } catch {
      setTonConnectError('Failed to disconnect wallet.');
    }
  };

  const handleSwitchTonWallet = async () => {
    setTonConnectError('');
    triggerHaptic('light');
    try {
      await tonConnectUI.disconnect();
      await openTonConnectModal();
    } catch {
      setTonConnectError('Could not switch wallet. Please try again.');
    }
  };

  const handleCopyTonAddress = async () => {
    if (!tonAddress) return;
    const ok = await copyTextToClipboard(tonAddress);
    triggerHaptic(ok ? 'success' : 'warning');
    if (ok) {
      setCopiedTonAddress(true);
      window.setTimeout(() => setCopiedTonAddress(false), 1800);
    }
  };

  return (
    <div className="space-y-5 pb-24">
      {/* User Identity Card */}
      <section className="relative bg-white dark:bg-[#151B26] rounded-[22px] p-6 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] flex flex-col items-center text-center">
        {onUpdateProfile && !isTelegramUser && (
          <button
            type="button"
            onClick={handleOpenEditProfile}
            className="absolute top-4 right-4 h-8 px-2.5 rounded-full bg-[#F3F4F6] dark:bg-white/[0.08] hover:bg-[#E5E7EB] dark:hover:bg-white/[0.14] text-[#4B5563] dark:text-slate-300 text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
            aria-label="Edit profile"
          >
            <Pencil className="w-3 h-3" />
            <span>Edit</span>
          </button>
        )}

        {photoUrl ? (
          <img
            src={photoUrl}
            alt={displayName}
            referrerPolicy="no-referrer"
            className="w-[62px] h-[62px] rounded-full object-cover border border-black/[0.06] dark:border-white/[0.1]"
          />
        ) : (
          <div className="w-[62px] h-[62px] rounded-full bg-[#2393F8] text-white text-[26px] font-semibold flex items-center justify-center uppercase">
            {displayName.charAt(0)}
          </div>
        )}
        <h2 className="mt-3 font-display text-[20px] font-bold text-[#111827] dark:text-slate-100">
          {displayName}
        </h2>
        <p className="text-[14px] font-medium text-[#2393F8] dark:text-[#4CA8FA] mt-0.5">
          {displayHandle}
        </p>
      </section>

      {/* 3rd-Party Wallet (TON Connect) */}
      <section className="space-y-2">
        <h3 className="px-1 text-[13px] font-medium text-[#6B7280] dark:text-slate-400">
          3rd-party wallet
        </h3>
        <div className="bg-white dark:bg-[#151B26] rounded-[20px] shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] divide-y divide-black/[0.05] dark:divide-white/[0.06] overflow-hidden">
          {tonWallet && tonAddress ? (
            <>
              <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {connectedWalletIcon ? (
                    <img
                      src={connectedWalletIcon}
                      alt={connectedWalletName}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-xl object-cover border border-black/[0.06] dark:border-white/[0.1] shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-xl bg-[#E8F6FF] dark:bg-[#0098EA]/15 text-[#0098EA] dark:text-[#38BDF8] flex items-center justify-center shrink-0">
                      <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none">
                        <path
                          d="M6.4 5.5H17.6C19.1 5.5 20.1 7.1 19.3 8.4L12.9 19.3C12.5 20 11.5 20 11.1 19.3L4.7 8.4C3.9 7.1 4.9 5.5 6.4 5.5Z"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinejoin="round"
                        />
                        <path d="M12 5.5V19.6" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                      </svg>
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-[15.5px] font-semibold text-[#111827] dark:text-slate-100 truncate">
                      {connectedWalletName}
                    </div>
                    <div className="text-[12.5px] text-[#6B7280] dark:text-slate-400 flex items-center gap-1.5">
                      <span>{connectedChainLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{shortTonAddress}</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleDisconnectTonWallet()}
                  className="h-9 px-3 rounded-xl bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 text-[12.5px] font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                >
                  Disconnect
                </button>
              </div>

              <div className="px-4 py-3 flex items-center justify-between gap-2 bg-[#F8FAFC]/70 dark:bg-[#10151F]">
                <span className="font-mono text-[12px] text-[#4B5563] dark:text-slate-300 truncate">
                  {tonAddress}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopyTonAddress()}
                    className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#1C2434] hover:bg-slate-50 dark:hover:bg-[#242E42] border border-black/[0.06] dark:border-white/[0.08] text-[12px] font-medium text-[#111827] dark:text-slate-100 inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {copiedTonAddress ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#6B7280] dark:text-slate-400" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSwitchTonWallet()}
                    className="h-8 px-2.5 rounded-lg bg-[#EBF5FF] dark:bg-[#2393F8]/15 hover:bg-[#DBEAFE] dark:hover:bg-[#2393F8]/25 text-[#2393F8] dark:text-[#60B4FF] text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Switch
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#E8F6FF] dark:bg-[#0098EA]/15 text-[#0098EA] dark:text-[#38BDF8] flex items-center justify-center shrink-0">
                  <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none">
                    <path
                      d="M6.4 5.5H17.6C19.1 5.5 20.1 7.1 19.3 8.4L12.9 19.3C12.5 20 11.5 20 11.1 19.3L4.7 8.4C3.9 7.1 4.9 5.5 6.4 5.5Z"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinejoin="round"
                    />
                    <path d="M12 5.5V19.6" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                  </svg>
                </div>
                <div className="min-w-0">
                  <div className="text-[15.5px] font-medium text-[#111827] dark:text-slate-100">
                    TON Connect
                  </div>
                  <div className="text-[12.5px] text-[#6B7280] dark:text-slate-400 truncate">
                    {isTonRestored
                      ? 'Link Tonkeeper, MyTonWallet, or Wallet'
                      : 'Checking saved connection...'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleOpenTonConnect()}
                disabled={!isTonRestored}
                className="h-10 px-4 rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] disabled:bg-[#E5E7EB] dark:disabled:bg-white/10 disabled:text-[#9CA3AF] dark:disabled:text-slate-500 active:scale-[0.98] text-white text-[13.5px] font-semibold transition-all cursor-pointer shrink-0 whitespace-nowrap"
              >
                Connect
              </button>
            </div>
          )}
        </div>
        {tonConnectError && (
          <p className="px-1 text-[12px] font-medium text-rose-600 dark:text-rose-400">
            {tonConnectError}
          </p>
        )}
      </section>

      {/* Appearance Group (Light / Dark Mode) */}
      <section className="space-y-2">
        <h3 className="px-1 text-[13px] font-medium text-[#6B7280] dark:text-slate-400">
          Appearance
        </h3>
        <div className="bg-white dark:bg-[#151B26] rounded-[20px] shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF] flex items-center justify-center shrink-0">
              {activeTheme === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <div className="text-[15.5px] font-medium text-[#111827] dark:text-slate-100">
                Theme
              </div>
              <div className="text-[12px] text-[#6B7280] dark:text-slate-400">
                {activeTheme === 'dark' ? 'Dark mode active' : 'Light mode active'}
              </div>
            </div>
          </div>

          <div
            role="radiogroup"
            aria-label="Theme mode"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6] dark:bg-[#0D121B] border border-black/[0.04] dark:border-white/[0.06] shrink-0"
          >
            <button
              type="button"
              role="radio"
              aria-checked={activeTheme === 'light'}
              onClick={() => handleSelectTheme('light')}
              className={`h-8 px-3 rounded-lg text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                activeTheme === 'light'
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-slate-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>Light</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={activeTheme === 'dark'}
              onClick={() => handleSelectTheme('dark')}
              className={`h-8 px-3 rounded-lg text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                activeTheme === 'dark'
                  ? 'bg-[#2393F8] text-white shadow-xs'
                  : 'text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-slate-200'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span>Dark</span>
            </button>
          </div>
        </div>
      </section>

      {/* Wallet Group */}
      <section className="space-y-2">
        <h3 className="px-1 text-[13px] font-medium text-[#6B7280] dark:text-slate-400">
          Wallet
        </h3>
        <div className="bg-white dark:bg-[#151B26] rounded-[20px] shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] divide-y divide-black/[0.05] dark:divide-white/[0.06] overflow-hidden">
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowCurrencyMenu((v) => !v);
                setShowLangMenu(false);
              }}
              className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF] flex items-center justify-center">
                  <DollarSign className="w-4 h-4" />
                </div>
                <span className="text-[15.5px] font-medium text-[#111827] dark:text-slate-100">
                  Currency
                </span>
              </div>
              <div className="flex items-center gap-1 text-[14.5px] text-[#6B7280] dark:text-slate-400">
                <span>{settings.currency}</span>
                <ChevronRight className="w-4 h-4" />
              </div>
            </button>
            {showCurrencyMenu && (
              <div className="px-4 py-3 grid grid-cols-3 sm:grid-cols-4 gap-2 bg-[#F8FAFC] dark:bg-[#10151F] border-t border-black/[0.04] dark:border-white/[0.06]">
                {CURRENCIES.map((cur) => {
                  const isActive = settings.currency === cur;
                  return (
                    <button
                      key={cur}
                      type="button"
                      onClick={() => {
                        onUpdateSettings({ currency: cur });
                        setShowCurrencyMenu(false);
                      }}
                      className={`h-9 px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center justify-between gap-1 ${
                        isActive
                          ? 'bg-[#2393F8] text-white'
                          : 'bg-white dark:bg-[#1B2230] text-[#111827] dark:text-slate-200 border border-black/[0.06] dark:border-white/[0.08] hover:bg-slate-50 dark:hover:bg-[#242E42]'
                      }`}
                    >
                      <span>{cur}</span>
                      <span className={isActive ? 'text-white/85' : 'text-[#6B7280] dark:text-slate-400'}>
                        {CURRENCY_RATES[cur].symbol}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="px-4 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#F3E8FF] dark:bg-purple-500/15 text-[#7C3AED] dark:text-purple-400 flex items-center justify-center">
                <Eye className="w-4 h-4" />
              </div>
              <span className="text-[15.5px] font-medium text-[#111827] dark:text-slate-100">
                Hide balances
              </span>
            </div>
            <ToggleSwitch
              checked={settings.hideBalances}
              onChange={(val) => onUpdateSettings({ hideBalances: val })}
              label="Hide balances"
            />
          </div>

          <div>
            <button
              type="button"
              onClick={() => {
                setShowLangMenu((v) => !v);
                setShowCurrencyMenu(false);
              }}
              className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#E0F2FE] dark:bg-sky-500/15 text-[#0284C7] dark:text-sky-400 flex items-center justify-center">
                  <Globe className="w-4 h-4" />
                </div>
                <span className="text-[15.5px] font-medium text-[#111827] dark:text-slate-100">
                  Language
                </span>
              </div>
              <div className="flex items-center gap-1 text-[14.5px] text-[#6B7280] dark:text-slate-400">
                <span>{settings.language}</span>
                <ChevronRight className="w-4 h-4" />
              </div>
            </button>
            {showLangMenu && (
              <div className="px-4 pb-3 pt-1 flex flex-wrap gap-2 bg-[#F8FAFC] dark:bg-[#10151F] border-t border-black/[0.04] dark:border-white/[0.06]">
                {LANGUAGES.map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => {
                      onUpdateSettings({ language: lang });
                      setShowLangMenu(false);
                    }}
                    className={`px-3 h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      settings.language === lang
                        ? 'bg-[#2393F8] text-white'
                        : 'bg-white dark:bg-[#1B2230] text-[#111827] dark:text-slate-200 border border-black/[0.06] dark:border-white/[0.08]'
                    }`}
                  >
                    {lang}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Security Group */}
      <section className="space-y-2">
        <h3 className="px-1 text-[13px] font-medium text-[#6B7280] dark:text-slate-400">
          Security
        </h3>
        <div className="bg-white dark:bg-[#151B26] rounded-[20px] shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] divide-y divide-black/[0.05] dark:divide-white/[0.06]">
          <div className="px-4 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#DCFCE7] dark:bg-emerald-500/15 text-[#16A34A] dark:text-emerald-400 flex items-center justify-center">
                <ScanFace className="w-4 h-4" />
              </div>
              <span className="text-[15.5px] font-medium text-[#111827] dark:text-slate-100">
                Face ID
              </span>
            </div>
            <ToggleSwitch
              checked={settings.faceId}
              onChange={(val) => onUpdateSettings({ faceId: val })}
              label="Face ID"
            />
          </div>

          <div className="px-4 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#E0F2FE] dark:bg-sky-500/15 text-[#0284C7] dark:text-sky-400 flex items-center justify-center">
                <Grid className="w-4 h-4" />
              </div>
              <div>
                <div className="text-[15.5px] font-medium text-[#111827] dark:text-slate-100">
                  Transaction PIN
                </div>
                {settings.transactionPin && (
                  <div className="text-[12px] text-[#6B7280] dark:text-slate-400">
                    Active on transfers
                  </div>
                )}
              </div>
            </div>
            <ToggleSwitch
              checked={settings.transactionPin}
              onChange={handleTogglePin}
              label="Transaction PIN"
            />
          </div>
        </div>
      </section>

      {/* Notifications Group */}
      <section className="space-y-2">
        <h3 className="px-1 text-[13px] font-medium text-[#6B7280] dark:text-slate-400">
          Notifications
        </h3>
        <div className="bg-white dark:bg-[#151B26] rounded-[20px] shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07]">
          <div className="px-4 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#FEF3C7] dark:bg-amber-500/15 text-[#D97706] dark:text-amber-400 flex items-center justify-center">
                <Bell className="w-4 h-4" />
              </div>
              <span className="text-[15.5px] font-medium text-[#111827] dark:text-slate-100">
                Push notifications
              </span>
            </div>
            <ToggleSwitch
              checked={settings.pushNotifications}
              onChange={(val) => onUpdateSettings({ pushNotifications: val })}
              label="Push notifications"
            />
          </div>
        </div>
      </section>

      {/* Telegram & Referrals Group */}
      {isTelegramUser && (
        <section className="space-y-2">
          <h3 className="px-1 text-[13px] font-medium text-[#6B7280] dark:text-slate-400">
            Telegram &amp; Referrals
          </h3>
          <div className="bg-white dark:bg-[#151B26] rounded-[20px] shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF] flex items-center justify-center shrink-0">
                <Send className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[15px] font-medium text-[#111827] dark:text-slate-100 truncate">
                  Telegram · {displayHandle}
                </div>
                <div className="text-[12px] text-[#6B7280] dark:text-slate-400 truncate">
                  {isTelegramSynced
                    ? `Live sync via @${telegramBotUsername || 'walletwebapp_bot'} · ${referralCode || ''}`
                    : referralCode
                    ? `Referral code: ${referralCode}`
                    : 'Telegram Mini App connected'}
                </div>
              </div>
            </div>

            <span
              className={`h-7 px-2.5 rounded-full text-[11.5px] font-semibold inline-flex items-center shrink-0 ${
                isTelegramSynced
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                  : 'bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF]'
              }`}
            >
              {isTelegramSynced ? 'Connected' : 'Telegram'}
            </span>
          </div>
        </section>
      )}

      {/* Admin Access */}
      {onOpenAdmin && (
        <section className="space-y-2">
          <h3 className="px-1 text-[13px] font-medium text-[#6B7280] dark:text-slate-400">
            Administration
          </h3>
          <div className="bg-white dark:bg-[#151B26] rounded-[20px] shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] overflow-hidden">
            <button
              type="button"
              onClick={onOpenAdmin}
              className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF] flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-[15.5px] font-medium text-[#111827] dark:text-slate-100">
                    Admin Panel
                  </div>
                  <div className="text-[12px] text-[#6B7280] dark:text-slate-400">
                    Edit user referrals &amp; leaderboard counts
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[#9CA3AF] dark:text-slate-500" />
            </button>
          </div>
        </section>
      )}

      {/* Replay Welcome */}
      <div className="pt-2 flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={onResetWallet}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white dark:bg-[#151B26] hover:bg-slate-50 dark:hover:bg-[#1C2434] border border-black/[0.06] dark:border-white/[0.08] text-[13px] font-medium text-[#6B7280] dark:text-slate-300 hover:text-[#111827] dark:hover:text-white transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Replay welcome screen</span>
        </button>
        <p className="text-[13px] text-[#9CA3AF] dark:text-slate-500">
          AI Wallet · Telegram Mini App
        </p>
      </div>

      {/* Transaction PIN Setup Modal */}
      {showPinModal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 dark:bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setShowPinModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#151B26] border border-transparent dark:border-white/[0.08] rounded-3xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#111827] dark:text-slate-100">
                Set 4-digit PIN
              </h3>
              <button
                type="button"
                onClick={() => setShowPinModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-white/[0.08] flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-[#6B7280] dark:text-slate-400">
              You will be asked for this PIN before confirming outgoing transfers.
            </p>
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={pinDraft}
              onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, ''))}
              className="w-full h-12 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-[#F8FAFC] dark:bg-[#0D121B] text-[#111827] dark:text-slate-100 text-center tracking-[0.5em] text-xl font-mono focus:outline-none focus:ring-2 focus:ring-[#2393F8]"
            />
            <button
              type="button"
              disabled={pinDraft.length !== 4}
              onClick={() => {
                onUpdateSettings({ transactionPin: true, pinCode: pinDraft });
                setShowPinModal(false);
              }}
              className="w-full h-11 rounded-xl bg-[#2393F8] disabled:bg-slate-200 dark:disabled:bg-white/10 text-white font-semibold text-sm cursor-pointer"
            >
              Enable Transaction PIN
            </button>
          </div>
        </div>
      )}

      {/* Edit Profile Modal */}
      {showEditProfile && (
        <div
          className="fixed inset-0 z-50 bg-black/40 dark:bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setShowEditProfile(false)}
        >
          <form
            onSubmit={handleSaveProfile}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#151B26] border border-transparent dark:border-white/[0.08] rounded-3xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#111827] dark:text-slate-100">
                Edit profile
              </h3>
              <button
                type="button"
                onClick={() => setShowEditProfile(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-white/[0.08] flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
                aria-label="Close edit profile"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label
                htmlFor="edit-profile-name"
                className="block text-xs font-medium text-[#6B7280] dark:text-slate-400 mb-1"
              >
                Name
              </label>
              <input
                id="edit-profile-name"
                type="text"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-[#F8FAFC] dark:bg-[#0D121B] text-sm font-medium text-[#111827] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2393F8]"
              />
            </div>

            <div>
              <label
                htmlFor="edit-profile-handle"
                className="block text-xs font-medium text-[#6B7280] dark:text-slate-400 mb-1"
              >
                Username
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-3.5 text-sm font-medium text-[#6B7280] dark:text-slate-400">
                  @
                </span>
                <input
                  id="edit-profile-handle"
                  type="text"
                  value={handleDraft}
                  onChange={(e) =>
                    setHandleDraft(e.target.value.replace(/^@+/, '').replace(/\s+/g, ''))
                  }
                  className="w-full h-11 pl-8 pr-3.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-[#F8FAFC] dark:bg-[#0D121B] text-sm font-medium text-[#111827] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2393F8]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={!nameDraft.trim() || !handleDraft.trim()}
              className="w-full h-11 rounded-xl bg-[#2393F8] disabled:bg-slate-200 dark:disabled:bg-white/10 text-white font-semibold text-sm cursor-pointer"
            >
              Save profile
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
