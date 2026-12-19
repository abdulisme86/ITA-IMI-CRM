import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  BellOff,
  Check,
  Clock,
  Lightbulb,
  MapPin,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  api,
  type AssistantMapCommand,
  type AssistantPendingAction,
  type CrmAlertCategory,
  type CrmAlertItem,
  type CrmAlertsResponse,
} from '../api';
import { findNavMeta, type NavRouteId } from '../navigation';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  provenanceNote?: string;
  mapCommands?: AssistantMapCommand[];
  pendingActions?: AssistantPendingAction[];
  isError?: boolean;
}

interface GlobalAiAssistantProps {
  token: string;
  activeRoute: NavRouteId;
  selectedCompany?: { id: string; name: string } | null;
  canWriteCrm: boolean;
  open: boolean;
  onOpenChange: (next: boolean) => void;
  activeTab: 'chat' | 'alerts';
  onTabChange: (tab: 'chat' | 'alerts') => void;
  crmAlerts: CrmAlertsResponse | null;
  alertsLoading: boolean;
  onRefreshAlerts: () => void;
  onNavigateRoute: (route: NavRouteId) => void;
  onApplyMapCommand: (cmd: AssistantMapCommand) => void;
  onActionApproved: (message: string) => void;
}

const STARTER_PROMPTS = [
  'Cek alarm follow-up, pipeline & opportunity hari ini',
  'Beri saran prioritas untuk menggerakkan opportunity aktif',
  'Ringkas status pasar industri & CRM kami saat ini',
  'Show nickel or mining facilities on the map',
];

const CATEGORY_LABELS: Record<'all' | CrmAlertCategory, string> = {
  all: 'Semua',
  follow_up: 'Follow-up',
  pipeline: 'Pipeline',
  opportunity: 'Opportunity',
  account: 'Akun',
};

const SOUND_PREF_KEY = 'ita_imi_alarm_sound_enabled';

function playSoftAlarmChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.setValueAtTime(880, now + 0.14);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.46);
  } catch {
    // ignore browser audio restriction
  }
}

function renderSafeInlineBold(line: string) {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function SafeMessageText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-xs leading-relaxed">
      {lines.map((raw, i) => {
        const line = raw.trim();
        if (!line) return <div key={i} className="h-1" />;
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={i} className="flex gap-1.5">
              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-slate-400" />
              <p className="min-w-0">{renderSafeInlineBold(line.slice(2))}</p>
            </div>
          );
        }
        return <p key={i}>{renderSafeInlineBold(line)}</p>;
      })}
    </div>
  );
}

export function GlobalAiAssistant({
  token,
  activeRoute,
  selectedCompany,
  canWriteCrm,
  open,
  onOpenChange,
  activeTab,
  onTabChange,
  crmAlerts,
  alertsLoading,
  onRefreshAlerts,
  onNavigateRoute,
  onApplyMapCommand,
  onActionApproved,
}: GlobalAiAssistantProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [resolvedActions, setResolvedActions] = useState<Record<string, 'approved' | 'dismissed'>>({});
  const [executingId, setExecutingId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<'all' | CrmAlertCategory>('all');
  const [updatingAlertKey, setUpdatingAlertKey] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SOUND_PREF_KEY) === '1';
    } catch {
      return false;
    }
  });
  const prevCriticalRef = useRef<number>(0);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const { itemLabel } = findNavMeta(activeRoute);

  const criticalCount = crmAlerts?.summary.critical ?? 0;
  const warningCount = crmAlerts?.summary.warning ?? 0;
  const infoCount = crmAlerts?.summary.info ?? 0;
  const urgentCount = criticalCount + warningCount;
  const totalCount = crmAlerts?.summary.total ?? 0;

  useEffect(() => {
    if (soundEnabled && criticalCount > prevCriticalRef.current) {
      playSoftAlarmChime();
    }
    prevCriticalRef.current = criticalCount;
  }, [criticalCount, soundEnabled]);

  useEffect(() => {
    if (open && activeTab === 'chat') {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, open, activeTab, sending]);

  const filteredAlerts = useMemo(() => {
    const list = crmAlerts?.alerts ?? [];
    if (categoryFilter === 'all') return list;
    return list.filter((a) => a.category === categoryFilter);
  }, [crmAlerts, categoryFilter]);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SOUND_PREF_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      if (next) playSoftAlarmChime();
      return next;
    });
  };

  const sendMessage = async (textToSend?: string) => {
    const content = (textToSend ?? input).trim();
    if (!content || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: content,
    };
    const nextHistory = [...messages, userMsg]
      .filter((m) => !m.isError)
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    if (!textToSend) setInput('');
    setSending(true);

    try {
      const res = await api.assistantChat(token, {
        message: content,
        history: nextHistory,
        context: {
          activeRoute,
          selectedCompanyId: selectedCompany?.id,
          selectedCompanyName: selectedCompany?.name,
        },
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          provenanceNote: res.provenance_note,
          mapCommands: res.map_commands,
          pendingActions: res.pending_actions,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Unable to reach AI Business Assistant.',
          isError: true,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleApprove = async (action: AssistantPendingAction) => {
    setExecutingId(action.id);
    try {
      const result = await api.assistantExecuteAction(token, action);
      setResolvedActions((prev) => ({ ...prev, [action.id]: 'approved' }));
      onActionApproved(result.message);
      onRefreshAlerts();
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Failed to execute approved action.',
          isError: true,
        },
      ]);
    } finally {
      setExecutingId(null);
    }
  };

  const handleAlertState = async (
    alert: CrmAlertItem,
    state: 'snoozed' | 'dismissed',
    snoozeDays = 1
  ) => {
    setUpdatingAlertKey(alert.alert_key);
    try {
      await api.setCrmAlertState(token, {
        alert_key: alert.alert_key,
        state,
        snooze_days: snoozeDays,
      });
      onRefreshAlerts();
    } catch {
      // keep existing state on error
    } finally {
      setUpdatingAlertKey(null);
    }
  };

  const handleAskAboutAlert = (alert: CrmAlertItem) => {
    onTabChange('chat');
    void sendMessage(alert.ask_prompt);
  };

  return (
    <>
      {/* Floating launcher button (single global entry point, never a sidebar module) */}
      {!open && (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          aria-label="Open AI Business Assistant"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full border border-slate-800 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg transition-transform hover:scale-[1.02] hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 print:hidden"
        >
          {urgentCount > 0 ? (
            <Bell className={`h-4 w-4 ${criticalCount > 0 ? 'text-rose-300' : 'text-amber-300'}`} />
          ) : (
            <MessageSquare className="h-4 w-4" />
          )}
          <span>AI Assistant</span>
          {urgentCount > 0 && (
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums text-white ${
                criticalCount > 0 ? 'bg-rose-600' : 'bg-amber-600'
              }`}
            >
              {urgentCount}
            </span>
          )}
        </button>
      )}

      {/* Expandable right-side drawer */}
      {open && (
        <aside
          aria-label="AI Business Assistant"
          className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-slate-200 bg-white shadow-2xl sm:w-[430px] print:hidden"
        >
          {/* Header */}
          <div className="border-b border-slate-200 px-4 pt-3.5 pb-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-emerald-700 shrink-0" />
                  <h2 className="text-sm font-bold text-slate-900">AI Business Assistant</h2>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-slate-500">
                  Context: {itemLabel}
                  {selectedCompany ? ` · ${selectedCompany.name}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={toggleSound}
                  title={soundEnabled ? 'Matikan suara alarm kritis' : 'Aktifkan suara alarm kritis'}
                  aria-label="Toggle alarm chime"
                  className={`rounded-md p-1.5 transition-colors ${
                    soundEnabled
                      ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                  }`}
                >
                  {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  aria-label="Close AI Business Assistant"
                  className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Clean 2-tab switcher */}
            <div className="mt-3 flex gap-4">
              <button
                type="button"
                onClick={() => onTabChange('chat')}
                className={`border-b-2 pb-2.5 text-xs font-semibold transition-colors ${
                  activeTab === 'chat'
                    ? 'border-emerald-700 text-emerald-800'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                Chat Assistant
              </button>
              <button
                type="button"
                onClick={() => onTabChange('alerts')}
                className={`inline-flex items-center gap-1.5 border-b-2 pb-2.5 text-xs font-semibold transition-colors ${
                  activeTab === 'alerts'
                    ? 'border-emerald-700 text-emerald-800'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <span>Alarm &amp; Saran</span>
                {totalCount > 0 && (
                  <span
                    className={`rounded-sm px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${
                      criticalCount > 0
                        ? 'bg-rose-600 text-white'
                        : warningCount > 0
                          ? 'bg-amber-600 text-white'
                          : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {totalCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* ALERTS & SUGGESTIONS TAB */}
          {activeTab === 'alerts' && (
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
              {/* Summary Strip */}
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-md border border-rose-200 bg-rose-50/70 px-3 py-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-rose-700">
                    Kritis
                  </p>
                  <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-rose-900">
                    {criticalCount}
                  </p>
                </div>
                <div className="rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-700">
                    Perhatian
                  </p>
                  <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-amber-900">
                    {warningCount}
                  </p>
                </div>
                <div className="rounded-md border border-emerald-200 bg-emerald-50/70 px-3 py-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                    Saran
                  </p>
                  <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-emerald-900">
                    {infoCount}
                  </p>
                </div>
              </div>

              {/* Filter & Refresh Row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1">
                  {(['all', 'follow_up', 'pipeline', 'opportunity', 'account'] as const).map(
                    (cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategoryFilter(cat)}
                        className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                          categoryFilter === cat
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                        }`}
                      >
                        {CATEGORY_LABELS[cat]}
                      </button>
                    )
                  )}
                </div>
                <button
                  type="button"
                  onClick={onRefreshAlerts}
                  disabled={alertsLoading}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${alertsLoading ? 'animate-spin' : ''}`} />
                  Cek
                </button>
              </div>

              {/* Alert List */}
              {filteredAlerts.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-8 text-center">
                  <BellOff className="mx-auto h-6 w-6 text-slate-400" />
                  <p className="mt-2 text-xs font-semibold text-slate-800">
                    Tidak ada alarm aktif pada kategori ini
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Tambahkan jadwal follow-up, akun CRM, atau opportunity untuk mengaktifkan pengingat otomatis.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredAlerts.map((alert) => {
                    const isCritical = alert.severity === 'critical';
                    const isWarning = alert.severity === 'warning';
                    return (
                      <div
                        key={alert.alert_key}
                        className={`rounded-lg border border-slate-200 border-l-4 bg-white p-3.5 shadow-sm space-y-2.5 ${
                          isCritical
                            ? 'border-l-rose-600'
                            : isWarning
                              ? 'border-l-amber-500'
                              : 'border-l-emerald-600'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              {isCritical ? (
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                              ) : isWarning ? (
                                <Clock className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                              ) : (
                                <Lightbulb className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                              )}
                              <span
                                className={`text-[10px] font-bold uppercase tracking-wide ${
                                  isCritical
                                    ? 'text-rose-700'
                                    : isWarning
                                      ? 'text-amber-700'
                                      : 'text-emerald-700'
                                }`}
                              >
                                {CATEGORY_LABELS[alert.category]}
                                {alert.due_date ? ` · ${alert.due_date}` : ''}
                              </span>
                            </div>
                            <p className="mt-1 text-xs font-semibold leading-snug text-slate-900">
                              {alert.title}
                            </p>
                          </div>
                        </div>

                        <p className="text-[11px] leading-relaxed text-slate-600">
                          {alert.description}
                        </p>

                        <div className="rounded-md bg-slate-50 px-2.5 py-2 text-[11px] leading-relaxed text-slate-700">
                          <span className="font-semibold text-slate-900">Saran: </span>
                          {alert.recommended_action}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={() => handleAskAboutAlert(alert)}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-800 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-900"
                          >
                            <Sparkles className="h-3 w-3" />
                            Tanya AI
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onNavigateRoute(alert.target_route as NavRouteId);
                              onOpenChange(false);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Buka
                            <ArrowUpRight className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={updatingAlertKey === alert.alert_key}
                            onClick={() => void handleAlertState(alert, 'snoozed', 1)}
                            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                          >
                            Tunda 1h
                          </button>
                          <button
                            type="button"
                            disabled={updatingAlertKey === alert.alert_key}
                            onClick={() => void handleAlertState(alert, 'dismissed')}
                            className="rounded-md px-2 py-1 text-[11px] font-medium text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
                          >
                            Tutup
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {crmAlerts && crmAlerts.summary.snoozed_or_dismissed > 0 && (
                <p className="text-center text-[10px] text-slate-400">
                  {crmAlerts.summary.snoozed_or_dismissed} pengingat sedang ditunda / ditutup oleh Anda.
                </p>
              )}
            </div>
          )}

          {/* CHAT ASSISTANT TAB */}
          {activeTab === 'chat' && (
            <>
              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
                {messages.length === 0 ? (
                  <div className="space-y-4">
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs leading-relaxed text-emerald-950">
                      Tanyakan apa saja seputar database pasar industri, fasilitas, kontraktor EPC, atau minta pengingat &amp; saran untuk CRM (pipeline, opportunity, dan follow-up). Setiap perubahan CRM wajib Anda setujui sebelum disimpan.
                    </div>

                    {urgentCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onTabChange('alerts')}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-amber-100/70"
                      >
                        <span className="flex items-center gap-2 font-semibold text-amber-900">
                          <Bell className="h-4 w-4 text-amber-700 shrink-0" />
                          Ada {urgentCount} alarm CRM aktif ({criticalCount} kritis, {warningCount} perhatian)
                        </span>
                        <span className="text-[11px] font-semibold text-amber-800 underline shrink-0">
                          Lihat
                        </span>
                      </button>
                    )}

                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-500">Quick prompts</p>
                      {STARTER_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => void sendMessage(prompt)}
                          className="block w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[92%] rounded-lg px-3.5 py-2.5 ${
                          msg.role === 'user'
                            ? 'bg-slate-900 text-white'
                            : msg.isError
                              ? 'border border-rose-200 bg-rose-50 text-rose-800'
                              : 'border border-slate-200 bg-slate-50 text-slate-800'
                        }`}
                      >
                        <SafeMessageText text={msg.text} />

                        {msg.provenanceNote && (
                          <p className="mt-2 border-t border-slate-200/80 pt-1.5 text-[10px] text-slate-500">
                            {msg.provenanceNote}
                          </p>
                        )}
                      </div>

                      {/* Map commands emitted by assistant */}
                      {msg.mapCommands && msg.mapCommands.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {msg.mapCommands.map((cmd, idx) => (
                            <button
                              key={`${msg.id}-map-${idx}`}
                              type="button"
                              onClick={() => onApplyMapCommand(cmd)}
                              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 transition-colors hover:bg-slate-50"
                            >
                              <MapPin className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                              {cmd.label}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Explicit human-in-the-loop CRM approval cards */}
                      {msg.pendingActions && msg.pendingActions.length > 0 && (
                        <div className="mt-2 w-full space-y-2">
                          {msg.pendingActions.map((act) => {
                            const state = resolvedActions[act.id];
                            return (
                              <div
                                key={act.id}
                                className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs space-y-2"
                              >
                                <div className="flex items-start gap-2">
                                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                                  <div className="min-w-0">
                                    <p className="font-semibold text-slate-900">
                                      Approval required · {act.company_name}
                                    </p>
                                    <p className="mt-0.5 text-[11px] text-slate-700">{act.summary}</p>
                                  </div>
                                </div>

                                {state === 'approved' ? (
                                  <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                                    <Check className="h-3.5 w-3.5" />
                                    Approved and saved to CRM
                                  </p>
                                ) : state === 'dismissed' ? (
                                  <p className="text-[11px] text-slate-500">Dismissed — nothing saved.</p>
                                ) : !canWriteCrm ? (
                                  <p className="text-[11px] text-slate-600">
                                    Read-only role: you do not have permission to save CRM changes.
                                  </p>
                                ) : (
                                  <div className="flex items-center gap-2 pt-0.5">
                                    <button
                                      type="button"
                                      disabled={executingId === act.id}
                                      onClick={() => void handleApprove(act)}
                                      className="rounded-md bg-emerald-800 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
                                    >
                                      {executingId === act.id ? 'Saving...' : 'Approve & Save'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setResolvedActions((prev) => ({
                                          ...prev,
                                          [act.id]: 'dismissed',
                                        }))
                                      }
                                      className="rounded-md border border-slate-300 bg-white px-3 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                    >
                                      Dismiss
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))
                )}

                {sending && (
                  <div className="w-fit rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-500">
                    Reviewing workspace records...
                  </div>
                )}
                <div ref={scrollEndRef} />
              </div>

              {/* Composer */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendMessage();
                }}
                className="border-t border-slate-200 bg-white p-3"
              >
                <div className="flex items-end gap-2">
                  <textarea
                    rows={2}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void sendMessage();
                      }
                    }}
                    placeholder="Tanya alarm pipeline, saran opportunity, atau buat follow-up..."
                    className="flex-1 resize-none rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sending || !input.trim()}
                    aria-label="Send message"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-emerald-800 text-white transition-colors hover:bg-emerald-900 disabled:opacity-40"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </div>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMessages([]);
                      setResolvedActions({});
                    }}
                    className="mt-1.5 text-[11px] font-medium text-slate-500 hover:text-slate-800"
                  >
                    Clear conversation
                  </button>
                )}
              </form>
            </>
          )}
        </aside>
      )}
    </>
  );
}
