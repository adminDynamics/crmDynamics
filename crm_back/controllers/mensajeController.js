import supabase from '../config/supabaseClient.js';
import limpiarConversationId from '../utils/limpiarConversationId.js';
import crypto from 'crypto';

let ultimoMensaje = null;

// Observabilidad básica: tracking de requests recientes por posible duplicación
const recentRequests = new Map(); // key -> { count, firstAt, lastAt }
const RECENT_TTL_MS = 60_000; // 1 minuto de ventana de observación

function cleanupRecent() {
  const now = Date.now();
  for (const [key, info] of recentRequests.entries()) {
    if (now - info.lastAt > RECENT_TTL_MS) {
      recentRequests.delete(key);
    }
  }
}

function computeDedupeKey({ chatId, conversationId, mensaje, tipo, messageId, eventId }) {
  const raw = [chatId, conversationId, mensaje, tipo, messageId || '', eventId || '']
    .map((v) => (v === undefined || v === null ? '' : String(v)))
    .join('|');
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

export function getRequestId(req) {
  return (
    req?.headers?.['x-request-id'] ||
    req?.headers?.['x-correlation-id'] ||
    `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );
}

// Cache de claves procesadas para evitar duplicados de emisión/insert en una ventana corta
const processedKeys = new Map(); // dedupeKey -> lastProcessedAt
const PROCESSED_TTL_MS = 30_000; // 30s

function cleanupProcessed() {
  const now = Date.now();
  for (const [key, lastAt] of processedKeys.entries()) {
    if (now - lastAt > PROCESSED_TTL_MS) processedKeys.delete(key);
  }
}

function detectFormato(mensaje, formato) {
  if (formato) return formato;
  if (typeof mensaje !== 'string') return 'texto';

  if (mensaje.startsWith('http') && mensaje.includes('.oga')) return 'audio';
  if (mensaje.startsWith('http') && mensaje.match(/\.(jpg|jpeg|png|webp)/i)) return 'imagen';
  if (mensaje.startsWith('http') && mensaje.match(/\.(pdf|docx?|xlsx?|pptx?)/i)) return 'documento';
  if (mensaje.startsWith('http')) return 'archivo';
  return 'texto';
}

export async function processIncomingMessage(io, payload, context = {}) {
  let {
    tipo,
    mensaje,
    userId,
    conversationId,
    chatId,
    timestamp,
    formato,
    messageId,
  } = payload || {};

  const { requestId = getRequestId(), eventId = null, source = 'generic' } = context;

  if (!tipo || !mensaje || !userId || !chatId) {
    const error = new Error('Faltan datos: tipo, mensaje, userId o chatId');
    error.statusCode = 400;
    throw error;
  }

  conversationId = limpiarConversationId(conversationId);
  formato = detectFormato(mensaje, formato);

  const nuevoMensaje = {
    tipo,
    formato,
    message: mensaje,
    user_id: userId,
    conversation_id: conversationId || null,
    chat_id: chatId,
    timestamp: timestamp ? new Date(timestamp) : new Date(),
  };

  const dedupeKey = computeDedupeKey({
    chatId,
    conversationId,
    mensaje,
    tipo,
    messageId,
    eventId,
  });

  const now = Date.now();
  const info = recentRequests.get(dedupeKey) || { count: 0, firstAt: now, lastAt: now };
  info.count += 1;
  info.lastAt = now;
  recentRequests.set(dedupeKey, info);
  cleanupRecent();

  console.log('🛬 [IN] processIncomingMessage', {
    requestId,
    source,
    eventId,
    messageId: messageId || null,
    dedupeKey,
    occurrencesInLastMinute: info.count,
    body: {
      tipo,
      formato,
      userId,
      chatId,
      conversationId,
      timestamp,
      mensajePreview: typeof mensaje === 'string' ? mensaje.slice(0, 120) : null,
    },
  });

  const alreadyProcessedAt = processedKeys.get(dedupeKey);
  if (alreadyProcessedAt && now - alreadyProcessedAt < PROCESSED_TTL_MS) {
    console.warn('⚠️ Duplicado detectado, se omite insert/WS', {
      requestId,
      dedupeKey,
      ageMs: now - alreadyProcessedAt,
    });

    return {
      success: true,
      message: 'Duplicado reciente ignorado',
      duplicate: true,
      meta: {
        requestId,
        eventId,
        messageId: messageId || null,
        dedupeKey,
        occurrencesInLastMinute: recentRequests.get(dedupeKey)?.count || 1,
      },
    };
  }

  try {
    console.log('📝 [DB] Insert intento -> messages', { requestId, dedupeKey, source });
    const { data, error } = await supabase
      .from('messages')
      .insert([nuevoMensaje])
      .select('id, timestamp, chat_id');

    if (error) {
      console.error('❌ [DB] Insert error -> messages', {
        requestId,
        dedupeKey,
        source,
        error: error.message,
      });
      const err = new Error('Error al guardar el mensaje');
      err.statusCode = 500;
      err.details = error.message;
      err.meta = { requestId, dedupeKey };
      throw err;
    }

    processedKeys.set(dedupeKey, Date.now());
    cleanupProcessed();

    ultimoMensaje = nuevoMensaje;
    console.log('📡 [WS] Emisión -> mensaje', JSON.stringify(nuevoMensaje, null, 2));
    io.emit('mensaje', nuevoMensaje);

    console.log('✅ [DB] Insert ok -> messages', {
      requestId,
      dedupeKey,
      source,
      inserted: data,
    });

    return {
      success: true,
      message: 'Mensaje procesado correctamente',
      duplicate: false,
      meta: {
        requestId,
        eventId,
        messageId: messageId || null,
        dedupeKey,
        occurrencesInLastMinute: recentRequests.get(dedupeKey)?.count || 1,
      },
      record: nuevoMensaje,
      supabase: data,
    };
  } catch (err) {
    console.error('❌ [DB] Excepción al guardar en Supabase:', {
      requestId,
      dedupeKey,
      source,
      error: err.message || err,
    });

    if (!err.statusCode) {
      err.statusCode = 500;
    }

    throw err;
  }
}

export const recibirMensaje = (io) => async (req, res) => {
  const body = req.body || {};
  // Normalización: aceptar payloads de Botpress (camelCase) y CRM (snake_case)
  let tipo = body.tipo;
  let mensaje = body.mensaje ?? body.message;
  let userId = body.userId ?? body.user_id;
  let conversationId = body.conversationId ?? body.conversation_id;
  let chatId = body.chatId ?? body.chat_id;
  let { timestamp, formato, messageId } = body;

  const requestId = getRequestId(req);
  const eventId = req.headers['x-bp-event-id'] || req.headers['x-event-id'] || null;

  try {
    const result = await processIncomingMessage(
      io,
      {
        tipo,
        mensaje,
        userId,
        conversationId,
        chatId,
        timestamp,
        formato,
        messageId,
      },
      {
        requestId,
        eventId,
        source: 'api/recibirMensaje',
      }
    );

    return res.status(200).json({
      success: true,
      message: result.message,
      meta: result.meta,
    });
  } catch (error) {
    const statusCode = error.statusCode || 500;
    const response = {
      success: false,
      message: error.message || 'Error procesando mensaje',
      error: error.details || error.message,
      meta: error.meta || {
        requestId,
        eventId,
        messageId: messageId || null,
      },
    };

    return res.status(statusCode).json(response);
  }
};


export const obtenerUltimoMensaje = async (req, res) => {
  if (ultimoMensaje) {
    return res.status(200).json(ultimoMensaje);
  }

  try {
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .order('timestamp', { ascending: false })
      .limit(1);

    if (error) {
      console.error('❌ Error al consultar Supabase:', error.message);
      return res.status(500).json({
        success: false,
        message: 'Error al consultar la base de datos',
        error: error.message
      });
    }

    if (Array.isArray(data) && data.length > 0) {
      return res.status(200).json(data[0]);
    } else {
      return res.status(404).json({
        success: false,
        message: 'No hay mensajes almacenados'
      });
    }
  } catch (err) {
    console.error('❌ Error inesperado:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Error inesperado',
      error: err.message
    });
  }
};


export const insertarMensajeManual = async (req, res) => {
  const { conversation_id, message, timestamp, user_id, chat_id } = req.body;

  if (!conversation_id || !message || !timestamp || !user_id || !chat_id) {
    return res.status(400).json({ error: 'Faltan datos obligatorios' });
  }

  const requestId = getRequestId(req);
  console.log('🛠️ [IN] /mensajes (manual insert)', {
    requestId,
    body: { conversation_id, user_id, chat_id, timestamp, messagePreview: String(message).slice(0, 120) },
  });

  const { data, error } = await supabase
    .from('messages')
    .insert([{ conversation_id, message, timestamp, user_id, chat_id }])
    .select('id, timestamp, chat_id');

  if (error) {
    console.error('❌ [DB] Insert error -> messages (manual)', { requestId, error: error.message });
    return res.status(500).json({ error: error.message });
  }

  console.log('✅ [DB] Insert ok -> messages (manual)', { requestId, inserted: data });
  res.status(201).json({ success: true, mensajeInsertado: data[0], meta: { requestId } });
};
