import { ref, onUnmounted } from 'vue';
import { DataReader } from '../services/dataReader';

export function useDataReader(initialMode = 'simulator') {
  const reader = new DataReader({ mode: initialMode, intervalMs: 1200 });

  const mode = ref(initialMode);
  const isStreaming = ref(false);
  const errorMessage = ref('');
  const sessionInfo = ref(null);
  const currentMeasurement = ref(null);
  const measurementHistory = ref([]);
  const analysisResult = ref(null);
  const triageResult = ref(null);
  const pastSessions = ref(reader.getPastSessions());

  function handlePacket(packet) {
    errorMessage.value = '';
    sessionInfo.value = packet.oturum;
    currentMeasurement.value = packet.measurement;
    analysisResult.value = packet.analysis;
    triageResult.value = packet.triage;
    if (packet.pastSessions) {
      pastSessions.value = packet.pastSessions;
    }

    if (packet.measurement) {
      measurementHistory.value = [
        packet.measurement,
        ...measurementHistory.value.slice(0, 19)
      ];
    }
  }

  function handleError(err) {
    errorMessage.value = err?.message || 'Veri okuma sırasında hata oluştu.';
  }

  function startStream() {
    isStreaming.value = true;
    reader.start(handlePacket, handleError);
  }

  function stopStream() {
    reader.stop();
    isStreaming.value = false;
  }

  function switchMode(newMode) {
    const wasStreaming = isStreaming.value;
    stopStream();
    mode.value = newMode;
    reader.setMode(newMode);
    measurementHistory.value = [];
    errorMessage.value = '';
    if (wasStreaming) startStream();
  }

  async function loadJsonFile(file) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      reader.loadCustomSession(parsed);
      switchMode('file');
      startStream();
    } catch (err) {
      handleError(err);
    }
  }

  onUnmounted(() => stopStream());

  return {
    mode,
    isStreaming,
    errorMessage,
    sessionInfo,
    currentMeasurement,
    measurementHistory,
    analysisResult,
    triageResult,
    pastSessions,
    startStream,
    stopStream,
    switchMode,
    loadJsonFile
  };
}
