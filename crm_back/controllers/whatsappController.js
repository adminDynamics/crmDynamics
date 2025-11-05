import { processIncomingMessage, getRequestId } from './mensajeController.js';

const whatsappToken = process.env.WHATSAPP_ACCESS_TOKEN;
const whatsappPhoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
const whatsappVerifyToken = process.env.WHATSAPP_VERIFY_TOKEN;
const whatsappApiVersion = process.env.WHATSAPP_API_VERSION || 'v19.0';

function ensureWhatsAppConfig() {
  if (!whatsappToken || !whatsappPhoneNumberId) {
    throw new Error('Faltan credenciales de WhatsApp. Verifica WHATSAPP_ACCESS_TOKEN y WHATSAPP_PHONE_NUMBER_ID.');
  }
}

function normalizeChatId(chatId) {
  if (!chatId) return chatId;
  return chatId.startsWith('whatsapp:') ? chatId : `whatsapp:${chatId}`;
}

async function fetchMediaUrl(mediaId) {
  if (!mediaId) return null;
  ensureWhatsAppConfig();

  const url = `https://graph.facebook.com/${whatsappApiVersion}/${mediaId}`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${whatsappToken}`,
    },
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`No se pudo obtener la URL del medio (${response.status}): ${text}`);
  }

  const data = await response.json();
  return data.url || null;
}

async function resolveMessagePayload(message) {
  const type = message?.type;
  if (!type) return { mensaje: null, formato: 'texto' };

  switch (type) {
    case 'text':
      return { mensaje: message.text?.body || '', formato: 'texto' };
    case 'image': {
      try {
        const mediaUrl = await fetchMediaUrl(message.image?.id);
        return { mensaje: mediaUrl, formato: 'imagen' };
      } catch (error) {
        console.warn('⚠️ No se pudo obtener la imagen de WhatsApp', error.message);
        return { mensaje: message.image?.id || '', formato: 'imagen' };
      }
    }
    case 'audio': {
      try {
        const mediaUrl = await fetchMediaUrl(message.audio?.id);
        return { mensaje: mediaUrl, formato: 'audio' };
      } catch (error) {
        console.warn('⚠️ No se pudo obtener el audio de WhatsApp', error.message);
        return { mensaje: message.audio?.id || '', formato: 'audio' };
      }
    }
    case 'document': {
      try {
        const mediaUrl = await fetchMediaUrl(message.document?.id);
        return { mensaje: mediaUrl, formato: 'documento' };
      } catch (error) {
        console.warn('⚠️ No se pudo obtener el documento de WhatsApp', error.message);
        return { mensaje: message.document?.id || '', formato: 'documento' };
      }
    }
    case 'video': {
      try {
        const mediaUrl = await fetchMediaUrl(message.video?.id);
        return { mensaje: mediaUrl, formato: 'archivo' };
      } catch (error) {
        console.warn('⚠️ No se pudo obtener el video de WhatsApp', error.message);
        return { mensaje: message.video?.id || '', formato: 'archivo' };
      }
    }
    default:
      return { mensaje: JSON.stringify(message[type] || {}), formato: 'archivo' };
  }
}

export const verifyWhatsappWebhook = (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === whatsappVerifyToken) {
    console.log('✅ Verificación de webhook de WhatsApp exitosa');
    return res.status(200).send(challenge);
  }

  console.warn('❌ Falló la verificación del webhook de WhatsApp', { mode, token });
  return res.sendStatus(403);
};

export const receiveWhatsappWebhook = (io) => async (req, res) => {
  const requestId = getRequestId(req);
  const body = req.body || {};

  if (body.object !== 'whatsapp_business_account') {
    console.warn('⚠️ Payload de webhook de WhatsApp no reconocido', { requestId });
    return res.status(404).json({ success: false, message: 'Evento no reconocido' });
  }

  try {
    const entries = body.entry || [];
    let processedCount = 0;

    for (const entry of entries) {
      const changes = entry.changes || [];
      for (const change of changes) {
        const value = change.value || {};
        const messages = value.messages || [];
        const contacts = value.contacts || [];

        for (const message of messages) {
          if (!message.from) continue;

          const contact = contacts.find((c) => c.wa_id === message.from);
          const userName = contact?.profile?.name || message.from;
          const chatId = normalizeChatId(message.from);
          const conversationId = normalizeChatId(message.from);
          const timestampMs = message.timestamp ? Number(message.timestamp) * 1000 : Date.now();
          const messageId = message.id;

          const { mensaje, formato } = await resolveMessagePayload(message);
          if (!mensaje) {
            console.warn('⚠️ Mensaje de WhatsApp sin contenido, se omite', { requestId, messageId });
            continue;
          }

          await processIncomingMessage(
            io,
            {
              tipo: 'cliente',
              mensaje,
              userId: userName,
              conversationId,
              chatId,
              timestamp: new Date(timestampMs).toISOString(),
              formato,
              messageId,
            },
            {
              requestId,
              eventId: messageId,
              source: 'whatsapp/webhook',
            }
          );

          processedCount += 1;
        }
      }
    }

    return res.status(200).json({ success: true, processed: processedCount });
  } catch (error) {
    console.error('❌ Error procesando webhook de WhatsApp', {
      requestId,
      error: error.message || error,
    });

    const status = error.statusCode || 500;
    return res.status(status).json({
      success: false,
      message: error.message || 'Error procesando webhook de WhatsApp',
    });
  }
};

export const responderWhatsapp = (io) => async (req, res) => {
  const requestId = getRequestId(req);
  const { chatId, mensaje, conversationId, userId } = req.body || {};

  if (!chatId || !mensaje) {
    return res.status(400).json({
      success: false,
      message: 'Faltan datos: chatId o mensaje',
    });
  }

  try {
    ensureWhatsAppConfig();
  } catch (error) {
    console.error('❌ Configuración inválida de WhatsApp', error.message);
    return res.status(500).json({ success: false, message: error.message });
  }

  const to = chatId.replace(/^whatsapp:/, '');
  const url = `https://graph.facebook.com/${whatsappApiVersion}/${whatsappPhoneNumberId}/messages`;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${whatsappToken}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body: mensaje },
      }),
    });

    const data = await response.json();

    if (!response.ok || data.error) {
      console.error('❌ Error enviando mensaje de WhatsApp', {
        requestId,
        status: response.status,
        error: data.error || data,
      });
      return res.status(500).json({
        success: false,
        message: 'Error enviando mensaje de WhatsApp',
        error: data.error || data,
      });
    }

    try {
      await processIncomingMessage(
        io,
        {
          tipo: 'encargado',
          mensaje,
          userId: userId || 'Agente',
          conversationId: conversationId || normalizeChatId(to),
          chatId: normalizeChatId(to),
          formato: 'texto',
          timestamp: new Date().toISOString(),
          messageId: data.messages?.[0]?.id,
        },
        {
          requestId,
          eventId: data.messages?.[0]?.id || null,
          source: 'whatsapp/send',
        }
      );
    } catch (error) {
      console.error('⚠️ Mensaje enviado pero no almacenado correctamente en Supabase', {
        requestId,
        error: error.message || error,
      });
      return res.status(error.statusCode || 500).json({
        success: false,
        message: 'Mensaje enviado pero no almacenado correctamente',
        error: error.message || 'Error persistiendo mensaje',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Mensaje enviado correctamente',
      meta: {
        requestId,
        whatsappMessageId: data.messages?.[0]?.id || null,
      },
    });
  } catch (error) {
    console.error('❌ Error inesperado enviando mensaje de WhatsApp', {
      requestId,
      error: error.message || error,
    });
    return res.status(500).json({ success: false, message: 'Error enviando mensaje de WhatsApp' });
  }
};
