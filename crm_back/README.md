# CRM Dynamics Backend

Este backend expone los endpoints necesarios para recibir y enviar mensajes desde diferentes canales (Telegram y WhatsApp) y sincronizarlos con Supabase y el WebSocket del CRM.

## Requisitos

- Node.js 18+
- Cuenta de Meta con acceso a **WhatsApp Cloud API**
- Proyecto de Supabase configurado con las tablas requeridas (`messages`, `users`, etc.)

## Variables de entorno

Crea un archivo `.env` en `crm_back/` con las siguientes claves:

```bash
PORT=3001

SUPABASE_URL=...
SUPABASE_SERVICE_ROLE_KEY=...

TELEGRAM_BOT_TOKEN=...

WHATSAPP_ACCESS_TOKEN=...
WHATSAPP_PHONE_NUMBER_ID=...
WHATSAPP_VERIFY_TOKEN=...
# Opcional, por defecto v19.0
WHATSAPP_API_VERSION=v19.0
```

## Scripts disponibles

```bash
npm install      # Instala dependencias
npm run dev      # Inicia el servidor en modo desarrollo
npm start        # Inicia el servidor en modo producción
```

## Endpoints principales

### Mensajes genéricos (Botpress / integraciones internas)
- `POST /api/recibirMensaje` – normaliza un payload y lo inserta en Supabase emitendo por WebSocket.
- `GET /api/obtenerMensaje` – devuelve el último mensaje recibido.

### Telegram
- `POST /api/responderTelegram` – envía mensajes a Telegram utilizando el token configurado.

### WhatsApp Cloud API
- `GET /webhook/whatsapp` – verificación de webhook (Meta Developer portal).
- `POST /webhook/whatsapp` – recepción de mensajes entrantes.
- `POST /api/whatsapp/send` – envío de mensajes salientes.

> **Nota:** los mensajes entrantes y salientes de WhatsApp se persisten automáticamente en Supabase y se distribuyen a los clientes conectados vía WebSocket.

## Flujo de trabajo

1. Los Webhooks (Telegram/WhatsApp/Botpress) llaman al backend.
2. `processIncomingMessage` normaliza, deduplica y guarda el mensaje en Supabase.
3. Tras persistir, se emite el evento `mensaje` por Socket.IO al front.
4. Los agentes pueden responder desde el CRM y el backend se encarga de enviar el mensaje al canal correspondiente.

Asegúrate de configurar los webhooks públicos (por ejemplo usando Render, Railway o un túnel tipo ngrok) para que WhatsApp Cloud API pueda llamar a `/webhook/whatsapp`.
