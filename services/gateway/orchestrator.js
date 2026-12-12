// Hafta 4-6: ölçüm -> kalite kapısı -> basit kural -> kayıt.
// Bu prototip teşhis koymaz; düşük kaliteli ölçümde yorum üretmez.
function runTriage({ quality, heartRate, spo2, redFlag = false }) {
  if (Number(quality) < 60) {
    return { decision: "remeasure", reason: "Ölçüm kalitesi yetersiz; lütfen tekrar ölçün." };
  }
  if (redFlag) {
    return { decision: "seek_care", reason: "Kırmızı bayrak kuralı tetiklendi; sağlık uzmanına başvurun." };
  }
  if (Number(spo2) < 92 || Number(heartRate) < 45 || Number(heartRate) > 120) {
    return { decision: "monitor", reason: "Değerler izlem gerektirebilir; tekrar ölçüm ve uzman görüşü değerlendirilmelidir." };
  }
  return { decision: "normal", reason: "Girilen ölçüm eşikleri içinde; bu sonuç teşhis değildir." };
}
module.exports = { runTriage };
