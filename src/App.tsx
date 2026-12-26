import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Mic,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  UserPlus,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  RonaCharacterVoiceProfile,
  RonaElevenLabsAccountVoice,
  RonaElevenLabsModelChoice,
  RonaVoiceBankEntry,
  RonaWorkshopAssetEntry,
  RonaWorkshopCharacterRecord,
  RonaWorkshopCopilotResult,
  RonaWorkshopLorebookEntry,
  RonaWorkshopPresetSummary,
} from './rona-sdk';

type WorkshopTab = 'basic' | 'lorebook' | 'copilot' | 'voice';
type CopilotMode = 'character_draft' | 'lorebook' | 'enhance_field' | 'chat';

const ENHANCE_FIELD_OPTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'firstMessage', label: '첫 인사' },
  { id: 'personality', label: '성격' },
  { id: 'scenario', label: '시나리오' },
  { id: 'description', label: '상세 설정' },
  { id: 'visualAppearance', label: '외형 태그' },
  { id: 'systemPrompt', label: '시스템 지침' },
];

const RESPONSE_LANG_OPTIONS = ['자동', '한국어', 'English', '日本語', '简体中文', 'Français'];

const SPEAKER_OPTIONS = Array.from({ length: 10 }, (_, idx) => ({
  id: idx,
  label: `한국어 화자 ${idx + 1}`,
}));

const ELEVENLABS_MODELS: ReadonlyArray<{ value: RonaElevenLabsModelChoice; label: string }> = [
  { value: 'eleven_flash_v2_5', label: 'Flash v2.5 · 초저지연' },
  { value: 'eleven_turbo_v2_5', label: 'Turbo v2.5 · 균형형' },
  { value: 'eleven_multilingual_v2', label: 'Multilingual v2 · 다국어' },
  { value: 'eleven_v3', label: 'v3 · 고표현' },
];

function createBlankCharacter(): RonaWorkshopCharacterRecord {
  return {
    id: `char-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: '새 캐릭터',
    subtitle: '',
    description: '',
    personality: '',
    scenario: '',
    firstMessage: '',
    alternateGreetings: [],
    mesExample: '',
    systemPrompt: '',
    postHistoryInstructions: '',
    creatorNotes: '',
    tags: [],
    avatar: '',
    visualAppearance: '',
    visualOutfits: [],
    lorebook: [],
    assets: [],
    responseLang: '자동',
  };
}

function readFileAsBase64(file: File): Promise<{ base64: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      resolve({
        base64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
        dataUrl,
      });
    };
    reader.onerror = () => reject(reader.error || new Error('파일을 읽지 못했습니다.'));
    reader.readAsDataURL(file);
  });
}

function triggerBase64Download(fileName: string, mimeType: string, base64Data: string): void {
  const bin = atob(base64Data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type: mimeType || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export const App: React.FC = () => {
  const [characters, setCharacters] = useState<RonaWorkshopCharacterRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [draft, setDraft] = useState<RonaWorkshopCharacterRecord>(createBlankCharacter());
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<WorkshopTab>('basic');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [charSearch, setCharSearch] = useState('');
  const [confirmDeleteChar, setConfirmDeleteChar] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [busyExport, setBusyExport] = useState(false);
  const [errorText, setErrorText] = useState('');

  // Tag & outfit input helpers
  const [newTagInput, setNewTagInput] = useState('');
  const [newOutfitName, setNewOutfitName] = useState('');
  const [newOutfitPrompt, setNewOutfitPrompt] = useState('');
  const [newAssetName, setNewAssetName] = useState('');

  // Lorebook state
  const [loreSearch, setLoreSearch] = useState('');
  const [expandedLoreId, setExpandedLoreId] = useState<string | null>(null);

  // Copilot state
  const [presets, setPresets] = useState<RonaWorkshopPresetSummary[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [copilotMode, setCopilotMode] = useState<CopilotMode>('character_draft');
  const [copilotTargetField, setCopilotTargetField] = useState('firstMessage');
  const [copilotPrompt, setCopilotPrompt] = useState('');
  const [copilotRunning, setCopilotRunning] = useState(false);
  const [copilotResult, setCopilotResult] = useState<RonaWorkshopCopilotResult | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<RonaWorkshopCharacterRecord | null>(null);

  // Voice state
  const [voiceBank, setVoiceBank] = useState<RonaVoiceBankEntry[]>([]);
  const [elevenVoices, setElevenVoices] = useState<RonaElevenLabsAccountVoice[]>([]);
  const [voicePreviewText, setVoicePreviewText] = useState('안녕하세요. 오늘도 좋은 하루 보내고 계신가요?');
  const [voicePreviewing, setVoicePreviewing] = useState(false);
  const [loadingVoice, setLoadingVoice] = useState(false);

  const importInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const assetInputRef = useRef<HTMLInputElement | null>(null);

  const toast = useCallback((message: string, tone: 'info' | 'success' | 'warning' | 'error' = 'info') => {
    void window.rona?.ui?.toast?.(message, { tone }).catch(() => undefined);
  }, []);

  // Theme sync
  useEffect(() => {
    const applyTheme = (mode: 'light' | 'dark') => {
      if (mode === 'dark') document.documentElement.classList.add('dark');
      else document.documentElement.classList.remove('dark');
    };
    let unsub: (() => void) | undefined;
    if (window.rona?.info?.get) {
      void window.rona.info
        .get()
        .then((info) => {
          if (info?.theme === 'light' || info?.theme === 'dark') applyTheme(info.theme);
        })
        .catch(() => undefined);
    }
    if (window.rona?.ui?.onThemeChange) {
      unsub = window.rona.ui.onThemeChange((mode) => applyTheme(mode));
    }
    return () => {
      try {
        unsub?.();
      } catch {}
    };
  }, []);

  // Hardware back handler
  useEffect(() => {
    if (!window.rona?.navigation?.registerBackHandler) return;
    return window.rona.navigation.registerBackHandler(() => {
      if (exportMenuOpen) {
        setExportMenuOpen(false);
        return true;
      }
      if (drawerOpen) {
        setDrawerOpen(false);
        return true;
      }
      if (confirmDeleteChar) {
        setConfirmDeleteChar(false);
        return true;
      }
      return false;
    });
  }, [confirmDeleteChar, drawerOpen, exportMenuOpen]);

  const loadCharacterDetail = useCallback(async (id: string, fallbackList?: RonaWorkshopCharacterRecord[]) => {
    setSelectedId(id);
    setConfirmDeleteChar(false);
    const local = (fallbackList || characters).find((c) => c.id === id);
    if (local) {
      setDraft({ ...createBlankCharacter(), ...local });
      setDirty(false);
    }
    if (window.rona?.workshop?.getCharacter) {
      try {
        const full = await window.rona.workshop.getCharacter(id);
        if (full) {
          setDraft({ ...createBlankCharacter(), ...full });
          setDirty(false);
        }
      } catch {
        // fallback to summary record
      }
    }
  }, [characters]);

  const loadInitial = useCallback(async () => {
    if (!window.rona?.workshop?.listCharacters) {
      setLoading(false);
      setErrorText('RONA 공방 브리지에 연결되지 않았습니다.');
      return;
    }
    setLoading(true);
    setErrorText('');
    try {
      const [chars, presetList] = await Promise.all([
        window.rona.workshop.listCharacters(),
        window.rona.workshop.listPresets ? window.rona.workshop.listPresets().catch(() => []) : Promise.resolve([]),
      ]);
      const safeChars = Array.isArray(chars) ? chars : [];
      setCharacters(safeChars);
      setPresets(Array.isArray(presetList) ? presetList : []);
      const activePreset = (presetList || []).find((p) => p.active) || presetList?.[0];
      if (activePreset) setSelectedPresetId(activePreset.id);

      const info = window.rona?.info?.get ? await window.rona.info.get().catch(() => null) : null;
      const launchCharId =
        info?.launchPayload && typeof info.launchPayload === 'object'
          ? String((info.launchPayload as Record<string, unknown>).characterId || '')
          : '';
      const initialTarget =
        (launchCharId && safeChars.find((c) => c.id === launchCharId)) || safeChars[0];
      if (initialTarget) {
        await loadCharacterDetail(initialTarget.id, safeChars);
      } else {
        const blank = createBlankCharacter();
        setSelectedId(blank.id);
        setDraft(blank);
        setDirty(false);
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : '공방 데이터를 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [loadCharacterDetail]);

  useEffect(() => {
    void loadInitial();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadVoiceData = useCallback(async () => {
    if (!window.rona?.voice?.listVoiceBank) return;
    setLoadingVoice(true);
    try {
      const [bank, el] = await Promise.all([
        window.rona.voice.listVoiceBank().catch(() => ({ pcReady: false, pcVoices: [], localVoices: [] })),
        window.rona.voice.listElevenLabsVoices
          ? window.rona.voice.listElevenLabsVoices({}).catch(() => ({ ok: false, voices: [] }))
          : Promise.resolve({ ok: false, voices: [] }),
      ]);
      setVoiceBank([...(bank?.pcVoices || []), ...(bank?.localVoices || [])]);
      setElevenVoices(Array.isArray(el?.voices) ? el.voices : []);
    } finally {
      setLoadingVoice(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'voice') {
      void loadVoiceData();
    }
  }, [tab, loadVoiceData]);

  const patchDraft = useCallback((patch: Partial<RonaWorkshopCharacterRecord>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  }, []);

  const handleSaveCharacter = async (overrideChar?: RonaWorkshopCharacterRecord) => {
    if (!window.rona?.workshop?.saveCharacter) return;
    const target = overrideChar || draft;
    if (!target.name.trim()) {
      toast('캐릭터 이름을 입력해 주세요.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await window.rona.workshop.saveCharacter(target);
      if (!res?.ok) throw new Error('캐릭터 저장에 실패했습니다.');
      const saved = res.character;
      setDraft({ ...createBlankCharacter(), ...saved });
      setSelectedId(saved.id);
      setDirty(false);
      setCharacters((prev) => {
        const exists = prev.some((c) => c.id === saved.id);
        return exists ? prev.map((c) => (c.id === saved.id ? saved : c)) : [saved, ...prev];
      });
      toast('캐릭터 카드를 저장했습니다.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '저장에 실패했습니다.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateNew = () => {
    const blank = createBlankCharacter();
    setDraft(blank);
    setSelectedId(blank.id);
    setDirty(true);
    setDrawerOpen(false);
    setTab('basic');
    toast('새 캐릭터 초안을 열었습니다. 내용을 채운 뒤 저장해 주세요.', 'info');
  };

  const handleDeleteCharacter = async () => {
    if (!selectedId || !window.rona?.workshop?.deleteCharacter) return;
    setConfirmDeleteChar(false);
    try {
      const existsInHost = characters.some((c) => c.id === selectedId);
      if (existsInHost) {
        await window.rona.workshop.deleteCharacter(selectedId);
      }
      const nextList = characters.filter((c) => c.id !== selectedId);
      setCharacters(nextList);
      if (nextList[0]) {
        await loadCharacterDetail(nextList[0].id, nextList);
      } else {
        const blank = createBlankCharacter();
        setSelectedId(blank.id);
        setDraft(blank);
        setDirty(false);
      }
      toast('캐릭터를 삭제했습니다.', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : '캐릭터 삭제에 실패했습니다.', 'error');
    }
  };

  const handleImportCardFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !window.rona?.workshop?.importCharacterFile) return;
    setSaving(true);
    try {
      const { base64 } = await readFileAsBase64(file);
      const res = await window.rona.workshop.importCharacterFile({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64Data: base64,
      });
      if (!res?.ok || !res.character) {
        throw new Error(res?.error || '캐릭터 카드를 해석하지 못했습니다.');
      }
      const imported = res.character;
      setCharacters((prev) => [imported, ...prev.filter((c) => c.id !== imported.id)]);
      setDraft({ ...createBlankCharacter(), ...imported });
      setSelectedId(imported.id);
      setDirty(false);
      setDrawerOpen(false);
      toast(`${imported.name} 카드를 가져왔습니다.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '카드 가져오기에 실패했습니다.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExportCard = async (format: 'json' | 'png' | 'charx') => {
    if (!window.rona?.workshop?.exportCharacterCard) return;
    setExportMenuOpen(false);
    setBusyExport(true);
    try {
      if (dirty) {
        await handleSaveCharacter();
      }
      const res = await window.rona.workshop.exportCharacterCard({
        characterId: draft.id,
        format,
      });
      if (!res?.ok) throw new Error(res?.error || '내보내기에 실패했습니다.');
      if (!res.downloaded && res.base64Data && res.fileName) {
        triggerBase64Download(res.fileName, res.mimeType || 'application/octet-stream', res.base64Data);
      }
      toast(`${format.toUpperCase()} 카드를 내보냈습니다.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '카드 내보내기에 실패했습니다.', 'error');
    } finally {
      setBusyExport(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const { dataUrl } = await readFileAsBase64(file);
    patchDraft({ avatar: dataUrl });
  };

  const handlePickGalleryAvatar = async () => {
    if (!window.rona?.gallery?.pick) {
      toast('갤러리 선택 기능을 사용할 수 없습니다.', 'warning');
      return;
    }
    try {
      const picked = await window.rona.gallery.pick({
        title: '아바타 이미지 선택',
        subtitle: '캐릭터 대표 이미지로 사용할 항목을 선택하세요',
      });
      if (picked?.dataUrl) {
        patchDraft({ avatar: picked.dataUrl });
        toast('갤러리 이미지를 아바타로 적용했습니다.', 'success');
      }
    } catch {
      toast('갤러리 선택이 취소되었습니다.', 'info');
    }
  };

  const handleAssetUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const { dataUrl } = await readFileAsBase64(file);
    const label = newAssetName.trim() || file.name.replace(/\.[^.]+$/, '');
    const entry: RonaWorkshopAssetEntry = {
      id: `asset-${Date.now()}`,
      name: label,
      type: 'emotion',
      ext: file.name.split('.').pop() || 'png',
      dataUrl,
    };
    patchDraft({ assets: [...(draft.assets || []), entry] });
    setNewAssetName('');
    toast(`감정 에셋 ${label} 항목을 추가했습니다.`, 'success');
  };

  // Lorebook helpers
  const lorebook = useMemo(() => draft.lorebook || [], [draft.lorebook]);

  const addLoreEntry = () => {
    const entry: RonaWorkshopLorebookEntry = {
      id: `lore-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `로어북 항목 ${lorebook.length + 1}`,
      keys: [],
      content: '',
      enabled: true,
      alwaysActive: false,
      insertionOrder: 100,
      priority: 100,
    };
    patchDraft({ lorebook: [entry, ...lorebook] });
    setExpandedLoreId(entry.id);
  };

  const updateLoreEntry = (id: string, patch: Partial<RonaWorkshopLorebookEntry>) => {
    patchDraft({
      lorebook: lorebook.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    });
  };

  const deleteLoreEntry = (id: string) => {
    patchDraft({ lorebook: lorebook.filter((item) => item.id !== id) });
    if (expandedLoreId === id) setExpandedLoreId(null);
  };

  const filteredLorebook = useMemo(() => {
    const q = loreSearch.trim().toLowerCase();
    if (!q) return lorebook;
    return lorebook.filter(
      (entry) =>
        (entry.name || '').toLowerCase().includes(q) ||
        entry.keys.some((k) => k.toLowerCase().includes(q)) ||
        entry.content.toLowerCase().includes(q)
    );
  }, [loreSearch, lorebook]);

  // Copilot runner
  const handleRunCopilot = async () => {
    if (!window.rona?.workshop?.runCopilot) return;
    if (!copilotPrompt.trim()) {
      toast('코파일럿에게 전달할 지시 사항을 입력해 주세요.', 'warning');
      return;
    }
    setCopilotRunning(true);
    setCopilotResult(null);
    try {
      const res = await window.rona.workshop.runCopilot({
        prompt: copilotPrompt.trim(),
        mode: copilotMode,
        characterId: draft.id,
        character: draft,
        targetField: copilotMode === 'enhance_field' ? copilotTargetField : undefined,
        presetId: selectedPresetId || undefined,
      });
      setCopilotResult(res);
      if (!res?.ok) {
        toast(res?.error || '코파일럿 생성에 실패했습니다.', 'error');
      } else {
        toast('코파일럿 초안을 생성했습니다.', 'success');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : '코파일럿 호출 중 오류가 발생했습니다.', 'error');
    } finally {
      setCopilotRunning(false);
    }
  };

  const applyCopilotDraft = () => {
    if (!copilotResult) return;
    setUndoSnapshot({ ...draft });
    if (copilotResult.draft) {
      patchDraft({
        ...copilotResult.draft,
        id: draft.id,
        avatar: draft.avatar,
        assets: draft.assets,
        lorebook:
          Array.isArray(copilotResult.draft.lorebook) && copilotResult.draft.lorebook.length > 0
            ? [...copilotResult.draft.lorebook, ...(draft.lorebook || [])]
            : draft.lorebook,
      });
      toast('코파일럿 초안을 캐릭터에 적용했습니다.', 'success');
      return;
    }
    if (Array.isArray(copilotResult.lorebook) && copilotResult.lorebook.length > 0) {
      patchDraft({ lorebook: [...copilotResult.lorebook, ...(draft.lorebook || [])] });
      toast(`로어북 ${copilotResult.lorebook.length}개를 추가했습니다.`, 'success');
      return;
    }
    if (copilotMode === 'enhance_field' && copilotResult.text) {
      patchDraft({ [copilotTargetField]: copilotResult.text });
      toast('선택한 항목에 결과를 적용했습니다.', 'success');
    }
  };

  const handleUndoCopilot = () => {
    if (!undoSnapshot) return;
    setDraft(undoSnapshot);
    setUndoSnapshot(null);
    setDirty(true);
    toast('코파일럿 적용 이전 상태로 되돌렸습니다.', 'info');
  };

  // Voice handlers
  const voiceProfile: RonaCharacterVoiceProfile = draft.voiceProfile || { mode: 'inherit' };

  const patchVoiceProfile = (patch: Partial<RonaCharacterVoiceProfile>) => {
    patchDraft({ voiceProfile: { ...voiceProfile, ...patch } });
  };

  const handleSaveVoiceProfile = async () => {
    if (dirty) {
      await handleSaveCharacter();
    }
    if (window.rona?.voice?.updateCharacterVoice) {
      try {
        await window.rona.voice.updateCharacterVoice(draft.id, voiceProfile);
        toast('캐릭터 보이스 설정을 적용했습니다.', 'success');
      } catch (err) {
        toast(err instanceof Error ? err.message : '보이스 설정 저장에 실패했습니다.', 'error');
      }
    }
  };

  const handlePreviewVoice = async () => {
    if (!window.rona?.voice?.previewSpeak) return;
    setVoicePreviewing(true);
    try {
      const res = await window.rona.voice.previewSpeak({
        text: voicePreviewText.trim() || '안녕하세요.',
        characterId: draft.id,
        voiceProfile,
      });
      if (!res?.ok) {
        toast(res?.error || '음성 미리듣기에 실패했습니다.', 'error');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : '미리듣기 중 오류가 발생했습니다.', 'error');
    } finally {
      setVoicePreviewing(false);
    }
  };

  const handleStopVoice = async () => {
    await window.rona?.voice?.stopSpeak?.().catch(() => undefined);
    setVoicePreviewing(false);
  };

  const filteredCharacters = useMemo(() => {
    const q = charSearch.trim().toLowerCase();
    if (!q) return characters;
    return characters.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.subtitle || '').toLowerCase().includes(q) ||
        (c.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  }, [charSearch, characters]);

  return (
    <div className="min-h-full w-full overflow-x-hidden bg-[var(--kora-bg)] text-[var(--kora-text)] pb-24">
      <input
        ref={importInputRef}
        type="file"
        accept=".png,.json,.charx,application/json,image/png"
        className="hidden"
        onChange={handleImportCardFile}
      />
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleAvatarUpload}
      />
      <input
        ref={assetInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleAssetUpload}
      />

      {/* Sticky Header */}
      <header className="sticky top-0 z-20 border-b border-[var(--kora-border)] bg-[var(--kora-header)] backdrop-blur-md px-4 py-3">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="kora-btn-glass flex min-h-[44px] min-w-0 max-w-[56%] items-center gap-2 rounded-xl px-2.5 text-left"
          >
            {draft.avatar ? (
              <img
                src={draft.avatar}
                alt={draft.name}
                className="h-8 w-8 shrink-0 rounded-lg object-cover"
              />
            ) : (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-500">
                <BookOpen className="h-4 w-4" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold leading-tight">
                {draft.name || '이름 없음'}
                {dirty ? ' · 수정됨' : ''}
              </div>
              <div className="truncate text-[11px] text-[var(--kora-text-muted)]">
                캐릭터 {characters.length}명 전환
              </div>
            </div>
            <ChevronDown className="h-4 w-4 shrink-0 text-[var(--kora-text-muted)]" />
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              aria-label="카드 가져오기"
              className="kora-btn-glass flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl"
            >
              <Upload className="h-4 w-4" />
            </button>

            <div className="relative">
              <button
                type="button"
                disabled={busyExport}
                onClick={() => setExportMenuOpen((v) => !v)}
                aria-label="카드 내보내기"
                className="kora-btn-glass flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl"
              >
                {busyExport ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              </button>
              {exportMenuOpen && (
                <div className="absolute right-0 top-12 z-30 w-44 rounded-2xl border border-[var(--kora-border-strong)] bg-[var(--kora-surface-modal)] p-1.5 shadow-xl">
                  <button
                    type="button"
                    onClick={() => void handleExportCard('png')}
                    className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-xs font-semibold hover:bg-[var(--kora-surface-2)]"
                  >
                    PNG 카드로 내보내기
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportCard('charx')}
                    className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-xs font-semibold hover:bg-[var(--kora-surface-2)]"
                  >
                    CHARX 패키지로 내보내기
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportCard('json')}
                    className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-xs font-semibold hover:bg-[var(--kora-surface-2)]"
                  >
                    JSON 데이터로 내보내기
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveCharacter()}
              className="kora-btn-primary flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>저장</span>
            </button>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="mx-auto mt-3 grid max-w-4xl grid-cols-4 gap-1 rounded-xl bg-[var(--kora-surface-2)] p-1">
          {(
            [
              { id: 'basic', label: '기본 정보' },
              { id: 'lorebook', label: `로어북 · ${lorebook.length}` },
              { id: 'copilot', label: '코파일럿' },
              { id: 'voice', label: '보이스' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[44px] truncate rounded-lg px-1 text-xs font-semibold transition-colors ${
                tab === item.id
                  ? 'bg-[var(--kora-accent)] text-[var(--kora-accent-ink)]'
                  : 'text-[var(--kora-text-secondary)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-4 px-4 pt-4">
        {errorText && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-sm text-rose-500">
            {errorText}
          </div>
        )}

        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 text-[var(--kora-text-muted)]">
            <Loader2 className="h-7 w-7 animate-spin text-[var(--kora-accent)]" />
            <p className="mt-2 text-sm">캐릭터 목록을 불러오는 중...</p>
          </div>
        ) : tab === 'basic' ? (
          <div className="space-y-4">
            {/* Identity & Avatar Card */}
            <section className="kora-surface rounded-2xl p-4 space-y-4">
              <div className="flex flex-wrap items-center gap-4">
                <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl border border-[var(--kora-border-strong)] bg-[var(--kora-surface-2)]">
                  {draft.avatar ? (
                    <img src={draft.avatar} alt={draft.name} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[var(--kora-text-muted)]">
                      <ImageIcon className="h-8 w-8" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => avatarInputRef.current?.click()}
                      className="kora-btn-glass flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                    >
                      <Upload className="h-4 w-4" />
                      <span>아바타 파일</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePickGalleryAvatar()}
                      className="kora-btn-glass flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                    >
                      <ImageIcon className="h-4 w-4" />
                      <span>갤러리에서 선택</span>
                    </button>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={draft.name}
                      onChange={(e) => patchDraft({ name: e.target.value })}
                      placeholder="캐릭터 이름"
                      className="kora-input min-h-[44px] w-full rounded-xl px-3 text-sm font-semibold"
                    />
                    <input
                      type="text"
                      value={draft.subtitle || ''}
                      onChange={(e) => patchDraft({ subtitle: e.target.value })}
                      placeholder="한 줄 소개"
                      className="kora-input min-h-[44px] w-full rounded-xl px-3 text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Tags & Response Lang */}
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
                <div className="space-y-2">
                  <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">카드 태그</span>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newTagInput}
                      onChange={(e) => setNewTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const clean = newTagInput.trim();
                          if (clean && !(draft.tags || []).includes(clean)) {
                            patchDraft({ tags: [...(draft.tags || []), clean] });
                          }
                          setNewTagInput('');
                        }
                      }}
                      placeholder="태그 입력 후 추가"
                      className="kora-input min-h-[44px] min-w-0 flex-1 rounded-xl px-3 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = newTagInput.trim();
                        if (clean && !(draft.tags || []).includes(clean)) {
                          patchDraft({ tags: [...(draft.tags || []), clean] });
                        }
                        setNewTagInput('');
                      }}
                      className="kora-btn-glass flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                  {(draft.tags || []).length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {(draft.tags || []).map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() =>
                            patchDraft({ tags: (draft.tags || []).filter((t) => t !== tag) })
                          }
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[var(--kora-surface-2)] px-2.5 text-xs font-medium"
                        >
                          <span>{tag}</span>
                          <X className="h-3.5 w-3.5 text-[var(--kora-text-muted)]" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <label className="block space-y-2">
                  <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">응답 언어</span>
                  <select
                    value={draft.responseLang || '자동'}
                    onChange={(e) => patchDraft({ responseLang: e.target.value })}
                    className="kora-input min-h-[44px] w-full rounded-xl px-3 text-sm"
                  >
                    {RESPONSE_LANG_OPTIONS.map((lang) => (
                      <option key={lang} value={lang}>
                        {lang}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </section>

            {/* Core Narrative Fields */}
            <section className="kora-surface rounded-2xl p-4 space-y-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-[var(--kora-text-secondary)]">첫 인사</span>
                <textarea
                  rows={4}
                  value={draft.firstMessage || ''}
                  onChange={(e) => patchDraft({ firstMessage: e.target.value })}
                  placeholder="대화를 시작할 때 캐릭터가 건네는 첫 마디"
                  className="kora-input w-full rounded-xl p-3 text-sm leading-relaxed"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-[var(--kora-text-secondary)]">성격</span>
                <textarea
                  rows={3}
                  value={draft.personality || ''}
                  onChange={(e) => patchDraft({ personality: e.target.value })}
                  placeholder="말투, 성향, 습관, 가치관"
                  className="kora-input w-full rounded-xl p-3 text-sm leading-relaxed"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-[var(--kora-text-secondary)]">시나리오</span>
                <textarea
                  rows={3}
                  value={draft.scenario || ''}
                  onChange={(e) => patchDraft({ scenario: e.target.value })}
                  placeholder="현재 배경 상황과 관계 설정"
                  className="kora-input w-full rounded-xl p-3 text-sm leading-relaxed"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-[var(--kora-text-secondary)]">상세 설정</span>
                <textarea
                  rows={5}
                  value={draft.description || ''}
                  onChange={(e) => patchDraft({ description: e.target.value })}
                  placeholder="캐릭터의 배경 이야기, 외형 묘사, 특기, 관계도"
                  className="kora-input w-full rounded-xl p-3 text-sm leading-relaxed"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-[var(--kora-text-secondary)]">예시 대화</span>
                <textarea
                  rows={3}
                  value={draft.mesExample || ''}
                  onChange={(e) => patchDraft({ mesExample: e.target.value })}
                  placeholder="캐릭터 특유의 대사 톤을 보여 주는 예시 대화"
                  className="kora-input w-full rounded-xl p-3 text-sm leading-relaxed"
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1.5">
                  <span className="text-xs font-bold text-[var(--kora-text-secondary)]">시스템 지침</span>
                  <textarea
                    rows={3}
                    value={draft.systemPrompt || ''}
                    onChange={(e) => patchDraft({ systemPrompt: e.target.value })}
                    placeholder="캐릭터 전용 시스템 지침"
                    className="kora-input w-full rounded-xl p-3 text-sm"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs font-bold text-[var(--kora-text-secondary)]">제작자 메모</span>
                  <textarea
                    rows={3}
                    value={draft.creatorNotes || ''}
                    onChange={(e) => patchDraft({ creatorNotes: e.target.value })}
                    placeholder="카드 버전 및 사용 안내"
                    className="kora-input w-full rounded-xl p-3 text-sm"
                  />
                </label>
              </div>
            </section>

            {/* Visual Appearance, Outfits & Emotion Assets */}
            <section className="kora-surface rounded-2xl p-4 space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-[var(--kora-text-secondary)]">외형 이미지 태그</span>
                <textarea
                  rows={2}
                  value={draft.visualAppearance || ''}
                  onChange={(e) => patchDraft({ visualAppearance: e.target.value })}
                  placeholder="이미지 생성 시 일관된 외형을 유지할 영문 태그"
                  className="kora-input w-full rounded-xl p-3 text-sm"
                />
              </label>

              {/* Outfits */}
              <div className="space-y-2">
                <span className="text-xs font-bold text-[var(--kora-text-secondary)]">의상 프리셋</span>
                <div className="grid gap-2 sm:grid-cols-[160px_minmax(0,1fr)_auto]">
                  <input
                    type="text"
                    value={newOutfitName}
                    onChange={(e) => setNewOutfitName(e.target.value)}
                    placeholder="의상 이름"
                    className="kora-input min-h-[44px] rounded-xl px-3 text-sm"
                  />
                  <input
                    type="text"
                    value={newOutfitPrompt}
                    onChange={(e) => setNewOutfitPrompt(e.target.value)}
                    placeholder="의상 태그"
                    className="kora-input min-h-[44px] rounded-xl px-3 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newOutfitName.trim() || !newOutfitPrompt.trim()) return;
                      patchDraft({
                        visualOutfits: [
                          ...(draft.visualOutfits || []),
                          {
                            id: `outfit-${Date.now()}`,
                            name: newOutfitName.trim(),
                            prompt: newOutfitPrompt.trim(),
                          },
                        ],
                      });
                      setNewOutfitName('');
                      setNewOutfitPrompt('');
                    }}
                    className="kora-btn-glass flex min-h-[44px] items-center justify-center gap-1 rounded-xl px-3 text-xs font-semibold"
                  >
                    <Plus className="h-4 w-4" />
                    <span>추가</span>
                  </button>
                </div>
                {(draft.visualOutfits || []).map((outfit, idx) => (
                  <div
                    key={outfit.id || `${outfit.name}-${idx}`}
                    className="kora-glass-tile flex items-center justify-between gap-2 rounded-xl px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold">{outfit.name}</div>
                      <div className="truncate text-xs text-[var(--kora-text-muted)]">{outfit.prompt}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        patchDraft({
                          visualOutfits: (draft.visualOutfits || []).filter((_, i) => i !== idx),
                        })
                      }
                      aria-label="의상 삭제"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-rose-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Emotion Assets */}
              <div className="space-y-2">
                <span className="text-xs font-bold text-[var(--kora-text-secondary)]">
                  감정 에셋 · {(draft.assets || []).length}개
                </span>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={newAssetName}
                    onChange={(e) => setNewAssetName(e.target.value)}
                    placeholder="감정 이름 예: smile, blush"
                    className="kora-input min-h-[44px] min-w-0 flex-1 rounded-xl px-3 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => assetInputRef.current?.click()}
                    className="kora-btn-glass flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold"
                  >
                    <Upload className="h-4 w-4" />
                    <span>에셋 추가</span>
                  </button>
                </div>
                {(draft.assets || []).length > 0 && (
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                    {(draft.assets || []).map((asset, idx) => (
                      <div
                        key={asset.id || `${asset.name}-${idx}`}
                        className="kora-glass-tile relative overflow-hidden rounded-xl p-1.5"
                      >
                        <div className="aspect-square overflow-hidden rounded-lg bg-[var(--kora-surface-3)]">
                          {asset.dataUrl || asset.url ? (
                            <img
                              src={asset.dataUrl || asset.url}
                              alt={asset.name}
                              className="h-full w-full object-cover"
                            />
                          ) : null}
                        </div>
                        <p className="mt-1 truncate text-center text-[11px] font-medium">{asset.name}</p>
                        <button
                          type="button"
                          onClick={() =>
                            patchDraft({
                              assets: (draft.assets || []).filter((_, i) => i !== idx),
                            })
                          }
                          aria-label="에셋 제거"
                          className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Danger Zone */}
            <section className="kora-surface flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4">
              <div className="text-xs text-[var(--kora-text-muted)]">
                현재 편집 중인 캐릭터 카드를 삭제합니다.
              </div>
              {confirmDeleteChar ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleDeleteCharacter()}
                    className="min-h-[44px] rounded-xl bg-rose-500 px-3.5 text-xs font-bold text-white"
                  >
                    삭제 확인
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteChar(false)}
                    className="kora-btn-glass min-h-[44px] rounded-xl px-3 text-xs font-semibold"
                  >
                    취소
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteChar(true)}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-rose-500/15 px-3.5 text-xs font-bold text-rose-500"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>캐릭터 삭제</span>
                </button>
              )}
            </section>
          </div>
        ) : tab === 'lorebook' ? (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--kora-text-muted)]" />
                <input
                  type="text"
                  value={loreSearch}
                  onChange={(e) => setLoreSearch(e.target.value)}
                  placeholder="로어북 제목, 키워드, 본문 검색..."
                  className="kora-input min-h-[44px] w-full rounded-xl pl-10 pr-3 text-sm"
                />
              </div>
              <button
                type="button"
                onClick={addLoreEntry}
                className="kora-btn-primary flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold"
              >
                <Plus className="h-4 w-4" />
                <span>항목 추가</span>
              </button>
            </div>

            {filteredLorebook.length === 0 ? (
              <div className="kora-surface rounded-2xl p-8 text-center">
                <p className="text-sm font-semibold">등록된 로어북 항목이 없습니다.</p>
                <p className="mt-1 text-xs text-[var(--kora-text-muted)]">
                  세계관 용어나 특정 키워드에 반응하는 추가 지식을 등록해 보세요.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredLorebook.map((entry) => {
                  const expanded = expandedLoreId === entry.id;
                  return (
                    <article key={entry.id} className="kora-surface rounded-2xl p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedLoreId(expanded ? null : entry.id)}
                          className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          {expanded ? (
                            <ChevronUp className="h-4 w-4 shrink-0 text-[var(--kora-text-muted)]" />
                          ) : (
                            <ChevronDown className="h-4 w-4 shrink-0 text-[var(--kora-text-muted)]" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-bold">
                              {entry.name || '제목 없음'}
                            </div>
                            <div className="truncate text-xs text-[var(--kora-text-muted)]">
                              {entry.alwaysActive
                                ? '항상 활성'
                                : entry.keys.length > 0
                                  ? entry.keys.join(', ')
                                  : '키워드 없음'}
                              {' · 우선순위 '}
                              {entry.priority ?? entry.insertionOrder ?? 100}
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            updateLoreEntry(entry.id, { enabled: entry.enabled === false ? true : false })
                          }
                          className={`min-h-[40px] rounded-xl px-3 text-xs font-bold ${
                            entry.enabled !== false
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : 'bg-[var(--kora-surface-2)] text-[var(--kora-text-muted)]'
                          }`}
                        >
                          {entry.enabled !== false ? '활성' : '꺼짐'}
                        </button>
                      </div>

                      {expanded && (
                        <div className="mt-3 space-y-3 border-t border-[var(--kora-border)] pt-3">
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            <label className="block space-y-1">
                              <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">항목 이름</span>
                              <input
                                type="text"
                                value={entry.name || ''}
                                onChange={(e) => updateLoreEntry(entry.id, { name: e.target.value })}
                                className="kora-input min-h-[44px] w-full rounded-xl px-3 text-sm"
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">우선순위</span>
                              <input
                                type="number"
                                value={entry.priority ?? entry.insertionOrder ?? 100}
                                onChange={(e) => {
                                  const num = Number(e.target.value) || 0;
                                  updateLoreEntry(entry.id, { priority: num, insertionOrder: num });
                                }}
                                className="kora-input min-h-[44px] w-full rounded-xl px-3 text-sm tabular-nums"
                              />
                            </label>
                          </div>

                          <label className="block space-y-1">
                            <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">
                              트리거 키워드 쉼표 구분
                            </span>
                            <input
                              type="text"
                              value={entry.keys.join(', ')}
                              onChange={(e) =>
                                updateLoreEntry(entry.id, {
                                  keys: e.target.value
                                    .split(',')
                                    .map((k) => k.trim())
                                    .filter(Boolean),
                                })
                              }
                              placeholder="예: 마법학교, 도서관, 교장"
                              className="kora-input min-h-[44px] w-full rounded-xl px-3 text-sm"
                            />
                          </label>

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                updateLoreEntry(entry.id, { alwaysActive: !entry.alwaysActive })
                              }
                              className={`min-h-[44px] rounded-xl px-3 text-xs font-semibold ${
                                entry.alwaysActive ? 'kora-btn-primary' : 'kora-btn-glass'
                              }`}
                            >
                              {entry.alwaysActive ? '항상 주입 켜짐' : '키워드 일치 시 주입'}
                            </button>

                            <button
                              type="button"
                              onClick={() => deleteLoreEntry(entry.id)}
                              className="flex min-h-[44px] items-center gap-1 rounded-xl bg-rose-500/15 px-3 text-xs font-bold text-rose-500"
                            >
                              <Trash2 className="h-4 w-4" />
                              <span>항목 삭제</span>
                            </button>
                          </div>

                          <label className="block space-y-1">
                            <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">주입 내용</span>
                            <textarea
                              rows={4}
                              value={entry.content}
                              onChange={(e) => updateLoreEntry(entry.id, { content: e.target.value })}
                              placeholder="키워드가 감지되었을 때 대화 컨텍스트에 삽입될 설정 내용"
                              className="kora-input w-full rounded-xl p-3 text-sm leading-relaxed"
                            />
                          </label>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : tab === 'copilot' ? (
          <section className="space-y-4">
            <div className="kora-surface rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <Bot className="h-5 w-5 text-amber-500" />
                  <span>AI 제작 코파일럿</span>
                </div>
                {undoSnapshot && (
                  <button
                    type="button"
                    onClick={handleUndoCopilot}
                    className="kora-btn-glass flex min-h-[40px] items-center gap-1 rounded-xl px-3 text-xs font-semibold"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>적용 되돌리기</span>
                  </button>
                )}
              </div>

              {/* Mode Chips */}
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'character_draft', label: '캐릭터 초안 생성' },
                    { id: 'lorebook', label: '로어북 자동 생성' },
                    { id: 'enhance_field', label: '항목 다듬기' },
                    { id: 'chat', label: '자유 아이디어 상담' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setCopilotMode(m.id)}
                    className={`min-h-[40px] rounded-xl px-3 text-xs font-semibold ${
                      copilotMode === m.id
                        ? 'bg-[var(--kora-accent)] text-[var(--kora-accent-ink)]'
                        : 'kora-btn-glass text-[var(--kora-text-secondary)]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {presets.length > 0 && (
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">사용 프리셋</span>
                    <select
                      value={selectedPresetId}
                      onChange={(e) => setSelectedPresetId(e.target.value)}
                      className="kora-input min-h-[44px] w-full rounded-xl px-3 text-sm"
                    >
                      {presets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {copilotMode === 'enhance_field' && (
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">다듬을 항목</span>
                    <select
                      value={copilotTargetField}
                      onChange={(e) => setCopilotTargetField(e.target.value)}
                      className="kora-input min-h-[44px] w-full rounded-xl px-3 text-sm"
                    >
                      {ENHANCE_FIELD_OPTIONS.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              <textarea
                rows={4}
                value={copilotPrompt}
                onChange={(e) => setCopilotPrompt(e.target.value)}
                placeholder="만들고 싶은 캐릭터 컨셉, 분위기, 말투나 추가할 세계관 아이디어를 자유롭게 적어 주세요."
                className="kora-input w-full rounded-xl p-3 text-sm leading-relaxed"
              />

              <button
                type="button"
                disabled={copilotRunning}
                onClick={() => void handleRunCopilot()}
                className="kora-btn-primary flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl text-sm font-bold"
              >
                {copilotRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
                <span>{copilotRunning ? '초안 생성 중...' : '코파일럿 실행'}</span>
              </button>
            </div>

            {copilotResult && (
              <div className="kora-surface rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-sm font-bold">
                    <Sparkles className="h-4 w-4 text-[var(--kora-accent)]" />
                    <span>생성 결과</span>
                  </div>
                  {copilotResult.ok &&
                    (copilotResult.draft ||
                      (copilotResult.lorebook && copilotResult.lorebook.length > 0) ||
                      (copilotMode === 'enhance_field' && copilotResult.text)) && (
                      <button
                        type="button"
                        onClick={applyCopilotDraft}
                        className="kora-btn-primary flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold"
                      >
                        <Check className="h-4 w-4" />
                        <span>현재 캐릭터에 적용</span>
                      </button>
                    )}
                </div>

                {copilotResult.draft ? (
                  <div className="space-y-2 text-xs">
                    {copilotResult.draft.name && (
                      <div className="kora-glass-tile rounded-xl p-2.5">
                        <span className="font-bold">이름 · </span>
                        {copilotResult.draft.name}
                      </div>
                    )}
                    {copilotResult.draft.personality && (
                      <div className="kora-glass-tile rounded-xl p-2.5 whitespace-pre-wrap">
                        <div className="font-bold mb-1">성격</div>
                        {copilotResult.draft.personality}
                      </div>
                    )}
                    {copilotResult.draft.firstMessage && (
                      <div className="kora-glass-tile rounded-xl p-2.5 whitespace-pre-wrap">
                        <div className="font-bold mb-1">첫 인사</div>
                        {copilotResult.draft.firstMessage}
                      </div>
                    )}
                    {copilotResult.draft.description && (
                      <div className="kora-glass-tile rounded-xl p-2.5 whitespace-pre-wrap">
                        <div className="font-bold mb-1">상세 설정</div>
                        {copilotResult.draft.description}
                      </div>
                    )}
                  </div>
                ) : copilotResult.lorebook && copilotResult.lorebook.length > 0 ? (
                  <div className="space-y-2">
                    {copilotResult.lorebook.map((item, i) => (
                      <div key={item.id || i} className="kora-glass-tile rounded-xl p-3 text-xs space-y-1">
                        <div className="font-bold">{item.name || `로어북 ${i + 1}`}</div>
                        <div className="text-[var(--kora-accent-text)]">{item.keys.join(', ')}</div>
                        <p className="whitespace-pre-wrap text-[var(--kora-text-secondary)]">{item.content}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--kora-text-secondary)]">
                    {copilotResult.text || copilotResult.error || '응답이 비어 있습니다.'}
                  </p>
                )}
              </div>
            )}
          </section>
        ) : (
          <section className="space-y-4">
            <div className="kora-surface rounded-2xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <Mic className="h-5 w-5 text-sky-500" />
                  <span>캐릭터 전용 보이스 연결</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void loadVoiceData()}
                    aria-label="보이스 목록 새로고침"
                    className="kora-btn-glass flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl"
                  >
                    <RefreshCw className={`h-4 w-4 ${loadingVoice ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void window.rona?.ui
                        ?.openMiniApp?.('rona-mod-voice-studio')
                        .catch(() => window.rona?.ui?.navigate?.('voice_studio'));
                    }}
                    className="kora-btn-glass flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>보이스 스튜디오 열기</span>
                  </button>
                </div>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">음성 합성 방식</span>
                <select
                  value={voiceProfile.mode || 'inherit'}
                  onChange={(e) =>
                    patchVoiceProfile({
                      mode: e.target.value as RonaCharacterVoiceProfile['mode'],
                    })
                  }
                  className="kora-input min-h-[44px] w-full rounded-xl px-3 text-sm"
                >
                  <option value="inherit">전역 기본 음성 따름</option>
                  <option value="cloned_voice">보이스 뱅크 복제 음성</option>
                  <option value="preset_voice">기본 한국어 화자 선택</option>
                  <option value="elevenlabs_direct">ElevenLabs 보이스 직접 지정</option>
                </select>
              </label>

              {voiceProfile.mode === 'cloned_voice' && (
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">등록된 복제 보이스</span>
                  <select
                    value={voiceProfile.voiceBankId || voiceProfile.localVoiceBlobId || ''}
                    onChange={(e) => {
                      const picked = voiceBank.find((v) => v.id === e.target.value);
                      patchVoiceProfile({
                        voiceBankId: picked?.source === 'pc' ? picked.id : undefined,
                        localVoiceBlobId: picked?.source === 'local' ? picked.id : undefined,
                        sampleLabel: picked?.name,
                      });
                    }}
                    className="kora-input min-h-[44px] w-full rounded-xl px-3 text-sm"
                  >
                    <option value="">보이스를 선택하세요</option>
                    {voiceBank.map((v) => (
                      <option key={`${v.source}-${v.id}`} value={v.id}>
                        {v.name} · {v.source === 'pc' ? 'PC 뱅크' : '로컬'}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {voiceProfile.mode === 'preset_voice' && (
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">한국어 화자</span>
                  <select
                    value={voiceProfile.supertonicSpeakerId ?? 0}
                    onChange={(e) =>
                      patchVoiceProfile({ supertonicSpeakerId: Number(e.target.value) || 0 })
                    }
                    className="kora-input min-h-[44px] w-full rounded-xl px-3 text-sm"
                  >
                    {SPEAKER_OPTIONS.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {voiceProfile.mode === 'elevenlabs_direct' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">ElevenLabs 보이스</span>
                    <select
                      value={voiceProfile.elevenLabsVoiceId || ''}
                      onChange={(e) => {
                        const found = elevenVoices.find((v) => v.voiceId === e.target.value);
                        patchVoiceProfile({
                          elevenLabsVoiceId: e.target.value,
                          sampleLabel: found?.name || voiceProfile.sampleLabel,
                        });
                      }}
                      className="kora-input min-h-[44px] w-full rounded-xl px-3 text-sm"
                    >
                      <option value="">보이스 선택</option>
                      {elevenVoices.map((v) => (
                        <option key={v.voiceId} value={v.voiceId}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">합성 모델</span>
                    <select
                      value={voiceProfile.elevenLabsModelId || 'eleven_flash_v2_5'}
                      onChange={(e) =>
                        patchVoiceProfile({
                          elevenLabsModelId: e.target.value as RonaElevenLabsModelChoice,
                        })
                      }
                      className="kora-input min-h-[44px] w-full rounded-xl px-3 text-sm"
                    >
                      {ELEVENLABS_MODELS.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span>재생 속도</span>
                    <span className="tabular-nums">{(voiceProfile.speed ?? 1).toFixed(2)}배</span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={1.5}
                    step={0.05}
                    value={voiceProfile.speed ?? 1}
                    onChange={(e) => patchVoiceProfile({ speed: Number(e.target.value) })}
                    className="w-full"
                  />
                </label>

                <label className="flex min-h-[44px] items-center justify-between rounded-xl bg-[var(--kora-surface-2)] px-3 text-xs font-semibold">
                  <span>응답 자동 읽기</span>
                  <input
                    type="checkbox"
                    checked={Boolean(voiceProfile.autoPlayReplies)}
                    onChange={(e) => patchVoiceProfile({ autoPlayReplies: e.target.checked })}
                    className="h-5 w-5"
                  />
                </label>
              </div>

              {/* Preview Box */}
              <div className="kora-glass-tile rounded-xl p-3 space-y-2.5">
                <span className="flex items-center gap-1.5 text-xs font-bold">
                  <Volume2 className="h-4 w-4 text-[var(--kora-accent)]" />
                  <span>음성 미리듣기</span>
                </span>
                <input
                  type="text"
                  value={voicePreviewText}
                  onChange={(e) => setVoicePreviewText(e.target.value)}
                  className="kora-input min-h-[44px] w-full rounded-xl px-3 text-sm"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={voicePreviewing}
                    onClick={() => void handlePreviewVoice()}
                    className="kora-btn-glass flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
                  >
                    {voicePreviewing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                    <span>미리듣기</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleStopVoice()}
                    className="kora-btn-glass flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                  >
                    <Square className="h-4 w-4" />
                    <span>중지</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveVoiceProfile()}
                    className="kora-btn-primary ml-auto flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold"
                  >
                    <Check className="h-4 w-4" />
                    <span>보이스 설정 저장</span>
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Character Selector Sheet */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center p-3">
          <div className="flex max-h-[82vh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-[var(--kora-border-strong)] bg-[var(--kora-surface-modal)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--kora-border)] px-4 py-3">
              <h2 className="text-sm font-bold">캐릭터 선택</h2>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="닫기"
                className="flex h-11 w-11 items-center justify-center rounded-xl"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-2 border-b border-[var(--kora-border)] p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--kora-text-muted)]" />
                <input
                  type="text"
                  value={charSearch}
                  onChange={(e) => setCharSearch(e.target.value)}
                  placeholder="캐릭터 검색..."
                  className="kora-input min-h-[44px] w-full rounded-xl pl-9 pr-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleCreateNew}
                  className="kora-btn-primary flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl text-xs font-bold"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>새 캐릭터</span>
                </button>
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="kora-btn-glass flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold"
                >
                  <Upload className="h-4 w-4" />
                  <span>카드 가져오기</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {filteredCharacters.map((c) => {
                const active = c.id === selectedId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      void loadCharacterDetail(c.id);
                    }}
                    className={`flex min-h-[54px] w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition-colors ${
                      active
                        ? 'bg-[var(--kora-accent-soft)] text-[var(--kora-accent-text)]'
                        : 'hover:bg-[var(--kora-surface-2)]'
                    }`}
                  >
                    {c.avatar ? (
                      <img src={c.avatar} alt={c.name} className="h-10 w-10 shrink-0 rounded-xl object-cover" />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--kora-surface-2)]">
                        <BookOpen className="h-4 w-4" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold">{c.name}</div>
                      <div className="truncate text-xs text-[var(--kora-text-muted)]">
                        {c.subtitle || (c.tags || []).slice(0, 3).join(' · ') || '소개 없음'}
                      </div>
                    </div>
                    {active && <Check className="h-4 w-4 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
