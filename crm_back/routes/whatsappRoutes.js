import express from "express";
import { responderWhatsapp } from "./controllers/whatsappController.js";

const router = express.Router();

// NUEVA ruta WhatsApp (no pisa Telegram)
router.post("/api/responderWhatsapp", responderWhatsapp);

// ...tus rutas de Telegram siguen igual
export default router;
