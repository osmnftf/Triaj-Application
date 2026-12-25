const soap = require("soap");

const wsdlUrl = process.env.SOAP_WSDL_URL || "http://localhost:8001/session?wsdl";

async function main() {
  try {
    const client = await soap.createClientAsync(wsdlUrl);

    console.log("SOAP bağlantısı başarılı.");

    const startResult = await client.StartSessionAsync({
      subjectCode: "S001",
      consentGiven: true,
      deviceCode: "DEV-DEMO"
    });

    const sessionId = startResult[0].sessionId;

    console.log("\nStartSession sonucu:");
    console.log(startResult[0]);

    const getResult = await client.GetSessionAsync({
      sessionId: sessionId
    });

    console.log("\nGetSession sonucu:");
    console.log(getResult[0]);
    return sessionId;

  } catch (error) {
    console.error("SOAP test hatası:", error.message);
    process.exitCode = 1;
  }
}

if (require.main === module) main();
module.exports = { startDemoSession: main };
