import express from 'express';
import {
  verifyWhatsappWebhook,
  receiveWhatsappWebhook,
  responderWhatsapp,
} from '../controllers/whatsappController.js';

function whatsappRoutes(io) {
  const router = express.Router();

  router.get('/webhook/whatsapp', verifyWhatsappWebhook);
  router.post('/webhook/whatsapp', receiveWhatsappWebhook(io));
  router.post('/api/whatsapp/send', responderWhatsapp(io));

  return router;
}

export default whatsappRoutes;
