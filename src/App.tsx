import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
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
  Save,
  Search,
  Square,
  Trash2,
  Upload,
  UserPlus,
  Volume2,
  X,
} from 'lucide-react';
import type {
  RonaCharacterVoiceProfile,
  RonaElevenLabsAccountVoice,
  RonaElevenLabsModelChoice,
  RonaVoiceBankEntry,
  RonaWorkshopAssetEntry,
  RonaWorkshopCharacterRecord,
  RonaWorkshopCopilotLoreProposal,
  RonaWorkshopCopilotProposal,
  RonaWorkshopLorebookEntry,
  RonaWorkshopPresetSummary,
  RonaWorkshopWorldviewRecord,
} from './rona-sdk';
import { WorkshopAiConsultTab } from './WorkshopAiConsultTab';
import { AnchoredPortalPopover } from './AnchoredPortalPopover';

type WorkshopTab = 'basic' | 'lorebook' | 'copilot' | 'voice';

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
  const [exportMenuAnchorEl, setExportMenuAnchorEl] = useState<HTMLElement | null>(null);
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

  // AI Consultation & Worldviews state
  const [presets, setPresets] = useState<RonaWorkshopPresetSummary[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [worldviews, setWorldviews] = useState<RonaWorkshopWorldviewRecord[]>([]);
  const [selectedWorldviewId, setSelectedWorldviewId] = useState('');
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

  useEffect(() => {
    if (!exportMenuOpen) setExportMenuAnchorEl(null);
  }, [exportMenuOpen]);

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
      const [chars, presetList, wvList] = await Promise.all([
        window.rona.workshop.listCharacters(),
        window.rona.workshop.listPresets ? window.rona.workshop.listPresets().catch(() => []) : Promise.resolve([]),
        window.rona.workshop.listWorldviews ? window.rona.workshop.listWorldviews().catch(() => []) : Promise.resolve([]),
      ]);
      const safeChars = Array.isArray(chars) ? chars : [];
      const safeWvs = Array.isArray(wvList) ? wvList : [];
      setCharacters(safeChars);
      setPresets(Array.isArray(presetList) ? presetList : []);
      setWorldviews(safeWvs);
      const activePreset = (presetList || []).find((p) => p.active) || presetList?.[0];
      if (activePreset) setSelectedPresetId(activePreset.id);
      if (safeWvs[0]) setSelectedWorldviewId((prev) => prev || safeWvs[0].id);

      const info = window.rona?.info?.get ? await window.rona.info.get().catch(() => null) : null;
      const launchPayload =
        info?.launchPayload && typeof info.launchPayload === 'object'
          ? (info.launchPayload as Record<string, unknown>)
          : null;
      const launchCharId = launchPayload ? String(launchPayload.characterId || '') : '';
      const launchInitialTab = launchPayload ? String(launchPayload.initialTab || '') : '';
      if (
        launchInitialTab === 'basic' ||
        launchInitialTab === 'lorebook' ||
        launchInitialTab === 'copilot' ||
        launchInitialTab === 'voice'
      ) {
        setTab(launchInitialTab);
      }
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
    const normKey = label
      .trim()
      .toLowerCase()
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(/[\s-]+/g, '_');
    const nextExpressions = {
      ...(draft.expressionImages || {}),
      ...(normKey
        ? {
            [normKey]: {
              emotionKey: normKey,
              label,
              dataUrl,
              updatedAt: new Date().toISOString(),
            },
          }
        : {}),
    };
    patchDraft({ expressionImages: nextExpressions });
    setNewAssetName('');
    toast(`표정 에셋 '${label}'을(를) 캐릭터에 즉시 등록했습니다.`, 'success');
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

  // AI Consultation Apply Handlers (Full / Character / Worldview / Lorebook)
  const buildCharPatchFromProposal = (
    prop: RonaWorkshopCopilotProposal,
    base: RonaWorkshopCharacterRecord
  ): RonaWorkshopCharacterRecord => {
    const ch = prop.character;
    if (!ch) return base;
    return {
      ...base,
      name: ch.name?.trim() || base.name,
      subtitle: ch.subtitle !== undefined ? ch.subtitle : base.subtitle,
      tags: Array.isArray(ch.tags) && ch.tags.length > 0 ? ch.tags : base.tags,
      personality: ch.personality || base.personality,
      description: ch.description || base.description,
      scenario: ch.scenario || base.scenario,
      firstMessage: ch.firstMessage || base.firstMessage,
      mesExample: ch.mesExample || base.mesExample,
      visualAppearance: ch.visualAppearance || base.visualAppearance,
    };
  };

  const toLoreEntry = (lore: RonaWorkshopCopilotLoreProposal): RonaWorkshopLorebookEntry => ({
    id: `lore-ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: lore.name || '새 로어북',
    keys: Array.isArray(lore.keys) ? lore.keys : [],
    secondaryKeys: Array.isArray(lore.secondaryKeys) ? lore.secondaryKeys : [],
    content: lore.content || '',
    enabled: true,
    alwaysActive: Boolean(lore.alwaysActive),
    priority: lore.priority ?? 100,
    insertionOrder: lore.priority ?? 100,
  });

  const handleApplyCharacterPatch = async (
    prop: RonaWorkshopCopilotProposal,
    modeOverride?: 'update' | 'create'
  ) => {
    if (!prop.character) return;
    const isCreate = modeOverride === 'create' || (modeOverride === undefined && prop.mode === 'create');
    setUndoSnapshot({ ...draft });
    if (isCreate) {
      const freshBase = createBlankCharacter();
      const created = buildCharPatchFromProposal(prop, freshBase);
      if (selectedWorldviewId) created.worldviewId = selectedWorldviewId;
      await handleSaveCharacter(created);
      toast(`새 캐릭터 "${created.name}"을(를) 추가했습니다.`, 'success');
      return;
    }
    const next = buildCharPatchFromProposal(prop, draft);
    setDraft(next);
    setDirty(true);
    toast('캐릭터 변경안을 반영했습니다. 저장 버튼으로 확정해 주세요.', 'success');
  };

  const handleApplyWorldviewPatch = async (prop: RonaWorkshopCopilotProposal) => {
    const wvPatch = prop.worldview;
    if (!wvPatch || !window.rona?.workshop?.saveWorldview) {
      toast('세계관 저장 기능을 사용할 수 없습니다.', 'warning');
      return;
    }
    const existing = worldviews.find((w) => w.id === (selectedWorldviewId || draft.worldviewId));
    const payload: Partial<RonaWorkshopWorldviewRecord> & { name: string } = {
      ...(existing || {}),
      name: wvPatch.name?.trim() || existing?.name || `${draft.name || '새'} 세계관`,
      description: wvPatch.description || existing?.description || '',
      scenario: wvPatch.scenario || existing?.scenario || '',
      systemPrompt: wvPatch.systemPrompt || existing?.systemPrompt || '',
    };
    const res = await window.rona.workshop.saveWorldview(payload);
    if (res?.ok && res.worldview) {
      const savedWv = res.worldview;
      setWorldviews((prev) => {
        const has = prev.some((w) => w.id === savedWv.id);
        return has ? prev.map((w) => (w.id === savedWv.id ? savedWv : w)) : [savedWv, ...prev];
      });
      setSelectedWorldviewId(savedWv.id);
      patchDraft({ worldviewId: savedWv.id });
      toast(`세계관 "${savedWv.name}"을(를) 저장하고 연결했습니다.`, 'success');
    }
  };

  const handleApplyLoreProposal = async (lore: RonaWorkshopCopilotLoreProposal) => {
    const entry = toLoreEntry(lore);
    if (lore.target === 'worldview' && window.rona?.workshop?.saveWorldview) {
      const existing = worldviews.find((w) => w.id === (selectedWorldviewId || draft.worldviewId));
      if (existing) {
        const updatedWv = {
          ...existing,
          lorebook: [entry, ...(existing.lorebook || [])],
        };
        const res = await window.rona.workshop.saveWorldview(updatedWv);
        if (res?.ok && res.worldview) {
          setWorldviews((prev) => prev.map((w) => (w.id === res.worldview.id ? res.worldview : w)));
          toast(`공유 세계관에 로어북 "${entry.name}"을(를) 추가했습니다.`, 'success');
          return;
        }
      }
    }
    setUndoSnapshot({ ...draft });
    patchDraft({ lorebook: [entry, ...(draft.lorebook || [])] });
    toast(`로어북 "${entry.name}"을(를) 추가했습니다.`, 'success');
  };

  const handleApplyFullProposal = async (
    prop: RonaWorkshopCopilotProposal,
    modeOverride?: 'update' | 'create'
  ) => {
    const isCreate = modeOverride === 'create' || (modeOverride === undefined && prop.mode === 'create');
    setUndoSnapshot({ ...draft });

    let linkedWvId = selectedWorldviewId || draft.worldviewId || '';
    if (prop.worldview && window.rona?.workshop?.saveWorldview) {
      const existingWv = worldviews.find((w) => w.id === linkedWvId);
      const wvLore = (prop.lorebooks || [])
        .filter((l) => l.target === 'worldview')
        .map(toLoreEntry);
      const res = await window.rona.workshop.saveWorldview({
        ...(existingWv || {}),
        name: prop.worldview.name?.trim() || existingWv?.name || `${prop.character?.name || draft.name} 세계관`,
        description: prop.worldview.description || existingWv?.description || '',
        scenario: prop.worldview.scenario || existingWv?.scenario || '',
        systemPrompt: prop.worldview.systemPrompt || existingWv?.systemPrompt || '',
        lorebook: [...wvLore, ...(existingWv?.lorebook || [])],
      });
      if (res?.ok && res.worldview) {
        linkedWvId = res.worldview.id;
        setWorldviews((prev) => {
          const has = prev.some((w) => w.id === res.worldview.id);
          return has ? prev.map((w) => (w.id === res.worldview.id ? res.worldview : w)) : [res.worldview, ...prev];
        });
        setSelectedWorldviewId(linkedWvId);
      }
    }

    const charLores = (prop.lorebooks || [])
      .filter((l) => l.target !== 'worldview' || !linkedWvId)
      .map(toLoreEntry);

    if (isCreate && prop.character) {
      const freshBase = createBlankCharacter();
      const created = buildCharPatchFromProposal(prop, freshBase);
      created.lorebook = [...charLores, ...(created.lorebook || [])];
      if (linkedWvId) created.worldviewId = linkedWvId;
      await handleSaveCharacter(created);
      toast(`새 캐릭터 "${created.name}"과(와) 설정을 모두 적용했습니다.`, 'success');
      return;
    }

    let next = prop.character ? buildCharPatchFromProposal(prop, draft) : { ...draft };
    if (charLores.length > 0) {
      next = { ...next, lorebook: [...charLores, ...(next.lorebook || [])] };
    }
    if (linkedWvId) {
      next = { ...next, worldviewId: linkedWvId };
    }
    setDraft(next);
    setDirty(true);
    toast('검토 카드의 전체 제안을 반영했습니다. 저장 버튼으로 확정해 주세요.', 'success');
  };

  const handleUndoCopilot = () => {
    if (!undoSnapshot) return;
    setDraft(undoSnapshot);
    setUndoSnapshot(null);
    setDirty(true);
    toast('적용 이전 상태로 되돌렸습니다.', 'info');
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
                aria-haspopup="menu"
                aria-expanded={exportMenuOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  if (exportMenuOpen) {
                    setExportMenuOpen(false);
                    setExportMenuAnchorEl(null);
                  } else {
                    setExportMenuAnchorEl(e.currentTarget);
                    setExportMenuOpen(true);
                  }
                }}
                aria-label="카드 내보내기"
                className="kora-btn-glass flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl"
              >
                {busyExport ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              </button>
              <AnchoredPortalPopover
                open={exportMenuOpen}
                anchorEl={exportMenuAnchorEl}
                onClose={() => {
                  setExportMenuOpen(false);
                  setExportMenuAnchorEl(null);
                }}
                align="end"
                side="bottom"
                role="menu"
                ariaLabel="카드 내보내기 형식"
                className="w-44 rounded-2xl border border-[var(--kora-border-strong)] bg-[var(--kora-surface-modal)] backdrop-blur-xl p-1.5 shadow-xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleExportCard('png')}
                  className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-xs font-semibold hover:bg-[var(--kora-surface-2)]"
                >
                  PNG 카드로 내보내기
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleExportCard('charx')}
                  className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-xs font-semibold hover:bg-[var(--kora-surface-2)]"
                >
                  CHARX 패키지로 내보내기
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleExportCard('json')}
                  className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-xs font-semibold hover:bg-[var(--kora-surface-2)]"
                >
                  JSON 데이터로 내보내기
                </button>
              </AnchoredPortalPopover>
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
        <div className="mx-auto mt-2.5 grid max-w-4xl grid-cols-4 gap-1 rounded-xl bg-[var(--kora-surface-2)] p-1">
          {(
            [
              { id: 'basic', label: '기본 정보' },
              { id: 'lorebook', label: `로어북 · ${lorebook.length}` },
              { id: 'copilot', label: 'AI 상담' },
              { id: 'voice', label: '목소리' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`h-9 truncate rounded-lg px-1 text-xs font-semibold transition-colors ${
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

              {/* Synced Official Expression Assets + Legacy Card Assets */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[var(--kora-text-secondary)]">
                    표정 에셋 · 자동 연동 ({Object.keys(draft.expressionImages || {}).length}컷)
                  </span>
                  <span className="text-[11px] text-[var(--kora-text-muted)]">
                    에셋 스튜디오 · 채팅과 즉시 공유
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={newAssetName}
                    onChange={(e) => setNewAssetName(e.target.value)}
                    placeholder="표정 키 입력 예: happy, shy, smile"
                    className="kora-input min-h-[44px] min-w-0 flex-1 rounded-xl px-3.5 py-2.5 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => assetInputRef.current?.click()}
                    className="kora-btn-glass flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold"
                  >
                    <Upload className="h-4 w-4" />
                    <span>표정 추가</span>
                  </button>
                </div>
                {Object.keys(draft.expressionImages || {}).length > 0 ? (
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                    {Object.entries(draft.expressionImages || {}).map(([exprKey, expr]) => (
                      <div
                        key={exprKey}
                        className="kora-glass-tile relative overflow-hidden rounded-xl p-1.5"
                      >
                        <div className="aspect-square overflow-hidden rounded-lg bg-[var(--kora-surface-3)]">
                          {expr?.dataUrl ? (
                            <img
                              src={expr.dataUrl}
                              alt={expr.label || exprKey}
                              className="h-full w-full object-cover"
                            />
                          ) : null}
                        </div>
                        <p className="mt-1 truncate text-center text-[11px] font-medium">
                          {expr?.label || exprKey}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            const nextMap = { ...(draft.expressionImages || {}) };
                            delete nextMap[exprKey];
                            patchDraft({ expressionImages: nextMap });
                          }}
                          aria-label="표정 에셋 제거"
                          className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--kora-text-muted)]">
                    에셋 스튜디오에서 표정을 생성하거나 위에서 직접 업로드하면 이 자리에 자동으로 표시됩니다.
                  </p>
                )}

                {(draft.assets || []).length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-[var(--kora-border)]">
                    <span className="text-[11px] font-semibold text-[var(--kora-text-muted)]">
                      카드 추가 에셋 · {(draft.assets || []).length}개
                    </span>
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
          <WorkshopAiConsultTab
            activeChar={draft}
            worldviews={worldviews}
            selectedWorldviewId={selectedWorldviewId || draft.worldviewId || ''}
            onSelectWorldviewId={setSelectedWorldviewId}
            presets={presets}
            selectedPresetId={selectedPresetId}
            onSelectPresetId={setSelectedPresetId}
            hasUndoSnapshot={Boolean(undoSnapshot)}
            onUndo={handleUndoCopilot}
            onApplyFullProposal={handleApplyFullProposal}
            onApplyCharacterPatch={handleApplyCharacterPatch}
            onApplyWorldviewPatch={handleApplyWorldviewPatch}
            onApplyLoreProposal={handleApplyLoreProposal}
            onToast={toast}
          />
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
                  <option value="inherit">기본 목소리 따름</option>
                  <option value="cloned_voice">내 목소리</option>
                  <option value="preset_voice">기본 한국어 목소리</option>
                  <option value="elevenlabs_direct">일레븐랩스 목소리 직접 지정</option>
                </select>
              </label>

              {voiceProfile.mode === 'cloned_voice' && (
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">목소리 보관함</span>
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
