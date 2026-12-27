import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  Globe2,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  UserPlus,
  Wand2,
} from 'lucide-react';
import type {
  RonaWorkshopCharacterRecord,
  RonaWorkshopCopilotLoreProposal,
  RonaWorkshopCopilotProposal,
  RonaWorkshopPresetSummary,
  RonaWorkshopWorldviewRecord,
} from './rona-sdk';

export interface ConsultMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  proposal?: RonaWorkshopCopilotProposal | null;
  ragSummary?: {
    enabled: boolean;
    totalSelected: number;
    totalTokens: number;
    sources: Array<{ title: string; sourceType: string; score: number }>;
  };
  issueKind?: 'refusal' | 'parse_error' | 'empty' | 'error';
  issueDetail?: string;
  appliedSections?: Record<string, boolean>;
}

interface WorkshopAiConsultTabProps {
  activeChar: RonaWorkshopCharacterRecord;
  worldviews: RonaWorkshopWorldviewRecord[];
  selectedWorldviewId: string;
  onSelectWorldviewId: (id: string) => void;
  presets: RonaWorkshopPresetSummary[];
  selectedPresetId: string;
  onSelectPresetId: (id: string) => void;
  hasUndoSnapshot: boolean;
  onUndo: () => void;
  onApplyFullProposal: (
    proposal: RonaWorkshopCopilotProposal,
    modeOverride?: 'update' | 'create'
  ) => Promise<void>;
  onApplyCharacterPatch: (
    proposal: RonaWorkshopCopilotProposal,
    modeOverride?: 'update' | 'create'
  ) => Promise<void>;
  onApplyWorldviewPatch: (proposal: RonaWorkshopCopilotProposal) => Promise<void>;
  onApplyLoreProposal: (lore: RonaWorkshopCopilotLoreProposal) => Promise<void>;
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

const CONSULT_STORAGE_KEY = 'rona_workshop_ai_consult_v2';

const STARTER_PROMPTS = [
  '새 캐릭터의 성격, 말투, 첫 상황 초안을 함께 기획해 줘',
  '현재 캐릭터의 설정과 말투를 더 입체적으로 다듬어 줘',
  '현재 세계관에 어울리는 장소·세력·규칙 로어북 3개를 제안해 줘',
  '기존 캐릭터·세계관·장기기억과 충돌하는 설정이 있는지 점검해 줘',
];

const LORE_CATEGORY_LABEL: Record<string, string> = {
  world: '세계관',
  character: '인물',
  rule: '규칙',
  item: '아이템',
  event: '사건',
};

function nowTimeCompact(): string {
  return new Date().toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function loadPersistedConsult(): {
  mode: 'update' | 'create';
  messages: ConsultMessage[];
  expandedCardKeys: Record<string, boolean>;
} | null {
  try {
    const raw = window.localStorage.getItem(CONSULT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      mode?: string;
      messages?: ConsultMessage[];
      expandedCardKeys?: Record<string, boolean>;
    };
    if (!parsed || !Array.isArray(parsed.messages)) return null;
    return {
      mode: parsed.mode === 'create' ? 'create' : 'update',
      messages: parsed.messages.filter(
        (m): m is ConsultMessage => Boolean(m && typeof m.id === 'string' && typeof m.text === 'string')
      ),
      expandedCardKeys: parsed.expandedCardKeys || {},
    };
  } catch {
    return null;
  }
}

export const WorkshopAiConsultTab: React.FC<WorkshopAiConsultTabProps> = ({
  activeChar,
  worldviews,
  selectedWorldviewId,
  onSelectWorldviewId,
  presets,
  selectedPresetId,
  onSelectPresetId,
  hasUndoSnapshot,
  onUndo,
  onApplyFullProposal,
  onApplyCharacterPatch,
  onApplyWorldviewPatch,
  onApplyLoreProposal,
  onToast,
}) => {
  const initial = useMemo(() => loadPersistedConsult(), []);
  const [consultMode, setConsultMode] = useState<'update' | 'create'>(
    () => initial?.mode || (activeChar?.name ? 'update' : 'create')
  );
  const [messages, setMessages] = useState<ConsultMessage[]>(() => initial?.messages || []);
  const [expandedCardKeys, setExpandedCardKeys] = useState<Record<string, boolean>>(
    () => initial?.expandedCardKeys || {}
  );
  const [ragEnabled, setRagEnabled] = useState(true);
  const [usePresetForAi, setUsePresetForAi] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        CONSULT_STORAGE_KEY,
        JSON.stringify({
          mode: consultMode,
          messages: messages.slice(-40),
          expandedCardKeys,
        })
      );
    } catch {
      /* ignore storage quota */
    }
  }, [consultMode, messages, expandedCardKeys]);

  useEffect(() => {
    if (!confirmResetOpen) return;
    const t = window.setTimeout(() => setConfirmResetOpen(false), 5000);
    return () => window.clearTimeout(t);
  }, [confirmResetOpen]);

  const latestProposal = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].proposal) return messages[i].proposal!;
    }
    return null;
  }, [messages]);

  const isSectionOpen = (key: string) => expandedCardKeys[key] !== false;
  const toggleSection = (key: string) =>
    setExpandedCardKeys((prev) => ({ ...prev, [key]: prev[key] === false }));

  const markSectionApplied = (msgId: string, key: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? { ...m, appliedSections: { ...(m.appliedSections || {}), [key]: true } }
          : m
      )
    );
  };

  const markAllApplied = (msgId: string, prop: RonaWorkshopCopilotProposal) => {
    const next: Record<string, boolean> = {};
    if (prop.character) next.character = true;
    if (prop.worldview) next.worldview = true;
    for (const l of prop.lorebooks || []) {
      next[`lore:${l.tempId}`] = true;
    }
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId ? { ...m, appliedSections: { ...(m.appliedSections || {}), ...next } } : m
      )
    );
  };

  const runConsultTurn = async (params: {
    userText: string;
    historyBeforeUser: ConsultMessage[];
    baseMessagesWithUser: ConsultMessage[];
    insertAfterUserId?: string;
  }) => {
    const { userText, historyBeforeUser, baseMessagesWithUser, insertAfterUserId } = params;
    if (!userText.trim() || busy) return;

    const consultFn = window.rona?.workshop?.consultCopilot;
    if (!consultFn) {
      onToast('현재 앱 버전에서 AI 상담 기능을 지원하지 않습니다. 앱을 최신 버전으로 업데이트해 주세요.', 'error');
      return;
    }

    let baseProposal: RonaWorkshopCopilotProposal | null = null;
    for (let i = historyBeforeUser.length - 1; i >= 0; i--) {
      if (historyBeforeUser[i].proposal) {
        baseProposal = historyBeforeUser[i].proposal!;
        break;
      }
    }

    setMessages(baseMessagesWithUser);
    setBusy(true);
    try {
      const res = await consultFn({
        userInput: userText.trim(),
        mode: consultMode,
        characterId: activeChar.id,
        character: activeChar,
        worldviewId: selectedWorldviewId || activeChar.worldviewId || undefined,
        presetId: selectedPresetId || undefined,
        usePresetForAi,
        ragEnabled,
        history: historyBeforeUser.slice(-10).map((m) => ({
          id: m.id,
          role: m.role,
          text: m.text,
          createdAt: m.createdAt,
          issueKind: m.issueKind,
        })),
        activeProposal: baseProposal,
      });

      if (res?.aborted) {
        onToast('AI 상담 응답을 중단했습니다.', 'info');
        return;
      }
      if (!res?.ok) {
        const errMsg: ConsultMessage = {
          id: `c-err-${Date.now()}`,
          role: 'assistant',
          text: res?.error || 'AI 상담 응답을 생성하지 못했습니다. 설정에서 AI 모델 연결을 확인해 주세요.',
          createdAt: nowTimeCompact(),
          issueKind: 'error',
          issueDetail: res?.error,
        };
        setMessages((prev) => [...prev, errMsg]);
        onToast(res?.error || 'AI 상담 응답 생성에 실패했습니다.', 'error');
        return;
      }

      const assistantMsg: ConsultMessage = {
        id: `c-a-${Date.now()}`,
        role: 'assistant',
        text: res.reply || '초안을 준비했습니다. 아래 검토 카드를 확인해 주세요.',
        createdAt: nowTimeCompact(),
        proposal: res.proposal || null,
        ragSummary: res.ragSummary,
        issueKind: res.issueKind,
        issueDetail: res.issueDetail,
      };

      setMessages((prev) => {
        if (insertAfterUserId) {
          const anchor = prev.findIndex((m) => m.id === insertAfterUserId);
          if (anchor >= 0) {
            return [...prev.slice(0, anchor + 1), assistantMsg, ...prev.slice(anchor + 1)];
          }
        }
        return [...prev, assistantMsg];
      });
      window.setTimeout(() => feedEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI 상담 중 오류가 발생했습니다.';
      onToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || busy) return;
    const userMsg: ConsultMessage = {
      id: `c-u-${Date.now()}`,
      role: 'user',
      text,
      createdAt: nowTimeCompact(),
    };
    setInput('');
    await runConsultTurn({
      userText: text,
      historyBeforeUser: messages,
      baseMessagesWithUser: [...messages, userMsg],
    });
  };

  const handleStop = () => {
    void window.rona?.workshop?.abortCopilot?.().catch(() => undefined);
  };

  const handleResendUser = async (userMsgId: string) => {
    if (busy) return;
    const idx = messages.findIndex((m) => m.id === userMsgId && m.role === 'user');
    if (idx < 0) return;
    const target = messages[idx];
    const historyBefore = messages.slice(0, idx);
    const trimmed = messages.slice(0, idx + 1);
    await runConsultTurn({
      userText: target.text,
      historyBeforeUser: historyBefore,
      baseMessagesWithUser: trimmed,
    });
  };

  const handleRetryAssistant = async (assistantMsgId: string) => {
    if (busy) return;
    const idx = messages.findIndex((m) => m.id === assistantMsgId && m.role === 'assistant');
    if (idx < 0) return;
    let userIdx = -1;
    for (let i = idx - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        userIdx = i;
        break;
      }
    }
    if (userIdx < 0) return;
    const userMsg = messages[userIdx];
    const historyBefore = messages.slice(0, userIdx);
    const withoutAssistant = messages.filter((m) => m.id !== assistantMsgId);
    await runConsultTurn({
      userText: userMsg.text,
      historyBeforeUser: historyBefore,
      baseMessagesWithUser: withoutAssistant,
      insertAfterUserId: userMsg.id,
    });
  };

  const handleDeleteMessage = (msgId: string) => {
    if (busy) return;
    setMessages((prev) => prev.filter((m) => m.id !== msgId));
  };

  const handleResetChat = () => {
    if (!confirmResetOpen) {
      setConfirmResetOpen(true);
      return;
    }
    setMessages([]);
    setExpandedCardKeys({});
    setConfirmResetOpen(false);
    onToast('상담 내역을 초기화했습니다.', 'info');
  };

  return (
    <section className="space-y-3">
      {/* Compact Consultation Control Bar */}
      <div className="rounded-xl border border-[var(--kora-border)] bg-[var(--kora-surface-1)] p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[var(--kora-surface-2)]">
            <button
              type="button"
              onClick={() => setConsultMode('update')}
              className={`h-8 px-2.5 rounded-md text-xs font-semibold transition-colors ${
                consultMode === 'update'
                  ? 'bg-[var(--kora-accent)] text-[var(--kora-accent-ink)]'
                  : 'text-[var(--kora-text-secondary)]'
              }`}
            >
              현재 캐릭터 보완
            </button>
            <button
              type="button"
              onClick={() => setConsultMode('create')}
              className={`h-8 px-2.5 rounded-md text-xs font-semibold transition-colors ${
                consultMode === 'create'
                  ? 'bg-[var(--kora-accent)] text-[var(--kora-accent-ink)]'
                  : 'text-[var(--kora-text-secondary)]'
              }`}
            >
              새 캐릭터 기획
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {hasUndoSnapshot && (
              <button
                type="button"
                onClick={onUndo}
                className="h-8 px-2.5 rounded-lg border border-[var(--kora-border)] bg-[var(--kora-surface-2)] text-xs font-medium text-[var(--kora-text)] inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>되돌리기</span>
              </button>
            )}
            {messages.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={handleResetChat}
                className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 border ${
                  confirmResetOpen
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-500 font-semibold'
                    : 'border-[var(--kora-border)] bg-[var(--kora-surface-2)] text-[var(--kora-text-secondary)]'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{confirmResetOpen ? '한 번 더 눌러 초기화' : '새 상담'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Worldview & Context Options */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--kora-border)] text-xs">
          <select
            value={selectedWorldviewId}
            onChange={(e) => onSelectWorldviewId(e.target.value)}
            aria-label="연결 세계관 선택"
            className="kora-input min-h-[44px] px-3.5 py-2.5 rounded-xl text-xs flex-1 min-w-[140px]"
          >
            <option value="">연결 세계관 없음</option>
            {worldviews.map((wv) => (
              <option key={wv.id} value={wv.id}>
                세계관: {wv.name}
              </option>
            ))}
          </select>

          {presets.length > 0 && (
            <select
              value={usePresetForAi ? selectedPresetId : ''}
              onChange={(e) => {
                if (!e.target.value) {
                  setUsePresetForAi(false);
                } else {
                  setUsePresetForAi(true);
                  onSelectPresetId(e.target.value);
                }
              }}
              aria-label="상담 프리셋"
              className="kora-input min-h-[44px] px-3.5 py-2.5 rounded-xl text-xs max-w-[180px]"
            >
              <option value="">기본 상담 설정</option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  프리셋: {p.name}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setRagEnabled((v) => !v)}
            className={`h-8 px-2.5 rounded-lg text-xs font-medium border transition-colors ${
              ragEnabled
                ? 'border-[var(--kora-accent)] bg-[var(--kora-accent-soft)] text-[var(--kora-accent-text)]'
                : 'border-[var(--kora-border)] bg-[var(--kora-surface-2)] text-[var(--kora-text-muted)]'
            }`}
          >
            기존 설정 참고 {ragEnabled ? '켜짐' : '꺼짐'}
          </button>
        </div>
      </div>

      {/* Conversation Feed */}
      <div className="space-y-3 min-h-[220px]">
        {messages.length === 0 ? (
          <div className="rounded-xl border border-[var(--kora-border)] bg-[var(--kora-surface-1)] p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[var(--kora-accent-soft)] text-[var(--kora-accent-text)] flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[13.5px] font-bold text-[var(--kora-text)]">
                  AI와 대화하며 캐릭터·세계관·로어북 작성
                </p>
                <p className="text-xs text-[var(--kora-text-muted)] mt-0.5 leading-relaxed">
                  원하는 분위기나 설정을 말하면 AI가 검토 카드로 정리해 드립니다. 마음에 드는 항목만 골라서 바로 적용할 수 있습니다.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSend(prompt)}
                  className="rounded-lg border border-[var(--kora-border)] bg-[var(--kora-surface-2)]/60 hover:border-[var(--kora-accent)] p-2.5 text-left text-xs text-[var(--kora-text)] leading-relaxed transition-colors disabled:opacity-45"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg, msgIndex) => {
            if (msg.role === 'user') {
              const isLast = msgIndex === messages.length - 1;
              return (
                <div key={msg.id} className="flex flex-col items-end gap-1">
                  <div className="max-w-[88%] rounded-2xl bg-[var(--kora-tonal-bg)] text-[var(--kora-tonal-text)] px-3.5 py-2.5 text-xs sm:text-[13px] whitespace-pre-wrap leading-relaxed">
                    {msg.text}
                  </div>
                  <div className="flex items-center gap-1.5 px-1">
                    {isLast && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleResendUser(msg.id)}
                        className="h-7 px-2 rounded-md border border-[var(--kora-border)] text-[11px] font-medium text-[var(--kora-text-secondary)] inline-flex items-center gap-1 disabled:opacity-45"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>재전송</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDeleteMessage(msg.id)}
                      className="h-7 px-2 rounded-md text-[11px] text-[var(--kora-text-muted)] hover:text-rose-500 inline-flex items-center gap-1 disabled:opacity-45"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>삭제</span>
                    </button>
                  </div>
                </div>
              );
            }

            const prop = msg.proposal;
            const applied = msg.appliedSections || {};
            const hasIssue = Boolean(msg.issueKind);
            const isSevere = msg.issueKind === 'refusal' || msg.issueKind === 'error';

            return (
              <div key={msg.id} className="space-y-2.5">
                <div
                  className={`rounded-xl border bg-[var(--kora-surface-1)] p-3.5 space-y-2 ${
                    isSevere
                      ? 'border-rose-500/40'
                      : hasIssue
                        ? 'border-amber-500/40'
                        : 'border-[var(--kora-border)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--kora-accent-text)] inline-flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>AI 공방 상담사</span>
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--kora-text-muted)]">
                      {msg.ragSummary && msg.ragSummary.totalSelected > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--kora-surface-2)] text-[10px] font-medium tabular-nums">
                          설정 참고 {msg.ragSummary.totalSelected}건
                        </span>
                      )}
                      <span className="tabular-nums">{msg.createdAt}</span>
                    </div>
                  </div>

                  {hasIssue && (
                    <div
                      className={`rounded-lg px-2.5 py-2 text-[11.5px] flex items-start gap-1.5 ${
                        isSevere
                          ? 'bg-rose-500/10 text-rose-500'
                          : 'bg-amber-500/10 text-amber-600 dark:text-amber-300'
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{msg.issueDetail || '응답 형식이 완전하지 않아 검토 카드가 생성되지 않았습니다.'}</span>
                    </div>
                  )}

                  <p className="text-xs sm:text-[13px] text-[var(--kora-text)] whitespace-pre-wrap leading-relaxed">
                    {msg.text}
                  </p>

                  <div className="flex items-center justify-end gap-1.5 pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRetryAssistant(msg.id)}
                      className="h-7 px-2.5 rounded-lg border border-[var(--kora-border)] bg-[var(--kora-surface-2)] text-[11px] font-medium text-[var(--kora-text-secondary)] inline-flex items-center gap-1 disabled:opacity-45"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>다시 받기</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDeleteMessage(msg.id)}
                      className="h-7 px-2 rounded-lg text-[11px] text-[var(--kora-text-muted)] hover:text-rose-500 inline-flex items-center gap-1 disabled:opacity-45"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>삭제</span>
                    </button>
                  </div>
                </div>

                {/* Structured Review Proposal Card */}
                {prop && (
                  <div className="rounded-xl border border-[var(--kora-accent)]/40 bg-[var(--kora-surface-1)] divide-y divide-[var(--kora-border)] overflow-hidden">
                    <div className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-[var(--kora-accent-text)]">
                          검토 카드
                        </p>
                        <h3 className="text-[13.5px] font-bold text-[var(--kora-text)] truncate">
                          {prop.summary || '자동 작성 제안'}
                        </h3>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {prop.character && (
                          <button
                            type="button"
                            onClick={() => {
                              void onApplyFullProposal(prop, 'create').then(() =>
                                markAllApplied(msg.id, prop)
                              );
                            }}
                            className="h-8 px-2.5 rounded-lg border border-[var(--kora-border-strong)] bg-[var(--kora-surface-2)] text-xs font-semibold text-[var(--kora-text)] inline-flex items-center gap-1"
                          >
                            <UserPlus className="w-3.5 h-3.5 text-[var(--kora-accent-text)]" />
                            <span>새 캐릭터로 추가</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            void onApplyFullProposal(prop).then(() => markAllApplied(msg.id, prop));
                          }}
                          className="h-8 px-3 rounded-lg bg-[var(--kora-accent)] text-[var(--kora-accent-ink)] text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>전체 적용</span>
                        </button>
                      </div>
                    </div>

                    {/* Conflict Warnings */}
                    {Array.isArray(prop.conflicts) && prop.conflicts.length > 0 && (
                      <div className="px-3.5 py-2.5 bg-amber-500/10 space-y-1">
                        <p className="text-xs font-semibold text-amber-600 dark:text-amber-300 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>설정 충돌·중복 확인 ({prop.conflicts.length}건)</span>
                        </p>
                        {prop.conflicts.map((c) => (
                          <p key={c.id} className="text-[11.5px] text-amber-700 dark:text-amber-200/90 leading-relaxed">
                            • <strong>{c.title}</strong>
                            {c.detail ? `: ${c.detail}` : ''}
                          </p>
                        ))}
                      </div>
                    )}

                    {/* Character Proposal Section */}
                    {prop.character && (() => {
                      const secKey = `${msg.id}:char`;
                      const open = isSectionOpen(secKey);
                      const isApplied = Boolean(applied.character);
                      const ch = prop.character;
                      const changedFields = [
                        ch.name && '이름',
                        ch.subtitle !== undefined && '한 줄 소개',
                        ch.tags?.length && '태그',
                        ch.personality && '성격·말투',
                        ch.description && '상세 설정',
                        ch.scenario && '시나리오',
                        ch.firstMessage && '첫 메시지',
                        ch.mesExample && '예시 대화',
                        ch.visualAppearance && '외형',
                      ].filter(Boolean) as string[];

                      return (
                        <div className="p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => toggleSection(secKey)}
                              className="flex items-center gap-1.5 min-w-0 text-left"
                            >
                              <ChevronDown
                                className={`w-4 h-4 text-[var(--kora-text-muted)] shrink-0 transition-transform ${
                                  open ? 'rotate-180' : ''
                                }`}
                              />
                              <Wand2 className="w-3.5 h-3.5 text-[var(--kora-accent-text)] shrink-0" />
                              <span className="text-xs font-semibold text-[var(--kora-text)] truncate">
                                캐릭터 변경안{ch.name ? ` · ${ch.name}` : ''}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void onApplyCharacterPatch(prop).then(() =>
                                  markSectionApplied(msg.id, 'character')
                                );
                              }}
                              className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 ${
                                isApplied
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-[var(--kora-accent-soft)] text-[var(--kora-accent-text)]'
                              }`}
                            >
                              {isApplied && <Check className="w-3 h-3" />}
                              <span>{isApplied ? '적용됨' : '선택 적용'}</span>
                            </button>
                          </div>

                          {changedFields.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {changedFields.map((f) => (
                                <span
                                  key={f}
                                  className="px-1.5 py-0.5 rounded bg-[var(--kora-surface-2)] text-[10.5px] text-[var(--kora-text-secondary)]"
                                >
                                  {f}
                                </span>
                              ))}
                            </div>
                          )}

                          {open && (
                            <div className="space-y-1.5 text-xs text-[var(--kora-text-secondary)] leading-relaxed pt-1">
                              {ch.subtitle && (
                                <p>
                                  <strong className="text-[var(--kora-text)]">소개:</strong> {ch.subtitle}
                                </p>
                              )}
                              {ch.personality && (
                                <p className="whitespace-pre-wrap">
                                  <strong className="text-[var(--kora-text)]">성격·말투:</strong> {ch.personality}
                                </p>
                              )}
                              {ch.description && (
                                <p className="whitespace-pre-wrap line-clamp-6">
                                  <strong className="text-[var(--kora-text)]">상세 설정:</strong> {ch.description}
                                </p>
                              )}
                              {ch.scenario && (
                                <p className="whitespace-pre-wrap">
                                  <strong className="text-[var(--kora-text)]">시나리오:</strong> {ch.scenario}
                                </p>
                              )}
                              {ch.firstMessage && (
                                <div className="rounded-lg bg-[var(--kora-surface-2)] p-2.5 text-[11.5px] text-[var(--kora-text)] whitespace-pre-wrap">
                                  {ch.firstMessage}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Worldview Proposal Section */}
                    {prop.worldview && (() => {
                      const secKey = `${msg.id}:world`;
                      const open = isSectionOpen(secKey);
                      const isApplied = Boolean(applied.worldview);
                      const wv = prop.worldview;

                      return (
                        <div className="p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => toggleSection(secKey)}
                              className="flex items-center gap-1.5 min-w-0 text-left"
                            >
                              <ChevronDown
                                className={`w-4 h-4 text-[var(--kora-text-muted)] shrink-0 transition-transform ${
                                  open ? 'rotate-180' : ''
                                }`}
                              />
                              <Globe2 className="w-3.5 h-3.5 text-teal-500 shrink-0" />
                              <span className="text-xs font-semibold text-[var(--kora-text)] truncate">
                                세계관 개요{wv.name ? ` · ${wv.name}` : ''}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void onApplyWorldviewPatch(prop).then(() =>
                                  markSectionApplied(msg.id, 'worldview')
                                );
                              }}
                              className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 ${
                                isApplied
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-[var(--kora-accent-soft)] text-[var(--kora-accent-text)]'
                              }`}
                            >
                              {isApplied && <Check className="w-3 h-3" />}
                              <span>{isApplied ? '적용됨' : '선택 적용'}</span>
                            </button>
                          </div>

                          {open && (
                            <div className="space-y-1.5 text-xs text-[var(--kora-text-secondary)] leading-relaxed">
                              {wv.description && <p className="whitespace-pre-wrap">{wv.description}</p>}
                              {wv.scenario && (
                                <p className="text-[11.5px] text-[var(--kora-text-muted)]">
                                  기본 상황: {wv.scenario}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Lorebook Proposal Sections */}
                    {(prop.lorebooks || []).map((lore, idx) => {
                      const secKey = `${msg.id}:lore:${lore.tempId}`;
                      const open = isSectionOpen(secKey);
                      const isApplied = Boolean(applied[`lore:${lore.tempId}`]);

                      return (
                        <div key={lore.tempId || idx} className="p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => toggleSection(secKey)}
                              className="flex items-center gap-1.5 min-w-0 text-left"
                            >
                              <ChevronDown
                                className={`w-4 h-4 text-[var(--kora-text-muted)] shrink-0 transition-transform ${
                                  open ? 'rotate-180' : ''
                                }`}
                              />
                              <BookOpen className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                              <span className="text-xs font-semibold text-[var(--kora-text)] truncate">
                                로어북 #{idx + 1} · {lore.name}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-[var(--kora-surface-2)] text-[10px] font-medium text-[var(--kora-text-secondary)] shrink-0">
                                {LORE_CATEGORY_LABEL[lore.category] || '설정'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void onApplyLoreProposal(lore).then(() =>
                                  markSectionApplied(msg.id, `lore:${lore.tempId}`)
                                );
                              }}
                              className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 ${
                                isApplied
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-[var(--kora-accent-soft)] text-[var(--kora-accent-text)]'
                              }`}
                            >
                              {isApplied && <Check className="w-3 h-3" />}
                              <span>{isApplied ? '적용됨' : '선택 적용'}</span>
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-1 text-[10.5px]">
                            <span className="px-1.5 py-0.5 rounded bg-[var(--kora-surface-2)] text-[var(--kora-text-muted)]">
                              {lore.target === 'worldview' ? '공유 세계관' : '캐릭터 전용'}
                            </span>
                            {lore.alwaysActive && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--kora-accent-soft)] text-[var(--kora-accent-text)] font-medium">
                                항상 포함
                              </span>
                            )}
                            {(lore.keys || []).slice(0, 4).map((k) => (
                              <span
                                key={k}
                                className="px-1.5 py-0.5 rounded bg-[var(--kora-bg)] border border-[var(--kora-border)] text-[var(--kora-text-secondary)]"
                              >
                                {k}
                              </span>
                            ))}
                          </div>

                          {open && (
                            <p className="text-xs text-[var(--kora-text-secondary)] whitespace-pre-wrap leading-relaxed">
                              {lore.content}
                            </p>
                          )}
                        </div>
                      );
                    })}

                    {/* Quick Partial Refinement Buttons */}
                    <div className="px-3.5 py-2.5 flex flex-wrap items-center gap-1.5 bg-[var(--kora-surface-2)]/40">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setInput('방금 제안에서 캐릭터 말투와 첫 메시지만 더 자연스럽게 다듬어 줘')
                        }
                        className="h-7 px-2.5 rounded-lg border border-[var(--kora-border)] bg-[var(--kora-surface-1)] text-[11px] font-medium text-[var(--kora-text-secondary)]"
                      >
                        캐릭터 부분 수정
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setInput('방금 제안에서 로어북 항목만 구체적인 키워드와 함께 보강해 줘')
                        }
                        className="h-7 px-2.5 rounded-lg border border-[var(--kora-border)] bg-[var(--kora-surface-1)] text-[11px] font-medium text-[var(--kora-text-secondary)]"
                      >
                        로어북 보강
                      </button>
                      {Array.isArray(prop.conflicts) && prop.conflicts.length > 0 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleSend(
                              '감지된 설정 충돌·중복 경고를 해소하도록 해당 항목만 수정해 줘'
                            )
                          }
                          className="h-7 px-2.5 rounded-lg bg-[var(--kora-accent-soft)] text-[var(--kora-accent-text)] text-[11px] font-semibold"
                        >
                          충돌 자동 해소
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={feedEndRef} />
      </div>

      {/* Bottom Consultation Composer */}
      <div className="rounded-xl border border-[var(--kora-border)] bg-[var(--kora-surface-1)] p-2.5 space-y-2">
        {busy && (
          <div className="flex items-center justify-between gap-2 px-1 text-xs text-[var(--kora-accent-text)]">
            <span className="inline-flex items-center gap-1.5 truncate">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span className="truncate">AI 공방 상담사가 초안을 작성하는 중...</span>
            </span>
            <button
              type="button"
              onClick={handleStop}
              className="h-7 px-2.5 rounded-lg bg-rose-500/15 text-rose-500 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>중단</span>
            </button>
          </div>
        )}
        <div className="flex items-end gap-2">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !busy) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder={
              latestProposal
                ? '검토 카드에서 수정하고 싶은 부분만 말씀해 주세요...'
                : '만들고 싶은 캐릭터, 세계관, 로어북 방향을 자유롭게 입력해 주세요...'
            }
            className="kora-input flex-1 min-w-0 rounded-lg p-2.5 text-xs sm:text-[13px] leading-relaxed resize-none"
          />
          <button
            type="button"
            disabled={busy || !input.trim()}
            onClick={() => void handleSend()}
            aria-label="상담사에게 전송"
            className="h-10 w-10 rounded-lg bg-[var(--kora-accent)] text-[var(--kora-accent-ink)] flex items-center justify-center shrink-0 disabled:opacity-45"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>
    </section>
  );
};
