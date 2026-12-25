import { computed, ref, onUnmounted } from 'vue';
import { DataReader } from '../services/dataReader';

export function useDataReader(initialMode = 'simulator') {
  const reader = new DataReader({ mode: initialMode });
  const mode = ref(initialMode);
  const isStreaming = ref(false);
  const loading = ref(false);
  const errorMessage = ref('');
  const fileError = ref('');
  const packet = ref(null);
  const measurementHistory = ref([]);
  const pastSessions = ref(reader.getPastSessions());
  const selectedId = ref(reader.sessionId);
  const nextPage = ref(null);
  const loadingMore = ref(false);
  const pageError = ref('');
  let pageController;
  let expanded = false;
  let changeNumber = 0;

  const selected = computed(() => pastSessions.value.find(
    s => String(s.oturum_id) === String(selectedId.value)
  ));

  function handlePacket(data) {
    loading.value = false;
    packet.value = data;
    const current = data.oturum;
    selectedId.value = current.oturum_id;
    const list = [...data.pastSessions];
    if (expanded) {
      const recent = new Set(list.map(s => s.oturum_id));
      list.push(...pastSessions.value.filter(s => !recent.has(s.oturum_id)));
    } else {
      nextPage.value = data.nextPage;
    }
    const index = list.findIndex(s => String(s.oturum_id) === String(current.oturum_id));
    const summary = {
      ...list[index], ...current,
      kalite_skoru: data.analysis?.kalite_skoru ?? null,
      sonuc: data.triage?.sonuc ?? null, gerekce: data.triage?.gerekce ?? null
    };
    if (index < 0) list.push(summary);
    else list[index] = summary;
    pastSessions.value = list;
    if (data.ended) isStreaming.value = false;
    if (data.history) {
      measurementHistory.value = data.history;
    } else if (data.measurement) {
      const row = data.measurement;
      const previous = measurementHistory.value;
      // Aynı anın birden fazla sorgulanması yeni ölçüm sayılmaz.
      const repeated = previous.length && previous[0].olcum_zaman === row.olcum_zaman;
      measurementHistory.value = [row, ...previous.slice(repeated ? 1 : 0, repeated ? 20 : 19)];
    } else {
      measurementHistory.value = [];
    }
  }

  async function loadMore() {
    if (loadingMore.value || !nextPage.value) return;
    pageError.value = '';
    loadingMore.value = true;
    pageController = new AbortController();
    const { signal } = pageController;
    try {
      const page = await reader.fetchOlder(nextPage.value, signal);
      if (signal.aborted) return;
      const known = new Set(pastSessions.value.map(s => s.oturum_id));
      pastSessions.value.push(...page.sessions.filter(s => !known.has(s.oturum_id)));
      expanded = true;
      nextPage.value = page.nextPage;
    } catch {
      if (!signal.aborted) pageError.value = 'Eski oturumlar yüklenemedi. Tekrar deneyin.';
    } finally {
      if (!signal.aborted) loadingMore.value = false;
    }
  }

  function startStream(once = false) {
    errorMessage.value = '';
    loading.value = !packet.value;
    isStreaming.value = !once;
    reader.start(handlePacket, err => {
      stopStream();
      packet.value = null;
      measurementHistory.value = [];
      errorMessage.value = err instanceof TypeError || err instanceof SyntaxError
        ? 'Sunucuya ulaşılamadı. Bağlantıyı kontrol edin veya örnek verileri seçin.'
        : err.message;
    }, once);
  }

  function stopStream() {
    reader.stop();
    isStreaming.value = false;
    loading.value = false;
  }

  function resetSelection() {
    changeNumber++;
    fileError.value = '';
    packet.value = null;
    measurementHistory.value = [];
    selectedId.value = reader.sessionId;
  }

  function selectSession(id) {
    if (packet.value && String(id) === String(selectedId.value)) return;
    const paused = !isStreaming.value && !!packet.value && !packet.value.ended;
    reader.setMode(mode.value, id);
    resetSelection();
    startStream(paused);
  }

  function switchMode(newMode) {
    pageController?.abort();
    expanded = false;
    loadingMore.value = false;
    pageError.value = '';
    nextPage.value = null;
    reader.setMode(newMode);
    mode.value = newMode;
    pastSessions.value = reader.getPastSessions();
    resetSelection();
    startStream();
  }

  async function loadJsonFile(file) {
    const attempt = ++changeNumber;
    try {
      const text = await file.text();
      if (attempt !== changeNumber) return;
      reader.loadCustomSession(JSON.parse(text));
      switchMode('file');
    } catch (err) {
      if (attempt === changeNumber) {
        fileError.value = err instanceof SyntaxError ? 'Dosya okunamadı. Geçerli bir JSON dosyası seçin.' : err.message;
      }
    }
  }

  onUnmounted(() => {
    changeNumber++;
    pageController?.abort();
    stopStream();
  });

  return {
    mode, isStreaming, loading, errorMessage, fileError, packet, measurementHistory,
    pastSessions, selected, startStream, stopStream, switchMode, selectSession, loadJsonFile,
    nextPage, loadingMore, pageError, loadMore
  };
}
