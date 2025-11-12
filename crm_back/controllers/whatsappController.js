const PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID;
const WABA_TOKEN = process.env.WHATSAPP_TOKEN;
const WABA_URL = `https://graph.facebook.com/v22.0/${PHONE_NUMBER_ID}/messages`;

export async function responderWhatsapp(req, res) {
  try {
    const { to, body } = req.body || {};
    if (!to || !body) {
      return res.status(400).json({ success: false, message: "Faltan to o body" });
    }

    const payload = {
      messaging_product: "whatsapp",
      to: String(to).replace(/\D/g, ""),
      type: "text",
      text: { body }
    };

    const r = await fetch(WABA_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${WABA_TOKEN}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    const data = await r.json();
    if (!r.ok) return res.status(r.status).json({ success:false, data });

    return res.json({ success: true, data });
  } catch (e) {
    console.error(e);
    res.status(500).json({ success: false, message: e.message });
  }
}